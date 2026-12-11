<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\Http;

final class Router
{
    public static function dispatch(): never
    {
        try {
            $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
            $uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
            $path = preg_replace('#^/api#', '', $uri) ?: '/';
            $path = rtrim($path, '/') ?: '/';

            // Health & SEO
            if ($method === 'GET' && $path === '/healthz') HealthRoutes::healthz();
            if ($method === 'GET' && $path === '/sitemap.xml') HealthRoutes::sitemap();

            // Auth (Independent PHP Session + CSRF + TOTP 2FA)
            if ($method === 'GET' && $path === '/auth/me') AuthRoutes::me();
            if ($method === 'POST' && $path === '/auth/login') AuthRoutes::login();
            if ($method === 'POST' && $path === '/auth/logout') AuthRoutes::logout();
            if ($method === 'POST' && $path === '/auth/password-reset/request') AuthRoutes::requestReset();
            if ($method === 'POST' && $path === '/auth/password-reset/confirm') AuthRoutes::confirmReset();
            if ($method === 'POST' && $path === '/auth/2fa/setup') AuthRoutes::totpSetup();
            if ($method === 'POST' && $path === '/auth/2fa/enable') AuthRoutes::totpEnable();
            if ($method === 'POST' && $path === '/auth/2fa/disable') AuthRoutes::totpDisable();

            // Studio settings
            if ($method === 'GET' && $path === '/studio-settings') StudioRoutes::get();
            if ($method === 'PATCH' && $path === '/studio-settings') StudioRoutes::update();

            // Service categories
            if ($method === 'GET' && $path === '/service-categories') ServiceRoutes::listCategories();
            if ($method === 'POST' && $path === '/service-categories') ServiceRoutes::createCategory();
            if ($method === 'PATCH' && preg_match('#^/service-categories/(\d+)$#', $path, $m)) ServiceRoutes::updateCategory((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/service-categories/(\d+)$#', $path, $m)) ServiceRoutes::deleteCategory((int) $m[1]);

            // Services
            if ($method === 'GET' && $path === '/services') ServiceRoutes::list();
            if ($method === 'POST' && $path === '/services') ServiceRoutes::create();
            if ($method === 'POST' && $path === '/services/reorder') ServiceRoutes::reorder();
            if ($method === 'GET' && preg_match('#^/services/(\d+)$#', $path, $m)) ServiceRoutes::get((int) $m[1]);
            if ($method === 'PATCH' && preg_match('#^/services/(\d+)$#', $path, $m)) ServiceRoutes::update((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/services/(\d+)$#', $path, $m)) ServiceRoutes::delete((int) $m[1]);

            // Staff & Blocked times
            if ($method === 'GET' && $path === '/staff') BookingRoutes::listStaff();
            if ($method === 'GET' && $path === '/blocked-times') BookingRoutes::listBlocked();
            if ($method === 'POST' && $path === '/blocked-times') BookingRoutes::createBlocked();
            if ($method === 'DELETE' && preg_match('#^/blocked-times/(\d+)$#', $path, $m)) BookingRoutes::deleteBlocked((int) $m[1]);

            // Booking availability & customer self-service
            if ($method === 'GET' && $path === '/bookings/availability') BookingRoutes::availability();
            if ($method === 'GET' && preg_match('#^/bookings/manage/([a-f0-9]+)$#i', $path, $m)) BookingRoutes::getManaged($m[1]);
            if ($method === 'GET' && preg_match('#^/bookings/manage/([a-f0-9]+)/calendar\.ics$#i', $path, $m)) BookingRoutes::calendarIcs($m[1]);
            if ($method === 'POST' && preg_match('#^/bookings/manage/([a-f0-9]+)/cancel$#i', $path, $m)) BookingRoutes::cancelManaged($m[1]);
            if ($method === 'POST' && preg_match('#^/bookings/manage/([a-f0-9]+)/reschedule$#i', $path, $m)) BookingRoutes::rescheduleManaged($m[1]);
            if ($method === 'POST' && preg_match('#^/bookings/manage/([a-f0-9]+)/retry-payment$#i', $path, $m)) PaymentRoutes::retry($m[1]);

            // PayWise Reservation, Verification, Receipt, Callbacks & Admin Payments
            if ($method === 'GET' && $path === '/payments/config') PaymentRoutes::config();
            if ($method === 'POST' && $path === '/bookings/reserve') PaymentRoutes::reserve();
            if ($method === 'GET' && preg_match('#^/bookings/payment-status/([a-f0-9]+)$#i', $path, $m)) PaymentRoutes::status($m[1]);
            if ($method === 'GET' && preg_match('#^/bookings/receipt/([a-f0-9]+)$#i', $path, $m)) PaymentRoutes::receipt($m[1]);
            if ($method === 'POST' && $path === '/payments/paywise/callback') PaymentRoutes::inbound('callback');
            if ($method === 'POST' && $path === '/payments/paywise/notify') PaymentRoutes::inbound('notify');
            if ($method === 'GET' && $path === '/admin/payments') PaymentRoutes::adminList();
            if ($method === 'GET' && $path === '/admin/payments/export.csv') PaymentRoutes::adminExportCsv();
            if ($method === 'POST' && $path === '/admin/payments/reconcile-all') PaymentRoutes::adminReconcileAll();
            if ($method === 'POST' && preg_match('#^/admin/payments/(\d+)/reconcile$#', $path, $m)) PaymentRoutes::adminReconcile((int) $m[1]);
            if ($method === 'POST' && preg_match('#^/admin/payments/(\d+)/refunds$#', $path, $m)) PaymentRoutes::adminRefund((int) $m[1]);

            // Admin & Public bookings
            if ($method === 'GET' && $path === '/bookings') BookingRoutes::adminList();
            if ($method === 'POST' && $path === '/bookings') BookingRoutes::createPublic();
            if ($method === 'POST' && $path === '/admin/bookings') BookingRoutes::adminCreate();
            if ($method === 'PATCH' && preg_match('#^/bookings/(\d+)$#', $path, $m)) BookingRoutes::adminUpdate((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/bookings/(\d+)$#', $path, $m)) BookingRoutes::adminDelete((int) $m[1]);

            // Admin clients
            if ($method === 'GET' && $path === '/admin/clients') ClientRoutes::list();
            if ($method === 'POST' && $path === '/admin/clients') ClientRoutes::create();
            if ($method === 'GET' && preg_match('#^/admin/clients/(\d+)$#', $path, $m)) ClientRoutes::get((int) $m[1]);
            if ($method === 'PATCH' && preg_match('#^/admin/clients/(\d+)$#', $path, $m)) ClientRoutes::update((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/admin/clients/(\d+)$#', $path, $m)) ClientRoutes::delete((int) $m[1]);

            // Content: Gallery, Reviews, FAQs, Promotions, Instagram, Inquiries, Newsletter
            if ($method === 'GET' && $path === '/gallery') ContentRoutes::listGallery();
            if ($method === 'POST' && $path === '/gallery') ContentRoutes::createGallery();
            if ($method === 'POST' && $path === '/gallery/reorder') ContentRoutes::reorderGallery();
            if ($method === 'PATCH' && preg_match('#^/gallery/(\d+)$#', $path, $m)) ContentRoutes::updateGallery((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/gallery/(\d+)$#', $path, $m)) ContentRoutes::deleteGallery((int) $m[1]);

            if ($method === 'GET' && $path === '/reviews') ContentRoutes::listReviews();
            if ($method === 'POST' && $path === '/reviews') ContentRoutes::createReview();
            if ($method === 'PATCH' && preg_match('#^/reviews/(\d+)$#', $path, $m)) ContentRoutes::updateReview((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/reviews/(\d+)$#', $path, $m)) ContentRoutes::deleteReview((int) $m[1]);

            if ($method === 'GET' && $path === '/faqs') ContentRoutes::listFaqs();
            if ($method === 'POST' && $path === '/faqs') ContentRoutes::createFaq();
            if ($method === 'POST' && $path === '/faqs/reorder') ContentRoutes::reorderFaqs();
            if ($method === 'PATCH' && preg_match('#^/faqs/(\d+)$#', $path, $m)) ContentRoutes::updateFaq((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/faqs/(\d+)$#', $path, $m)) ContentRoutes::deleteFaq((int) $m[1]);

            if ($method === 'GET' && $path === '/promotions') ContentRoutes::listPromotions();
            if ($method === 'POST' && $path === '/promotions') ContentRoutes::createPromotion();
            if ($method === 'PATCH' && preg_match('#^/promotions/(\d+)$#', $path, $m)) ContentRoutes::updatePromotion((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/promotions/(\d+)$#', $path, $m)) ContentRoutes::deletePromotion((int) $m[1]);

            if ($method === 'GET' && $path === '/instagram-posts') ContentRoutes::listInstagram();
            if ($method === 'POST' && $path === '/instagram-posts') ContentRoutes::createInstagram();
            if ($method === 'PATCH' && preg_match('#^/instagram-posts/(\d+)$#', $path, $m)) ContentRoutes::updateInstagram((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/instagram-posts/(\d+)$#', $path, $m)) ContentRoutes::deleteInstagram((int) $m[1]);

            if ($method === 'GET' && $path === '/inquiries') ContentRoutes::listInquiries();
            if ($method === 'POST' && $path === '/inquiries') ContentRoutes::createInquiry();
            if ($method === 'PATCH' && preg_match('#^/inquiries/(\d+)$#', $path, $m)) ContentRoutes::updateInquiry((int) $m[1]);
            if ($method === 'DELETE' && preg_match('#^/inquiries/(\d+)$#', $path, $m)) ContentRoutes::deleteInquiry((int) $m[1]);

            if ($method === 'POST' && $path === '/newsletter/subscribe') ContentRoutes::newsletterSubscribe();
            if ($method === 'POST' && $path === '/newsletter/unsubscribe') ContentRoutes::newsletterUnsubscribe();
            if ($method === 'GET' && $path === '/admin/newsletter/subscribers') ContentRoutes::listNewsletter();
            if ($method === 'DELETE' && preg_match('#^/admin/newsletter/subscribers/(\d+)$#', $path, $m)) ContentRoutes::deleteNewsletter((int) $m[1]);

            // Notifications
            if ($method === 'GET' && $path === '/admin/notifications/status') NotificationRoutes::status();
            if ($method === 'GET' && $path === '/admin/notifications/templates') NotificationRoutes::listTemplates();
            if ($method === 'PATCH' && preg_match('#^/admin/notifications/templates/([a-z0-9_]+)$#i', $path, $m)) NotificationRoutes::updateTemplate($m[1]);
            if ($method === 'GET' && $path === '/admin/notifications/logs') NotificationRoutes::logs();
            if ($method === 'GET' && $path === '/admin/notifications/jobs') NotificationRoutes::logs();
            if ($method === 'POST' && preg_match('#^/admin/notifications/jobs/(\d+)/retry$#', $path, $m)) NotificationRoutes::retry((int) $m[1]);
            if ($method === 'POST' && $path === '/admin/notifications/test') NotificationRoutes::sendTest();
            if ($method === 'POST' && $path === '/admin/notifications/process-due') NotificationRoutes::processDue();

            // Admin summary, reports & audit logs
            if ($method === 'GET' && $path === '/admin/summary') AdminRoutes::summary();
            if ($method === 'GET' && $path === '/admin/reports') AdminRoutes::reports();
            if ($method === 'GET' && $path === '/admin/reports/export.csv') AdminRoutes::exportCsv();
            if ($method === 'GET' && $path === '/admin/audit-logs') AdminRoutes::auditLogs();

            // Local Private Storage
            if ($method === 'POST' && $path === '/storage/upload') StorageRoutes::upload();
            if ($method === 'POST' && $path === '/storage/uploads/request-url') StorageRoutes::requestUploadUrl();
            if ($method === 'PUT' && $path === '/storage/uploads/put') StorageRoutes::putSignedUpload();
            if ($method === 'GET' && preg_match('#^/storage/objects/(.+)$#', $path, $m)) StorageRoutes::serve($m[1]);

            Http::error('API endpoint not found.', 404);
        } catch (\Throwable $e) {
            error_log('[Cuteticle API] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
            Http::error('An unexpected server error occurred.', 500);
        }
    }
}
