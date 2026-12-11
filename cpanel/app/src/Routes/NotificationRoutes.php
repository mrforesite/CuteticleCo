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
        Http::json([
            'configured' => EmailService::isConfigured(),
            'provider' => 'resend',
            'fromEmail' => Config::get('BOOKING_FROM_EMAIL') ?: null,
            'replyToEmail' => Config::get('BOOKING_REPLY_TO_EMAIL') ?: null,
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
        $rows = Database::pdo()->query("SELECT * FROM notification_jobs ORDER BY created_at DESC LIMIT 100")->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'bookingId' => $r['booking_id'] !== null ? (int) $r['booking_id'] : null,
            'templateKey' => $r['template_key'],
            'audience' => $r['audience'],
            'recipientEmail' => $r['recipient_email'],
            'subject' => $r['subject'],
            'status' => $r['status'],
            'attempts' => (int) $r['attempts'],
            'lastError' => $r['last_error'],
            'sentAt' => Database::toIsoUtc($r['sent_at']),
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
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
