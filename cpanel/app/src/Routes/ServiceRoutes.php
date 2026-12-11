<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\Database;
use Cuteticle\Http;

final class ServiceRoutes
{
    /** @param array<string, mixed> $r */
    public static function formatCategory(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'slug' => $r['slug'],
            'name' => $r['name'],
            'description' => $r['description'],
            'imageUrl' => $r['image_url'],
            'sortOrder' => (int) $r['sort_order'],
            'isActive' => (bool) $r['is_active'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ];
    }

    /** @param array<string, mixed> $r */
    public static function formatService(array $r): array
    {
        $bookingMode = $r['booking_mode'] === 'bookable' ? 'bookable' : 'informational';
        $priceAmt = $r['price_amount'] !== null ? (float) $r['price_amount'] : null;
        $dur = $r['duration_minutes'] !== null ? (int) $r['duration_minutes'] : null;
        $isBookable = $bookingMode === 'bookable'
            && $r['pricing_type'] !== 'on_request'
            && $priceAmt !== null && $priceAmt > 0
            && $dur !== null && $dur > 0;

        return [
            'id' => (int) $r['id'],
            'categoryId' => $r['category_id'] !== null ? (int) $r['category_id'] : null,
            'category' => $r['category'],
            'name' => $r['name'],
            'shortDescription' => $r['short_description'],
            'description' => $r['description'],
            'detailedDescription' => $r['detailed_description'],
            'featuredImageUrl' => $r['featured_image_url'],
            'pricingType' => $r['pricing_type'],
            'priceAmount' => $priceAmt,
            'currency' => $r['currency'] ?: 'TTD',
            'priceLabel' => $r['price_label'],
            'durationMinutes' => $dur,
            'preparationInstructions' => $r['preparation_instructions'],
            'aftercareInstructions' => $r['aftercare_instructions'],
            'addons' => is_string($r['addons']) ? (json_decode($r['addons'], true) ?: []) : [],
            'bookingMode' => $bookingMode,
            'bookingAvailabilityNote' => $r['booking_availability_note'],
            'isBookable' => $isBookable,
            'isFeatured' => (bool) $r['is_featured'],
            'isActive' => (bool) $r['is_active'],
            'sortOrder' => (int) $r['sort_order'],
            'createdAt' => Database::toIsoUtc($r['created_at']),
        ];
    }

    public static function listCategories(): never
    {
        $rows = Database::pdo()->query("SELECT * FROM service_categories ORDER BY sort_order ASC, id ASC")->fetchAll();
        Http::json(array_map([self::class, 'formatCategory'], $rows));
    }

    public static function createCategory(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $name = trim((string) ($b['name'] ?? ''));
        $desc = trim((string) ($b['description'] ?? ''));
        if ($name === '') {
            Http::error('Category name is required.', 400);
        }
        $slug = trim((string) ($b['slug'] ?? '')) ?: strtolower(trim(preg_replace('/[^a-z0-9]+/i', '-', $name) ?? '', '-'));
        $stmt = Database::pdo()->prepare("
            INSERT INTO service_categories (slug, name, description, image_url, sort_order, is_active)
            VALUES (?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([
            $slug,
            $name,
            $desc,
            $b['imageUrl'] ?? null,
            (int) ($b['sortOrder'] ?? 0),
            !isset($b['isActive']) || $b['isActive'] ? 1 : 0,
        ]);
        $id = (int) Database::pdo()->lastInsertId();
        AuditLog::record($admin, 'category.create', 'service_category', $id, "Created category {$name}");
        $row = Database::pdo()->query("SELECT * FROM service_categories WHERE id = {$id}")->fetch();
        Http::json(self::formatCategory($row), 201);
    }

    public static function updateCategory(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $sets = [];
        $params = [];
        foreach (['name' => 'name', 'slug' => 'slug', 'description' => 'description', 'imageUrl' => 'image_url', 'sortOrder' => 'sort_order', 'isActive' => 'is_active'] as $k => $col) {
            if (!array_key_exists($k, $b)) {
                continue;
            }
            $sets[] = "`{$col}` = ?";
            $params[] = is_bool($b[$k]) ? ($b[$k] ? 1 : 0) : $b[$k];
        }
        if ($sets) {
            $params[] = $id;
            Database::pdo()->prepare('UPDATE service_categories SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
            AuditLog::record($admin, 'category.update', 'service_category', $id, "Updated category #{$id}");
        }
        $stmt = Database::pdo()->prepare("SELECT * FROM service_categories WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            Http::error('Category not found.', 404);
        }
        Http::json(self::formatCategory($row));
    }

    public static function deleteCategory(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM service_categories WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'category.delete', 'service_category', $id, "Deleted category #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    public static function list(): never
    {
        $where = [];
        $params = [];
        if (!empty($_GET['category'])) {
            $where[] = 'category = ?';
            $params[] = (string) $_GET['category'];
        }
        if (($_GET['featured'] ?? '') === 'true') {
            $where[] = 'is_featured = 1';
        }
        if (($_GET['activeOnly'] ?? '') === 'true') {
            $where[] = 'is_active = 1';
        }
        if (($_GET['bookableOnly'] ?? '') === 'true') {
            $where[] = "booking_mode = 'bookable' AND is_active = 1 AND price_amount > 0 AND duration_minutes > 0";
        }
        $sql = 'SELECT * FROM studio_services' . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY sort_order ASC, id ASC';
        $stmt = Database::pdo()->prepare($sql);
        $stmt->execute($params);
        Http::json(array_map([self::class, 'formatService'], $stmt->fetchAll()));
    }

    public static function get(int $id): never
    {
        $stmt = Database::pdo()->prepare("SELECT * FROM studio_services WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            Http::error('Service not found.', 404);
        }
        Http::json(self::formatService($row));
    }

    public static function create(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $name = trim((string) ($b['name'] ?? ''));
        $category = trim((string) ($b['category'] ?? ''));
        if ($name === '' || $category === '') {
            Http::error('Service name and category are required.', 400);
        }

        $pricingType = (string) ($b['pricingType'] ?? 'fixed');
        $priceAmt = isset($b['priceAmount']) && is_numeric($b['priceAmount']) ? (float) $b['priceAmount'] : null;
        $dur = isset($b['durationMinutes']) && is_numeric($b['durationMinutes']) ? (int) $b['durationMinutes'] : null;
        $bookingMode = ($b['bookingMode'] ?? 'bookable') === 'bookable' ? 'bookable' : 'informational';
        $isBookable = $bookingMode === 'bookable' && $pricingType !== 'on_request' && $priceAmt > 0 && $dur > 0 ? 1 : 0;
        $currency = (string) ($b['currency'] ?? 'TTD');
        $priceLabel = $b['priceLabel'] ?? ($priceAmt ? ($pricingType === 'starting' ? "From {$currency} {$priceAmt}" : "{$currency} {$priceAmt}") : 'Price on request');
        $addons = is_array($b['addons'] ?? null) ? $b['addons'] : [];

        $stmt = Database::pdo()->prepare("
            INSERT INTO studio_services
              (category_id, category, name, short_description, description, detailed_description, featured_image_url,
               pricing_type, price_amount, currency, price_label, duration_minutes, preparation_instructions,
               aftercare_instructions, addons, booking_mode, booking_availability_note, is_bookable, is_featured, is_active, sort_order)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([
            $b['categoryId'] ?? null,
            $category,
            $name,
            (string) ($b['shortDescription'] ?? ''),
            (string) ($b['description'] ?? ''),
            $b['detailedDescription'] ?? null,
            $b['featuredImageUrl'] ?? null,
            $pricingType,
            $priceAmt,
            $currency,
            $priceLabel,
            $dur,
            $b['preparationInstructions'] ?? null,
            $b['aftercareInstructions'] ?? null,
            json_encode($addons),
            $bookingMode,
            $b['bookingAvailabilityNote'] ?? null,
            $isBookable,
            !empty($b['isFeatured']) ? 1 : 0,
            !isset($b['isActive']) || $b['isActive'] ? 1 : 0,
            (int) ($b['sortOrder'] ?? 0),
        ]);
        $id = (int) Database::pdo()->lastInsertId();
        self::syncServiceAddons($id, $addons);
        AuditLog::record($admin, 'service.create', 'service', $id, "Created service {$name}");
        $row = Database::pdo()->query("SELECT * FROM studio_services WHERE id = {$id}")->fetch();
        Http::json(self::formatService($row), 201);
    }

    public static function update(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();

        $map = [
            'categoryId' => 'category_id',
            'category' => 'category',
            'name' => 'name',
            'shortDescription' => 'short_description',
            'description' => 'description',
            'detailedDescription' => 'detailed_description',
            'featuredImageUrl' => 'featured_image_url',
            'pricingType' => 'pricing_type',
            'priceAmount' => 'price_amount',
            'currency' => 'currency',
            'priceLabel' => 'price_label',
            'durationMinutes' => 'duration_minutes',
            'preparationInstructions' => 'preparation_instructions',
            'aftercareInstructions' => 'aftercare_instructions',
            'addons' => 'addons',
            'bookingMode' => 'booking_mode',
            'bookingAvailabilityNote' => 'booking_availability_note',
            'isFeatured' => 'is_featured',
            'isActive' => 'is_active',
            'sortOrder' => 'sort_order',
        ];

        $sets = [];
        $params = [];
        foreach ($map as $camel => $col) {
            if (!array_key_exists($camel, $b)) {
                continue;
            }
            $val = $b[$camel];
            if ($col === 'addons') {
                $val = json_encode(is_array($val) ? $val : []);
            } elseif (is_bool($val)) {
                $val = $val ? 1 : 0;
            }
            $sets[] = "`{$col}` = ?";
            $params[] = $val;
        }
        if ($sets) {
            $params[] = $id;
            Database::pdo()->prepare('UPDATE studio_services SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
            if (array_key_exists('addons', $b) && is_array($b['addons'])) {
                self::syncServiceAddons($id, $b['addons']);
            }
            AuditLog::record($admin, 'service.update', 'service', $id, "Updated service #{$id}");
        }

        $stmt = Database::pdo()->prepare("SELECT * FROM studio_services WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            Http::error('Service not found.', 404);
        }
        Http::json(self::formatService($row));
    }

    public static function delete(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM studio_services WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'service.delete', 'service', $id, "Deleted service #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }

    public static function reorder(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $ids = is_array($b['ids'] ?? null) ? $b['ids'] : [];
        $stmt = Database::pdo()->prepare("UPDATE studio_services SET sort_order = ? WHERE id = ?");
        foreach ($ids as $idx => $sid) {
            $stmt->execute([$idx + 1, (int) $sid]);
        }
        AuditLog::record($admin, 'service.reorder', 'service', null, 'Reordered services');
        Http::json(['ok' => true]);
    }

    /** @param array<int, array<string, mixed>> $addons */
    private static function syncServiceAddons(int $serviceId, array $addons): void
    {
        $pdo = Database::pdo();
        $pdo->prepare("DELETE FROM service_addons WHERE service_id = ?")->execute([$serviceId]);
        $ins = $pdo->prepare("INSERT INTO service_addons (service_id, name, price_cents, duration_minutes, sort_order) VALUES (?, ?, ?, ?, ?)");
        foreach ($addons as $idx => $a) {
            if (empty($a['name'])) {
                continue;
            }
            $ins->execute([
                $serviceId,
                (string) $a['name'],
                (int) round(((float) ($a['priceAmount'] ?? 0)) * 100),
                (int) ($a['durationMinutes'] ?? 0),
                $idx + 1,
            ]);
        }
    }
}
