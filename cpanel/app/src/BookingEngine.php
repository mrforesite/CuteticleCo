<?php
declare(strict_types=1);

namespace Cuteticle;

use DateTimeImmutable;
use DateTimeZone;
use PDO;

final class BookingEngine
{
    public const ACTIVE_STATUSES = [
        'pending',
        'confirmed',
        'rescheduled',
        'awaiting_payment',
        'payment_verification_in_progress',
    ];

    public const ALL_BOOKING_STATUSES = [
        'awaiting_payment',
        'payment_verification_in_progress',
        'pending',
        'confirmed',
        'completed',
        'cancelled',
        'expired',
        'rescheduled',
        'no_show',
        'requires_resolution',
    ];

    public static function parseTimeToMinutes(?string $hhmm): ?int
    {
        if ($hhmm === null) {
            return null;
        }
        if (!preg_match('/^(\d{1,2}):(\d{2})$/', trim($hhmm), $m)) {
            return null;
        }
        $h = (int) $m[1];
        $mi = (int) $m[2];
        if ($h < 0 || $h > 23 || $mi < 0 || $mi > 59) {
            return null;
        }
        return $h * 60 + $mi;
    }

    public static function minutesToTimeString(int $totalMinutes): string
    {
        $h = intdiv($totalMinutes, 60);
        $m = $totalMinutes % 60;
        return sprintf('%02d:%02d', $h, $m);
    }

    public static function formatTimeLabel(string $hhmm): string
    {
        $mins = self::parseTimeToMinutes($hhmm);
        if ($mins === null) {
            return $hhmm;
        }
        $h24 = intdiv($mins, 60);
        $m = $mins % 60;
        $period = $h24 >= 12 ? 'PM' : 'AM';
        $h12 = $h24 % 12 === 0 ? 12 : $h24 % 12;
        return sprintf('%d:%02d %s', $h12, $m, $period);
    }

    public static function zonedDateTimeToUtc(
        string $dateStr,
        string $timeStr,
        string $tz = 'America/Port_of_Spain'
    ): DateTimeImmutable {
        $local = new DateTimeImmutable("{$dateStr} {$timeStr}:00", new DateTimeZone($tz));
        return $local->setTimezone(new DateTimeZone('UTC'));
    }

    public static function generateBookingReference(string $dateStr): string
    {
        return 'CTC-' . str_replace('-', '', $dateStr) . '-' . random_int(1000, 9999);
    }

    public static function generateManagementToken(): string
    {
        return bin2hex(random_bytes(24));
    }

    /**
     * Check inside a locked InnoDB transaction whether [startUtc, endUtc + buffer]
     * overlaps any active confirmed booking or live reservation for the same staff member.
     */
    public static function hasOverlappingAppointment(
        PDO $pdo,
        int $staffId,
        DateTimeImmutable $startUtc,
        DateTimeImmutable $endUtc,
        int $bufferMinutes = 0,
        ?int $excludeBookingId = null
    ): bool {
        $placeholders = implode(',', array_fill(0, count(self::ACTIVE_STATUSES), '?'));
        $sql = "
            SELECT id, start_at, end_at, buffer_minutes, status, reservation_expires_at
            FROM booking_requests
            WHERE COALESCE(staff_id, 0) = ?
              AND status IN ({$placeholders})
              AND start_at IS NOT NULL
              AND end_at IS NOT NULL
        ";
        $params = array_merge([$staffId], self::ACTIVE_STATUSES);
        if ($excludeBookingId !== null) {
            $sql .= " AND id <> ?";
            $params[] = $excludeBookingId;
        }

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $candStart = $startUtc->getTimestamp();
        $candEndBuffered = $endUtc->getTimestamp() + max(0, $bufferMinutes) * 60;

        foreach ($rows as $row) {
            $exStart = (new DateTimeImmutable($row['start_at'], new DateTimeZone('UTC')))->getTimestamp();
            $exEnd = (new DateTimeImmutable($row['end_at'], new DateTimeZone('UTC')))->getTimestamp();
            $exEndBuffered = $exEnd + max(0, (int) $row['buffer_minutes']) * 60;
            if ($candStart < $exEndBuffered && $candEndBuffered > $exStart) {
                return true;
            }
        }
        return false;
    }

    /**
     * @param array<string, mixed> $settings
     * @param array<int, array<string, mixed>> $blockedTimes
     * @param array<int, array<string, mixed>> $existingBookings
     * @return array<string, mixed>
     */
    public static function calculateAvailableSlots(
        string $date,
        int $durationMinutes,
        array $settings,
        array $blockedTimes,
        array $existingBookings,
        ?int $excludeBookingId = null
    ): array {
        $tz = (string) ($settings['timezone'] ?: 'America/Port_of_Spain');
        $onlineEnabled = (bool) ($settings['online_bookings_enabled'] ?? true);

        if (!$onlineEnabled) {
            return [
                'date' => $date,
                'timezone' => $tz,
                'onlineBookingsEnabled' => false,
                'available' => false,
                'reason' => 'Online bookings are currently paused. Please reach out through our Contact page.',
                'slots' => [],
            ];
        }

        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            return [
                'date' => $date,
                'timezone' => $tz,
                'onlineBookingsEnabled' => true,
                'available' => false,
                'reason' => 'Please select a valid date.',
                'slots' => [],
            ];
        }

        $tzObj = new DateTimeZone($tz);
        $todayStr = (new DateTimeImmutable('now', $tzObj))->format('Y-m-d');
        if ($date < $todayStr) {
            return [
                'date' => $date,
                'timezone' => $tz,
                'onlineBookingsEnabled' => true,
                'available' => false,
                'reason' => 'Appointments cannot be booked in the past.',
                'slots' => [],
            ];
        }

        $todayDt = new DateTimeImmutable($todayStr, $tzObj);
        $reqDt = new DateTimeImmutable($date, $tzObj);
        $daysAhead = (int) $todayDt->diff($reqDt)->format('%r%a');
        $maxDays = (int) ($settings['max_advance_booking_days'] ?? 60);
        if ($daysAhead > $maxDays) {
            return [
                'date' => $date,
                'timezone' => $tz,
                'onlineBookingsEnabled' => true,
                'available' => false,
                'reason' => "Appointments can be booked up to {$maxDays} days in advance.",
                'slots' => [],
            ];
        }

        $hours = is_string($settings['business_hours'] ?? null)
            ? (json_decode($settings['business_hours'], true) ?: [])
            : ($settings['business_hours'] ?? []);
        $weekday = $reqDt->format('l');

        $dayHours = null;
        foreach ($hours as $h) {
            if (strtolower((string) ($h['day'] ?? '')) === strtolower($weekday)) {
                $dayHours = $h;
                break;
            }
        }

        if (!$dayHours || !empty($dayHours['isClosed']) || empty($dayHours['openTime']) || empty($dayHours['closeTime'])) {
            return [
                'date' => $date,
                'timezone' => $tz,
                'onlineBookingsEnabled' => true,
                'available' => false,
                'reason' => count($hours) === 0
                    ? 'Studio business hours have not been published yet.'
                    : "The studio is closed on {$weekday}s.",
                'slots' => [],
            ];
        }

        $openMins = self::parseTimeToMinutes((string) $dayHours['openTime']);
        $closeMins = self::parseTimeToMinutes((string) $dayHours['closeTime']);
        if ($openMins === null || $closeMins === null || $closeMins <= $openMins) {
            return [
                'date' => $date,
                'timezone' => $tz,
                'onlineBookingsEnabled' => true,
                'available' => false,
                'reason' => "No bookable hours configured for {$weekday}.",
                'slots' => [],
            ];
        }

        $partialBlocks = [];
        foreach ($blockedTimes as $b) {
            if (($b['date'] ?? '') !== $date) {
                continue;
            }
            if (empty($b['start_time']) || empty($b['end_time'])) {
                $reason = !empty($b['reason'])
                    ? "Unavailable on this date ({$b['reason']})."
                    : 'This date is unavailable for bookings.';
                return [
                    'date' => $date,
                    'timezone' => $tz,
                    'onlineBookingsEnabled' => true,
                    'available' => false,
                    'reason' => $reason,
                    'slots' => [],
                ];
            }
            $s = self::parseTimeToMinutes((string) $b['start_time']);
            $e = self::parseTimeToMinutes((string) $b['end_time']);
            if ($s !== null && $e !== null && $e > $s) {
                $partialBlocks[] = [$s, $e];
            }
        }

        $breaks = is_string($settings['daily_breaks'] ?? null)
            ? (json_decode($settings['daily_breaks'], true) ?: [])
            : ($settings['daily_breaks'] ?? []);
        foreach ($breaks as $br) {
            $bDay = strtolower((string) ($br['day'] ?? ''));
            if ($bDay === strtolower($weekday) || $bDay === 'all') {
                $s = self::parseTimeToMinutes((string) ($br['startTime'] ?? ''));
                $e = self::parseTimeToMinutes((string) ($br['endTime'] ?? ''));
                if ($s !== null && $e !== null && $e > $s) {
                    $partialBlocks[] = [$s, $e];
                }
            }
        }

        $interval = max(10, (int) ($settings['slot_interval_minutes'] ?? 30));
        $buffer = max(0, (int) ($settings['buffer_minutes'] ?? 0));
        $minNoticeHours = max(0, (int) ($settings['min_booking_notice_hours'] ?? 0));
        $earliestAllowedTs = time() + $minNoticeHours * 3600;

        $activeBookings = [];
        foreach ($existingBookings as $b) {
            if ($excludeBookingId !== null && (int) $b['id'] === $excludeBookingId) {
                continue;
            }
            if (!in_array($b['status'], self::ACTIVE_STATUSES, true)) {
                continue;
            }
            if (empty($b['start_at']) || empty($b['end_at'])) {
                continue;
            }
            $activeBookings[] = [
                'start' => (new DateTimeImmutable($b['start_at'], new DateTimeZone('UTC')))->getTimestamp(),
                'endBuffered' => (new DateTimeImmutable($b['end_at'], new DateTimeZone('UTC')))->getTimestamp()
                    + max(0, (int) ($b['buffer_minutes'] ?? 0)) * 60,
            ];
        }

        $slots = [];
        for ($startMins = $openMins; $startMins + $durationMinutes <= $closeMins; $startMins += $interval) {
            $endMins = $startMins + $durationMinutes;

            $hitsBlock = false;
            foreach ($partialBlocks as [$bs, $be]) {
                if ($startMins < $be && $endMins > $bs) {
                    $hitsBlock = true;
                    break;
                }
            }
            if ($hitsBlock) {
                continue;
            }

            $startTime = self::minutesToTimeString($startMins);
            $endTime = self::minutesToTimeString($endMins);
            $startUtc = self::zonedDateTimeToUtc($date, $startTime, $tz);
            $endUtc = $startUtc->modify("+{$durationMinutes} minutes");

            if ($startUtc->getTimestamp() < $earliestAllowedTs) {
                continue;
            }

            $candStart = $startUtc->getTimestamp();
            $candEndBuffered = $endUtc->getTimestamp() + $buffer * 60;
            $overlaps = false;
            foreach ($activeBookings as $ex) {
                if ($candStart < $ex['endBuffered'] && $candEndBuffered > $ex['start']) {
                    $overlaps = true;
                    break;
                }
            }
            if ($overlaps) {
                continue;
            }

            $slots[] = [
                'startTime' => $startTime,
                'endTime' => $endTime,
                'startAtIso' => $startUtc->format('Y-m-d\TH:i:s.000\Z'),
                'endAtIso' => $endUtc->format('Y-m-d\TH:i:s.000\Z'),
                'label' => self::formatTimeLabel($startTime),
            ];
        }

        return [
            'date' => $date,
            'timezone' => $tz,
            'onlineBookingsEnabled' => true,
            'available' => count($slots) > 0,
            'reason' => count($slots) === 0
                ? 'No available appointment times remain on this date. Please try another day.'
                : null,
            'slots' => $slots,
        ];
    }

    /** @param array<string, mixed> $booking */
    public static function buildCalendarIcs(array $booking, string $studioName, ?string $address = null): string
    {
        $start = !empty($booking['start_at'])
            ? new DateTimeImmutable($booking['start_at'], new DateTimeZone('UTC'))
            : new DateTimeImmutable('now', new DateTimeZone('UTC'));
        $dur = max(15, (int) ($booking['duration_minutes'] ?? 60));
        $end = !empty($booking['end_at'])
            ? new DateTimeImmutable($booking['end_at'], new DateTimeZone('UTC'))
            : $start->modify("+{$dur} minutes");

        $esc = static fn(string $t): string => str_replace(['\\', "\n", ',', ';'], ['\\\\', '\n', '\,', '\;'], $t);
        $ref = $booking['booking_reference'] ?: (string) $booking['id'];
        $desc = "Booking Reference: {$ref}\nService: {$booking['service_name']}\nStatus: {$booking['status']}";

        $lines = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//The Cuteticle Co.//Appointment Booking//EN',
            'CALSCALE:GREGORIAN',
            'METHOD:PUBLISH',
            'BEGIN:VEVENT',
            "UID:{$ref}@thecuteticleco",
            'DTSTAMP:' . gmdate('Ymd\THis\Z'),
            'DTSTART:' . $start->format('Ymd\THis\Z'),
            'DTEND:' . $end->format('Ymd\THis\Z'),
            'SUMMARY:' . $esc("{$booking['service_name']} — {$studioName}"),
            'DESCRIPTION:' . $esc($desc),
        ];
        if ($address) {
            $lines[] = 'LOCATION:' . $esc($address);
        }
        $lines[] = 'END:VEVENT';
        $lines[] = 'END:VCALENDAR';

        return implode("\r\n", $lines) . "\r\n";
    }
}
