<?php
declare(strict_types=1);

/**
 * Minimal Public PHP API Entry Point (/home/biashara/cuteticle.sellbiashara.com/api.php)
 * Loads the private backend outside the public document root.
 */

$privateBootstrap = getenv('CUTETICLE_APP_BOOTSTRAP') ?: '/home/biashara/apps/cuteticle/bootstrap.php';
if (!is_file($privateBootstrap)) {
    // Fallback for local repository testing
    $privateBootstrap = dirname(__DIR__) . '/app/bootstrap.php';
}

require_once $privateBootstrap;

Cuteticle\Routes\Router::dispatch();
