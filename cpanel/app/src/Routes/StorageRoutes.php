<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\Config;
use Cuteticle\Http;
use Cuteticle\StorageService;

final class StorageRoutes
{
    private const ALLOWED_MIME_EXT = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/gif' => 'gif',
    ];

    public static function upload(): never
    {
        $admin = Auth::requireAdmin(true);
        $folder = trim((string) ($_POST['folder'] ?? 'public'));
        if (!in_array($folder, ['public', 'services', 'gallery'], true)) {
            $folder = 'public';
        }
        if (empty($_FILES['file'])) {
            Http::error('No file provided.', 400);
        }
        $res = StorageService::saveUploadedImage($_FILES['file'], $folder);
        if (!$res['ok']) {
            Http::error($res['error'], 400);
        }
        AuditLog::record($admin, 'storage.upload', 'media', null, "Uploaded {$res['objectPath']}");
        Http::json($res, 201);
    }

    /**
     * Express-compatible presigned-style upload request for the React admin UI.
     * Returns `{ uploadURL, objectPath }` pointing to same-origin PUT /api/storage/uploads/put.
     */
    public static function requestUploadUrl(): never
    {
        Auth::requireAdmin(true);
        $b = Http::jsonBody();
        $contentType = strtolower(trim((string) ($b['contentType'] ?? 'image/jpeg')));
        $size = (int) ($b['size'] ?? 0);

        if (!isset(self::ALLOWED_MIME_EXT[$contentType])) {
            Http::error('Unsupported image type. Allowed: JPEG, PNG, WebP, GIF.', 400);
        }
        if ($size > 8 * 1024 * 1024) {
            Http::error('Image exceeds maximum size of 8 MB.', 400);
        }

        $ext = self::ALLOWED_MIME_EXT[$contentType];
        $filename = bin2hex(random_bytes(16)) . '.' . $ext;
        $relPath = 'public/' . $filename;
        $exp = time() + 600;
        $sig = self::signUpload($relPath, $exp);

        $uploadUrl = '/api/storage/uploads/put?path=' . rawurlencode($relPath)
            . '&exp=' . $exp
            . '&sig=' . rawurlencode($sig);

        Http::json([
            'uploadURL' => $uploadUrl,
            'objectPath' => '/objects/' . $relPath,
        ]);
    }

    /**
     * Receives raw binary PUT body for a signed upload URL, validates magic bytes via finfo,
     * and saves into persistent local storage outside public_html.
     */
    public static function putSignedUpload(): never
    {
        $relPath = trim((string) ($_GET['path'] ?? ''));
        $exp = (int) ($_GET['exp'] ?? 0);
        $sig = (string) ($_GET['sig'] ?? '');

        if ($relPath === '' || $exp < time() || !hash_equals(self::signUpload($relPath, $exp), $sig)) {
            Http::error('Invalid or expired upload signature.', 403);
        }
        if (str_contains($relPath, '..') || !preg_match('#^public/[a-f0-9]{32}\.(jpg|png|webp|gif)$#', $relPath)) {
            Http::error('Invalid storage target.', 400);
        }

        $raw = file_get_contents('php://input');
        if ($raw === false || strlen($raw) === 0) {
            Http::error('Empty upload body.', 400);
        }
        if (strlen($raw) > 8 * 1024 * 1024) {
            Http::error('Image exceeds maximum size of 8 MB.', 400);
        }

        $finfo = new \finfo(FILEINFO_MIME_TYPE);
        $detected = (string) $finfo->buffer($raw);
        if (!isset(self::ALLOWED_MIME_EXT[$detected])) {
            Http::error("Invalid image content ({$detected}). Executable files are forbidden.", 400);
        }

        $root = rtrim(Config::get('STORAGE_ROOT', '/home/biashara/storage/cuteticle'), '/');
        $target = $root . '/' . $relPath;
        $dir = dirname($target);
        if (!is_dir($dir)) {
            mkdir($dir, 0755, true);
        }
        if (file_put_contents($target, $raw) === false) {
            Http::error('Failed to persist uploaded image.', 500);
        }
        chmod($target, 0644);
        Http::json(['ok' => true, 'objectPath' => '/objects/' . $relPath]);
    }

    public static function serve(string $relativePath): never
    {
        StorageService::serve($relativePath);
    }

    private static function signUpload(string $relPath, int $exp): string
    {
        $secret = Config::get('APP_SECRET', 'cuteticle-local-upload-secret');
        return hash_hmac('sha256', "{$relPath}|{$exp}", $secret);
    }
}
