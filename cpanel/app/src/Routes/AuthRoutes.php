<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\Database;
use Cuteticle\EmailService;
use Cuteticle\Http;
use Cuteticle\RateLimiter;

final class AuthRoutes
{
    public static function me(): never
    {
        Auth::startSession();
        $admin = Auth::currentAdmin();
        $hasAny = (int) Database::pdo()->query("SELECT COUNT(*) FROM admin_users WHERE is_active = 1 AND password_hash IS NOT NULL")->fetchColumn() > 0;

        Http::json([
            'authMode' => 'session',
            'isAuthenticated' => $admin !== null,
            'isAdmin' => $admin !== null,
            'hasAnyAdmin' => $hasAny,
            'email' => $admin['email'] ?? null,
            'displayName' => $admin['display_name'] ?? null,
            'role' => $admin['role'] ?? null,
            'totpEnabled' => $admin ? (bool) $admin['totp_enabled'] : false,
            'csrfToken' => Auth::csrfToken(),
        ]);
    }

    public static function login(): never
    {
        RateLimiter::enforce('admin_login', 10, 900);
        $body = Http::jsonBody();
        $email = trim((string) ($body['email'] ?? ''));
        $password = (string) ($body['password'] ?? '');
        $totp = isset($body['totpCode']) ? (string) $body['totpCode'] : null;

        if ($email === '' || $password === '') {
            Http::error('Email and password are required.', 400);
        }

        $res = Auth::login($email, $password, $totp);
        if (!$res['ok']) {
            Http::error(
                $res['error'] ?? 'Authentication failed.',
                !empty($res['requiresTotp']) ? 401 : 401,
                ['requiresTotp' => (bool) ($res['requiresTotp'] ?? false)]
            );
        }

        AuditLog::record($res['admin'], 'auth.login', 'admin_user', $res['admin']['id'], 'Administrator signed in');
        Http::json([
            'authenticated' => true,
            'admin' => $res['admin'],
            'csrfToken' => Auth::csrfToken(),
        ]);
    }

    public static function logout(): never
    {
        $admin = Auth::currentAdmin();
        if ($admin) {
            Auth::verifyCsrf();
            AuditLog::record($admin, 'auth.logout', 'admin_user', $admin['id'], 'Administrator signed out');
        }
        Auth::logout();
        Http::json(['ok' => true]);
    }

    public static function requestReset(): never
    {
        RateLimiter::enforce('admin_pw_reset', 5, 900);
        $body = Http::jsonBody();
        $email = strtolower(trim((string) ($body['email'] ?? '')));

        if ($email !== '') {
            $pdo = Database::pdo();
            $stmt = $pdo->prepare("SELECT id, email, display_name FROM admin_users WHERE LOWER(email) = ? AND is_active = 1 LIMIT 1");
            $stmt->execute([$email]);
            $user = $stmt->fetch();

            if ($user) {
                $rawToken = bin2hex(random_bytes(32));
                $tokenHash = hash('sha256', $rawToken);
                $expires = gmdate('Y-m-d H:i:s.000', time() + 3600);
                $pdo->prepare("INSERT INTO admin_password_resets (admin_user_id, token_hash, expires_at) VALUES (?, ?, ?)")
                    ->execute([(int) $user['id'], $tokenHash, $expires]);

                $resetUrl = Http::origin() . '/admin?resetToken=' . rawurlencode($rawToken);
                $html = EmailService::renderBrandedHtml(
                    'The Cuteticle Co.',
                    'Administrator Password Reset',
                    "A password reset was requested for your Studio Admin account. This single-use link expires in 60 minutes.",
                    $resetUrl,
                    'Reset Password'
                );
                EmailService::enqueueJob([
                    'idempotencyKey' => 'pw_reset:' . substr($tokenHash, 0, 24),
                    'templateKey' => 'admin_password_reset',
                    'audience' => 'admin',
                    'recipientEmail' => $user['email'],
                    'recipientName' => $user['display_name'] ?? 'Administrator',
                    'subject' => 'Password Reset — The Cuteticle Co. Admin',
                    'htmlBody' => $html,
                ]);
                EmailService::processDueJobs(5);
            }
        }

        // Always return generic success to prevent account enumeration
        Http::json(['ok' => true, 'message' => 'If an active administrator account matches that email, a reset link has been sent.']);
    }

    public static function confirmReset(): never
    {
        RateLimiter::enforce('admin_pw_reset_confirm', 10, 900);
        $body = Http::jsonBody();
        $token = trim((string) ($body['token'] ?? ''));
        $newPassword = (string) ($body['newPassword'] ?? '');

        if ($token === '' || strlen($newPassword) < 12) {
            Http::error('A valid reset token and a new password of at least 12 characters are required.', 400);
        }

        $pdo = Database::pdo();
        $hash = hash('sha256', $token);
        $stmt = $pdo->prepare("
            SELECT id, admin_user_id, expires_at, used_at
            FROM admin_password_resets
            WHERE token_hash = ? LIMIT 1
        ");
        $stmt->execute([$hash]);
        $row = $stmt->fetch();

        if (!$row || $row['used_at'] !== null || $row['expires_at'] < Database::utcNow()) {
            Http::error('This password reset link is invalid or has expired.', 400);
        }

        $pwHash = password_hash($newPassword, PASSWORD_DEFAULT);
        $now = Database::utcNow();
        Database::transaction(static function (\PDO $tx) use ($row, $pwHash, $now): void {
            $tx->prepare("UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?")
                ->execute([$pwHash, $now, (int) $row['admin_user_id']]);
            $tx->prepare("UPDATE admin_password_resets SET used_at = ? WHERE id = ?")
                ->execute([$now, (int) $row['id']]);
        });

        AuditLog::record(['id' => $row['admin_user_id'], 'email' => null], 'auth.password_reset', 'admin_user', $row['admin_user_id'], 'Password updated via reset token');
        Http::json(['ok' => true]);
    }

    public static function totpSetup(): never
    {
        $admin = Auth::requireAdmin(true);
        $secret = Auth::generateTotpSecret();
        Database::pdo()->prepare("UPDATE admin_users SET totp_secret = ? WHERE id = ?")
            ->execute([$secret, (int) $admin['id']]);

        $issuer = rawurlencode('The Cuteticle Co.');
        $account = rawurlencode((string) $admin['email']);
        $otpauthUri = "otpauth://totp/{$issuer}:{$account}?secret={$secret}&issuer={$issuer}";

        Http::json(['secret' => $secret, 'otpauthUri' => $otpauthUri]);
    }

    public static function totpEnable(): never
    {
        $admin = Auth::requireAdmin(true);
        $body = Http::jsonBody();
        $code = trim((string) ($body['code'] ?? ''));

        $stmt = Database::pdo()->prepare("SELECT totp_secret FROM admin_users WHERE id = ? LIMIT 1");
        $stmt->execute([(int) $admin['id']]);
        $secret = (string) $stmt->fetchColumn();

        if ($secret === '' || !Auth::verifyTotp($secret, $code)) {
            Http::error('Invalid 6-digit authenticator code.', 400);
        }

        Database::pdo()->prepare("UPDATE admin_users SET totp_enabled = 1 WHERE id = ?")
            ->execute([(int) $admin['id']]);
        AuditLog::record($admin, 'auth.2fa_enabled', 'admin_user', $admin['id'], 'Enabled TOTP 2FA');
        Http::json(['ok' => true, 'totpEnabled' => true]);
    }

    public static function totpDisable(): never
    {
        $admin = Auth::requireAdmin(true);
        Database::pdo()->prepare("UPDATE admin_users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?")
            ->execute([(int) $admin['id']]);
        AuditLog::record($admin, 'auth.2fa_disabled', 'admin_user', $admin['id'], 'Disabled TOTP 2FA');
        Http::json(['ok' => true, 'totpEnabled' => false]);
    }
}
