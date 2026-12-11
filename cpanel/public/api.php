<?php
declare(strict_types=1);

/**
 * Minimal Public PHP API Entry Point (/home/biashara/cuteticle.sellbiashara.com/api.php)
 * Loads the private backend outside the public document root.
 *
 * Staged releases live in /home/biashara/releases/cuteticle/<release_id>/{public,app}; the
 * document root is a symlink to <release_id>/public. Loading the sibling ../app of the SAME
 * release keeps every request self-consistent while PHP-FPM workers pick up a symlink switch.
 */

$privateBootstrap = getenv('CUTETICLE_APP_BOOTSTRAP') ?: '';
if ($privateBootstrap === '' || !is_file($privateBootstrap)) {
    $privateBootstrap = '';
    // Resolve the ACTIVE release on every request with readlink() (an uncached syscall) instead of
    // __DIR__: PHP OPcache can keep serving this file compiled under a previous symlink target,
    // which would otherwise pin requests to the old release after a switch or rollback.
    $docRoot = rtrim((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''), '/');
    if ($docRoot !== '' && is_link($docRoot)) {
        $target = readlink($docRoot);
        if (is_string($target) && $target !== '') {
            if ($target[0] !== '/') {
                $target = dirname($docRoot) . '/' . $target;
            }
            $privateBootstrap = dirname($target) . '/app/bootstrap.php';  // <release>/app
        }
    }
}
if ($privateBootstrap === '' || !is_file($privateBootstrap)) {
    $privateBootstrap = dirname(__DIR__) . '/app/bootstrap.php';           // same staged release
}
if (!is_file($privateBootstrap)) {
    $privateBootstrap = '/home/biashara/apps/cuteticle/bootstrap.php';    // legacy non-staged layout
}

require_once $privateBootstrap;

Cuteticle\Routes\Router::dispatch();
