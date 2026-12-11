<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\Database;
use Cuteticle\Http;

final class ClientRoutes
{
    /** @param array<string, mixed> $r */
    public static function format(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'name' => $r['name'],
            'email' => $r['email'],
            'phone' => $r['phone'],
            'preferredContactMethod' => $r['preferred_contact_method'],
            'emailOptIn' => (bool) $r['email_opt_in'],
            'whatsappOptIn' => (bool) $r['whatsapp_opt_in'],
            'smsOptIn' => (bool) $r['sms_opt_in'],
            'privateNotes' => $r['private_notes'],
            'bookingCount' => isset($r['booking_count']) ? (int) $r['booking_count'] : 0,
            'createdAt' => Database::toIsoUtc($r['created_at']),
            'updatedAt' => Database::toIsoUtc($r['updated_at']),
        ];
    }

    public static function list(): never
    {
        Auth::requireAdmin();
        $rows = Database::pdo()->query("
            SELECT c.*, COUNT(b.id) AS booking_count
            FROM clients c
            LEFT JOIN booking_requests b ON b.client_id = c.id
            GROUP BY c.id
            ORDER BY c.created_at DESC
        ")->fetchAll();
        Http::json(array_map([self::class, 'format'], $rows));
    }

    public static function get(int $id): never
    {
        Auth::requireAdmin();
        $pdo = Database::pdo();
        $stmt = $pdo->prepare("SELECT * FROM clients WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            Http::error('Client not found.', 404);
        }
        $bStmt = $pdo->prepare("SELECT * FROM booking_requests WHERE client_id = ? ORDER BY created_at DESC");
        $bStmt->execute([$id]);
        $data = self::format($row);
        $data['bookings'] = array_map([BookingRoutes::class, 'formatBooking'], $bStmt->fetchAll());
        Http::json($data);
    }

    public static function create(): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $name = trim((string) ($b['name'] ?? ''));
        $email = strtolower(trim((string) ($b['email'] ?? '')));
        if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Http::error('Valid client name and email are required.', 400);
        }
        Database::pdo()->prepare("
            INSERT INTO clients (name, email, phone, preferred_contact_method, email_opt_in, whatsapp_opt_in, sms_opt_in, private_notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ")->execute([
            $name,
            $email,
            $b['phone'] ?? null,
            $b['preferredContactMethod'] ?? 'email',
            !isset($b['emailOptIn']) || $b['emailOptIn'] ? 1 : 0,
            !empty($b['whatsappOptIn']) ? 1 : 0,
            !empty($b['smsOptIn']) ? 1 : 0,
            $b['privateNotes'] ?? null,
        ]);
        $id = (int) Database::pdo()->lastInsertId();
        AuditLog::record($admin, 'client.create', 'client', $id, "Created client {$name}");
        $row = Database::pdo()->query("SELECT * FROM clients WHERE id = {$id}")->fetch();
        Http::json(self::format($row), 201);
    }

    public static function update(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $map = [
            'name' => 'name',
            'email' => 'email',
            'phone' => 'phone',
            'preferredContactMethod' => 'preferred_contact_method',
            'emailOptIn' => 'email_opt_in',
            'whatsappOptIn' => 'whatsapp_opt_in',
            'smsOptIn' => 'sms_opt_in',
            'privateNotes' => 'private_notes',
        ];
        $sets = [];
        $params = [];
        foreach ($map as $k => $col) {
            if (!array_key_exists($k, $b)) {
                continue;
            }
            $sets[] = "`{$col}` = ?";
            $params[] = is_bool($b[$k]) ? ($b[$k] ? 1 : 0) : $b[$k];
        }
        if ($sets) {
            $params[] = $id;
            Database::pdo()->prepare('UPDATE clients SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($params);
            AuditLog::record($admin, 'client.update', 'client', $id, "Updated client #{$id}");
        }
        $stmt = Database::pdo()->prepare("SELECT * FROM clients WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            Http::error('Client not found.', 404);
        }
        Http::json(self::format($row));
    }

    public static function delete(int $id): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("DELETE FROM clients WHERE id = ?")->execute([$id]);
        AuditLog::record($admin, 'client.delete', 'client', $id, "Deleted client #{$id}");
        Http::json(['deleted' => true, 'id' => $id]);
    }
}
