<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\BookingEngine;
use Cuteticle\Database;
use Cuteticle\EmailService;
use Cuteticle\Http;
use Cuteticle\PaymentVerification;
use Cuteticle\PayWiseClient;
use Cuteticle\RateLimiter;
use DateTimeImmutable;
use PDO;

final class PaymentRoutes
{
    public static function config(): never
    {
        $settings = Database::pdo()->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];
        $info = PayWiseClient::publicInfo();
        Http::json(array_merge($info, [
            'reservationHoldMinutes' => (int) ($settings['reservation_hold_minutes'] ?? 15),
            'depositRequired' => (bool) ($settings['deposit_required'] ?? false),
            'depositPercentage' => $settings['deposit_percentage'] !== null ? (int) $settings['deposit_percentage'] : null,
            'depositFixedAmount' => $settings['deposit_fixed_amount'] !== null ? (float) $settings['deposit_fixed_amount'] : null,
            'currency' => $settings['default_currency'] ?: 'TTD',
        ]));
    }

    public static function reserve(): never
    {
        RateLimiter::enforce('booking_reserve', 20, 600);
        $pdo = Database::pdo();
        $settings = $pdo->query("SELECT * FROM studio_settings LIMIT 1")->fetch();
        if (!$settings || empty($settings['online_bookings_enabled'])) {
            Http::error('Online bookings are currently paused.', 403);
        }
        if (!PayWiseClient::isConfigured()) {
            Http::error('Online card payments via PayWise are not yet configured. Please contact The Cuteticle Co.', 503);
        }

        $b = Http::jsonBody();
        $serviceId = (int) ($b['serviceId'] ?? 0);
        $date = trim((string) ($b['preferredDate'] ?? ''));
        $startTime = trim((string) ($b['startTime'] ?? ''));
        $firstName = trim((string) ($b['firstName'] ?? ''));
        $lastName = trim((string) ($b['lastName'] ?? ''));
        $email = trim((string) ($b['clientEmail'] ?? ''));
        $phone = trim((string) ($b['clientPhone'] ?? ''));
        $notes = trim((string) ($b['notes'] ?? '')) ?: null;

        if (
            $serviceId <= 0 ||
            !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) ||
            !preg_match('/^\d{2}:\d{2}$/', $startTime) ||
            $firstName === '' ||
            $lastName === '' ||
            !filter_var($email, FILTER_VALIDATE_EMAIL) ||
            strlen($phone) < 7 ||
            ($b['policyAccepted'] ?? false) !== true
        ) {
            Http::error('Please complete all required customer details and accept the booking policy.', 400);
        }

        $sStmt = $pdo->prepare("SELECT * FROM studio_services WHERE id = ? LIMIT 1");
        $sStmt->execute([$serviceId]);
        $service = $sStmt->fetch();
        if (
            !$service ||
            !(int) $service['is_active'] ||
            $service['booking_mode'] !== 'bookable' ||
            $service['pricing_type'] === 'on_request' ||
            (float) $service['price_amount'] <= 0 ||
            (int) $service['duration_minutes'] <= 0
        ) {
            Http::error('This service is not available for online booking.', 400);
        }

        $availAddons = is_string($service['addons']) ? (json_decode($service['addons'], true) ?: []) : [];
        $reqAddonNames = is_array($b['selectedAddonIds'] ?? null) ? $b['selectedAddonIds'] : (is_array($b['selectedAddonNames'] ?? null) ? $b['selectedAddonNames'] : []);
        $selectedAddons = [];
        foreach ($reqAddonNames as $name) {
            foreach ($availAddons as $a) {
                if (($a['name'] ?? '') === $name) {
                    $selectedAddons[] = $a;
                    break;
                }
            }
        }

        $baseCents = (int) round(((float) $service['price_amount']) * 100);
        $addonCents = 0;
        $addonMins = 0;
        foreach ($selectedAddons as $a) {
            $addonCents += (int) round(((float) ($a['priceAmount'] ?? 0)) * 100);
            $addonMins += (int) ($a['durationMinutes'] ?? 0);
        }
        $totalCents = $baseCents + $addonCents;
        $totalDur = (int) $service['duration_minutes'] + $addonMins;

        $requiredCents = $totalCents;
        if (!empty($settings['deposit_required'])) {
            if (!empty($settings['deposit_fixed_amount']) && (float) $settings['deposit_fixed_amount'] > 0) {
                $requiredCents = min($totalCents, (int) round(((float) $settings['deposit_fixed_amount']) * 100));
            } elseif (!empty($settings['deposit_percentage']) && (int) $settings['deposit_percentage'] > 0) {
                $requiredCents = min($totalCents, (int) round(($totalCents * (int) $settings['deposit_percentage']) / 100));
            }
        }

        $holdMinutes = max(5, (int) ($settings['reservation_hold_minutes'] ?? 15));
        $expiresAtMysql = gmdate('Y-m-d H:i:s.000', time() + $holdMinutes * 60);
        $expiresIso = gmdate('Y-m-d\TH:i:s.000\Z', time() + $holdMinutes * 60);
        $staffId = BookingRoutes::defaultStaffId();
        $fullName = trim("{$firstName} {$lastName}");

        $txResult = Database::transaction(static function (PDO $tx) use (
            $staffId, $date, $startTime, $totalDur, $settings, $service, $selectedAddons,
            $totalCents, $requiredCents, $baseCents, $expiresAtMysql, $fullName, $firstName, $lastName, $email, $phone, $notes
        ): array {
            Database::lockStaffSchedule($tx, $staffId);

            $blk = $tx->prepare("SELECT * FROM blocked_times WHERE date = ?");
            $blk->execute([$date]);
            $bks = $tx->prepare("SELECT * FROM booking_requests WHERE preferred_date = ? AND COALESCE(staff_id, 1) = ?");
            $bks->execute([$date, $staffId]);

            $avail = BookingEngine::calculateAvailableSlots($date, $totalDur, $settings, $blk->fetchAll(), $bks->fetchAll());
            $matched = null;
            foreach ($avail['slots'] as $s) {
                if ($s['startTime'] === $startTime) {
                    $matched = $s;
                    break;
                }
            }
            if (!$matched) {
                return ['conflict' => true];
            }

            $clientId = BookingRoutes::upsertClient($tx, $fullName, $email, $phone);
            $ref = BookingEngine::generateBookingReference($date);
            $token = BookingEngine::generateManagementToken();
            $startMysql = (new DateTimeImmutable($matched['startAtIso']))->format('Y-m-d H:i:s.000');
            $endMysql = (new DateTimeImmutable($matched['endAtIso']))->format('Y-m-d H:i:s.000');
            $totalAmt = number_format($totalCents / 100, 2, '.', '');

            $snapshot = [
                'serviceId' => (int) $service['id'],
                'serviceName' => $service['name'],
                'serviceCategory' => $service['category'],
                'basePriceCents' => $baseCents,
                'baseDurationMinutes' => (int) $service['duration_minutes'],
                'addons' => $selectedAddons,
                'totalPriceCents' => $totalCents,
                'requiredAmountCents' => $requiredCents,
                'currency' => 'TTD',
                'capturedAt' => gmdate('c'),
            ];

            $tx->prepare("
                INSERT INTO booking_requests
                  (booking_reference, management_token, client_id, staff_id, client_name, first_name, last_name,
                   client_email, client_phone, service_id, service_category, service_name, selected_addons, service_snapshot,
                   preferred_date, preferred_time_window, start_time, end_time, start_at, end_at, reservation_expires_at,
                   duration_minutes, buffer_minutes, total_price_amount, required_amount_cents, amount_paid_cents, currency,
                   price_label, deposit_required, deposit_amount, policy_accepted, policy_accepted_at, payment_status,
                   amount_paid, notes, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'TTD', ?, ?, ?, 1, ?, 'not_initiated', 0.00, ?, 'awaiting_payment')
            ")->execute([
                $ref, $token, $clientId, $staffId, $fullName, $firstName, $lastName,
                $email, $phone, (int) $service['id'], $service['category'], $service['name'],
                json_encode($selectedAddons), json_encode($snapshot),
                $date, BookingEngine::formatTimeLabel($matched['startTime']), $matched['startTime'], $matched['endTime'],
                $startMysql, $endMysql, $expiresAtMysql,
                $totalDur, (int) ($settings['buffer_minutes'] ?? 15), $totalAmt, $requiredCents,
                "TTD {$totalAmt}", !empty($settings['deposit_required']) ? 1 : 0,
                !empty($settings['deposit_required']) ? number_format($requiredCents / 100, 2, '.', '') : null,
                Database::utcNow(), $notes,
            ]);

            $bookingId = (int) $tx->lastInsertId();
            return ['bookingId' => $bookingId, 'bookingRef' => $ref, 'token' => $token];
        });

        if (!empty($txResult['conflict'])) {
            Http::error('That appointment time was just reserved by another guest. Please select another available slot.', 409);
        }

        $origin = Http::origin();
        $txRef = $txResult['bookingRef'] . '-' . strtoupper(bin2hex(random_bytes(3)));
        $pwRes = PayWiseClient::createPaymentRequest([
            'merchantTransactionRef' => $txRef,
            'amountCents' => $requiredCents,
            'description' => ($settings['studio_name'] ?: 'The Cuteticle Co.') . ": {$service['name']} ({$date})",
            'payerFirstName' => $firstName,
            'payerLastName' => $lastName,
            'payerEmail' => $email,
            'payerMobile' => $phone,
            'successUrl' => "{$origin}/book/payment-result?token=" . rawurlencode($txResult['token']) . '&outcome=return',
            'errorUrl' => "{$origin}/book/payment-result?token=" . rawurlencode($txResult['token']) . '&outcome=error',
            'notifyUrl' => "{$origin}/api/payments/paywise/notify",
            'callbackUrl' => "{$origin}/api/payments/paywise/callback",
        ]);

        if (empty($pwRes['ok'])) {
            $pdo->prepare("UPDATE booking_requests SET status = 'cancelled', payment_status = 'failed' WHERE id = ?")
                ->execute([$txResult['bookingId']]);
            Http::error($pwRes['error'] ?? 'Could not initiate PayWise checkout.', 502);
        }

        $pdo->prepare("
            INSERT INTO payment_attempts
              (booking_id, provider, merchant_transaction_ref, paywise_payment_id, checkout_url, amount_cents, currency, payment_channel, payment_method, status, expires_at)
            VALUES (?, 'paywise', ?, ?, ?, ?, 'TTD', 'payment_link', 'card', 'pending', ?)
        ")->execute([$txResult['bookingId'], $txRef, $pwRes['paywisePaymentId'], $pwRes['checkoutUrl'], $requiredCents, $expiresAtMysql]);

        $pdo->prepare("UPDATE booking_requests SET payment_status = 'pending' WHERE id = ?")
            ->execute([$txResult['bookingId']]);

        Http::json([
            'bookingId' => $txResult['bookingId'],
            'bookingReference' => $txResult['bookingRef'],
            'managementToken' => $txResult['token'],
            'status' => 'awaiting_payment',
            'paymentStatus' => 'pending',
            'reservationExpiresAt' => $expiresIso,
            'requiredAmountCents' => $requiredCents,
            'totalPriceCents' => $totalCents,
            'currency' => 'TTD',
            'checkoutUrl' => $pwRes['checkoutUrl'],
            'merchantTransactionRef' => $txRef,
        ], 201);
    }

    public static function status(string $token): never
    {
        $pdo = Database::pdo();
        $stmt = $pdo->prepare("SELECT * FROM booking_requests WHERE management_token = ? LIMIT 1");
        $stmt->execute([$token]);
        $booking = $stmt->fetch();
        if (!$booking) {
            Http::error('Appointment not found.', 404);
        }

        $attStmt = $pdo->prepare("SELECT * FROM payment_attempts WHERE booking_id = ? ORDER BY created_at DESC LIMIT 1");
        $attStmt->execute([(int) $booking['id']]);
        $latest = $attStmt->fetch();

        if ($latest && $latest['status'] === 'pending' && !empty($latest['paywise_payment_id']) && PayWiseClient::isConfigured()) {
            PaymentVerification::verifyAndReconcile((int) $latest['id'], 'status_poll', null, Http::origin());
            $stmt->execute([$token]);
            $booking = $stmt->fetch();
            $attStmt->execute([(int) $booking['id']]);
            $latest = $attStmt->fetch();
        }

        $totalCents = $booking['total_price_amount'] ? (int) round(((float) $booking['total_price_amount']) * 100) : (int) $booking['required_amount_cents'];
        $formatted = BookingRoutes::formatBooking($booking);
        $formatted['totalPriceCents'] = $totalCents;
        $formatted['remainingBalanceCents'] = max(0, $totalCents - (int) $booking['amount_paid_cents']);
        $formatted['reservationExpiresAt'] = Database::toIsoUtc($booking['reservation_expires_at']);

        Http::json([
            'booking' => $formatted,
            'latestAttempt' => $latest ? self::formatAttempt($latest) : null,
        ]);
    }

    public static function retry(string $token): never
    {
        $pdo = Database::pdo();
        $stmt = $pdo->prepare("SELECT * FROM booking_requests WHERE management_token = ? LIMIT 1");
        $stmt->execute([$token]);
        $booking = $stmt->fetch();
        if (!$booking) {
            Http::error('Reservation not found.', 404);
        }
        if ($booking['status'] === 'confirmed' && $booking['payment_status'] === 'paid') {
            Http::error('This appointment is already paid and confirmed.', 409);
        }
        if ($booking['status'] === 'expired' || (!empty($booking['reservation_expires_at']) && $booking['reservation_expires_at'] < Database::utcNow())) {
            Http::error('Your appointment reservation has expired. Please select another available time.', 410);
        }

        $attStmt = $pdo->prepare("SELECT * FROM payment_attempts WHERE booking_id = ? ORDER BY created_at DESC LIMIT 1");
        $attStmt->execute([(int) $booking['id']]);
        $latest = $attStmt->fetch();
        if ($latest && $latest['status'] === 'pending' && !empty($latest['paywise_payment_id'])) {
            $rec = PaymentVerification::verifyAndReconcile((int) $latest['id'], 'reconcile', null, Http::origin());
            if (!empty($rec['verified'])) {
                Http::error('Your previous payment was verified! Appointment is confirmed.', 409);
            }
            if (($rec['paymentStatus'] ?? '') === 'pending' && !empty($latest['checkout_url'])) {
                Http::json([
                    'checkoutUrl' => $latest['checkout_url'],
                    'merchantTransactionRef' => $latest['merchant_transaction_ref'],
                    'reservationExpiresAt' => Database::toIsoUtc($booking['reservation_expires_at']),
                ]);
            }
        }

        $origin = Http::origin();
        $txRef = ($booking['booking_reference'] ?: 'TCC-' . $booking['id']) . '-' . strtoupper(bin2hex(random_bytes(3)));
        $pwRes = PayWiseClient::createPaymentRequest([
            'merchantTransactionRef' => $txRef,
            'amountCents' => (int) $booking['required_amount_cents'],
            'description' => "The Cuteticle Co.: {$booking['service_name']} ({$booking['preferred_date']})",
            'payerFirstName' => $booking['first_name'] ?: explode(' ', (string) $booking['client_name'])[0],
            'payerLastName' => $booking['last_name'] ?: 'Client',
            'payerEmail' => $booking['client_email'],
            'payerMobile' => (string) ($booking['client_phone'] ?? ''),
            'successUrl' => "{$origin}/book/payment-result?token=" . rawurlencode($token) . '&outcome=return',
            'errorUrl' => "{$origin}/book/payment-result?token=" . rawurlencode($token) . '&outcome=error',
            'notifyUrl' => "{$origin}/api/payments/paywise/notify",
            'callbackUrl' => "{$origin}/api/payments/paywise/callback",
        ]);
        if (empty($pwRes['ok'])) {
            Http::error($pwRes['error'] ?? 'Could not create new payment attempt.', 502);
        }

        $pdo->prepare("
            INSERT INTO payment_attempts
              (booking_id, provider, merchant_transaction_ref, paywise_payment_id, checkout_url, amount_cents, currency, payment_channel, payment_method, status, expires_at)
            VALUES (?, 'paywise', ?, ?, ?, ?, 'TTD', 'payment_link', 'card', 'pending', ?)
        ")->execute([(int) $booking['id'], $txRef, $pwRes['paywisePaymentId'], $pwRes['checkoutUrl'], (int) $booking['required_amount_cents'], $booking['reservation_expires_at']]);

        $pdo->prepare("UPDATE booking_requests SET payment_status = 'pending' WHERE id = ?")->execute([(int) $booking['id']]);

        Http::json([
            'checkoutUrl' => $pwRes['checkoutUrl'],
            'merchantTransactionRef' => $txRef,
            'reservationExpiresAt' => Database::toIsoUtc($booking['reservation_expires_at']),
        ]);
    }

    public static function receipt(string $token): never
    {
        $stmt = Database::pdo()->prepare("SELECT * FROM booking_requests WHERE management_token = ? LIMIT 1");
        $stmt->execute([$token]);
        $b = $stmt->fetch();
        if (!$b || $b['payment_status'] !== 'paid' || (int) $b['amount_paid_cents'] <= 0) {
            Http::error('Verified payment receipt not available.', 404);
        }
        $esc = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
        $paid = number_format(((int) $b['amount_paid_cents']) / 100, 2);
        $html = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>Receipt {$esc((string) $b['receipt_number'])}</title></head>"
            . "<body style=\"font-family:sans-serif;background:#FAF7F2;color:#342B29;padding:32px;\">"
            . "<div style=\"max-width:580px;margin:0 auto;background:#fff;border:1px solid #EAD4D5;border-radius:18px;padding:32px;\">"
            . "<p style=\"color:#C5A059;letter-spacing:2px;font-size:11px;text-transform:uppercase;\">The Cuteticle Co. &middot; Verified Receipt</p>"
            . "<h1 style=\"font-family:Georgia,serif;font-weight:normal;\">Payment Receipt</h1>"
            . "<p>Receipt #{$esc((string) $b['receipt_number'])} &middot; Booking {$esc((string) $b['booking_reference'])}</p>"
            . "<p><strong>Client:</strong> {$esc((string) $b['client_name'])}</p>"
            . "<p><strong>Service:</strong> {$esc((string) $b['service_name'])} ({$esc((string) $b['preferred_date'])} · {$esc((string) $b['preferred_time_window'])})</p>"
            . "<p><strong>Amount Paid:</strong> {$esc((string) $b['currency'])} {$paid} ({$esc((string) $b['payment_method'])})</p>"
            . "</div></body></html>";

        header('Content-Type: text/html; charset=utf-8');
        header('Content-Disposition: attachment; filename="receipt-' . ($b['booking_reference'] ?: $b['id']) . '.html"');
        echo $html;
        exit;
    }

    public static function inbound(string $source): never
    {
        $raw = Http::jsonBody();
        $sanitized = PayWiseClient::sanitizePayload($raw);
        $pwId = is_string($raw['id'] ?? null) ? $raw['id'] : (is_string($raw['payment_details']['id'] ?? null) ? $raw['payment_details']['id'] : null);
        $txRef = is_string($raw['transaction_id'] ?? null) ? $raw['transaction_id'] : (is_string($raw['transaction_request']['id'] ?? null) ? $raw['transaction_request']['id'] : null);

        $pdo = Database::pdo();
        $attempt = null;
        if ($pwId) {
            $s = $pdo->prepare("SELECT * FROM payment_attempts WHERE paywise_payment_id = ? LIMIT 1");
            $s->execute([$pwId]);
            $attempt = $s->fetch() ?: null;
        }
        if (!$attempt && $txRef) {
            $s = $pdo->prepare("SELECT * FROM payment_attempts WHERE merchant_transaction_ref = ? LIMIT 1");
            $s->execute([$txRef]);
            $attempt = $s->fetch() ?: null;
        }

        $pdo->prepare("
            INSERT INTO payment_events (payment_attempt_id, booking_id, source, event_type, external_status, sanitized_payload)
            VALUES (?, ?, ?, ?, ?, ?)
        ")->execute([
            $attempt ? (int) $attempt['id'] : null,
            $attempt ? (int) $attempt['booking_id'] : null,
            $source,
            (string) ($raw['event_type'] ?? "paywise_{$source}"),
            is_string($raw['status'] ?? null) ? $raw['status'] : null,
            json_encode($sanitized),
        ]);

        if (!$attempt) {
            Http::json(['received' => true, 'matched' => false], 202);
        }

        // Never confirm directly from webhook payload — perform authoritative server-to-server verification!
        $outcome = PaymentVerification::verifyAndReconcile((int) $attempt['id'], $source, null, Http::origin());
        Http::json([
            'received' => true,
            'matched' => true,
            'verified' => (bool) ($outcome['verified'] ?? false),
            'bookingStatus' => $outcome['bookingStatus'] ?? 'unknown',
        ]);
    }

    public static function adminList(): never
    {
        Auth::requireAdmin();
        $pdo = Database::pdo();
        $attempts = $pdo->query("
            SELECT pa.*, br.booking_reference, br.management_token, br.client_name, br.client_email,
                   br.service_name, br.preferred_date, br.status AS booking_status, br.receipt_number
            FROM payment_attempts pa
            JOIN booking_requests br ON br.id = pa.booking_id
            ORDER BY pa.created_at DESC
            LIMIT 200
        ")->fetchAll();

        $out = [];
        foreach ($attempts as $a) {
            $evStmt = $pdo->prepare("SELECT id, source, event_type, external_status, received_at FROM payment_events WHERE payment_attempt_id = ? ORDER BY received_at DESC LIMIT 10");
            $evStmt->execute([(int) $a['id']]);
            $rfStmt = $pdo->prepare("SELECT * FROM refund_records WHERE payment_attempt_id = ? ORDER BY created_at DESC");
            $rfStmt->execute([(int) $a['id']]);

            $item = self::formatAttempt($a);
            $item['bookingReference'] = $a['booking_reference'] ?: "#{$a['booking_id']}";
            $item['managementToken'] = $a['management_token'];
            $item['clientName'] = $a['client_name'];
            $item['clientEmail'] = $a['client_email'];
            $item['serviceName'] = $a['service_name'];
            $item['appointmentDate'] = $a['preferred_date'];
            $item['bookingStatus'] = $a['booking_status'];
            $item['receiptNumber'] = $a['receipt_number'];
            $item['events'] = array_map(static fn(array $e): array => [
                'id' => (int) $e['id'],
                'source' => $e['source'],
                'eventType' => $e['event_type'],
                'externalStatus' => $e['external_status'],
                'receivedAt' => Database::toIsoUtc($e['received_at']),
            ], $evStmt->fetchAll());
            $item['refunds'] = array_map(static fn(array $r): array => [
                'id' => (int) $r['id'],
                'amountCents' => (int) $r['amount_cents'],
                'currency' => $r['currency'],
                'status' => $r['status'],
                'reason' => $r['reason'],
                'externalRefundRef' => $r['external_refund_ref'],
                'createdAt' => Database::toIsoUtc($r['created_at']),
            ], $rfStmt->fetchAll());
            $out[] = $item;
        }
        Http::json($out);
    }

    public static function adminReconcile(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        $outcome = PaymentVerification::verifyAndReconcile($id, 'reconcile', null, Http::origin());
        AuditLog::record($admin, 'payment.reconcile', 'payment_attempt', $id, "Reconciled payment #{$id}: " . ($outcome['paymentStatus'] ?? 'unknown'));
        Http::json($outcome);
    }

    public static function adminReconcileAll(): never
    {
        $admin = Auth::requireAdmin(true);
        $res = PaymentVerification::reconcilePendingAndExpired();
        AuditLog::record($admin, 'payment.reconcile_all', 'payment_attempt', null, 'Ran batch payment reconciliation');
        Http::json($res);
    }

    public static function adminRefund(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $amountCents = (int) ($b['amountCents'] ?? 0);
        $status = (string) ($b['status'] ?? '');
        $reason = trim((string) ($b['reason'] ?? ''));

        if ($amountCents <= 0 || !in_array($status, ['refund_pending', 'refunded', 'partially_refunded'], true) || strlen($reason) < 2) {
            Http::error('Valid refund amount, status, and reason are required.', 400);
        }

        $pdo = Database::pdo();
        $attStmt = $pdo->prepare("SELECT * FROM payment_attempts WHERE id = ? LIMIT 1");
        $attStmt->execute([$id]);
        $att = $attStmt->fetch();
        if (!$att) {
            Http::error('Payment attempt not found.', 404);
        }

        $now = Database::utcNow();
        $resolved = in_array($status, ['refunded', 'partially_refunded'], true) ? $now : null;
        $extRef = trim((string) ($b['externalRefundRef'] ?? '')) ?: null;
        $notes = trim((string) ($b['notes'] ?? '')) ?: null;

        $pdo->prepare("
            INSERT INTO refund_records (booking_id, payment_attempt_id, amount_cents, currency, status, reason, external_refund_ref, notes, resolved_by, resolved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ")->execute([(int) $att['booking_id'], $id, $amountCents, $att['currency'], $status, $reason, $extRef, $notes, $admin['email'], $resolved]);
        $refundId = (int) $pdo->lastInsertId();

        $pdo->prepare("UPDATE payment_attempts SET status = ?, updated_at = ? WHERE id = ?")->execute([$status, $now, $id]);
        $pdo->prepare("UPDATE booking_requests SET payment_status = ? WHERE id = ?")->execute([$status, (int) $att['booking_id']]);

        AuditLog::record($admin, 'payment.refund_update', 'refund', $refundId, "Recorded {$status} for payment #{$id}");
        Http::json(['id' => $refundId, 'status' => $status, 'amountCents' => $amountCents], 201);
    }

    public static function adminExportCsv(): never
    {
        Auth::requireAdmin();
        $rows = Database::pdo()->query("
            SELECT br.booking_reference, br.client_name, br.client_email, br.service_name, br.preferred_date,
                   pa.paywise_payment_id, pa.merchant_transaction_ref, pa.amount_cents, pa.currency,
                   pa.payment_method, pa.status, pa.verified_at, pa.created_at
            FROM payment_attempts pa
            JOIN booking_requests br ON br.id = pa.booking_id
            ORDER BY pa.created_at DESC
        ")->fetchAll();

        $lines = ['Booking Reference,Customer Name,Customer Email,Service,Appointment Date,PayWise Payment ID,Merchant Transaction Ref,Amount,Currency,Method,Payment Status,Verified At,Created At'];
        foreach ($rows as $r) {
            $lines[] = implode(',', array_map([Http::class, 'csvCell'], [
                $r['booking_reference'], $r['client_name'], $r['client_email'], $r['service_name'], $r['preferred_date'],
                $r['paywise_payment_id'], $r['merchant_transaction_ref'], number_format(((int) $r['amount_cents']) / 100, 2, '.', ''),
                $r['currency'], $r['payment_method'], $r['status'], $r['verified_at'], $r['created_at'],
            ]));
        }

        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="cuteticle-payments.csv"');
        echo implode("\n", $lines);
        exit;
    }

    /** @param array<string, mixed> $r */
    public static function formatAttempt(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'bookingId' => (int) $r['booking_id'],
            'provider' => $r['provider'],
            'merchantTransactionRef' => $r['merchant_transaction_ref'],
            'paywisePaymentId' => $r['paywise_payment_id'],
            'checkoutUrl' => $r['checkout_url'],
            'amountCents' => (int) $r['amount_cents'],
            'amount' => round(((int) $r['amount_cents']) / 100, 2),
            'currency' => $r['currency'],
            'paymentChannel' => $r['payment_channel'],
            'paymentMethod' => $r['payment_method'],
            'status' => $r['status'],
            'expiresAt' => Database::toIsoUtc($r['expires_at']),
            'verifiedAt' => Database::toIsoUtc($r['verified_at']),
            'lastReconciledAt' => Database::toIsoUtc($r['last_reconciled_at']),
            'failureReason' => $r['failure_reason'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ];
    }
}
