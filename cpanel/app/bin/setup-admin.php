#!/usr/bin/env php
<?php
declare(strict_types=1);

/**
 * Private CLI Administrator Provisioning Script (One-Time Setup / Password Update)
 *
 * Public administrator registration is disabled. Use this private SSH/Terminal script
 * to create the initial administrator or set a password for a migrated admin identity.
 *
 * Usage:
 *   /usr/local/bin/ea-php82 /home/biashara/apps/cuteticle/bin/setup-admin.php \
 *     --email="diana@thecuteticleco.com" \
 *     --name="Diana Singh"
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

require_once dirname(__DIR__) . '/bootstrap.php';

use Cuteticle\AuditLog;
use Cuteticle\Database;

$opts = getopt('', ['email:', 'name::', 'password::']);
$email = strtolower(trim((string) ($opts['email'] ?? '')));
$name = trim((string) ($opts['name'] ?? 'Diana Singh'));
$password = isset($opts['password']) ? (string) $opts['password'] : '';

if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    fwrite(STDERR, "Usage: php setup-admin.php --email=you@domain.com [--name=\"Diana Singh\"]\n");
    exit(1);
}

if ($password === '') {
    echo "Enter a strong password (min 12 characters): ";
    if (function_exists('readline')) {
        system('stty -echo');
        $password = trim((string) fgets(STDIN));
        system('stty echo');
        echo "\n";
    } else {
        $password = trim((string) fgets(STDIN));
    }
}

if (strlen($password) < 12) {
    fwrite(STDERR, "Error: Password must be at least 12 characters.\n");
    exit(1);
}

$hash = password_hash($password, PASSWORD_DEFAULT);
$pdo = Database::pdo();
$now = Database::utcNow();

$stmt = $pdo->prepare("SELECT id FROM admin_users WHERE LOWER(email) = ? LIMIT 1");
$stmt->execute([$email]);
$existingId = $stmt->fetchColumn();

if ($existingId) {
    $pdo->prepare("UPDATE admin_users SET display_name = ?, password_hash = ?, is_active = 1, updated_at = ? WHERE id = ?")
        ->execute([$name, $hash, $now, (int) $existingId]);
    AuditLog::record(['id' => (int) $existingId, 'email' => $email], 'admin.cli_password_set', 'admin_user', (int) $existingId, 'Administrator password configured via CLI');
    echo "Updated administrator account ({$email}, id={$existingId}).\n";
} else {
    $pdo->prepare("INSERT INTO admin_users (email, display_name, password_hash, role, is_active) VALUES (?, ?, ?, 'admin', 1)")
        ->execute([$email, $name, $hash]);
    $newId = (int) $pdo->lastInsertId();
    AuditLog::record(['id' => $newId, 'email' => $email], 'admin.cli_created', 'admin_user', $newId, 'Initial administrator created via CLI');
    echo "Created administrator account ({$email}, id={$newId}).\n";
}
