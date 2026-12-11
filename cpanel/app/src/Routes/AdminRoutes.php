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

        $totalBookings = (int) $pdo->query("SELECT COUNT(*) FROM booking_requests")->fetchColumn();
        $confirmedCount = (int) $pdo->query("SELECT COUNT(*) FROM booking_requests WHERE status = 'confirmed'")->fetchColumn();
        $todayCount = (int) $pdo->query("SELECT COUNT(*) FROM booking_requests WHERE preferred_date = " . $pdo->quote($today) . " AND status IN ('confirmed','completed')")->fetchColumn();
        $unreadInquiries = (int) $pdo->query("SELECT COUNT(*) FROM contact_inquiries WHERE status = 'unread'")->fetchColumn();
        $verifiedRevenueCents = (int) $pdo->query("SELECT COALESCE(SUM(amount_paid_cents), 0) FROM booking_requests WHERE payment_status = 'paid'")->fetchColumn();
        $attentionPayments = (int) $pdo->query("SELECT COUNT(*) FROM payment_attempts WHERE status IN ('requires_review', 'refund_pending')")->fetchColumn();
        $totalServices = (int) $pdo->query("SELECT COUNT(*) FROM studio_services WHERE is_active = 1")->fetchColumn();
        $totalClients = (int) $pdo->query("SELECT COUNT(*) FROM clients")->fetchColumn();

        Http::json([
            'totalBookings' => $totalBookings,
            'confirmedBookings' => $confirmedCount,
            'todayBookings' => $todayCount,
            'unreadInquiries' => $unreadInquiries,
            'verifiedRevenueCents' => $verifiedRevenueCents,
            'verifiedRevenue' => round($verifiedRevenueCents / 100, 2),
            'attentionPayments' => $attentionPayments,
            'totalServices' => $totalServices,
            'totalClients' => $totalClients,
        ]);
    }

    public static function reports(): never
    {
        Auth::requireAdmin();
        $pdo = Database::pdo();
        $byStatus = $pdo->query("SELECT status, COUNT(*) AS cnt FROM booking_requests GROUP BY status")->fetchAll();
        $byService = $pdo->query("
            SELECT service_name, COUNT(*) AS bookings, COALESCE(SUM(amount_paid_cents), 0) AS revenue_cents
            FROM booking_requests
            WHERE status IN ('confirmed','completed')
            GROUP BY service_name
            ORDER BY bookings DESC
            LIMIT 15
        ")->fetchAll();
        $verifiedRevenueCents = (int) $pdo->query("SELECT COALESCE(SUM(amount_paid_cents), 0) FROM booking_requests WHERE payment_status = 'paid'")->fetchColumn();

        Http::json([
            'verifiedRevenueCents' => $verifiedRevenueCents,
            'verifiedRevenue' => round($verifiedRevenueCents / 100, 2),
            'byStatus' => $byStatus,
            'byService' => $byService,
        ]);
    }

    public static function exportCsv(): never
    {
        Auth::requireAdmin();
        $rows = Database::pdo()->query("
            SELECT booking_reference, client_name, client_email, service_name, preferred_date, preferred_time_window,
                   status, payment_status, amount_paid_cents, currency, receipt_number, created_at
            FROM booking_requests ORDER BY created_at DESC
        ")->fetchAll();

        $lines = ['Reference,Client,Email,Service,Date,Time,Status,Payment Status,Amount Paid,Currency,Receipt,Created At'];
        foreach ($rows as $r) {
            $lines[] = implode(',', array_map([Http::class, 'csvCell'], [
                $r['booking_reference'], $r['client_name'], $r['client_email'], $r['service_name'],
                $r['preferred_date'], $r['preferred_time_window'], $r['status'], $r['payment_status'],
                number_format(((int) $r['amount_paid_cents']) / 100, 2, '.', ''), $r['currency'],
                $r['receipt_number'], $r['created_at'],
            ]));
        }
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="cuteticle-bookings-report.csv"');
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
}
