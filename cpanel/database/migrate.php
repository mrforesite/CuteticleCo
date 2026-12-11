#!/usr/bin/env php
<?php
declare(strict_types=1);

/**
 * Versioned, non-destructive MySQL 8 migration runner for The Cuteticle Co.
 * Usage: php cpanel/database/migrate.php [--env=/home/biashara/config/cuteticle/.env]
 */

$envPath = null;
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--env=')) {
        $envPath = substr($arg, 6);
    }
}

$srcDir = is_dir(__DIR__ . '/../src') ? __DIR__ . '/../src' : __DIR__ . '/../app/src';
require_once $srcDir . '/Config.php';
require_once $srcDir . '/Database.php';

Cuteticle\Config::load($envPath);
$pdo = Cuteticle\Database::pdo();

$pdo->exec("
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) NOT NULL PRIMARY KEY,
      applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
");

$appliedStmt = $pdo->query("SELECT version FROM schema_migrations");
$applied = array_flip($appliedStmt->fetchAll(PDO::FETCH_COLUMN));

$files = glob(__DIR__ . '/migrations/*.sql');
sort($files);

$ran = 0;
foreach ($files as $file) {
    $version = basename($file);
    if (isset($applied[$version])) {
        echo "[skip] {$version} already applied\n";
        continue;
    }

    echo "[apply] {$version} ... ";
    $sql = file_get_contents($file);
    if ($sql === false) {
        fwrite(STDERR, "Could not read {$file}\n");
        exit(1);
    }

    // Split statements cleanly on semicolons at line ends while preserving strings
    $statements = preg_split('/;\s*(\r?\n|$)/', $sql);
    foreach ($statements as $stmt) {
        $trimmed = trim($stmt);
        if ($trimmed === '') {
            continue;
        }
        // Strip comment lines before checking if any SQL remains
        $lines = array_filter(
            explode("\n", $trimmed),
            static fn(string $line): bool => !str_starts_with(trim($line), '--')
        );
        $clean = trim(implode("\n", $lines));
        if ($clean === '') {
            continue;
        }
        $pdo->exec($clean);
    }

    $ins = $pdo->prepare("INSERT INTO schema_migrations (version) VALUES (?)");
    $ins->execute([$version]);
    echo "OK\n";
    $ran++;
}

echo "Migration complete ({$ran} newly applied).\n";
