<?php
declare(strict_types=1);

namespace Cuteticle\Routes;

use Cuteticle\Database;
use Cuteticle\Http;

final class HealthRoutes
{
    public static function healthz(): never
    {
        try {
            Database::pdo()->query('SELECT 1')->fetchColumn();
            $payload = ['status' => 'ok', 'runtime' => 'php-' . PHP_VERSION, 'db' => 'mysql'];
            // Staged deployments write app/RELEASE_ID so health checks can prove which release PHP serves.
            $releaseFile = dirname(__DIR__, 2) . '/RELEASE_ID';
            if (is_file($releaseFile)) {
                $payload['release'] = trim((string) file_get_contents($releaseFile));
            }
            Http::json($payload);
        } catch (\Throwable) {
            Http::json(['status' => 'error', 'db' => 'unreachable'], 503);
        }
    }

    public static function sitemap(): never
    {
        $origin = Http::origin();
        $paths = ['/', '/about', '/services', '/gallery', '/book', '/faq', '/contact', '/booking-policy', '/privacy-policy'];
        $xml = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
        foreach ($paths as $p) {
            $loc = htmlspecialchars($origin . $p, ENT_XML1, 'UTF-8');
            $xml .= "<url><loc>{$loc}</loc></url>";
        }
        $xml .= '</urlset>';
        header('Content-Type: application/xml; charset=utf-8');
        echo $xml;
        exit;
    }
}
