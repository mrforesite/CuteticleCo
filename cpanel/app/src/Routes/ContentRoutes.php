<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\Database;
use Cuteticle\Http;
use Cuteticle\RateLimiter;

final class ContentRoutes
{
    /* -------- GALLERY -------- */
    public static function listGallery(): never
    {
        $rows = Database::pdo()->query("SELECT * FROM gallery_items ORDER BY sort_order ASC, id DESC")->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'title' => $r['title'],
            'altText' => $r['alt_text'],
            'category' => $r['category'],
            'caption' => $r['caption'],
            'imageUrl' => $r['image_url'],
            'isFeatured' => (bool) $r['is_featured'],
            'sortOrder' => (int) $r['sort_order'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    public static function createGallery(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        if (empty($b['title']) || empty($b['imageUrl']) || empty($b['category'])) {
            Http::error('Title, category, and image URL are required.', 400);
        }
        Database::pdo()->prepare("
            INSERT INTO gallery_items (title, alt_text, category, caption, image_url, is_featured, sort_order)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ")->execute([
            $b['title'], $b['altText'] ?? null, $b['category'], $b['caption'] ?? null,
            $b['imageUrl'], !empty($b['isFeatured']) ? 1 : 0, (int) ($b['sortOrder'] ?? 0),
        ]);
        $id = (int) Database::pdo()->lastInsertId();
        AuditLog::record($admin, 'gallery.create', 'gallery_item', $id, "Added gallery item {$b['title']}");
        $r = Database::pdo()->query("SELECT * FROM gallery_items WHERE id = {$id}")->fetch();
        Http::json(['id' => (int) $r['id'], 'title' => $r['title'], 'imageUrl' => $r['image_url'], 'category' => $r['category']], 201);
    }

    public static function updateGallery(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        self::genericPatch('gallery_items', $id, $b, [
            'title' => 'title', 'altText' => 'alt_text', 'category' => 'category',
            'caption' => 'caption', 'imageUrl' => 'image_url', 'isFeatured' => 'is_featured', 'sortOrder' => 'sort_order',
        ]);
        AuditLog::record($admin, 'gallery.update', 'gallery_item', $id, "Updated gallery item #{$id}");
        Http::json(['ok' => true, 'id' => $id]);
    }

    public static function reorderGallery(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $ids = is_array($b['orderedIds'] ?? null) ? $b['orderedIds'] : (is_array($b['ids'] ?? null) ? $b['ids'] : []);
        $pdo = Database::pdo();
        $stmt = $pdo->prepare("UPDATE gallery_items SET sort_order = ? WHERE id = ?");
        foreach (array_values($ids) as $idx => $id) {
            $stmt->execute([$idx, (int) $id]);
        }
        AuditLog::record($admin, 'gallery.reorder', 'gallery_image', null, 'Reordered gallery images');
        Http::json(['reordered' => true]);
    }

    public static function deleteGallery(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM gallery_items WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'gallery.delete', 'gallery_item', $id, "Deleted gallery item #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    /* -------- REVIEWS -------- */
    public static function listReviews(): never
    {
        $onlyPub = ($_GET['publishedOnly'] ?? '') === 'true';
        $sql = 'SELECT * FROM client_reviews' . ($onlyPub ? ' WHERE is_published = 1' : '') . ' ORDER BY id DESC';
        $rows = Database::pdo()->query($sql)->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'clientName' => $r['client_name'],
            'serviceCategory' => $r['service_category'],
            'rating' => (int) $r['rating'],
            'quote' => $r['quote'],
            'isPublished' => (bool) $r['is_published'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    public static function createReview(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        Database::pdo()->prepare("INSERT INTO client_reviews (client_name, service_category, rating, quote, is_published) VALUES (?, ?, ?, ?, ?)")
            ->execute([$b['clientName'] ?? '', $b['serviceCategory'] ?? null, (int) ($b['rating'] ?? 5), $b['quote'] ?? '', !isset($b['isPublished']) || $b['isPublished'] ? 1 : 0]);
        $id = (int) Database::pdo()->lastInsertId();
        AuditLog::record($admin, 'review.create', 'review', $id, "Created review #{$id}");
        Http::json(['id' => $id], 201);
    }

    public static function updateReview(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        self::genericPatch('client_reviews', $id, Http::jsonBody(), [
            'clientName' => 'client_name', 'serviceCategory' => 'service_category', 'rating' => 'rating', 'quote' => 'quote', 'isPublished' => 'is_published',
        ]);
        AuditLog::record($admin, 'review.update', 'review', $id, "Updated review #{$id}");
        Http::json(['ok' => true, 'id' => $id]);
    }

    public static function deleteReview(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM client_reviews WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'review.delete', 'review', $id, "Deleted review #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    /* -------- FAQS -------- */
    public static function listFaqs(): never
    {
        $onlyPub = ($_GET['publishedOnly'] ?? '') === 'true';
        $sql = 'SELECT * FROM studio_faqs' . ($onlyPub ? ' WHERE is_published = 1' : '') . ' ORDER BY sort_order ASC, id ASC';
        $rows = Database::pdo()->query($sql)->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'question' => $r['question'],
            'answer' => $r['answer'],
            'category' => $r['category'],
            'isPublished' => (bool) $r['is_published'],
            'sortOrder' => (int) $r['sort_order'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    public static function createFaq(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        Database::pdo()->prepare("INSERT INTO studio_faqs (question, answer, category, is_published, sort_order) VALUES (?, ?, ?, ?, ?)")
            ->execute([$b['question'] ?? '', $b['answer'] ?? null, $b['category'] ?? 'General', !empty($b['isPublished']) ? 1 : 0, (int) ($b['sortOrder'] ?? 0)]);
        $id = (int) Database::pdo()->lastInsertId();
        AuditLog::record($admin, 'faq.create', 'faq', $id, "Created FAQ #{$id}");
        Http::json(['id' => $id], 201);
    }

    public static function updateFaq(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        self::genericPatch('studio_faqs', $id, Http::jsonBody(), [
            'question' => 'question', 'answer' => 'answer', 'category' => 'category', 'isPublished' => 'is_published', 'sortOrder' => 'sort_order',
        ]);
        AuditLog::record($admin, 'faq.update', 'faq', $id, "Updated FAQ #{$id}");
        Http::json(['ok' => true, 'id' => $id]);
    }

    public static function reorderFaqs(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $ids = is_array($b['orderedIds'] ?? null) ? $b['orderedIds'] : (is_array($b['ids'] ?? null) ? $b['ids'] : []);
        $pdo = Database::pdo();
        $stmt = $pdo->prepare("UPDATE studio_faqs SET sort_order = ? WHERE id = ?");
        foreach (array_values($ids) as $idx => $id) {
            $stmt->execute([$idx, (int) $id]);
        }
        AuditLog::record($admin, 'faq.reorder', 'faq', null, 'Reordered FAQs');
        Http::json(['reordered' => true]);
    }

    public static function deleteFaq(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM studio_faqs WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'faq.delete', 'faq', $id, "Deleted FAQ #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    /* -------- PROMOTIONS -------- */
    public static function listPromotions(): never
    {
        $onlyPub = ($_GET['publishedOnly'] ?? '') === 'true';
        $sql = 'SELECT * FROM promotions' . ($onlyPub ? ' WHERE is_published = 1' : '') . ' ORDER BY id DESC';
        $rows = Database::pdo()->query($sql)->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'title' => $r['title'],
            'category' => $r['category'],
            'description' => $r['description'],
            'ctaLabel' => $r['cta_label'],
            'ctaLink' => $r['cta_link'],
            'startsAt' => $r['starts_at'],
            'endsAt' => $r['ends_at'],
            'showAsBanner' => (bool) $r['show_as_banner'],
            'isPublished' => (bool) $r['is_published'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    public static function createPromotion(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        Database::pdo()->prepare("INSERT INTO promotions (title, category, description, cta_label, cta_link, starts_at, ends_at, show_as_banner, is_published) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            ->execute([$b['title'] ?? '', $b['category'] ?? 'Seasonal Promotion', $b['description'] ?? '', $b['ctaLabel'] ?? null, $b['ctaLink'] ?? null, $b['startsAt'] ?? null, $b['endsAt'] ?? null, !empty($b['showAsBanner']) ? 1 : 0, !empty($b['isPublished']) ? 1 : 0]);
        $id = (int) Database::pdo()->lastInsertId();
        AuditLog::record($admin, 'promotion.create', 'promotion', $id, "Created promotion #{$id}");
        Http::json(['id' => $id], 201);
    }

    public static function updatePromotion(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        self::genericPatch('promotions', $id, Http::jsonBody(), [
            'title' => 'title', 'category' => 'category', 'description' => 'description', 'ctaLabel' => 'cta_label',
            'ctaLink' => 'cta_link', 'startsAt' => 'starts_at', 'endsAt' => 'ends_at', 'showAsBanner' => 'show_as_banner', 'isPublished' => 'is_published',
        ]);
        AuditLog::record($admin, 'promotion.update', 'promotion', $id, "Updated promotion #{$id}");
        Http::json(['ok' => true, 'id' => $id]);
    }

    public static function deletePromotion(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM promotions WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'promotion.delete', 'promotion', $id, "Deleted promotion #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    /* -------- INSTAGRAM -------- */
    public static function listInstagram(): never
    {
        $rows = Database::pdo()->query("SELECT * FROM instagram_posts ORDER BY sort_order ASC, id DESC")->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'imageUrl' => $r['image_url'],
            'caption' => $r['caption'],
            'postUrl' => $r['post_url'],
            'isPublished' => (bool) $r['is_published'],
            'sortOrder' => (int) $r['sort_order'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    public static function createInstagram(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        Database::pdo()->prepare("INSERT INTO instagram_posts (image_url, caption, post_url, is_published, sort_order) VALUES (?, ?, ?, ?, ?)")
            ->execute([$b['imageUrl'] ?? '', $b['caption'] ?? null, $b['postUrl'] ?? '', !isset($b['isPublished']) || $b['isPublished'] ? 1 : 0, (int) ($b['sortOrder'] ?? 0)]);
        $id = (int) Database::pdo()->lastInsertId();
        AuditLog::record($admin, 'instagram.create', 'instagram_post', $id, "Created Instagram post #{$id}");
        Http::json(['id' => $id], 201);
    }

    public static function updateInstagram(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        self::genericPatch('instagram_posts', $id, Http::jsonBody(), [
            'imageUrl' => 'image_url', 'caption' => 'caption', 'postUrl' => 'post_url', 'isPublished' => 'is_published', 'sortOrder' => 'sort_order',
        ]);
        AuditLog::record($admin, 'instagram.update', 'instagram_post', $id, "Updated Instagram post #{$id}");
        Http::json(['ok' => true, 'id' => $id]);
    }

    public static function deleteInstagram(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM instagram_posts WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'instagram.delete', 'instagram_post', $id, "Deleted Instagram post #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    /* -------- INQUIRIES -------- */
    public static function listInquiries(): never
    {
        Auth::requireAdmin();
        $rows = Database::pdo()->query("SELECT * FROM contact_inquiries ORDER BY created_at DESC")->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'name' => $r['name'],
            'email' => $r['email'],
            'phone' => $r['phone'],
            'category' => $r['category'],
            'subject' => $r['subject'],
            'message' => $r['message'],
            'status' => $r['status'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    public static function createInquiry(): never
    {
        RateLimiter::enforce('contact_inquiry', 8, 900);
        $b = Http::jsonBody();
        // Honeypot spam trap
        if (!empty($b['website']) || !empty($b['company'])) {
            Http::json(['id' => 0, 'status' => 'unread'], 201);
        }
        $name = trim((string) ($b['name'] ?? ''));
        $email = trim((string) ($b['email'] ?? ''));
        $subject = trim((string) ($b['subject'] ?? ''));
        $message = trim((string) ($b['message'] ?? ''));
        if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || $subject === '' || $message === '') {
            Http::error('Please complete all required enquiry fields.', 400);
        }
        Database::pdo()->prepare("INSERT INTO contact_inquiries (name, email, phone, category, subject, message) VALUES (?, ?, ?, ?, ?, ?)")
            ->execute([$name, $email, $b['phone'] ?? null, $b['category'] ?? 'General Enquiry', $subject, $message]);
        $id = (int) Database::pdo()->lastInsertId();
        Http::json(['id' => $id, 'status' => 'unread'], 201);
    }

    public static function updateInquiry(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        self::genericPatch('contact_inquiries', $id, Http::jsonBody(), ['status' => 'status']);
        AuditLog::record($admin, 'inquiry.update', 'inquiry', $id, "Updated enquiry #{$id}");
        Http::json(['ok' => true, 'id' => $id]);
    }

    public static function deleteInquiry(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM contact_inquiries WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'inquiry.delete', 'inquiry', $id, "Deleted enquiry #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    /* -------- NEWSLETTER -------- */
    public static function newsletterSubscribe(): never
    {
        RateLimiter::enforce('newsletter_sub', 8, 900);
        $b = Http::jsonBody();
        $email = strtolower(trim((string) ($b['email'] ?? '')));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || empty($b['marketingConsent'])) {
            Http::error('A valid email and explicit marketing consent are required.', 400);
        }
        $token = bin2hex(random_bytes(24));
        $consentText = (string) ($b['consentText'] ?? 'Opted in to receive occasional studio updates and offers from The Cuteticle Co.');
        Database::pdo()->prepare("
            INSERT INTO newsletter_subscribers (email, first_name, marketing_consent, consent_text, status, unsubscribe_token)
            VALUES (?, ?, 1, ?, 'subscribed', ?)
            ON DUPLICATE KEY UPDATE status = 'subscribed', marketing_consent = 1, unsubscribed_at = NULL
        ")->execute([$email, $b['firstName'] ?? null, $consentText, $token]);
        Http::json(['subscribed' => true], 201);
    }

    public static function newsletterUnsubscribe(): never
    {
        $b = Http::jsonBody();
        $token = trim((string) ($b['token'] ?? ''));
        if ($token === '') {
            Http::error('Unsubscribe token is required.', 400);
        }
        Database::pdo()->prepare("UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribed_at = ? WHERE unsubscribe_token = ?")
            ->execute([Database::utcNow(), $token]);
        Http::json(['unsubscribed' => true]);
    }

    public static function listNewsletter(): never
    {
        Auth::requireAdmin();
        $rows = Database::pdo()->query("SELECT * FROM newsletter_subscribers ORDER BY created_at DESC")->fetchAll();
        Http::json(array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'email' => $r['email'],
            'firstName' => $r['first_name'],
            'status' => $r['status'],
            'consentedAt' => Database::toIsoUtc($r['consented_at']),
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ], $rows));
    }

    public static function deleteNewsletter(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM newsletter_subscribers WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'newsletter.delete', 'newsletter_subscriber', $id, "Removed subscriber #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    /**
     * @param array<string, mixed> $body
     * @param array<string, string> $map
     */
    private static function genericPatch(string $table, int $id, array $body, array $map): void
    {
        $sets = [];
        $params = [];
        foreach ($map as $k => $col) {
            if (!array_key_exists($k, $body)) {
                continue;
            }
            $sets[] = "`{$col}` = ?";
            $params[] = is_bool($body[$k]) ? ($body[$k] ? 1 : 0) : $body[$k];
        }
        if ($sets) {
            $params[] = $id;
            Database::pdo()->prepare("UPDATE `{$table}` SET " . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
        }
    }
}
