<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\AuditLog;
use Cuteticle\Auth;
use Cuteticle\Http;
use Cuteticle\StorageService;

final class StorageRoutes
{
    public static function upload(): never
    {
        $admin = Auth::requireAdmin(true);
        if (empty($_FILES['file'])) {
            Http::error('No image file uploaded (expected multipart field "file").', 400);
        }
        $folder = trim((string) ($_POST['folder'] ?? 'public'));
        $res = StorageService::saveUploadedImage($_FILES['file'], $folder);
        if (!$res['ok']) {
            Http::error($res['error'] ?? 'Upload failed.', 400);
        }
        AuditLog::record($admin, 'storage.upload', 'media', null, "Uploaded {$res['objectPath']}");
        Http::json(['objectPath' => $res['objectPath'], 'url' => $res['objectPath']], 201);
    }

    public static function serve(string $relativePath): never
    {
        StorageService::serveObject($relativePath);
    }
}
