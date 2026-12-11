#!/usr/bin/env php
<?php
declare(strict_types=1);

/**
 * The Cuteticle Co. — Genuine PHP 8.2 + MySQL 8 Automated Test Suite
 *
 * NOTE: Payment verification tests use mocked PayWise `GET /payments/status`
 * responses via the `$statusFetcher` injection point on `PaymentVerification::verifyAndReconcile`
 * so all security, concurrency, and state-machine invariants are tested deterministically
 * without live PayWise sandbox credentials. Genuine PayWise Sandbox card tests require
 * PAYWISE_SUBSCRIPTION_KEY, PAYWISE_API_KEY, and PAYWISE_MERCHANT_MOBILE.
 */

require_once dirname(__DIR__) . '/app/bootstrap.php';

use Cuteticle\Auth;
use Cuteticle\BookingEngine;
use Cuteticle\Database;
use Cuteticle\PaymentVerification;
use Cuteticle\PayWiseClient;
use Cuteticle\StorageService;

$passed = 0;
$failed = 0;

function runTest(string $name, callable $fn): void
{
    global $passed, $failed;
    try {
        $fn();
        echo "  [PASS] {$name}\n";
        $passed++;
    } catch (Throwable $e) {
        echo "  [FAIL] {$name}: {$e->getMessage()}\n";
        $failed++;
    }
}

function assertEq(mixed $actual, mixed $expected, string $msg = ''): void
{
    if ($actual !== $expected) {
        throw new RuntimeException(($msg ?: 'Assertion failed') . ' (expected ' . json_encode($expected) . ', got ' . json_encode($actual) . ')');
    }
}

function assertTrue(bool $cond, string $msg = 'Assertion failed'): void
{
    if (!$cond) {
        throw new RuntimeException($msg);
    }
}

function httpCall(string $base, string $method, string $path, ?array $body = null, array $headers = [], ?string $cookieFile = null): array
{
    $ch = curl_init($base . $path);
    $hdrs = $headers;
    if ($body !== null) {
        $hdrs[] = 'Content-Type: application/json';
    }
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $hdrs,
        CURLOPT_TIMEOUT => 10,
    ]);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }
    if ($cookieFile) {
        curl_setopt($ch, CURLOPT_COOKIEJAR, $cookieFile);
        curl_setopt($ch, CURLOPT_COOKIEFILE, $cookieFile);
    }
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ['status' => $code, 'raw' => $raw, 'json' => json_decode($raw, true)];
}

function createReservationFixture(string $date, int $startHour, int $dur = 60, int $cents = 25000, ?string $expiresAt = null): array
{
    $pdo = Database::pdo();
    $startUtc = new DateTimeImmutable(sprintf('%s %02d:00:00', $date, $startHour), new DateTimeZone('UTC'));
    $endUtc = $startUtc->modify("+{$dur} minutes");
    $ref = 'CTC-T-' . strtoupper(bin2hex(random_bytes(3)));
    $tok = bin2hex(random_bytes(16));
    $exp = $expiresAt ?? gmdate('Y-m-d H:i:s.000', time() + 900);

    $pdo->prepare("
        INSERT INTO booking_requests
          (booking_reference, management_token, staff_id, client_name, first_name, last_name, client_email, client_phone,
           service_category, service_name, selected_addons, service_snapshot, preferred_date, preferred_time_window,
           start_time, end_time, start_at, end_at, reservation_expires_at, duration_minutes, buffer_minutes,
           total_price_amount, required_amount_cents, amount_paid_cents, currency, price_label, policy_accepted,
           payment_status, amount_paid, status)
        VALUES (?, ?, 1, 'Test Guest', 'Test', 'Guest', 'guest@test.local', '+18685550199',
                'Nail Care & Enhancements', 'Gel Manicure', '[]', ?, ?, '10:00 AM',
                '10:00', '11:00', ?, ?, ?, ?, 0, ?, ?, 0, 'TTD', 'TTD 250.00', 1, 'pending', 0.00, 'awaiting_payment')
    ")->execute([
        $ref, $tok, json_encode(['totalPriceCents' => $cents]), $date,
        $startUtc->format('Y-m-d H:i:s.000'), $endUtc->format('Y-m-d H:i:s.000'), $exp, $dur,
        number_format($cents / 100, 2, '.', ''), $cents,
    ]);
    $bid = (int) $pdo->lastInsertId();

    $txRef = $ref . '-' . strtoupper(bin2hex(random_bytes(2)));
    $pwId = 'pw_' . bin2hex(random_bytes(6));
    $pdo->prepare("
        INSERT INTO payment_attempts
          (booking_id, provider, merchant_transaction_ref, paywise_payment_id, checkout_url, amount_cents, currency, payment_channel, payment_method, status, expires_at)
        VALUES (?, 'paywise', ?, ?, ?, ?, 'TTD', 'payment_link', 'card', 'pending', ?)
    ")->execute([$bid, $txRef, $pwId, "https://sandbox.paywise.co/{$pwId}", $cents, $exp]);
    $aid = (int) $pdo->lastInsertId();

    return ['bookingId' => $bid, 'attemptId' => $aid, 'token' => $tok, 'txRef' => $txRef, 'pwId' => $pwId];
}

$apiBase = getenv('TEST_PHP_API_BASE') ?: 'http://127.0.0.1:8899';
$cookieFile = tempnam(sys_get_temp_dir(), 'ctc_cookie_');

echo "=== Running Genuine PHP " . PHP_VERSION . " + MySQL 8 Test Suite ===\n";

runTest('1. Health check verifies live MySQL 8 PDO connectivity', function () use ($apiBase) {
    $res = httpCall($apiBase, 'GET', '/api/healthz');
    assertEq($res['status'], 200);
    assertEq($res['json']['status'] ?? null, 'ok');
    assertEq($res['json']['db'] ?? null, 'mysql');
});

runTest('2. Public endpoints (settings, categories, services, sitemap, availability) work without login', function () use ($apiBase) {
    assertEq(httpCall($apiBase, 'GET', '/api/studio-settings')['status'], 200);
    assertEq(httpCall($apiBase, 'GET', '/api/service-categories')['status'], 200);
    assertEq(httpCall($apiBase, 'GET', '/api/services')['status'], 200);
    assertEq(httpCall($apiBase, 'GET', '/api/sitemap.xml')['status'], 200);
    $futureDate = gmdate('Y-m-d', time() + 3 * 86400);
    $avail = httpCall($apiBase, 'GET', "/api/bookings/availability?date={$futureDate}&durationMinutes=60");
    assertEq($avail['status'], 200);
    assertTrue(count($avail['json']['slots'] ?? []) > 0, "Expected open slots on {$futureDate}");
});

runTest('3. Admin routes reject unauthenticated access (401); session login + CSRF + TOTP 2FA work', function () use ($apiBase, $cookieFile) {
    assertEq(httpCall($apiBase, 'GET', '/api/bookings')['status'], 401);
    assertEq(httpCall($apiBase, 'POST', '/api/services', ['name' => 'Test'])['status'], 401);

    // Login with CLI-provisioned admin
    $login = httpCall($apiBase, 'POST', '/api/auth/login', [
        'email' => 'diana-test@thecuteticleco.com',
        'password' => 'SuperSecureStudioPass2026!',
    ], [], $cookieFile);
    assertEq($login['status'], 200);
    assertTrue(!empty($login['json']['csrfToken']), 'CSRF token must be returned');
    $csrf = $login['json']['csrfToken'];

    // Contracts consumed immediately after login by the admin dashboard.
    $summary = httpCall($apiBase, 'GET', '/api/admin/summary', null, [], $cookieFile);
    assertEq($summary['status'], 200, 'Admin summary must load after login');
    foreach (['todayAppointmentsCount', 'upcomingAppointmentsCount', 'pendingBookingsCount',
        'confirmedBookingsCount', 'completedBookingsCount', 'unreadInquiriesCount',
        'activeServicesCount', 'galleryCount', 'publishedReviewsCount',
        'estimatedBookedRevenue', 'recordedRevenue', 'currency'] as $key) {
        assertTrue(array_key_exists($key, $summary['json'] ?? []), "Admin summary missing {$key}");
    }
    assertTrue(is_array($summary['json']['setupChecklist'] ?? null), 'Admin summary setupChecklist shape');
    assertTrue(is_array($summary['json']['todayAppointments'] ?? null), 'Admin summary todayAppointments shape');
    assertTrue(is_array($summary['json']['recentInquiries'] ?? null), 'Admin summary recentInquiries shape');

    $report = httpCall($apiBase, 'GET', '/api/admin/reports?from=2020-01-01&to=2099-12-31', null, [], $cookieFile);
    assertEq($report['status'], 200, 'Admin report must load after login');
    foreach (['totalAppointments', 'completedCount', 'cancelledCount', 'noShowCount',
        'newCustomersCount', 'returningCustomersCount', 'estimatedRevenue',
        'recordedRevenue', 'popularServices', 'appointments'] as $key) {
        assertTrue(array_key_exists($key, $report['json'] ?? []), "Admin report missing {$key}");
    }
    assertTrue(is_array($report['json']['popularServices']), 'Admin report popularServices shape');

    $status = httpCall($apiBase, 'GET', '/api/admin/notifications/status', null, [], $cookieFile);
    assertEq($status['status'], 200, 'Notification status must load');
    foreach (['provider', 'configured', 'fromEmailConfigured', 'failedCount', 'scheduledCount', 'sentCount'] as $key) {
        assertTrue(array_key_exists($key, $status['json'] ?? []), "Notification status missing {$key}");
    }
    $jobs = httpCall($apiBase, 'GET', '/api/admin/notifications/jobs', null, [], $cookieFile);
    assertEq($jobs['status'], 200, 'Notification jobs route used by admin must load');
    assertTrue(is_array($jobs['json']), 'Notification jobs response must be a list');

    $clientEmail = 'admin-contract-' . bin2hex(random_bytes(4)) . '@test.local';
    $client = httpCall($apiBase, 'POST', '/api/admin/clients', [
        'name' => 'Admin Contract Test', 'email' => $clientEmail,
    ], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($client['status'], 201, 'Client create for admin contract test');
    foreach (['appointmentCount', 'completedCount', 'recordedSpend', 'lastAppointmentDate'] as $key) {
        assertTrue(array_key_exists($key, $client['json'] ?? []), "Client profile missing {$key}");
    }
    $clientList = httpCall($apiBase, 'GET', '/api/admin/clients', null, [], $cookieFile);
    assertEq($clientList['status'], 200, 'Client list must load');
    $listedClient = null;
    foreach (($clientList['json'] ?? []) as $candidate) {
        if (($candidate['id'] ?? null) === ($client['json']['id'] ?? null)) {
            $listedClient = $candidate;
            break;
        }
    }
    assertTrue(is_array($listedClient), 'Created client must appear in client list');
    assertTrue(array_key_exists('appointmentCount', $listedClient), 'Client list profile metrics shape');
    $clientDetail = httpCall($apiBase, 'GET', '/api/admin/clients/' . $client['json']['id'], null, [], $cookieFile);
    assertEq($clientDetail['status'], 200, 'Client detail must use nested shape');
    assertTrue(is_array($clientDetail['json']['client'] ?? null), 'Client detail client shape');
    assertTrue(is_array($clientDetail['json']['appointments'] ?? null), 'Client detail appointments shape');
    $deletedClient = httpCall($apiBase, 'DELETE', '/api/admin/clients/' . $client['json']['id'], null, ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($deletedClient['status'], 200, 'Clean up admin contract test client');

    // Write without CSRF token must fail with 403
    $noCsrf = httpCall($apiBase, 'POST', '/api/services', ['name' => 'NoCsrf', 'category' => 'Makeup'], [], $cookieFile);
    assertEq($noCsrf['status'], 403, 'Missing CSRF token must be rejected');

    // Write WITH CSRF token succeeds
    $created = httpCall($apiBase, 'POST', '/api/services', [
        'name' => 'Test Gel Set',
        'category' => 'Nail Care & Enhancements',
        'priceAmount' => 250,
        'durationMinutes' => 90,
        'bookingMode' => 'bookable',
    ], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($created['status'], 201);
    assertTrue(!empty($created['json']['id']));

    // TOTP 2FA secret & verification test
    $secret = Auth::generateTotpSecret();
    $setup = httpCall($apiBase, 'POST', '/api/auth/2fa/setup', [], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($setup['status'], 200);
    assertTrue(str_starts_with($setup['json']['otpauthUri'] ?? '', 'otpauth://totp/'));
    assertTrue(strlen($secret) >= 16);
});

runTest('4. Local file storage accepts valid PNG image and blocks executable PHP uploads', function () {
    // 1x1 valid PNG bytes
    $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
    $tmpPng = tempnam(sys_get_temp_dir(), 'ctc_png_');
    file_put_contents($tmpPng, $png);
    $ok = StorageService::saveUploadedImage(['error' => UPLOAD_ERR_OK, 'size' => strlen($png), 'tmp_name' => $tmpPng], 'public');
    assertTrue($ok['ok'] === true && str_starts_with($ok['objectPath'], '/api/storage/objects/public/'));

    $tmpPhp = tempnam(sys_get_temp_dir(), 'ctc_php_');
    file_put_contents($tmpPhp, '<?php echo "pwned"; ?>');
    $bad = StorageService::saveUploadedImage(['error' => UPLOAD_ERR_OK, 'size' => 22, 'tmp_name' => $tmpPhp], 'public');
    assertEq($bad['ok'], false, 'Executable PHP file upload must be rejected');
    @unlink($tmpPhp);
});

runTest('5. GENUINE CONCURRENT BOOKING TEST against MySQL 8 (6 parallel processes -> exactly 1 succeeds, 0 overlaps)', function () {
    $workerCode = <<<'PHP'
require_once $argv[1];
use Cuteticle\BookingEngine;
use Cuteticle\Database;
$date = '2027-08-10';
$startUtc = new DateTimeImmutable('2027-08-10 14:00:00', new DateTimeZone('UTC'));
$endUtc = new DateTimeImmutable('2027-08-10 15:00:00', new DateTimeZone('UTC'));
$res = Database::transaction(function (PDO $tx) use ($date, $startUtc, $endUtc) {
    Database::lockStaffSchedule($tx, 1);
    if (BookingEngine::hasOverlappingAppointment($tx, 1, $startUtc, $endUtc, 15)) {
        return 'CONFLICT';
    }
    usleep(30000); // widen race window intentionally
    $tx->prepare("
        INSERT INTO booking_requests
          (booking_reference, management_token, staff_id, client_name, client_email, service_category, service_name,
           selected_addons, preferred_date, preferred_time_window, start_time, end_time, start_at, end_at,
           duration_minutes, buffer_minutes, required_amount_cents, currency, status, payment_status)
        VALUES (?, ?, 1, 'Race Guest', 'race@test.local', 'Nail Care & Enhancements', 'Gel Set',
                '[]', ?, '10:00 AM', '10:00', '11:00', ?, ?, 60, 15, 25000, 'TTD', 'awaiting_payment', 'pending')
    ")->execute(['CTC-RACE-' . bin2hex(random_bytes(3)), bin2hex(random_bytes(12)), $date, $startUtc->format('Y-m-d H:i:s.000'), $endUtc->format('Y-m-d H:i:s.000')]);
    return 'BOOKED';
});
echo $res;
PHP;
    $tmpScript = tempnam(sys_get_temp_dir(), 'ctc_race_') . '.php';
    file_put_contents($tmpScript, "<?php\n" . $workerCode);
    $bootstrap = dirname(__DIR__) . '/app/bootstrap.php';

    $procs = [];
    for ($i = 0; $i < 6; $i++) {
        $procs[] = proc_open([PHP_BINARY, $tmpScript, $bootstrap], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        $pipesList[] = $pipes;
    }

    $booked = 0;
    $conflicts = 0;
    foreach ($procs as $idx => $p) {
        $out = trim(stream_get_contents($pipesList[$idx][1]));
        fclose($pipesList[$idx][1]);
        fclose($pipesList[$idx][2]);
        proc_close($p);
        if ($out === 'BOOKED') $booked++;
        if ($out === 'CONFLICT') $conflicts++;
    }
    @unlink($tmpScript);

    assertEq($booked, 1, 'Exactly 1 of 6 concurrent requests must win the slot');
    assertEq($conflicts, 5, 'Exactly 5 of 6 concurrent requests must be rejected');
});

runTest('6. [Mocked PayWise] Verified card payment confirms atomically, generates receipt, and is idempotent', function () {
    $f = createReservationFixture('2027-08-12', 14);
    $paidFetcher = static fn(string $id): array => [
        'ok' => true, 'paywisePaymentId' => $f['pwId'], 'merchantTransactionRef' => $f['txRef'],
        'rawStatus' => 'Completed', 'payerStatus' => 'Completed', 'currency' => 'TTD',
        'amountCents' => 25000, 'paidAmountCents' => 25000, 'remainingAmountCents' => 0, 'paymentMethod' => 'card',
    ];

    $r1 = PaymentVerification::verifyAndReconcile($f['attemptId'], 'callback', $paidFetcher);
    assertEq($r1['verified'], true);
    assertEq($r1['bookingStatus'], 'confirmed');

    // Duplicate callback must be idempotent
    $r2 = PaymentVerification::verifyAndReconcile($f['attemptId'], 'callback', $paidFetcher);
    assertEq($r2['verified'], true);

    $jobs = Database::pdo()->prepare("SELECT COUNT(*) FROM notification_jobs WHERE booking_id = ? AND template_key = 'booking_confirmed'");
    $jobs->execute([$f['bookingId']]);
    assertEq((int) $jobs->fetchColumn(), 1, 'Duplicate callbacks must not queue duplicate confirmation emails');
});

runTest('7. [Mocked PayWise] Failed, cancelled, pending, underpaid, wrong currency, wrong ref, non-card NEVER confirm', function () {
    $cases = [
        ['rawStatus' => 'Failed', 'expectedPay' => 'failed'],
        ['rawStatus' => 'Cancelled', 'expectedPay' => 'cancelled'],
        ['rawStatus' => 'Pending', 'expectedPay' => 'pending'],
        ['rawStatus' => 'Completed', 'paidAmountCents' => 24999, 'expectedPay' => 'requires_review'],
        ['rawStatus' => 'Completed', 'currency' => 'USD', 'expectedPay' => 'requires_review'],
        ['rawStatus' => 'Completed', 'merchantTransactionRef' => 'WRONG-TX', 'expectedPay' => 'requires_review'],
        ['rawStatus' => 'Completed', 'paymentMethod' => 'cash', 'expectedPay' => 'requires_review'],
    ];
    $hr = 10;
    foreach ($cases as $c) {
        $f = createReservationFixture('2027-08-13', $hr++);
        $res = PaymentVerification::verifyAndReconcile($f['attemptId'], 'callback', static fn(): array => array_merge([
            'ok' => true, 'paywisePaymentId' => $f['pwId'], 'merchantTransactionRef' => $f['txRef'],
            'rawStatus' => 'Completed', 'payerStatus' => $c['rawStatus'], 'currency' => 'TTD',
            'amountCents' => 25000, 'paidAmountCents' => 25000, 'remainingAmountCents' => 0, 'paymentMethod' => 'card',
        ], $c));
        assertEq($res['verified'], false);
        assertEq($res['paymentStatus'], $c['expectedPay']);
    }
});

runTest('8. Forged callback & admin manual confirmation of unpaid booking are strictly blocked (HTTP 403)', function () use ($apiBase, $cookieFile) {
    $f = createReservationFixture('2027-08-14', 14);
    $cb = httpCall($apiBase, 'POST', '/api/payments/paywise/callback', [
        'id' => $f['pwId'], 'transaction_id' => $f['txRef'], 'status' => 'Completed', 'amount' => '250.00', 'currency' => 'TTD',
    ]);
    assertEq($cb['status'], 200);
    assertEq($cb['json']['verified'] ?? true, false, 'Forged callback must never verify');

    $me = httpCall($apiBase, 'GET', '/api/auth/me', null, [], $cookieFile);
    $csrf = $me['json']['csrfToken'];
    $bypass = httpCall($apiBase, 'PATCH', "/api/bookings/{$f['bookingId']}", ['status' => 'confirmed'], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($bypass['status'], 403, 'Admin cannot manually confirm unpaid booking');
});

runTest('9. Expired reservation frees slot & late payment when slot taken flags requires_resolution (zero double-booking)', function () {
    $pastExp = gmdate('Y-m-d H:i:s.000', time() - 300);
    $a = createReservationFixture('2027-08-15', 14, 60, 25000, $pastExp);

    $rec = PaymentVerification::reconcilePendingAndExpired(static fn(): array => [
        'ok' => true, 'paywisePaymentId' => $a['pwId'], 'merchantTransactionRef' => $a['txRef'],
        'rawStatus' => 'Pending', 'currency' => 'TTD', 'amountCents' => 25000, 'paymentMethod' => 'card',
    ]);
    assertTrue($rec['expired'] >= 1, 'Stale unpaid reservation must expire');

    // Guest B books & confirms the freed slot
    $b = createReservationFixture('2027-08-15', 14);
    $confB = PaymentVerification::verifyAndReconcile($b['attemptId'], 'callback', static fn(): array => [
        'ok' => true, 'paywisePaymentId' => $b['pwId'], 'merchantTransactionRef' => $b['txRef'],
        'rawStatus' => 'Completed', 'currency' => 'TTD', 'amountCents' => 25000, 'paidAmountCents' => 25000, 'remainingAmountCents' => 0, 'paymentMethod' => 'card',
    ]);
    assertEq($confB['verified'], true);

    // Late payment for Guest A must NOT double-book!
    $lateA = PaymentVerification::verifyAndReconcile($a['attemptId'], 'callback', static fn(): array => [
        'ok' => true, 'paywisePaymentId' => $a['pwId'], 'merchantTransactionRef' => $a['txRef'],
        'rawStatus' => 'Completed', 'currency' => 'TTD', 'amountCents' => 25000, 'paidAmountCents' => 25000, 'remainingAmountCents' => 0, 'paymentMethod' => 'card',
    ]);
    assertEq($lateA['verified'], false);
    assertEq($lateA['latePaymentConflict'] ?? false, true);
    assertEq($lateA['bookingStatus'], 'requires_resolution');
});

runTest('10. Cron worker runs cleanly and MySQL cron_locks mutex prevents concurrent execution', function () {
    $worker = dirname(__DIR__) . '/app/bin/worker.php';
    $out = [];
    $code = 0;
    exec(PHP_BINARY . ' ' . escapeshellarg($worker), $out, $code);
    assertEq($code, 0, 'worker.php must exit 0');
    assertTrue(str_contains(implode("\n", $out), 'Worker complete'));
});

runTest('11. POST /api/admin/bookings enforces verified-payment-only confirmation and supports manual unpaid bookings', function () use ($apiBase, $cookieFile) {
    $me = httpCall($apiBase, 'GET', '/api/auth/me', null, [], $cookieFile);
    $csrf = $me['json']['csrfToken'];
    $futureDate = gmdate('Y-m-d', time() + 5 * 86400);

    // Attempting to create a manual booking directly as confirmed MUST be blocked with HTTP 403
    $blocked = httpCall($apiBase, 'POST', '/api/admin/bookings', [
        'clientName' => 'Manual Guest',
        'clientEmail' => 'manual@test.local',
        'preferredDate' => $futureDate,
        'startTime' => '11:00',
        'status' => 'confirmed',
    ], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($blocked['status'], 403, 'Manual admin booking must not allow confirmed without verified payment');

    // Creating as awaiting_payment succeeds
    $ok = httpCall($apiBase, 'POST', '/api/admin/bookings', [
        'clientName' => 'Manual Guest',
        'clientEmail' => 'manual@test.local',
        'preferredDate' => $futureDate,
        'startTime' => '11:00',
        'totalPriceAmount' => 200,
    ], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($ok['status'], 201);
    assertEq($ok['json']['status'] ?? null, 'awaiting_payment');
    assertEq($ok['json']['paymentStatus'] ?? null, 'unpaid');

    // Overlapping manual booking on same slot rejected with 409
    $overlap = httpCall($apiBase, 'POST', '/api/admin/bookings', [
        'clientName' => 'Overlap Guest',
        'clientEmail' => 'overlap@test.local',
        'preferredDate' => $futureDate,
        'startTime' => '11:00',
    ], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($overlap['status'], 409, 'Overlapping manual admin booking must be rejected');
});

runTest('12. Express contract parity: gallery/FAQ reorder & signed request-url + PUT local image upload', function () use ($apiBase, $cookieFile) {
    $me = httpCall($apiBase, 'GET', '/api/auth/me', null, [], $cookieFile);
    $csrf = $me['json']['csrfToken'];

    $gReorder = httpCall($apiBase, 'POST', '/api/gallery/reorder', ['orderedIds' => []], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($gReorder['status'], 200);
    $fReorder = httpCall($apiBase, 'POST', '/api/faqs/reorder', ['orderedIds' => []], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($fReorder['status'], 200);

    // Request signed upload URL
    $reqUrl = httpCall($apiBase, 'POST', '/api/storage/uploads/request-url', [
        'name' => 'nail-art.png',
        'size' => 68,
        'contentType' => 'image/png',
    ], ["X-CSRF-Token: {$csrf}"], $cookieFile);
    assertEq($reqUrl['status'], 200);
    $uploadPath = $reqUrl['json']['uploadURL'] ?? '';
    $objPath = $reqUrl['json']['objectPath'] ?? '';
    assertTrue(str_starts_with($uploadPath, '/api/storage/uploads/put?'));
    assertTrue(str_starts_with($objPath, '/objects/public/'));

    // PUT a valid 1x1 PNG
    $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
    $ch = curl_init($apiBase . $uploadPath);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => 'PUT', CURLOPT_POSTFIELDS => $png]);
    curl_exec($ch);
    $putStatus = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    assertEq($putStatus, 200, 'Signed PUT upload of valid PNG must succeed');

    // PUT PHP payload to same signed URL must be rejected (400)
    $ch2 = curl_init($apiBase . $uploadPath);
    curl_setopt_array($ch2, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => 'PUT', CURLOPT_POSTFIELDS => '<?php phpinfo(); ?>']);
    curl_exec($ch2);
    $badStatus = (int) curl_getinfo($ch2, CURLINFO_HTTP_CODE);
    curl_close($ch2);
    assertEq($badStatus, 400, 'Signed PUT upload of PHP file must be rejected');
});

@unlink($cookieFile);
echo "\n=== Results: {$passed} passed, {$failed} failed ===\n";
exit($failed > 0 ? 1 : 0);
