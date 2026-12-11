<?php
declare(strict_types=1);

namespace Cuteticle;

use PDO;
use PDOException;
use Throwable;

final class Database
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (self::$pdo instanceof PDO) {
            return self::$pdo;
        }

        $host = Config::get('DB_HOST', '127.0.0.1');
        $port = Config::get('DB_PORT', '3306');
        $name = Config::get('DB_NAME', 'biashara_cuteticle');
        $user = Config::get('DB_USER', 'root');
        $pass = Config::get('DB_PASS', '');
        $socket = Config::get('DB_SOCKET', '');

        $dsn = $socket !== ''
            ? "mysql:unix_socket={$socket};dbname={$name};charset=utf8mb4"
            : "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4";

        $pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES utf8mb4, time_zone = '+00:00', sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'",
        ]);

        self::$pdo = $pdo;
        return $pdo;
    }

    public static function reset(): void
    {
        self::$pdo = null;
    }

    /**
     * Execute a callback inside an InnoDB transaction with automatic deadlock/lock-timeout retry.
     *
     * @template T
     * @param callable(PDO): T $fn
     * @return T
     */
    public static function transaction(callable $fn, int $maxRetries = 3): mixed
    {
        $pdo = self::pdo();
        $attempt = 0;

        while (true) {
            $attempt++;
            try {
                $pdo->beginTransaction();
                $result = $fn($pdo);
                $pdo->commit();
                return $result;
            } catch (PDOException $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                $sqlState = (string) $e->getCode();
                $driverCode = (int) ($e->errorInfo[1] ?? 0);
                $isRetryable = $sqlState === '40001' || $driverCode === 1213 || $driverCode === 1205;
                if ($isRetryable && $attempt < $maxRetries) {
                    usleep(random_int(25_000, 120_000) * $attempt);
                    continue;
                }
                throw $e;
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $e;
            }
        }
    }

    /**
     * Acquire the dedicated InnoDB scheduling lock row for a staff member via SELECT ... FOR UPDATE.
     * Must be called inside an active transaction before checking availability or mutating appointments.
     */
    public static function lockStaffSchedule(PDO $pdo, int $staffId): void
    {
        $ins = $pdo->prepare("INSERT IGNORE INTO staff_scheduling_locks (staff_id) VALUES (?)");
        $ins->execute([$staffId]);

        $lock = $pdo->prepare("SELECT staff_id FROM staff_scheduling_locks WHERE staff_id = ? FOR UPDATE");
        $lock->execute([$staffId]);
        $lock->fetch();
    }

    public static function utcNow(): string
    {
        return gmdate('Y-m-d H:i:s.000');
    }

    public static function toIsoUtc(?string $mysqlDatetime): ?string
    {
        if ($mysqlDatetime === null || $mysqlDatetime === '') {
            return null;
        }
        $dt = new \DateTimeImmutable($mysqlDatetime, new \DateTimeZone('UTC'));
        return $dt->format('Y-m-d\TH:i:s.v\Z');
    }
}
