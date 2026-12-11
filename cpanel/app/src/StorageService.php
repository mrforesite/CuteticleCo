<?php
declare(strict_types=1);

namespace Cuteticle;

/**
 * Persistent Local File Storage (outside public_html).
 * Default location: /home/biashara/storage/cuteticle/
 * Enforces strict MIME inspection, image-only allowlist, 8 MB cap, and safe filenames.
 */
final class StorageService
{
    private const MAX_BYTES = 8 * 1024 * 1024;
    private const ALLOWED_MIMES = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/gif' => 'gif',
    ];

    public static function rootDir(): string
    {
        $dir = rtrim(Config::get('STORAGE_ROOT', '/home/biashara/storage/cuteticle'), '/');
        if (!is_dir($dir)) {
            @mkdir($dir, 0750, true);
        }
        return $dir;
    }

    /**
     * Save an uploaded image securely outside public_html.
     *
     * @param array<string, mixed> $file Entry from $_FILES
     * @return array{ok: bool, objectPath?: string, error?: string}
     */
    public static function saveUploadedImage(array $file, string $folder = 'public'): array
    {
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            return ['ok' => false, 'error' => 'Upload failed or no file received.'];
        }
        $size = (int) ($file['size'] ?? 0);
        if ($size <= 0 || $size > self::MAX_BYTES) {
            return ['ok' => false, 'error' => 'Image must be between 1 byte and 8 MB.'];
        }

        $tmp = (string) ($file['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) {
            return ['ok' => false, 'error' => 'Uploaded temporary file missing.'];
        }

        $finfo = new \finfo(FILEINFO_MIME_TYPE);
        $mime = (string) $finfo->file($tmp);
        if (!isset(self::ALLOWED_MIMES[$mime])) {
            return ['ok' => false, 'error' => 'Only JPEG, PNG, WebP, and GIF images are allowed.'];
        }

        $ext = self::ALLOWED_MIMES[$mime];
        $safeFolder = preg_replace('/[^a-z0-9_\-]/i', '', $folder) ?: 'public';
        $targetDir = self::rootDir() . '/' . $safeFolder;
        if (!is_dir($targetDir)) {
            mkdir($targetDir, 0750, true);
        }

        $filename = gmdate('Ymd') . '-' . bin2hex(random_bytes(12)) . '.' . $ext;
        $dest = $targetDir . '/' . $filename;

        $moved = is_uploaded_file($tmp) ? move_uploaded_file($tmp, $dest) : rename($tmp, $dest);
        if (!$moved) {
            return ['ok' => false, 'error' => 'Failed to persist uploaded image.'];
        }
        @chmod($dest, 0640);

        return [
            'ok' => true,
            'objectPath' => "/api/storage/objects/{$safeFolder}/{$filename}",
        ];
    }

    public static function serveObject(string $relativePath): never
    {
        $clean = ltrim(str_replace(['..', "\0", '\\'], '', $relativePath), '/');
        // Never allow serving private/ folder without admin session
        if (str_starts_with($clean, 'private/')) {
            Auth::requireAdmin();
        }
        $fullPath = realpath(self::rootDir() . '/' . $clean);
        $rootReal = realpath(self::rootDir());

        if ($fullPath === false || $rootReal === false || !str_starts_with($fullPath, $rootReal . DIRECTORY_SEPARATOR) || !is_file($fullPath)) {
            Http::error('Asset not found.', 404);
        }

        $finfo = new \finfo(FILEINFO_MIME_TYPE);
        $mime = (string) $finfo->file($fullPath);
        if (!isset(self::ALLOWED_MIMES[$mime])) {
            Http::error('Forbidden file type.', 403);
        }

        Http::sendSecurityHeaders();
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . (string) filesize($fullPath));
        header('Cache-Control: public, max-age=31536000, immutable');
        readfile($fullPath);
        exit;
    }
}
