<?php
declare(strict_types=1);

namespace Cuteticle;

use DateTimeImmutable;
use DateTimeZone;
use PDO;

/**
 * Authoritative 10-point server-side PayWise payment verification & reconciliation engine.
 * Core invariant: NO VERIFIED PAYMENT = NO CONFIRMED APPOINTMENT.
 */
final class PaymentVerification
{
    private const PAID_STATES = ['paid', 'completed', 'succeeded'];
    private const CANCELLED_STATES = ['cancelled', 'canceled', 'voided'];
    private const FAILED_STATES = ['failed', 'declined', 'rejected'];
    private const EXPIRED_STATES = ['expired', 'timed_out'];
    private const APPROVED_CARD_METHODS = ['card', 'credit', 'debit'];

    /**
     * @param callable(string): array<string, mixed>|null $statusFetcher Optional test double for mocked PayWise tests
     * @return array<string, mixed>
     */
    public static function verifyAndReconcile(
        int $attemptId,
        string $source,
        ?callable $statusFetcher = null,
        ?string $appOrigin = null
    ): array {
        $pdo = Database::pdo();
        $fetcher = $statusFetcher ?? [PayWiseClient::class, 'fetchPaymentStatus'];

        $attStmt = $pdo->prepare("SELECT * FROM payment_attempts WHERE id = ? LIMIT 1");
        $attStmt->execute([$attemptId]);
        $attempt = $attStmt->fetch();
        if (!$attempt) {
            return ['verified' => false, 'bookingStatus' => 'unknown', 'paymentStatus' => 'not_initiated', 'reason' => 'Payment attempt not found'];
        }

        $bkStmt = $pdo->prepare("SELECT * FROM booking_requests WHERE id = ? LIMIT 1");
        $bkStmt->execute([(int) $attempt['booking_id']]);
        $booking = $bkStmt->fetch();
        if (!$booking) {
            return ['verified' => false, 'bookingStatus' => 'unknown', 'paymentStatus' => $attempt['status'], 'reason' => 'Associated booking not found'];
        }

        // Idempotency: already verified paid + confirmed
        if (
            $attempt['status'] === 'paid' &&
            $booking['payment_status'] === 'paid' &&
            in_array($booking['status'], ['confirmed', 'completed'], true)
        ) {
            return ['verified' => true, 'bookingStatus' => $booking['status'], 'paymentStatus' => $booking['payment_status']];
        }

        if (empty($attempt['paywise_payment_id'])) {
            return ['verified' => false, 'bookingStatus' => $booking['status'], 'paymentStatus' => $attempt['status'], 'reason' => 'No PayWise payment ID recorded'];
        }

        // Authoritative server-to-server GET /payments/status lookup
        $statusRes = $fetcher((string) $attempt['paywise_payment_id']);
        $now = Database::utcNow();

        $evIns = $pdo->prepare("
            INSERT INTO payment_events (payment_attempt_id, booking_id, source, event_type, external_status, sanitized_payload)
            VALUES (?, ?, ?, 'status_verification', ?, ?)
        ");
        $evIns->execute([
            (int) $attempt['id'],
            (int) $booking['id'],
            $source,
            (string) ($statusRes['rawStatus'] ?? $statusRes['error'] ?? 'unknown'),
            json_encode($statusRes['sanitizedPayload'] ?? ['ok' => $statusRes['ok'] ?? false, 'error' => $statusRes['error'] ?? null]),
        ]);

        if (empty($statusRes['ok'])) {
            $pdo->prepare("UPDATE payment_attempts SET last_reconciled_at = ?, updated_at = ? WHERE id = ?")
                ->execute([$now, $now, (int) $attempt['id']]);
            return [
                'verified' => false,
                'bookingStatus' => $booking['status'],
                'paymentStatus' => $attempt['status'],
                'reason' => $statusRes['error'] ?? 'Unable to verify payment with PayWise',
            ];
        }

        $rawLower = strtolower((string) ($statusRes['rawStatus'] ?? ''));
        $payerLower = strtolower((string) ($statusRes['payerStatus'] ?? ''));
        $payloadJson = json_encode($statusRes['sanitizedPayload'] ?? []);

        if (in_array($rawLower, self::CANCELLED_STATES, true) || in_array($payerLower, self::CANCELLED_STATES, true)) {
            $pdo->prepare("UPDATE payment_attempts SET status = 'cancelled', failure_reason = ?, last_reconciled_at = ?, last_verified_payload = ?, updated_at = ? WHERE id = ?")
                ->execute(['Payment was cancelled at checkout.', $now, $payloadJson, $now, (int) $attempt['id']]);
            $pdo->prepare("UPDATE booking_requests SET payment_status = 'cancelled' WHERE id = ? AND status IN ('awaiting_payment', 'payment_verification_in_progress')")
                ->execute([(int) $booking['id']]);
            return ['verified' => false, 'bookingStatus' => $booking['status'], 'paymentStatus' => 'cancelled', 'reason' => 'Payment was cancelled.'];
        }

        if (in_array($rawLower, self::FAILED_STATES, true) || in_array($payerLower, self::FAILED_STATES, true)) {
            $pdo->prepare("UPDATE payment_attempts SET status = 'failed', failure_reason = ?, last_reconciled_at = ?, last_verified_payload = ?, updated_at = ? WHERE id = ?")
                ->execute(['Card payment was declined or failed.', $now, $payloadJson, $now, (int) $attempt['id']]);
            $pdo->prepare("UPDATE booking_requests SET payment_status = 'failed' WHERE id = ? AND status IN ('awaiting_payment', 'payment_verification_in_progress')")
                ->execute([(int) $booking['id']]);
            return ['verified' => false, 'bookingStatus' => $booking['status'], 'paymentStatus' => 'failed', 'reason' => 'Card payment failed.'];
        }

        if (in_array($rawLower, self::EXPIRED_STATES, true) || in_array($payerLower, self::EXPIRED_STATES, true)) {
            $pdo->prepare("UPDATE payment_attempts SET status = 'expired', failure_reason = ?, last_reconciled_at = ?, last_verified_payload = ?, updated_at = ? WHERE id = ?")
                ->execute(['PayWise checkout link expired.', $now, $payloadJson, $now, (int) $attempt['id']]);
            return ['verified' => false, 'bookingStatus' => $booking['status'], 'paymentStatus' => 'expired', 'reason' => 'Payment link expired.'];
        }

        $isPaid = in_array($rawLower, self::PAID_STATES, true) || in_array($payerLower, self::PAID_STATES, true);
        if (!$isPaid) {
            $pdo->prepare("UPDATE payment_attempts SET status = 'pending', last_reconciled_at = ?, last_verified_payload = ?, updated_at = ? WHERE id = ?")
                ->execute([$now, $payloadJson, $now, (int) $attempt['id']]);
            return ['verified' => false, 'bookingStatus' => $booking['status'], 'paymentStatus' => 'pending', 'reason' => 'Payment is still pending.'];
        }

        // --- MANDATORY 10-POINT VERIFICATION CHECKS ---
        $errors = [];
        $cfg = PayWiseClient::config();

        if (!empty($statusRes['paywisePaymentId']) && $statusRes['paywisePaymentId'] !== $attempt['paywise_payment_id']) {
            $errors[] = 'PayWise payment ID mismatch';
        }
        if (empty($statusRes['merchantTransactionRef']) || $statusRes['merchantTransactionRef'] !== $attempt['merchant_transaction_ref']) {
            $errors[] = 'Merchant transaction reference mismatch';
        }
        if ($cfg && !empty($statusRes['payeeMobile']) && PayWiseClient::normalizeTrinidadMobile((string) $statusRes['payeeMobile']) !== $cfg['merchantMobile']) {
            $errors[] = 'Payee merchant account mismatch';
        }

        $requiredCents = ((int) $booking['required_amount_cents']) > 0
            ? (int) $booking['required_amount_cents']
            : (int) $attempt['amount_cents'];
        $receivedCents = (int) ($statusRes['paidAmountCents'] ?? $statusRes['amountCents'] ?? 0);
        if ($receivedCents < $requiredCents) {
            $errors[] = "Underpaid: received {$receivedCents} cents, required {$requiredCents} cents";
        }
        if (strtoupper((string) ($statusRes['currency'] ?? '')) !== 'TTD') {
            $errors[] = 'Currency mismatch (expected TTD)';
        }
        $method = strtolower((string) ($statusRes['paymentMethod'] ?? ''));
        if (!in_array($method, self::APPROVED_CARD_METHODS, true)) {
            $errors[] = "Unapproved payment method: {$method}";
        }
        if (isset($statusRes['remainingAmountCents']) && (int) $statusRes['remainingAmountCents'] > 0) {
            $errors[] = 'Transaction still has remaining unpaid balance';
        }

        if (count($errors) > 0) {
            $reason = implode('; ', $errors);
            $pdo->prepare("UPDATE payment_attempts SET status = 'requires_review', failure_reason = ?, last_reconciled_at = ?, last_verified_payload = ?, updated_at = ? WHERE id = ?")
                ->execute([$reason, $now, $payloadJson, $now, (int) $attempt['id']]);
            $pdo->prepare("UPDATE booking_requests SET status = 'requires_resolution', payment_status = 'requires_review' WHERE id = ?")
                ->execute([(int) $booking['id']]);

            EmailService::alertAdminPaymentIssue($booking, 'Payment Verification Discrepancy — Requires Investigation', $reason);
            return ['verified' => false, 'bookingStatus' => 'requires_resolution', 'paymentStatus' => 'requires_review', 'reason' => $reason];
        }

        // --- ATOMIC TRANSACTIONAL CONFIRMATION WITH INNODB SELECT FOR UPDATE ---
        $receiptNumber = $booking['receipt_number'] ?: sprintf('RCPT-%s-%d-%s', gmdate('Ymd'), (int) $booking['id'], strtoupper(bin2hex(random_bytes(2))));

        $txOutcome = Database::transaction(static function (PDO $tx) use ($booking, $attempt, $receivedCents, $method, $receiptNumber, $now, $payloadJson): array {
            $staffId = (int) ($booking['staff_id'] ?? 0);
            Database::lockStaffSchedule($tx, $staffId);

            $lockedStmt = $tx->prepare("SELECT * FROM booking_requests WHERE id = ? FOR UPDATE");
            $lockedStmt->execute([(int) $booking['id']]);
            $locked = $lockedStmt->fetch();
            if (!$locked) {
                return ['kind' => 'missing'];
            }

            if ($locked['status'] === 'confirmed' && $locked['payment_status'] === 'paid') {
                return ['kind' => 'already_confirmed', 'booking' => $locked];
            }

            // If reservation expired or was cancelled, verify slot is STILL completely free before confirming!
            if (!empty($locked['start_at']) && !empty($locked['end_at'])) {
                $startUtc = new DateTimeImmutable($locked['start_at'], new DateTimeZone('UTC'));
                $endUtc = new DateTimeImmutable($locked['end_at'], new DateTimeZone('UTC'));
                $overlap = BookingEngine::hasOverlappingAppointment(
                    $tx,
                    $staffId,
                    $startUtc,
                    $endUtc,
                    (int) ($locked['buffer_minutes'] ?? 0),
                    (int) $locked['id']
                );
                if ($overlap) {
                    $tx->prepare("UPDATE payment_attempts SET status = 'requires_review', verified_at = ?, last_reconciled_at = ?, failure_reason = ?, last_verified_payload = ?, updated_at = ? WHERE id = ?")
                        ->execute([$now, $now, 'Late payment received after reservation expired; slot is no longer available.', $payloadJson, $now, (int) $attempt['id']]);
                    $tx->prepare("UPDATE booking_requests SET status = 'requires_resolution', payment_status = 'requires_review', amount_paid_cents = ?, amount_paid = ?, paid_at = ? WHERE id = ?")
                        ->execute([$receivedCents, number_format($receivedCents / 100, 2, '.', ''), $now, (int) $locked['id']]);
                    return ['kind' => 'late_conflict', 'booking' => $locked];
                }
            }

            $tx->prepare("UPDATE payment_attempts SET status = 'paid', verified_at = ?, last_reconciled_at = ?, failure_reason = NULL, last_verified_payload = ?, updated_at = ? WHERE id = ?")
                ->execute([$now, $now, $payloadJson, $now, (int) $attempt['id']]);

            $tx->prepare("
                UPDATE booking_requests
                SET status = 'confirmed',
                    payment_status = 'paid',
                    amount_paid_cents = ?,
                    amount_paid = ?,
                    payment_method = ?,
                    paid_at = ?,
                    receipt_number = ?,
                    reservation_expires_at = NULL
                WHERE id = ?
            ")->execute([
                $receivedCents,
                number_format($receivedCents / 100, 2, '.', ''),
                "PayWise ({$method})",
                $now,
                $receiptNumber,
                (int) $locked['id'],
            ]);

            $freshStmt = $tx->prepare("SELECT * FROM booking_requests WHERE id = ? LIMIT 1");
            $freshStmt->execute([(int) $locked['id']]);
            return ['kind' => 'confirmed', 'booking' => $freshStmt->fetch()];
        });

        if ($txOutcome['kind'] === 'late_conflict') {
            EmailService::alertAdminPaymentIssue(
                $txOutcome['booking'],
                'URGENT: Late Payment Conflict — Refund or Reschedule Required',
                "Verified PayWise payment of TTD " . number_format($receivedCents / 100, 2) . " arrived after reservation expired and the slot was already taken. Zero double-booking occurred; please resolve in Admin -> Payments."
            );
            return [
                'verified' => false,
                'bookingStatus' => 'requires_resolution',
                'paymentStatus' => 'requires_review',
                'latePaymentConflict' => true,
                'reason' => 'Payment arrived after reservation expired and the slot is no longer available.',
            ];
        }

        if ($txOutcome['kind'] === 'confirmed' && !empty($txOutcome['booking'])) {
            $origin = $appOrigin ?: Http::origin();
            EmailService::queueBookingConfirmedNotifications($txOutcome['booking'], (int) $attempt['id'], $origin);
        }

        return ['verified' => true, 'bookingStatus' => 'confirmed', 'paymentStatus' => 'paid'];
    }

    /**
     * Reconcile pending PayWise attempts and expire stale reservations ONLY after checking PayWise first.
     *
     * @param callable(string): array<string, mixed>|null $statusFetcher
     * @return array{checked: int, confirmed: int, expired: int}
     */
    public static function reconcilePendingAndExpired(?callable $statusFetcher = null): array
    {
        $pdo = Database::pdo();
        $now = Database::utcNow();
        $checked = 0;
        $confirmed = 0;
        $expired = 0;

        $pending = $pdo->query("SELECT id FROM payment_attempts WHERE status = 'pending' ORDER BY created_at ASC LIMIT 25")->fetchAll();
        foreach ($pending as $row) {
            $checked++;
            $res = self::verifyAndReconcile((int) $row['id'], 'reconcile', $statusFetcher);
            if (!empty($res['verified'])) {
                $confirmed++;
            }
        }

        $staleStmt = $pdo->prepare("
            SELECT id, staff_id, payment_status
            FROM booking_requests
            WHERE status IN ('awaiting_payment', 'payment_verification_in_progress')
              AND reservation_expires_at IS NOT NULL
              AND reservation_expires_at < ?
            LIMIT 25
        ");
        $staleStmt->execute([$now]);
        $stale = $staleStmt->fetchAll();

        foreach ($stale as $b) {
            $attStmt = $pdo->prepare("SELECT id, status, paywise_payment_id FROM payment_attempts WHERE booking_id = ?");
            $attStmt->execute([(int) $b['id']]);
            $paid = false;
            foreach ($attStmt->fetchAll() as $att) {
                if ($att['status'] === 'paid') {
                    $paid = true;
                    break;
                }
                if ($att['status'] === 'pending' && !empty($att['paywise_payment_id'])) {
                    $res = self::verifyAndReconcile((int) $att['id'], 'reconcile', $statusFetcher);
                    if (!empty($res['verified'])) {
                        $paid = true;
                        $confirmed++;
                        break;
                    }
                }
            }

            if (!$paid) {
                Database::transaction(static function (PDO $tx) use ($b, $now): void {
                    Database::lockStaffSchedule($tx, (int) ($b['staff_id'] ?? 0));
                    $tx->prepare("
                        UPDATE booking_requests
                        SET status = 'expired',
                            payment_status = CASE WHEN payment_status = 'pending' THEN 'expired' ELSE payment_status END
                        WHERE id = ? AND status IN ('awaiting_payment', 'payment_verification_in_progress')
                    ")->execute([(int) $b['id']]);
                    $tx->prepare("UPDATE payment_attempts SET status = 'expired', updated_at = ? WHERE booking_id = ? AND status IN ('not_initiated', 'pending')")
                        ->execute([$now, (int) $b['id']]);
                });
                $expired++;
            }
        }

        return ['checked' => $checked, 'confirmed' => $confirmed, 'expired' => $expired];
    }
}
