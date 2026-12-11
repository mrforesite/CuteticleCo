#!/usr/bin/env php
<?php
declare(strict_types=1);

/**
 * The Cuteticle Co. — cPanel Cron CLI Worker (PHP 8.2+)
 *
 * Performs:
 *   1. Pending PayWise payment reconciliation
 *   2. Reservation expiration (only after reconciling with PayWise!)
 *   3. Appointment confirmation, reminder, cancellation, reschedule & retry emails via Resend
 *
 * Uses a persistent MySQL lock (`cron_locks`) so overlapping cron invocations
 * never process the same jobs or payments concurrently.
 *
 * cPanel Cron Command (every minute):
 *   * * * * * /usr/local/bin/ea-php82 /home/biashara/apps/cuteticle/bin/worker.php >> /home/biashara/logs/cuteticle-worker.log 2>&1
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

require_once dirname(__DIR__) . '/bootstrap.php';

use Cuteticle\Database;
use Cuteticle\EmailService;
use Cuteticle\PaymentVerification;

$lockName = 'cuteticle_main_worker';
$ownerToken = bin2hex(random_bytes(16));
$pdo = Database::pdo();
$now = Database::utcNow();
$lockUntil = gmdate('Y-m-d H:i:s.000', time() + 180);

// Acquire DB-backed mutex atomically
$acquired = false;
try {
    $pdo->beginTransaction();
    $stmt = $pdo->prepare("SELECT owner_token, locked_until FROM cron_locks WHERE lock_name = ? FOR UPDATE");
    $stmt->execute([$lockName]);
    $row = $stmt->fetch();

    if (!$row) {
        $pdo->prepare("INSERT INTO cron_locks (lock_name, owner_token, locked_until) VALUES (?, ?, ?)")
            ->execute([$lockName, $ownerToken, $lockUntil]);
        $acquired = true;
    } elseif ($row['locked_until'] <= $now) {
        $pdo->prepare("UPDATE cron_locks SET owner_token = ?, locked_until = ? WHERE lock_name = ?")
            ->execute([$ownerToken, $lockUntil, $lockName]);
        $acquired = true;
    }
    $pdo->commit();
} catch (\Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, "[" . gmdate('c') . "] Lock error: {$e->getMessage()}\n");
    exit(1);
}

if (!$acquired) {
    echo "[" . gmdate('c') . "] Another worker instance holds the lock; exiting cleanly.\n";
    exit(0);
}

try {
    $pay = PaymentVerification::reconcilePendingAndExpired();
    $mail = EmailService::processDueJobs(25);
    echo "[" . gmdate('c') . "] Worker complete: payments=" . json_encode($pay) . " emails=" . json_encode($mail) . "\n";
} finally {
    $pdo->prepare("DELETE FROM cron_locks WHERE lock_name = ? AND owner_token = ?")
        ->execute([$lockName, $ownerToken]);
}
