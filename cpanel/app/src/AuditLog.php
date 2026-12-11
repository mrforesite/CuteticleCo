<?php
declare(strict_types=1);

namespace Cuteticle;

final class AuditLog
{
    /** @param array<string, mixed>|null $admin */
    public static function record(
        ?array $admin,
        string $action,
        string $entityType,
        string|int|null $entityId,
        string $summary
    ): void {
        try {
            $stmt = Database::pdo()->prepare("
                INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, summary)
                VALUES (?, ?, ?, ?, ?, ?)
            ");
            $stmt->execute([
                $admin ? (string) $admin['id'] : null,
                $admin['email'] ?? null,
                $action,
                $entityType,
                $entityId !== null ? (string) $entityId : null,
                $summary,
            ]);
        } catch (\Throwable) {
            // Never block a primary transaction if audit logging fails
        }
    }
}
