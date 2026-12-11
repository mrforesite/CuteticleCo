<?php
declare(strict_types=1);

namespace Cuteticle;

final class RateLimiter
{
    public static function check(string $bucket, int $maxHits, int $windowSeconds): bool
    {
        $pdo = Database::pdo();
        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $nowStr = $now->format('Y-m-d H:i:s.000');
        $resetStr = $now->modify("+{$windowSeconds} seconds")->format('Y-m-d H:i:s.000');

        // Clean expired bucket if needed
        $stmt = $pdo->prepare("SELECT hits, window_reset_at FROM rate_limits WHERE bucket_key = ? LIMIT 1");
        $stmt->execute([$bucket]);
        $row = $stmt->fetch();

        if (!$row || $row['window_reset_at'] <= $nowStr) {
            $up = $pdo->prepare("
                INSERT INTO rate_limits (bucket_key, hits, window_reset_at)
                VALUES (?, 1, ?)
                ON DUPLICATE KEY UPDATE hits = 1, window_reset_at = VALUES(window_reset_at)
            ");
            $up->execute([$bucket, $resetStr]);
            return true;
        }

        if ((int) $row['hits'] >= $maxHits) {
            return false;
        }

        $inc = $pdo->prepare("UPDATE rate_limits SET hits = hits + 1 WHERE bucket_key = ?");
        $inc->execute([$bucket]);
        return true;
    }

    public static function enforce(string $scope, int $maxHits, int $windowSeconds): void
    {
        $key = $scope . ':' . hash('sha256', Http::clientIp());
        if (!self::check($key, $maxHits, $windowSeconds)) {
            Http::error('Too many requests. Please wait a moment and try again.', 429);
        }
    }
}
