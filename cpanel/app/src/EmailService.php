<?php
declare(strict_types=1);

namespace Cuteticle;

use DateTimeImmutable;
use DateTimeZone;

final class EmailService
{
    public static function isConfigured(): bool
    {
        return Config::get('RESEND_API_KEY') !== '' && Config::get('BOOKING_FROM_EMAIL') !== '';
    }

    /** @return array{ok: bool, messageId?: string, error?: string} */
    public static function sendViaResend(string $to, string $subject, string $html): array
    {
        $apiKey = Config::get('RESEND_API_KEY');
        $from = Config::get('BOOKING_FROM_EMAIL');
        $replyTo = Config::get('BOOKING_REPLY_TO_EMAIL');

        if ($apiKey === '' || $from === '') {
            return ['ok' => false, 'error' => 'Email provider credentials (RESEND_API_KEY and BOOKING_FROM_EMAIL) are not configured yet.'];
        }

        $payload = [
            'from' => $from,
            'to' => [$to],
            'subject' => $subject,
            'html' => $html,
        ];
        if ($replyTo !== '') {
            $payload['reply_to'] = $replyTo;
        }

        $ch = curl_init('https://api.resend.com/emails');
        if ($ch === false) {
            return ['ok' => false, 'error' => 'cURL unavailable'];
        }

        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_SLASHES),
            CURLOPT_HTTPHEADER => [
                'Authorization: Bearer ' . $apiKey,
                'Content-Type: application/json',
            ],
            CURLOPT_TIMEOUT => 15,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);

        $raw = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        if ($raw === false) {
            return ['ok' => false, 'error' => "Resend network error: {$err}"];
        }
        $json = json_decode($raw, true);
        if ($code >= 200 && $code < 300 && is_array($json) && !empty($json['id'])) {
            return ['ok' => true, 'messageId' => (string) $json['id']];
        }
        return ['ok' => false, 'error' => (string) ($json['message'] ?? "Resend HTTP {$code}")];
    }

    public static function renderBrandedHtml(string $studioName, string $headline, string $bodyText, ?string $ctaUrl = null, ?string $ctaLabel = null): string
    {
        $esc = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $paragraphs = array_map(
            static fn(string $p): string => '<p style="margin:0 0 14px;line-height:1.65;color:#342B29;">' . nl2br($esc(trim($p))) . '</p>',
            array_filter(preg_split('/\n{2,}/', $bodyText) ?: [])
        );
        $ctaHtml = ($ctaUrl && $ctaLabel)
            ? '<p style="margin:24px 0 8px;"><a href="' . $esc($ctaUrl) . '" style="display:inline-block;background:#342B29;color:#FAF7F2;text-decoration:none;padding:12px 24px;border-radius:999px;font-size:13px;letter-spacing:1px;">' . $esc($ctaLabel) . '</a></p>'
            : '';

        return '<!DOCTYPE html><html><body style="margin:0;padding:28px 16px;background:#FAF7F2;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;">'
            . '<div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #EAD4D5;border-radius:20px;padding:32px;">'
            . '<p style="margin:0 0 6px;text-transform:uppercase;letter-spacing:2px;font-size:11px;color:#C5A059;">' . $esc($studioName) . '</p>'
            . '<h1 style="margin:0 0 20px;font-family:Georgia,serif;font-weight:normal;font-size:26px;color:#342B29;">' . $esc($headline) . '</h1>'
            . implode('', $paragraphs)
            . $ctaHtml
            . '<hr style="border:none;border-top:1px solid #F0E6DC;margin:28px 0 14px;" />'
            . '<p style="margin:0;font-size:12px;color:#8D7E7A;">' . $esc($studioName) . ' &middot; Make a little time for you.</p>'
            . '</div></body></html>';
    }

    /** @param array<string, mixed> $job */
    public static function enqueueJob(array $job): void
    {
        $pdo = Database::pdo();
        $stmt = $pdo->prepare("
            INSERT IGNORE INTO notification_jobs
              (idempotency_key, booking_id, template_key, audience, recipient_email, recipient_name, subject, html_body, status, scheduled_for)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)
        ");
        $stmt->execute([
            $job['idempotencyKey'],
            $job['bookingId'] ?? null,
            $job['templateKey'],
            $job['audience'] ?? 'client',
            $job['recipientEmail'],
            $job['recipientName'] ?? null,
            $job['subject'],
            $job['htmlBody'],
            $job['scheduledFor'] ?? Database::utcNow(),
        ]);
    }

    /** @param array<string, mixed> $booking */
    public static function queueBookingConfirmedNotifications(array $booking, int $attemptId, string $origin): void
    {
        $pdo = Database::pdo();
        $settings = $pdo->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];
        $studioName = (string) ($settings['studio_name'] ?? 'The Cuteticle Co.');
        $firstName = $booking['first_name'] ?: explode(' ', (string) $booking['client_name'])[0];
        $paidTtd = number_format(((int) $booking['amount_paid_cents']) / 100, 2);
        $totalCents = $booking['total_price_amount'] ? (int) round(((float) $booking['total_price_amount']) * 100) : (int) $booking['required_amount_cents'];
        $balCents = max(0, $totalCents - (int) $booking['amount_paid_cents']);

        $details = "Booking Reference: {$booking['booking_reference']}\n"
            . "Service: {$booking['service_name']}\n"
            . "Date & Time: {$booking['preferred_date']} · {$booking['preferred_time_window']}\n"
            . "Amount Paid: {$booking['currency']} {$paidTtd} ({$booking['payment_method']})\n"
            . (!empty($booking['receipt_number']) ? "Receipt Number: {$booking['receipt_number']}\n" : '')
            . ($balCents > 0 ? "Remaining Balance: {$booking['currency']} " . number_format($balCents / 100, 2) . "\n" : '');

        $manageUrl = !empty($booking['management_token']) ? rtrim($origin, '/') . '/booking/' . $booking['management_token'] : null;

        $body = "Hi {$firstName},\n\nThank you for making a little time for yourself!\n\n"
            . "Your payment has been successfully received, and your appointment at {$studioName} is officially confirmed.\n\n"
            . "{$details}\nWe look forward to welcoming you and helping you look and feel your best.\n\nWith love,\n{$studioName}";

        self::enqueueJob([
            'idempotencyKey' => "booking_confirmed:{$booking['id']}:attempt:{$attemptId}",
            'bookingId' => (int) $booking['id'],
            'templateKey' => 'booking_confirmed',
            'audience' => 'client',
            'recipientEmail' => $booking['client_email'],
            'recipientName' => $booking['client_name'],
            'subject' => "Your appointment is confirmed! — {$studioName}",
            'htmlBody' => self::renderBrandedHtml($studioName, 'Your appointment is confirmed!', $body, $manageUrl, 'Manage Appointment'),
        ]);

        // Schedule reminder before appointment if enabled
        if (!empty($settings['email_reminders_enabled']) && !empty($booking['start_at'])) {
            $hoursBefore = max(1, (int) ($settings['reminder_hours_before'] ?? 24));
            $startDt = new DateTimeImmutable($booking['start_at'], new DateTimeZone('UTC'));
            $remindDt = $startDt->modify("-{$hoursBefore} hours");
            if ($remindDt > new DateTimeImmutable('now', new DateTimeZone('UTC'))) {
                self::enqueueJob([
                    'idempotencyKey' => "booking_reminder:{$booking['id']}:{$booking['start_at']}",
                    'bookingId' => (int) $booking['id'],
                    'templateKey' => 'booking_reminder',
                    'audience' => 'client',
                    'recipientEmail' => $booking['client_email'],
                    'recipientName' => $booking['client_name'],
                    'subject' => "A gentle reminder for your upcoming visit — {$studioName}",
                    'htmlBody' => self::renderBrandedHtml($studioName, 'Appointment Reminder', "Hi {$firstName},\n\nWe look forward to welcoming you soon.\n\n{$details}", $manageUrl, 'View Appointment'),
                    'scheduledFor' => $remindDt->format('Y-m-d H:i:s.000'),
                ]);
            }
        }

        // Notify studio admin
        $adminEmail = $settings['admin_notification_email'] ?: ($settings['contact_email'] ?? '');
        if ($adminEmail !== '') {
            self::enqueueJob([
                'idempotencyKey' => "admin_new_booking:{$booking['id']}:attempt:{$attemptId}",
                'bookingId' => (int) $booking['id'],
                'templateKey' => 'admin_new_booking',
                'audience' => 'admin',
                'recipientEmail' => $adminEmail,
                'recipientName' => (string) ($settings['founder_name'] ?? 'Diana Singh'),
                'subject' => "New Confirmed Booking — {$booking['client_name']} ({$booking['service_name']})",
                'htmlBody' => self::renderBrandedHtml($studioName, 'New Verified Booking', $details, rtrim($origin, '/') . '/admin', 'Open Studio Admin'),
            ]);
        }
    }

    /** @param array<string, mixed> $booking */
    public static function alertAdminPaymentIssue(array $booking, string $subject, string $message): void
    {
        $pdo = Database::pdo();
        $settings = $pdo->query("SELECT * FROM studio_settings LIMIT 1")->fetch() ?: [];
        $adminEmail = $settings['admin_notification_email'] ?: ($settings['contact_email'] ?? '');
        if ($adminEmail === '') {
            return;
        }
        $studioName = (string) ($settings['studio_name'] ?? 'The Cuteticle Co.');
        self::enqueueJob([
            'idempotencyKey' => 'admin_alert:' . $booking['id'] . ':' . substr(sha1($subject . $message), 0, 12),
            'bookingId' => (int) $booking['id'],
            'templateKey' => 'admin_new_booking',
            'audience' => 'admin',
            'recipientEmail' => $adminEmail,
            'recipientName' => (string) ($settings['founder_name'] ?? 'Diana Singh'),
            'subject' => $subject,
            'htmlBody' => self::renderBrandedHtml($studioName, $subject, $message),
        ]);
    }

    /** @return array{processed: int, sent: int, failed: int} */
    public static function processDueJobs(int $limit = 20): array
    {
        $pdo = Database::pdo();
        $now = Database::utcNow();

        $stmt = $pdo->prepare("
            SELECT * FROM notification_jobs
            WHERE (status = 'scheduled' OR (status = 'failed' AND attempts < 3))
              AND scheduled_for <= ?
            ORDER BY scheduled_for ASC
            LIMIT ?
        ");
        $stmt->bindValue(1, $now);
        $stmt->bindValue(2, $limit, \PDO::PARAM_INT);
        $stmt->execute();
        $jobs = $stmt->fetchAll();

        $processed = 0;
        $sent = 0;
        $failed = 0;

        foreach ($jobs as $job) {
            $claim = $pdo->prepare("UPDATE notification_jobs SET status = 'processing', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status IN ('scheduled', 'failed')");
            $claim->execute([$now, (int) $job['id']]);
            if ($claim->rowCount() === 0) {
                continue;
            }
            $processed++;
            $res = self::sendViaResend((string) $job['recipient_email'], (string) $job['subject'], (string) $job['html_body']);
            if ($res['ok']) {
                $pdo->prepare("UPDATE notification_jobs SET status = 'sent', provider_message_id = ?, sent_at = ?, last_error = NULL, updated_at = ? WHERE id = ?")
                    ->execute([$res['messageId'] ?? null, Database::utcNow(), Database::utcNow(), (int) $job['id']]);
                $sent++;
            } else {
                $retryAt = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->modify('+10 minutes')->format('Y-m-d H:i:s.000');
                $pdo->prepare("UPDATE notification_jobs SET status = 'failed', last_error = ?, scheduled_for = ?, updated_at = ? WHERE id = ?")
                    ->execute([$res['error'] ?? 'Unknown error', $retryAt, Database::utcNow(), (int) $job['id']]);
                $failed++;
            }
        }

        return ['processed' => $processed, 'sent' => $sent, 'failed' => $failed];
    }
}
