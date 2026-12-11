<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\Config;
use Cuteticle\Database;
use Cuteticle\EmailService;
use Cuteticle\Http;

final class NotificationRoutes
{
    public static function status(): never
    {
        Auth::requireAdmin();
        $pdo = Database::pdo();
        $settings = $pdo->query("SELECT admin_notification_email, contact_email FROM studio_settings LIMIT 1")->fetch() ?: [];
        $counts = $pdo->query("
            SELECT
              SUM(status = 'failed') AS failed_count,
              SUM(status = 'scheduled') AS scheduled_count,
              SUM(status = 'sent') AS sent_count
            FROM notification_jobs
        ")->fetch() ?: [];
        $fromConfigured = Config::get('BOOKING_FROM_EMAIL') !== '';
        Http::json([
            'configured' => EmailService::isConfigured(),
            'provider' => 'Resend',
            'fromEmailConfigured' => $fromConfigured,
            'adminEmailConfigured' => !empty($settings['admin_notification_email']) || !empty($settings['contact_email']),
            'failedCount' => (int) ($counts['failed_count'] ?? 0),
            'scheduledCount' => (int) ($counts['scheduled_count'] ?? 0),
            'sentCount' => (int) ($counts['sent_count'] ?? 0),
        ]);
    }

    public static function listTemplates(): never
    {
        Auth::requireAdmin();
        $rows = Database::pdo()->query("SELECT * FROM notification_templates ORDER BY id ASC")->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'key' => $r['key'],
            'audience' => $r['audience'],
            'label' => $r['label'],
            'description' => $r['description'],
            'enabled' => (bool) $r['enabled'],
            'subject' => $r['subject'],
            'body' => $r['body'],
            'updatedAt' => Database::toIsoUtc($r['updated_at']),
        ], $rows));
    }

    public static function updateTemplate(string $key): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $sets = [];
        $params = [];
        foreach (['enabled' => 'enabled', 'subject' => 'subject', 'body' => 'body'] as $k => $col) {
            if (!array_key_exists($k, $b)) {
                continue;
            }
            $sets[] = "`{$col}` = ?";
            $params[] = is_bool($b[$k]) ? ($b[$k] ? 1 : 0) : $b[$k];
        }
        if ($sets) {
            $params[] = $key;
            Database::pdo()->prepare('UPDATE notification_templates SET ' . implode(', ', $sets) . ' WHERE `key` = ?')->execute($params);
            AuditLog::record($admin, 'notification_template.update', 'notification_template', $key, "Updated template {$key}");
        }
        $stmt = Database::pdo()->prepare("SELECT * FROM notification_templates WHERE `key` = ? LIMIT 1");
        $stmt->execute([$key]);
        $r = $stmt->fetch();
        if (!$r) {
            Http::error('Template not found.', 404);
        }
        Http::json(['id' => (int) $r['id'], 'key' => $r['key'], 'enabled' => (bool) $r['enabled'], 'subject' => $r['subject'], 'body' => $r['body']]);
    }

    public static function logs(): never
    {
        Auth::requireAdmin();
        $pdo = Database::pdo();
        $status = isset($_GET['status']) && is_string($_GET['status']) ? trim($_GET['status']) : '';
        if ($status !== '' && !preg_match('/^[a-z_]{1,32}$/', $status)) {
            Http::error('Invalid notification status.', 400);
        }
        $sql = "SELECT * FROM notification_jobs" . ($status !== '' ? " WHERE status = ?" : "") . " ORDER BY created_at DESC LIMIT 100";
        $stmt = $pdo->prepare($sql);
        $status !== '' ? $stmt->execute([$status]) : $stmt->execute();
        $rows = $stmt->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'idempotencyKey' => $r['idempotency_key'],
            'bookingId' => $r['booking_id'] !== null ? (int) $r['booking_id'] : null,
            'templateKey' => $r['template_key'],
            'audience' => $r['audience'],
            'recipientEmail' => $r['recipient_email'],
            'recipientName' => $r['recipient_name'],
            'subject' => $r['subject'],
            'status' => $r['status'],
            'scheduledFor' => Database::toIsoUtc($r['scheduled_for']),
            'attempts' => (int) $r['attempts'],
            'lastError' => $r['last_error'],
            'sentAt' => Database::toIsoUtc($r['sent_at']),
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    public static function retry(int $id): never
    {
        Auth::requireAdmin(true);
        $pdo = Database::pdo();
        $stmt = $pdo->prepare("SELECT * FROM notification_jobs WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $job = $stmt->fetch();
        if (!$job) {
            Http::error('Notification job not found.', 404);
        }
        if ($job['status'] !== 'failed') {
            Http::error('Only failed notification jobs can be retried.', 409);
        }
        $claim = $pdo->prepare("UPDATE notification_jobs SET status = 'processing', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'failed'");
        $claim->execute([Database::utcNow(), $id]);
        if ($claim->rowCount() !== 1) {
            Http::error('Notification job is already being processed.', 409);
        }
        $result = EmailService::sendViaResend((string) $job['recipient_email'], (string) $job['subject'], (string) $job['html_body']);
        if ($result['ok']) {
            $pdo->prepare("UPDATE notification_jobs SET status = 'sent', provider_message_id = ?, sent_at = ?, last_error = NULL, updated_at = ? WHERE id = ?")
                ->execute([$result['messageId'] ?? null, Database::utcNow(), Database::utcNow(), $id]);
        } else {
            $pdo->prepare("UPDATE notification_jobs SET status = 'failed', last_error = ?, scheduled_for = ?, updated_at = ? WHERE id = ?")
                ->execute([$result['error'] ?? 'Unknown error', Database::utcNow(), Database::utcNow(), $id]);
        }
        $stmt->execute([$id]);
        $fresh = $stmt->fetch();
        Http::json([
            'id' => (int) $fresh['id'],
            'idempotencyKey' => $fresh['idempotency_key'],
            'bookingId' => $fresh['booking_id'] !== null ? (int) $fresh['booking_id'] : null,
            'templateKey' => $fresh['template_key'],
            'audience' => $fresh['audience'],
            'recipientEmail' => $fresh['recipient_email'],
            'recipientName' => $fresh['recipient_name'],
            'subject' => $fresh['subject'],
            'status' => $fresh['status'],
            'scheduledFor' => Database::toIsoUtc($fresh['scheduled_for']),
            'attempts' => (int) $fresh['attempts'],
            'lastError' => $fresh['last_error'],
            'sentAt' => Database::toIsoUtc($fresh['sent_at']),
            'createdAt' => Database::toIsoUtc($fresh['created_at']),
        ]);
    }

    public static function sendTest(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $to = trim((string) ($b['to'] ?? $admin['email']));
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
            Http::error('Valid recipient email required.', 400);
        }
        $html = EmailService::renderBrandedHtml(
            'The Cuteticle Co.',
            'Test Email Verification',
            'This is a live test email from your cPanel PHP 8.2 production server via Resend.'
        );
        $res = EmailService::sendViaResend($to, 'Test Email — The Cuteticle Co.', $html);
        if (!$res['ok']) {
            Http::error($res['error'] ?? 'Test email failed.', 502);
        }
        Http::json(['ok' => true, 'messageId' => $res['messageId'] ?? null]);
    }

    public static function processDue(): never
    {
        Auth::requireAdmin(true);
        Http::json(EmailService::processDueJobs());
    }
}
