<?php
declare(strict_types=1);

namespace Cuteticle;

final class Config
{
    /** @var array<string, string> */
    private static array $values = [];
    private static bool $loaded = false;

    public static function load(?string $explicitPath = null): void
    {
        if (self::$loaded && $explicitPath === null) {
            return;
        }

        $candidates = array_filter([
            $explicitPath,
            getenv('CUTETICLE_ENV_FILE') ?: null,
            '/home/biashara/config/cuteticle/.env',
            dirname(__DIR__, 2) . '/config/.env',
        ]);

        foreach ($candidates as $path) {
            if (is_file($path) && is_readable($path)) {
                $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
                if ($lines !== false) {
                    foreach ($lines as $line) {
                        $trimmed = trim($line);
                        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
                            continue;
                        }
                        $pos = strpos($trimmed, '=');
                        if ($pos === false) {
                            continue;
                        }
                        $key = trim(substr($trimmed, 0, $pos));
                        $val = trim(substr($trimmed, $pos + 1));
                        if (
                            (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
                            (str_starts_with($val, "'") && str_ends_with($val, "'"))
                        ) {
                            $val = substr($val, 1, -1);
                        }
                        self::$values[$key] = $val;
                    }
                }
                break;
            }
        }

        self::$loaded = true;
    }

    public static function get(string $key, string $default = ''): string
    {
        if (!self::$loaded) {
            self::load();
        }
        $env = getenv($key);
        if ($env !== false && $env !== '') {
            return (string) $env;
        }
        if (array_key_exists($key, self::$values)) {
            return self::$values[$key];
        }
        return $default;
    }

    public static function bool(string $key, bool $default = false): bool
    {
        $val = strtolower(trim(self::get($key, $default ? 'true' : 'false')));
        return in_array($val, ['1', 'true', 'yes', 'on'], true);
    }

    public static function reset(): void
    {
        self::$values = [];
        self::$loaded = false;
    }
}
