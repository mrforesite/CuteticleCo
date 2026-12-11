<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\BookingEngine;
use Cuteticle\Database;
use Cuteticle\EmailService;
use Cuteticle\Http;
use DateTimeImmutable;
use DateTimeZone;
use PDO;

final class BookingRoutes
{
    /** @param array<string, mixed> $r */
    public static function formatBooking(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'bookingReference' => $r['booking_reference'],
            'managementToken' => $r['management_token'],
            'clientId' => $r['client_id'] !== null ? (int) $r['client_id'] : null,
            'staffId' => $r['staff_id'] !== null ? (int) $r['staff_id'] : null,
            'clientName' => $r['client_name'],
            'firstName' => $r['first_name'],
            'lastName' => $r['last_name'],
            'clientEmail' => $r['client_email'],
            'clientPhone' => $r['client_phone'],
            'serviceId' => $r['service_id'] !== null ? (int) $r['service_id'] : null,
            'serviceCategory' => $r['service_category'],
            'serviceName' => $r['service_name'],
            'selectedAddons' => is_string($r['selected_addons']) ? (json_decode($r['selected_addons'], true) ?: []) : [],
            'preferredDate' => $r['preferred_date'],
            'preferredTimeWindow' => $r['preferred_time_window'],
            'startTime' => $r['start_time'],
            'endTime' => $r['end_time'],
            'startAt' => Database::toIsoUtc($r['start_at']),
            'endAt' => Database::toIsoUtc($r['end_at']),
            'durationMinutes' => $r['duration_minutes'] !== null ? (int) $r['duration_minutes'] : null,
            'bufferMinutes' => (int) $r['buffer_minutes'],
            'totalPriceAmount' => $r['total_price_amount'] !== null ? (float) $r['total_price_amount'] : null,
            'requiredAmountCents' => (int) $r['required_amount_cents'],
            'amountPaidCents' => (int) $r['amount_paid_cents'],
            'currency' => $r['currency'] ?: 'TTD',
            'priceLabel' => $r['price_label'],
            'depositRequired' => (bool) $r['deposit_required'],
            'depositAmount' => $r['deposit_amount'] !== null ? (float) $r['deposit_amount'] : null,
            'policyAccepted' => (bool) $r['policy_accepted'],
            'paymentStatus' => $r['payment_status'],
            'amountPaid' => (float) $r['amount_paid'],
            'paymentMethod' => $r['payment_method'],
            'receiptNumber' => $r['receipt_number'],
            'paidAt' => Database::toIsoUtc($r['paid_at']),
            'rescheduleRequestedDate' => $r['reschedule_requested_date'],
            'rescheduleRequestedTime' => $r['reschedule_requested_time'],
            'rescheduleReason' => $r['reschedule_reason'],
            'cancellationReason' => $r['cancellation_reason'],
            'notes' => $r['notes'],
            'status' => $r['status'],
            'adminNotes' => $r['admin_notes'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ];
    }

    public static function defaultStaffId(): int
    {
        $id = Database::pdo()->query("SELECT id FROM staff_members WHERE is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1")->fetchColumn();
        return $id ? (int) $id : 1;
    }

    public static function upsertClient(PDO $pdo, string $name, string $email, ?string $phone): int
    {
        $cleanEmail = strtolower(trim($email));
        $stmt = $pdo->prepare("SELECT id FROM clients WHERE LOWER(email) = ? LIMIT 1");
        $stmt->execute([$cleanEmail]);
        $existing = $stmt->fetchColumn();
        if ($existing) {
            $pdo->prepare("UPDATE clients SET name = ?, phone = COALESCE(?, phone), updated_at = ? WHERE id = ?")
                ->execute([$name, $phone, Database::utcNow(), (int) $existing]);
            return (int) $existing;
        }
        $pdo->prepare("INSERT INTO clients (name, email, phone) VALUES (?, ?, ?)")
            ->execute([$name, $cleanEmail, $phone]);
        return (int) $pdo->lastInsertId();
    }

    public static function listStaff(): never
    {
        $rows = Database::pdo()->query("SELECT * FROM staff_members WHERE is_active = 1 ORDER BY is_default DESC, id ASC")->fetchAll();
        Http::json(array_map(static fn(array $s): array => [
            'id' => (int) $s['id'],
            'name' => $s['name'],
            'title' => $s['title'],
            'isDefault' => (bool) $s['is_default'],
            'isActive' => (bool) $s['is_active'],
        ], $rows));
    }

    public static function listBlocked(): never
    {
        $rows = Database::pdo()->query("SELECT * FROM blocked_times ORDER BY date ASC, start_time ASC")->fetchAll();
        Http::json(array_map(static fn(array $b): array => [
            'id' => (int) $b['id'],
            'staffId' => $b['staff_id'] !== null ? (int) $b['staff_id'] : null,
            'date' => $b['date'],
            'startTime' => $b['start_time'],
            'endTime' => $b['end_time'],
            'reason' => $b['reason'],
            'createdAt' => Database::toIsoUtc($b['created_at']),
        ], $rows));
    }

    public static function createBlocked(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $date = trim((string) ($b['date'] ?? ''));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            Http::error('Valid date (YYYY-MM-DD) is required.', 400);
        }
        $staffId = isset($b['staffId']) ? (int) $b['staffId'] : self::defaultStaffId();
        Database::pdo()->prepare("INSERT INTO blocked_times (staff_id, date, start_time, end_time, reason) VALUES (?, ?, ?, ?, ?)")
            ->execute([$staffId, $date, $b['startTime'] ?: null, $b['endTime'] ?: null, $b['reason'] ?: null]);
        $id = (int) Database::pdo()->lastInsertId();
        AuditLog::record($admin, 'blocked_time.create', 'blocked_time', $id, "Blocked {$date}");
        $row = Database::pdo()->query("SELECT * FROM blocked_times WHERE id = {$id}")->fetch();
        Http::json([
            'id' => (int) $row['id'],
            'staffId' => (int) $row['staff_id'],
            'date' => $row['date'],
            'startTime' => $row['start_time'],
            'endTime' => $row['end_time'],
            'reason' => $row['reason'],
            'createdAt' => Database::toIsoUtc($row['created_at']),
        ], 201);
    }

    public static function deleteBlocked(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM blocked_times WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'blocked_time.delete', 'blocked_time', $id, "Removed blocked time #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    public static function availability(): never
    {
        $date = trim((string) ($_GET['date'] ?? ''));
        $serviceId = isset($_GET['serviceId']) ? (int) $_GET['serviceId'] : 0;
        $duration = isset($_GET['durationMinutes']) ? (int) $_GET['durationMinutes'] : 0;
        $staffId = isset($_GET['staffId']) ? (int) $_GET['staffId'] : self::defaultStaffId();

        $pdo = Database::pdo();
        if ($duration <= 0 && $serviceId > 0) {
            $sStmt = $pdo->prepare("SELECT duration_minutes FROM studio_services WHERE id = ? LIMIT 1");
            $sStmt->execute([$serviceId]);
            $duration = (int) ($sStmt->fetchColumn() ?: 60);
        }
        if ($duration <= 0) {
            $duration = 60;
        }

        $settings = $pdo->query("SELECT * FROM studio_settings LIMIT 1")->fetch();
        $blkStmt = $pdo->prepare("SELECT * FROM blocked_times WHERE date = ?");
        $blkStmt->execute([$date]);
        $bkStmt = $pdo->prepare("SELECT * FROM booking_requests WHERE preferred_date = ? AND COALESCE(staff_id, 1) = ?");
        $bkStmt->execute([$date, $staffId]);

        Http::json(BookingEngine::calculateAvailableSlots(
            $date,
            $duration,
            $settings ?: [],
            $blkStmt->fetchAll(),
            $bkStmt->fetchAll()
        ));
    }

    public static function getManaged(string $token): never
    {
        $pdo = Database::pdo();
        $stmt = $pdo->prepare("SELECT * FROM booking_requests WHERE management_token = ? LIMIT 1");
        $stmt->execute([$token]);
        $booking = $stmt->fetch();
        if (!$booking) {
            Http::error('Appointment not found.', 404);
        }
        $settings = $pdo->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];
        Http::json(self::buildManagedPayload($booking, $settings));
    }

    public static function calendarIcs(string $token): never
    {
        $stmt = Database::pdo()->prepare("SELECT * FROM booking_requests WHERE management_token = ? LIMIT 1");
        $stmt->execute([$token]);
        $booking = $stmt->fetch();
        if (!$booking) {
            Http::error('Appointment not found.', 404);
        }
        $settings = Database::pdo()->query("SELECT studio_name, address FROM studio_settings LIMIT 1")->fetch() ?: [];
        $ics = BookingEngine::buildCalendarIcs($booking, (string) ($settings['studio_name'] ?? 'The Cuteticle Co.'), $settings['address'] ?? null);
        $ref = $booking['booking_reference'] ?: 'appointment';
        header('Content-Type: text/calendar; charset=utf-8');
        header("Content-Disposition: attachment; filename=\"{$ref}.ics\"");
        echo $ics;
        exit;
    }

    public static function cancelManaged(string $token): never
    {
        $body = Http::jsonBody();
        $reason = trim((string) ($body['reason'] ?? '')) ?: null;
        $settings = Database::pdo()->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];

        $res = Database::transaction(static function (PDO $tx) use ($token, $reason, $settings): array {
            $stmt = $tx->prepare("SELECT * FROM booking_requests WHERE management_token = ? LIMIT 1");
            $stmt->execute([$token]);
            $booking = $stmt->fetch();
            if (!$booking) {
                return ['error' => 'Appointment not found.', 'status' => 404];
            }
            Database::lockStaffSchedule($tx, (int) ($booking['staff_id'] ?? 1));
            $managed = self::buildManagedPayload($booking, $settings);
            if (!$managed['canCancel']) {
                return ['error' => $managed['cancelBlockedReason'] ?: 'Cancellation not permitted.', 'status' => 400];
            }
            $tx->prepare("UPDATE booking_requests SET status = 'cancelled', cancellation_reason = ? WHERE id = ?")
                ->execute([$reason, (int) $booking['id']]);
            $tx->prepare("UPDATE notification_jobs SET status = 'cancelled' WHERE booking_id = ? AND status = 'scheduled'")
                ->execute([(int) $booking['id']]);

            $fresh = $tx->prepare("SELECT * FROM booking_requests WHERE id = ? LIMIT 1");
            $fresh->execute([(int) $booking['id']]);
            return ['booking' => $fresh->fetch()];
        });

        if (!empty($res['error'])) {
            Http::error($res['error'], $res['status']);
        }
        Http::json(self::buildManagedPayload($res['booking'], $settings));
    }

    public static function rescheduleManaged(string $token): never
    {
        $body = Http::jsonBody();
        $newDate = trim((string) ($body['preferredDate'] ?? ''));
        $newTime = trim((string) ($body['startTime'] ?? ''));
        $reason = trim((string) ($body['reason'] ?? '')) ?: null;
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $newDate) || !preg_match('/^\d{2}:\d{2}$/', $newTime)) {
            Http::error('Please select a valid new date and time.', 400);
        }

        $settings = Database::pdo()->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];

        $res = Database::transaction(static function (PDO $tx) use ($token, $newDate, $newTime, $reason, $settings): array {
            $stmt = $tx->prepare("SELECT * FROM booking_requests WHERE management_token = ? LIMIT 1");
            $stmt->execute([$token]);
            $booking = $stmt->fetch();
            if (!$booking) {
                return ['error' => 'Appointment not found.', 'status' => 404];
            }
            $staffId = (int) ($booking['staff_id'] ?: self::defaultStaffId());
            Database::lockStaffSchedule($tx, $staffId);

            $managed = self::buildManagedPayload($booking, $settings);
            if (!$managed['canReschedule']) {
                return ['error' => $managed['rescheduleBlockedReason'] ?: 'Rescheduling not permitted.', 'status' => 400];
            }

            $dur = (int) ($booking['duration_minutes'] ?: 60);
            $blk = $tx->prepare("SELECT * FROM blocked_times WHERE date = ?");
            $blk->execute([$newDate]);
            $bks = $tx->prepare("SELECT * FROM booking_requests WHERE preferred_date = ? AND COALESCE(staff_id, 1) = ?");
            $bks->execute([$newDate, $staffId]);

            $avail = BookingEngine::calculateAvailableSlots($newDate, $dur, $settings, $blk->fetchAll(), $bks->fetchAll(), (int) $booking['id']);
            $matched = null;
            foreach ($avail['slots'] as $s) {
                if ($s['startTime'] === $newTime) {
                    $matched = $s;
                    break;
                }
            }
            if (!$matched) {
                return ['error' => 'That time slot is no longer available.', 'status' => 409];
            }

            // Preserve verified paid status!
            $nextStatus = ($booking['payment_status'] === 'paid') ? 'confirmed' : $booking['status'];
            $startMysql = (new DateTimeImmutable($matched['startAtIso']))->format('Y-m-d H:i:s.000');
            $endMysql = (new DateTimeImmutable($matched['endAtIso']))->format('Y-m-d H:i:s.000');

            $tx->prepare("
                UPDATE booking_requests
                SET preferred_date = ?, preferred_time_window = ?, start_time = ?, end_time = ?,
                    start_at = ?, end_at = ?, status = ?, reschedule_requested_date = ?,
                    reschedule_requested_time = ?, reschedule_reason = ?
                WHERE id = ?
            ")->execute([
                $newDate,
                BookingEngine::formatTimeLabel($matched['startTime']),
                $matched['startTime'],
                $matched['endTime'],
                $startMysql,
                $endMysql,
                $nextStatus,
                $newDate,
                $matched['startTime'],
                $reason,
                (int) $booking['id'],
            ]);

            $fresh = $tx->prepare("SELECT * FROM booking_requests WHERE id = ? LIMIT 1");
            $fresh->execute([(int) $booking['id']]);
            return ['booking' => $fresh->fetch()];
        });

        if (!empty($res['error'])) {
            Http::error($res['error'], $res['status']);
        }
        Http::json(self::buildManagedPayload($res['booking'], $settings));
    }

    public static function adminCreate(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();

        $clientName = trim((string) ($b['clientName'] ?? ''));
        $clientEmail = strtolower(trim((string) ($b['clientEmail'] ?? '')));
        $clientPhone = trim((string) ($b['clientPhone'] ?? '')) ?: null;
        $preferredDate = trim((string) ($b['preferredDate'] ?? ''));
        $serviceId = isset($b['serviceId']) ? (int) $b['serviceId'] : null;

        if ($clientName === '' || !filter_var($clientEmail, FILTER_VALIDATE_EMAIL) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $preferredDate)) {
            Http::error('Please fill in all required appointment details.', 400);
        }

        // Core rule: NO VERIFIED PAYMENT = NO CONFIRMED APPOINTMENT.
        $requestedStatus = isset($b['status']) ? trim((string) $b['status']) : '';
        if ($requestedStatus === 'confirmed') {
            Http::error(
                'Manual admin appointments cannot be created as confirmed without a verified PayWise payment. Create as awaiting_payment and send a payment link.',
                403
            );
        }

        $allowedNonConfirmed = ['awaiting_payment', 'pending', 'cancelled', 'completed', 'no_show', 'reschedule_requested'];
        $status = in_array($requestedStatus, $allowedNonConfirmed, true) ? $requestedStatus : 'awaiting_payment';

        $settings = Database::pdo()->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];
        $tz = (string) ($settings['timezone'] ?? 'America/Port_of_Spain');
        $currency = (string) ($settings['default_currency'] ?? 'TTD');
        $staffId = isset($b['staffId']) ? (int) $b['staffId'] : self::defaultStaffId();

        $created = Database::transaction(static function (PDO $tx) use (
            $b, $clientName, $clientEmail, $clientPhone, $preferredDate, $serviceId, $status, $tz, $currency, $staffId
        ): array {
            Database::lockStaffSchedule($tx, $staffId);

            $serviceRow = null;
            if ($serviceId) {
                $sStmt = $tx->prepare("SELECT * FROM studio_services WHERE id = ? LIMIT 1");
                $sStmt->execute([$serviceId]);
                $serviceRow = $sStmt->fetch() ?: null;
            }

            $duration = isset($b['durationMinutes']) && (int) $b['durationMinutes'] > 0
                ? (int) $b['durationMinutes']
                : (int) ($serviceRow['duration_minutes'] ?? 60);
            $buffer = (int) ($serviceRow['buffer_minutes'] ?? 0);

            $totalPrice = isset($b['totalPriceAmount']) && is_numeric($b['totalPriceAmount']) && (float) $b['totalPriceAmount'] > 0
                ? (float) $b['totalPriceAmount']
                : ($serviceRow && is_numeric($serviceRow['price_amount']) && (float) $serviceRow['price_amount'] > 0 ? (float) $serviceRow['price_amount'] : null);
            $requiredCents = $totalPrice !== null ? (int) round($totalPrice * 100) : 0;
            $priceLabel = $totalPrice !== null ? sprintf('%s %.2f', $currency, $totalPrice) : 'Price on request';

            $startTime = isset($b['startTime']) && preg_match('/^\d{2}:\d{2}$/', (string) $b['startTime']) ? (string) $b['startTime'] : null;
            $endTime = null;
            $startAtMysql = null;
            $endAtMysql = null;
            $preferredWindow = trim((string) ($b['preferredTimeWindow'] ?? '')) ?: 'Flexible';

            if ($startTime !== null) {
                $startMins = BookingEngine::parseTimeToMinutes($startTime);
                if ($startMins !== null) {
                    $startUtc = BookingEngine::zonedDateTimeToUtc($preferredDate, $startTime, $tz);
                    $endUtc = $startUtc->modify("+{$duration} minutes");
                    if (BookingEngine::hasOverlappingAppointment($tx, $staffId, $startUtc, $endUtc, $buffer)) {
                        return ['error' => 'Selected time slot overlaps an existing appointment.', 'status' => 409];
                    }
                    $startAtMysql = $startUtc->format('Y-m-d H:i:s.000');
                    $endAtMysql = $endUtc->format('Y-m-d H:i:s.000');
                    $endTime = BookingEngine::minutesToTimeString($startMins + $duration);
                    $preferredWindow = BookingEngine::formatTimeLabel($startTime);
                }
            }

            $clientId = self::upsertClient($tx, $clientName, $clientEmail, $clientPhone);
            $ref = 'CTC-' . strtoupper(bin2hex(random_bytes(3)));
            $tok = bin2hex(random_bytes(16));
            $parts = preg_split('/\s+/', $clientName, 2) ?: [$clientName];

            $tx->prepare("
                INSERT INTO booking_requests
                  (booking_reference, management_token, client_id, staff_id, client_name, first_name, last_name,
                   client_email, client_phone, service_id, service_category, service_name, selected_addons,
                   preferred_date, preferred_time_window, start_time, end_time, start_at, end_at,
                   duration_minutes, buffer_minutes, total_price_amount, required_amount_cents, amount_paid_cents,
                   currency, price_label, policy_accepted, payment_status, amount_paid, notes, admin_notes, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, 'unpaid', 0.00, ?, ?, ?)
            ")->execute([
                $ref, $tok, $clientId, $staffId, $clientName, $parts[0] ?? $clientName, $parts[1] ?? null,
                $clientEmail, $clientPhone, $serviceRow ? (int) $serviceRow['id'] : null,
                (string) ($b['serviceCategory'] ?? $serviceRow['category'] ?? 'Studio Service'),
                (string) ($b['serviceName'] ?? $serviceRow['name'] ?? 'Custom Appointment'),
                $preferredDate, $preferredWindow, $startTime, $endTime, $startAtMysql, $endAtMysql,
                $duration, $buffer, $totalPrice !== null ? number_format($totalPrice, 2, '.', '') : null,
                $requiredCents, $currency, $priceLabel,
                isset($b['notes']) ? trim((string) $b['notes']) : null,
                isset($b['adminNotes']) ? trim((string) $b['adminNotes']) : null,
                $status,
            ]);

            $id = (int) $tx->lastInsertId();
            $fresh = $tx->prepare("SELECT * FROM booking_requests WHERE id = ? LIMIT 1");
            $fresh->execute([$id]);
            return ['booking' => $fresh->fetch()];
        });

        if (!empty($created['error'])) {
            Http::error($created['error'], $created['status']);
        }
        AuditLog::record($admin, 'booking.admin_create', 'booking', (int) $created['booking']['id'], 'Created manual studio booking (unpaid)');
        Http::json(self::formatBooking($created['booking']), 201);
    }

    public static function createPublic(): never
    {
        $b = Http::jsonBody();
        $clientName = trim((string) ($b['clientName'] ?? ''));
        $clientEmail = strtolower(trim((string) ($b['clientEmail'] ?? '')));
        $preferredDate = trim((string) ($b['preferredDate'] ?? ''));
        $serviceId = isset($b['serviceId']) ? (int) $b['serviceId'] : null;

        if ($clientName === '' || !filter_var($clientEmail, FILTER_VALIDATE_EMAIL) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $preferredDate)) {
            Http::error('Please complete all required booking fields.', 400);
        }

        $pdo = Database::pdo();
        if ($serviceId) {
            $sStmt = $pdo->prepare("SELECT * FROM studio_services WHERE id = ? LIMIT 1");
            $sStmt->execute([$serviceId]);
            $service = $sStmt->fetch();
            if (!$service || !(bool) $service['is_active']) {
                Http::error('The selected service is not currently available.', 400);
            }
            $price = is_numeric($service['price_amount']) ? (float) $service['price_amount'] : 0.0;
            if (($service['booking_mode'] ?? 'bookable') === 'bookable' && $price > 0) {
                Http::error(
                    'Online card payment via PayWise is required to reserve and confirm this appointment. Please use /api/bookings/reserve.',
                    402
                );
            }
        } else {
            Http::error('Online card payment via PayWise is required to reserve paid appointments. Use /api/bookings/reserve.', 402);
        }

        // Consultation / quote / enquiry-only request (non-confirmed until paid or quoted)
        $clientPhone = trim((string) ($b['clientPhone'] ?? '')) ?: null;
        $clientId = self::upsertClient($pdo, $clientName, $clientEmail, $clientPhone);
        $ref = 'CTC-' . strtoupper(bin2hex(random_bytes(3)));
        $tok = bin2hex(random_bytes(16));
        $parts = preg_split('/\s+/', $clientName, 2) ?: [$clientName];

        $pdo->prepare("
            INSERT INTO booking_requests
              (booking_reference, management_token, client_id, staff_id, client_name, first_name, last_name,
               client_email, client_phone, service_id, service_category, service_name, selected_addons,
               preferred_date, preferred_time_window, duration_minutes, required_amount_cents, currency,
               price_label, policy_accepted, payment_status, amount_paid, notes, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, 0, 'TTD', 'Price on request', ?, 'unpaid', 0.00, ?, 'pending')
        ")->execute([
            $ref, $tok, $clientId, self::defaultStaffId(), $clientName, $parts[0] ?? $clientName, $parts[1] ?? null,
            $clientEmail, $clientPhone, (int) $service['id'], (string) $service['category'], (string) $service['name'],
            $preferredDate, trim((string) ($b['preferredTimeWindow'] ?? '')) ?: 'Flexible',
            (int) ($service['duration_minutes'] ?? 60), !empty($b['policyAccepted']) ? 1 : 0,
            isset($b['notes']) ? trim((string) $b['notes']) : null,
        ]);
        $id = (int) $pdo->lastInsertId();
        $row = $pdo->query("SELECT * FROM booking_requests WHERE id = {$id}")->fetch();
        Http::json(self::formatBooking($row), 201);
    }

    public static function adminList(): never
    {
        Auth::requireAdmin();
        $status = trim((string) ($_GET['status'] ?? ''));
        if ($status !== '') {
            $stmt = Database::pdo()->prepare("SELECT * FROM booking_requests WHERE status = ? ORDER BY created_at DESC");
            $stmt->execute([$status]);
            $rows = $stmt->fetchAll();
        } else {
            $rows = Database::pdo()->query("SELECT * FROM booking_requests ORDER BY created_at DESC")->fetchAll();
        }
        Http::json(array_map([self::class, 'formatBooking'], $rows));
    }

    public static function adminUpdate(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();

        $stmt = Database::pdo()->prepare("SELECT * FROM booking_requests WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Http::error('Booking not found.', 404);
        }

        // Core rule: NO VERIFIED PAYMENT = NO CONFIRMED APPOINTMENT.
        if (($b['status'] ?? null) === 'confirmed') {
            $hasVerifiedPay = $existing['payment_status'] === 'paid'
                && ((int) $existing['required_amount_cents'] <= 0
                    || (int) $existing['amount_paid_cents'] >= (int) $existing['required_amount_cents']);
            if (!$hasVerifiedPay) {
                Http::error(
                    'Appointments cannot be confirmed without a verified PayWise payment. Please reconcile payment or send a payment link.',
                    403
                );
            }
        }

        $sets = [];
        $params = [];
        foreach (['status' => 'status', 'adminNotes' => 'admin_notes', 'notes' => 'notes'] as $k => $col) {
            if (array_key_exists($k, $b)) {
                $sets[] = "`{$col}` = ?";
                $params[] = $b[$k];
            }
        }
        if ($sets) {
            $params[] = $id;
            Database::pdo()->prepare('UPDATE booking_requests SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
            AuditLog::record($admin, 'booking.update', 'booking', $id, "Updated booking #{$id}");
        }

        $fresh = Database::pdo()->prepare("SELECT * FROM booking_requests WHERE id = ? LIMIT 1");
        $fresh->execute([$id]);
        Http::json(self::formatBooking($fresh->fetch()));
    }

    public static function adminDelete(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM booking_requests WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'booking.delete', 'booking', $id, "Deleted booking #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    /**
     * @param array<string, mixed> $booking
     * @param array<string, mixed> $settings
     * @return array<string, mixed>
     */
    private static function buildManagedPayload(array $booking, array $settings): array
    {
        $windowHours = max(0, (int) ($settings['cancellation_window_hours'] ?? 24));
        $terminal = ['cancelled', 'completed', 'no_show', 'expired'];
        $canCancel = true;
        $cancelReason = null;
        $canResched = true;
        $reschedReason = null;

        if (in_array($booking['status'], $terminal, true)) {
            $canCancel = false;
            $cancelReason = "This appointment is already {$booking['status']}.";
            $canResched = false;
            $reschedReason = "This appointment is already {$booking['status']}.";
        } elseif (!empty($booking['start_at'])) {
            $startTs = (new DateTimeImmutable($booking['start_at'], new DateTimeZone('UTC')))->getTimestamp();
            if (($startTs - time()) / 3600 < $windowHours) {
                $canCancel = false;
                $cancelReason = "Cancellations must be made at least {$windowHours} hours before your appointment.";
                $canResched = false;
                $reschedReason = "Rescheduling must be made at least {$windowHours} hours before your appointment.";
            }
        }

        return [
            'booking' => self::formatBooking($booking),
            'timezone' => $settings['timezone'] ?: 'America/Port_of_Spain',
            'canCancel' => $canCancel,
            'cancelBlockedReason' => $cancelReason,
            'canReschedule' => $canResched,
            'rescheduleBlockedReason' => $reschedReason,
            'cancellationWindowHours' => $windowHours,
            'depositInstructions' => $settings['deposit_instructions'] ?? null,
        ];
    }
}
