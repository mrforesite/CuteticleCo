<?php
declare(strict_types=1);

namespace Cuteticle;

final class Auth
{
    private const SESSION_NAME = 'cuteticle_admin_sid';

    public static function startSession(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }

        $secure = Config::bool('SESSION_COOKIE_SECURE', true)
            && ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
                || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'));
        $sameSite = Config::get('SESSION_COOKIE_SAMESITE', 'Lax');

        session_name(self::SESSION_NAME);
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'domain' => '',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => $sameSite,
        ]);
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        session_start();

        if (empty($_SESSION['csrf_token'])) {
            $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        }
    }

    public static function csrfToken(): string
    {
        self::startSession();
        return (string) $_SESSION['csrf_token'];
    }

    public static function verifyCsrf(): void
    {
        self::startSession();
        $expected = (string) ($_SESSION['csrf_token'] ?? '');
        $provided = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
        if ($expected === '' || $provided === '' || !hash_equals($expected, $provided)) {
            Http::error('Invalid or missing CSRF token. Please refresh and try again.', 403);
        }
    }

    /** @return array<string, mixed>|null */
    public static function currentAdmin(): ?array
    {
        self::startSession();
        $adminId = $_SESSION['admin_user_id'] ?? null;
        if (!is_int($adminId) && !ctype_digit((string) $adminId)) {
            return null;
        }

        $stmt = Database::pdo()->prepare(
            "SELECT id, email, display_name, role, is_active, totp_enabled FROM admin_users WHERE id = ? AND is_active = 1 LIMIT 1"
        );
        $stmt->execute([(int) $adminId]);
        $row = $stmt->fetch();
        return $row ?: null;
    }

    /** @return array<string, mixed> */
    public static function requireAdmin(bool $requireCsrf = false): array
    {
        $admin = self::currentAdmin();
        if (!$admin) {
            Http::error('Administrator authentication required.', 401);
        }
        if ($requireCsrf) {
            self::verifyCsrf();
        }
        return $admin;
    }

    /**
     * Authenticate an administrator with email + password (+ optional TOTP code).
     * Regenerates session ID on login to prevent session fixation.
     *
     * @return array{ok: bool, requiresTotp?: bool, admin?: array<string, mixed>, error?: string}
     */
    public static function login(string $email, string $password, ?string $totpCode = null): array
    {
        self::startSession();
        $email = strtolower(trim($email));
        $stmt = Database::pdo()->prepare(
            "SELECT id, email, display_name, password_hash, role, is_active, totp_secret, totp_enabled FROM admin_users WHERE LOWER(email) = ? LIMIT 1"
        );
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (
            !$user ||
            !(int) $user['is_active'] ||
            empty($user['password_hash']) ||
            !password_verify($password, (string) $user['password_hash'])
        ) {
            return ['ok' => false, 'error' => 'Invalid email or password.'];
        }

        if ((int) $user['totp_enabled'] === 1 && !empty($user['totp_secret'])) {
            if ($totpCode === null || trim($totpCode) === '') {
                return ['ok' => false, 'requiresTotp' => true, 'error' => 'Two-factor authentication code required.'];
            }
            if (!self::verifyTotp((string) $user['totp_secret'], trim($totpCode))) {
                return ['ok' => false, 'requiresTotp' => true, 'error' => 'Invalid two-factor authentication code.'];
            }
        }

        if (password_needs_rehash((string) $user['password_hash'], PASSWORD_DEFAULT)) {
            $rehash = password_hash($password, PASSWORD_DEFAULT);
            Database::pdo()
                ->prepare("UPDATE admin_users SET password_hash = ? WHERE id = ?")
                ->execute([$rehash, (int) $user['id']]);
        }

        session_regenerate_id(true);
        $_SESSION['admin_user_id'] = (int) $user['id'];
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));

        Database::pdo()
            ->prepare("UPDATE admin_users SET last_login_at = ? WHERE id = ?")
            ->execute([Database::utcNow(), (int) $user['id']]);

        return [
            'ok' => true,
            'admin' => [
                'id' => (int) $user['id'],
                'email' => $user['email'],
                'displayName' => $user['display_name'],
                'role' => $user['role'],
                'totpEnabled' => (bool) $user['totp_enabled'],
            ],
        ];
    }

    public static function logout(): void
    {
        self::startSession();
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $p['path'] ?: '/',
                'domain' => $p['domain'] ?: '',
                'secure' => (bool) $p['secure'],
                'httponly' => (bool) $p['httponly'],
                'samesite' => $p['samesite'] ?: 'Lax',
            ]);
        }
        session_destroy();
    }

    /* ---------------- RFC 6238 TOTP (Optional 2FA) ---------------- */

    public static function generateTotpSecret(int $length = 20): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $bytes = random_bytes($length);
        $secret = '';
        for ($i = 0; $i < $length; $i++) {
            $secret .= $alphabet[ord($bytes[$i]) & 31];
        }
        return $secret;
    }

    public static function verifyTotp(string $base32Secret, string $code, int $window = 1): bool
    {
        $clean = preg_replace('/\D+/', '', $code);
        if (strlen((string) $clean) !== 6) {
            return false;
        }
        $key = self::base32Decode($base32Secret);
        if ($key === '') {
            return false;
        }
        $timeSlice = (int) floor(time() / 30);
        for ($i = -$window; $i <= $window; $i++) {
            if (hash_equals(self::totpCode($key, $timeSlice + $i), (string) $clean)) {
                return true;
            }
        }
        return false;
    }

    public static function totpCode(string $rawKey, int $counter): string
    {
        $binCounter = pack('N*', 0) . pack('N*', $counter);
        $hash = hash_hmac('sha1', $binCounter, $rawKey, true);
        $offset = ord(substr($hash, -1)) & 0x0F;
        $part = substr($hash, $offset, 4);
        $value = unpack('N', $part)[1] & 0x7FFFFFFF;
        return str_pad((string) ($value % 1_000_000), 6, '0', STR_PAD_LEFT);
    }

    private static function base32Decode(string $input): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $clean = strtoupper(preg_replace('/[^A-Z2-7]/i', '', $input) ?? '');
        $bits = '';
        for ($i = 0, $len = strlen($clean); $i < $len; $i++) {
            $idx = strpos($alphabet, $clean[$i]);
            if ($idx === false) {
                continue;
            }
            $bits .= str_pad(decbin($idx), 5, '0', STR_PAD_LEFT);
        }
        $out = '';
        for ($i = 0, $len = strlen($bits); $i + 8 <= $len; $i += 8) {
            $out .= chr((int) bindec(substr($bits, $i, 8)));
        }
        return $out;
    }
}
