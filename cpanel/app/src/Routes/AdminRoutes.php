<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\Auth;
use Cuteticle\Database;
use Cuteticle\Http;

final class AdminRoutes
{
    public static function summary(): never
    {
        Auth::requireAdmin();
        $pdo = Database::pdo();
        $today = (new \DateTimeImmutable('now', new \DateTimeZone('America/Port_of_Spain')))->format('Y-m-d');
        $bookings = $pdo->query("SELECT * FROM booking_requests ORDER BY created_at DESC")->fetchAll();
        $todayBookings = array_values(array_filter($bookings, static fn(array $b): bool =>
            $b['preferred_date'] === $today && !in_array($b['status'], ['cancelled', 'no_show'], true)
        ));
        usort($todayBookings, static fn(array $a, array $b): int =>
            strcmp((string) ($a['start_time'] ?? ''), (string) ($b['start_time'] ?? ''))
        );
        $settings = $pdo->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];
        $services = $pdo->query("SELECT * FROM studio_services WHERE is_active = 1")->fetchAll();
        $galleryCount = (int) $pdo->query("SELECT COUNT(*) FROM gallery_items")->fetchColumn();
        $reviewsCount = (int) $pdo->query("SELECT COUNT(*) FROM client_reviews WHERE is_published = 1")->fetchColumn();
        $inquiries = $pdo->query("SELECT * FROM contact_inquiries ORDER BY created_at DESC")->fetchAll();

        $upcoming = $pending = $confirmed = $completed = 0;
        $estimatedRevenue = $recordedRevenue = 0.0;
        foreach ($bookings as $booking) {
            if (in_array($booking['status'], ['pending', 'confirmed', 'rescheduled'], true)
                && $booking['preferred_date'] >= $today) {
                $upcoming++;
            }
            $pending += $booking['status'] === 'pending' ? 1 : 0;
            $confirmed += $booking['status'] === 'confirmed' ? 1 : 0;
            $completed += $booking['status'] === 'completed' ? 1 : 0;
            if (!in_array($booking['status'], ['cancelled', 'no_show'], true)) {
                $estimatedRevenue += (float) ($booking['total_price_amount'] ?? 0);
            }
            $recordedRevenue += (float) ($booking['amount_paid'] ?? 0);
        }
        $unreadCount = count(array_filter($inquiries, static fn(array $i): bool =>
            in_array($i['status'], ['new', 'unread'], true)
        ));
        $currency = (string) ($settings['default_currency'] ?? 'TTD');
        $setupChecklist = [
            'hasLogo' => !empty($settings['logo_object_path']),
            'hasContactDetails' => !empty($settings['contact_email']) || !empty($settings['contact_phone']) || !empty($settings['address']),
            'hasBusinessHours' => (bool) (json_decode((string) ($settings['business_hours'] ?? '[]'), true) ?: []),
            'hasPricing' => (bool) array_filter($services, static fn(array $s): bool =>
                $s['pricing_type'] !== 'on_request' && (float) ($s['price_amount'] ?? 0) > 0
            ),
            'hasReviews' => $reviewsCount > 0,
        ];

        Http::json([
            'todayAppointmentsCount' => count($todayBookings),
            'upcomingAppointmentsCount' => $upcoming,
            'pendingBookingsCount' => $pending,
            'confirmedBookingsCount' => $confirmed,
            'completedBookingsCount' => $completed,
            'unreadInquiriesCount' => $unreadCount,
            'activeServicesCount' => count($services),
            'galleryCount' => $galleryCount,
            'publishedReviewsCount' => $reviewsCount,
            'estimatedBookedRevenue' => round($estimatedRevenue, 2),
            'recordedRevenue' => round($recordedRevenue, 2),
            'currency' => $currency,
            'setupChecklist' => $setupChecklist,
            'todayAppointments' => array_map([BookingRoutes::class, 'formatBooking'], $todayBookings),
            'recentBookings' => array_map([BookingRoutes::class, 'formatBooking'], array_slice($bookings, 0, 5)),
            'recentInquiries' => array_map(static fn(array $i): array => [
                'id' => (int) $i['id'],
                'name' => $i['name'],
                'email' => $i['email'],
                'phone' => $i['phone'],
                'category' => $i['category'],
                'subject' => $i['subject'],
                'message' => $i['message'],
                'status' => $i['status'],
                'createdAt' => Database::toIsoUtc($i['created_at']),
            ], array_slice($inquiries, 0, 5)),
        ]);
    }

    public static function reports(): never
    {
        Auth::requireAdmin();
        Http::json(self::reportData());
    }

    public static function exportCsv(): never
    {
        Auth::requireAdmin();
        $report = self::reportData();
        $lines = ['Reference,Date,Time,Client Name,Client Email,Client Phone,Category,Service,Status,Estimated Value,Recorded Payment,Currency,Payment Method,Payment Status'];
        foreach ($report['appointments'] as $a) {
            $lines[] = implode(',', array_map([Http::class, 'csvCell'], [
                $a['bookingReference'] ?? "#{$a['id']}", $a['preferredDate'],
                $a['startTime'] ?? $a['preferredTimeWindow'], $a['clientName'],
                $a['clientEmail'], $a['clientPhone'] ?? '', $a['serviceCategory'],
                $a['serviceName'], $a['status'], $a['totalPriceAmount'] ?? '',
                $a['amountPaid'], $a['currency'], $a['paymentMethod'] ?? '',
                $a['paymentStatus'],
            ]));
        }
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="cuteticle-co-report-' . $report['from'] . '-to-' . $report['to'] . '.csv"');
        echo implode("\n", $lines);
        exit;
    }

    public static function auditLogs(): never
    {
        Auth::requireAdmin();
        $rows = Database::pdo()->query("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150")->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'actorId' => $r['actor_id'],
            'actorEmail' => $r['actor_email'],
            'action' => $r['action'],
            'entityType' => $r['entity_type'],
            'entityId' => $r['entity_id'],
            'summary' => $r['summary'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    /** @return array<string, mixed> */
    private static function reportData(): array
    {
        $pdo = Database::pdo();
        $settings = $pdo->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];
        $today = (new \DateTimeImmutable('now', new \DateTimeZone('America/Port_of_Spain')))->format('Y-m-d');
        $from = isset($_GET['from']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $_GET['from'])
            ? (string) $_GET['from'] : substr($today, 0, 7) . '-01';
        $to = isset($_GET['to']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $_GET['to'])
            ? (string) $_GET['to'] : $today;
        $allBookings = $pdo->query("SELECT * FROM booking_requests ORDER BY preferred_date DESC, created_at DESC")->fetchAll();
        $filtered = array_values(array_filter($allBookings, static fn(array $b): bool =>
            $b['preferred_date'] >= $from && $b['preferred_date'] <= $to
        ));

        $firstDateByEmail = [];
        foreach ($allBookings as $booking) {
            $email = strtolower((string) $booking['client_email']);
            if (!isset($firstDateByEmail[$email]) || $booking['preferred_date'] < $firstDateByEmail[$email]) {
                $firstDateByEmail[$email] = $booking['preferred_date'];
            }
        }
        $uniqueEmails = [];
        $serviceMap = [];
        $completed = $cancelled = $noShow = $pending = $confirmed = 0;
        $estimated = $recorded = 0.0;
        foreach ($filtered as $booking) {
            $status = (string) $booking['status'];
            $completed += $status === 'completed' ? 1 : 0;
            $cancelled += $status === 'cancelled' ? 1 : 0;
            $noShow += $status === 'no_show' ? 1 : 0;
            $pending += $status === 'pending' ? 1 : 0;
            $confirmed += $status === 'confirmed' ? 1 : 0;
            if (!in_array($status, ['cancelled', 'no_show'], true)) {
                $estimated += (float) ($booking['total_price_amount'] ?? 0);
            }
            $recorded += (float) ($booking['amount_paid'] ?? 0);
            $email = strtolower((string) $booking['client_email']);
            $uniqueEmails[$email] = true;
            if ($status !== 'cancelled') {
                $key = (string) $booking['service_category'] . "\0" . (string) $booking['service_name'];
                if (!isset($serviceMap[$key])) {
                    $serviceMap[$key] = [
                        'serviceName' => (string) $booking['service_name'],
                        'category' => (string) $booking['service_category'],
                        'count' => 0,
                        'recordedRevenue' => 0.0,
                    ];
                }
                $serviceMap[$key]['count']++;
                $serviceMap[$key]['recordedRevenue'] += (float) ($booking['amount_paid'] ?? 0);
            }
        }
        $newCustomers = $returningCustomers = 0;
        foreach (array_keys($uniqueEmails) as $email) {
            if (($firstDateByEmail[$email] ?? '') >= $from && ($firstDateByEmail[$email] ?? '') <= $to) {
                $newCustomers++;
            } else {
                $returningCustomers++;
            }
        }
        $popularServices = array_values($serviceMap);
        usort($popularServices, static fn(array $a, array $b): int =>
            $b['count'] <=> $a['count'] ?: $b['recordedRevenue'] <=> $a['recordedRevenue']
        );

        return [
            'from' => $from,
            'to' => $to,
            'currency' => (string) ($settings['default_currency'] ?? 'TTD'),
            'totalAppointments' => count($filtered),
            'completedCount' => $completed,
            'cancelledCount' => $cancelled,
            'noShowCount' => $noShow,
            'pendingCount' => $pending,
            'confirmedCount' => $confirmed,
            'estimatedRevenue' => round($estimated, 2),
            'recordedRevenue' => round($recorded, 2),
            'newCustomersCount' => $newCustomers,
            'returningCustomersCount' => $returningCustomers,
            'popularServices' => $popularServices,
            'appointments' => array_map([BookingRoutes::class, 'formatBooking'], $filtered),
        ];
    }
}
