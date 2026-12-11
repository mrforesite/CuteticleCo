<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\Database;
use Cuteticle\Http;
use Cuteticle\PayWiseClient;

final class StudioRoutes
{
    /** @param array<string, mixed> $row */
    public static function format(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'studioName' => $row['studio_name'],
            'founderName' => $row['founder_name'],
            'founderBio' => $row['founder_bio'],
            'founderPhotoPath' => $row['founder_photo_path'],
            'heroHeadline' => $row['hero_headline'],
            'heroSubheadline' => $row['hero_subheadline'],
            'heroImageUrl' => $row['hero_image_url'],
            'announcementEnabled' => (bool) $row['announcement_enabled'],
            'announcementText' => $row['announcement_text'],
            'announcementLink' => $row['announcement_link'],
            'tagline' => $row['tagline'],
            'aboutSummary' => $row['about_summary'],
            'logoObjectPath' => $row['logo_object_path'],
            'instagramUrl' => $row['instagram_url'],
            'contactEmail' => $row['contact_email'],
            'contactPhone' => $row['contact_phone'],
            'whatsappNumber' => $row['whatsapp_number'],
            'address' => $row['address'],
            'googleMapsEmbedUrl' => $row['google_maps_embed_url'],
            'bookingPolicyNote' => $row['booking_policy_note'],
            'privacyPolicyNote' => $row['privacy_policy_note'],
            'defaultCurrency' => $row['default_currency'] ?: 'TTD',
            'timezone' => $row['timezone'] ?: 'America/Port_of_Spain',
            'onlineBookingsEnabled' => (bool) $row['online_bookings_enabled'],
            'autoConfirmBookings' => (bool) $row['auto_confirm_bookings'],
            'allowCancellationRequests' => (bool) $row['allow_cancellation_requests'],
            'allowRescheduleRequests' => (bool) $row['allow_reschedule_requests'],
            'emailRemindersEnabled' => (bool) $row['email_reminders_enabled'],
            'reminderHoursBefore' => (int) $row['reminder_hours_before'],
            'thankYouHoursAfter' => (int) $row['thank_you_hours_after'],
            'adminNotificationEmail' => $row['admin_notification_email'],
            'newsletterEnabled' => (bool) $row['newsletter_enabled'],
            'whatsappDefaultMessage' => $row['whatsapp_default_message'],
            'depositRequired' => (bool) $row['deposit_required'],
            'depositPercentage' => $row['deposit_percentage'] !== null ? (int) $row['deposit_percentage'] : null,
            'depositFixedAmount' => $row['deposit_fixed_amount'] !== null ? (float) $row['deposit_fixed_amount'] : null,
            'depositInstructions' => $row['deposit_instructions'],
            'bufferMinutes' => (int) $row['buffer_minutes'],
            'slotIntervalMinutes' => (int) $row['slot_interval_minutes'],
            'reservationHoldMinutes' => (int) $row['reservation_hold_minutes'],
            'minBookingNoticeHours' => (int) $row['min_booking_notice_hours'],
            'cancellationWindowHours' => (int) $row['cancellation_window_hours'],
            'maxAdvanceBookingDays' => (int) $row['max_advance_booking_days'],
            'paymentGatewayProvider' => $row['payment_gateway_provider'],
            'onlinePaymentsEnabled' => (bool) $row['online_payments_enabled'],
            'paymentGatewayConfigured' => PayWiseClient::isConfigured(),
            'businessHours' => is_string($row['business_hours']) ? (json_decode($row['business_hours'], true) ?: []) : [],
            'dailyBreaks' => is_string($row['daily_breaks']) ? (json_decode($row['daily_breaks'], true) ?: []) : [],
            'updatedAt' => Database::toIsoUtc($row['updated_at']),
        ];
    }

    public static function get(): never
    {
        $row = Database::pdo()->query("SELECT * FROM studio_settings LIMIT 1")->fetch();
        if (!$row) {
            Http::error('Studio settings not initialized.', 500);
        }
        Http::json(self::format($row));
    }

    public static function update(): never
    {
        $admin = Auth::requireAdmin(true);
        $body = Http::jsonBody();

        $map = [
            'studioName' => 'studio_name',
            'founderName' => 'founder_name',
            'founderBio' => 'founder_bio',
            'founderPhotoPath' => 'founder_photo_path',
            'heroHeadline' => 'hero_headline',
            'heroSubheadline' => 'hero_subheadline',
            'heroImageUrl' => 'hero_image_url',
            'announcementEnabled' => 'announcement_enabled',
            'announcementText' => 'announcement_text',
            'announcementLink' => 'announcement_link',
            'tagline' => 'tagline',
            'aboutSummary' => 'about_summary',
            'logoObjectPath' => 'logo_object_path',
            'instagramUrl' => 'instagram_url',
            'contactEmail' => 'contact_email',
            'contactPhone' => 'contact_phone',
            'whatsappNumber' => 'whatsapp_number',
            'address' => 'address',
            'googleMapsEmbedUrl' => 'google_maps_embed_url',
            'bookingPolicyNote' => 'booking_policy_note',
            'privacyPolicyNote' => 'privacy_policy_note',
            'defaultCurrency' => 'default_currency',
            'timezone' => 'timezone',
            'onlineBookingsEnabled' => 'online_bookings_enabled',
            'autoConfirmBookings' => 'auto_confirm_bookings',
            'allowCancellationRequests' => 'allow_cancellation_requests',
            'allowRescheduleRequests' => 'allow_reschedule_requests',
            'emailRemindersEnabled' => 'email_reminders_enabled',
            'reminderHoursBefore' => 'reminder_hours_before',
            'thankYouHoursAfter' => 'thank_you_hours_after',
            'adminNotificationEmail' => 'admin_notification_email',
            'newsletterEnabled' => 'newsletter_enabled',
            'whatsappDefaultMessage' => 'whatsapp_default_message',
            'depositRequired' => 'deposit_required',
            'depositPercentage' => 'deposit_percentage',
            'depositFixedAmount' => 'deposit_fixed_amount',
            'depositInstructions' => 'deposit_instructions',
            'bufferMinutes' => 'buffer_minutes',
            'slotIntervalMinutes' => 'slot_interval_minutes',
            'reservationHoldMinutes' => 'reservation_hold_minutes',
            'minBookingNoticeHours' => 'min_booking_notice_hours',
            'cancellationWindowHours' => 'cancellation_window_hours',
            'maxAdvanceBookingDays' => 'max_advance_booking_days',
            'paymentGatewayProvider' => 'payment_gateway_provider',
            'onlinePaymentsEnabled' => 'online_payments_enabled',
            'businessHours' => 'business_hours',
            'dailyBreaks' => 'daily_breaks',
        ];

        $sets = [];
        $params = [];
        foreach ($map as $camel => $col) {
            if (!array_key_exists($camel, $body)) {
                continue;
            }
            $val = $body[$camel];
            if ($col === 'business_hours' || $col === 'daily_breaks') {
                $val = json_encode(is_array($val) ? $val : []);
            } elseif (is_bool($val)) {
                $val = $val ? 1 : 0;
            }
            $sets[] = "`{$col}` = ?";
            $params[] = $val;
        }

        if ($sets) {
            $sql = 'UPDATE studio_settings SET ' . implode(', ', $sets) . ' WHERE id = 1';
            Database::pdo()->prepare($sql)->execute($params);
            AuditLog::record($admin, 'settings.update', 'studio_settings', 1, 'Updated studio settings');
        }

        $fresh = Database::pdo()->query("SELECT * FROM studio_settings WHERE id = 1 LIMIT 1")->fetch();
        Http::json(self::format($fresh));
    }
}
