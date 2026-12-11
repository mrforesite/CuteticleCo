<?php
declare(strict_types=1);

namespace Cuteticle;

/**
 * Official Trinidad & Tobago PayWise API Client (Contract 2024-10-01)
 * Docs: https://docs.paywise.co/
 *   - POST /payments/request?version=2024-10-01
 *   - GET  /payments/status?version=2024-10-01&api_key=...&payment_details_id=...
 *
 * Security:
 *   - Card-only hosted checkout (payment_channel=payment_link, payment_method=card).
 *   - Never collects, stores, or logs card numbers, CVVs, or credentials.
 */
final class PayWiseClient
{
    /** @return array<string, string>|null */
    public static function config(): ?array
    {
        $subKey = trim(Config::get('PAYWISE_SUBSCRIPTION_KEY'));
        $apiKey = trim(Config::get('PAYWISE_API_KEY'));
        $mobile = trim(Config::get('PAYWISE_MERCHANT_MOBILE'));
        if ($subKey === '' || $apiKey === '' || $mobile === '') {
            return null;
        }

        $rawEnv = strtolower(trim(Config::get('PAYWISE_ENV', 'sandbox')));
        $env = ($rawEnv === 'production' || $rawEnv === 'prod') ? 'production' : 'sandbox';
        $defaultBase = $env === 'production' ? 'https://api.paywise.co' : 'https://sandbox-api.paywise.co';
        $baseUrl = rtrim(Config::get('PAYWISE_API_BASE_URL', $defaultBase), '/');

        if ($env === 'production' && !str_starts_with($baseUrl, 'https://')) {
            return null;
        }

        return [
            'env' => $env,
            'apiBaseUrl' => $baseUrl,
            'apiVersion' => Config::get('PAYWISE_API_VERSION', '2024-10-01'),
            'subscriptionKey' => $subKey,
            'apiKey' => $apiKey,
            'merchantMobile' => self::normalizeTrinidadMobile($mobile),
            'ipAddress' => Config::get('PAYWISE_IP_ADDRESS', '127.0.0.1'),
        ];
    }

    public static function isConfigured(): bool
    {
        return self::config() !== null;
    }

    /** @return array<string, mixed> */
    public static function publicInfo(): array
    {
        $cfg = self::config();
        return [
            'provider' => 'paywise',
            'configured' => $cfg !== null,
            'environment' => $cfg['env'] ?? 'sandbox',
        ];
    }

    public static function normalizeTrinidadMobile(?string $phone): string
    {
        $digits = preg_replace('/\D+/', '', (string) $phone) ?? '';
        if ($digits === '') {
            return '';
        }
        if (strlen($digits) === 7) {
            return '+1868' . $digits;
        }
        if (strlen($digits) === 10 && str_starts_with($digits, '868')) {
            return '+1' . $digits;
        }
        if (strlen($digits) === 11 && str_starts_with($digits, '1')) {
            return '+' . $digits;
        }
        return '+' . $digits;
    }

    public static function parseMoneyToCents(mixed $value): ?int
    {
        if (is_int($value) || is_float($value)) {
            return (int) round(((float) $value) * 100);
        }
        if (is_string($value)) {
            $cleaned = trim(preg_replace('/[^0-9.\-]/', '', $value) ?? '');
            if ($cleaned !== '' && is_numeric($cleaned)) {
                return (int) round(((float) $cleaned) * 100);
            }
        }
        return null;
    }

    /**
     * @param array<string, mixed> $raw
     * @return array<string, mixed>
     */
    public static function sanitizePayload(array $raw): array
    {
        $out = [];
        foreach ($raw as $k => $v) {
            $lower = strtolower((string) $k);
            if (
                str_contains($lower, 'api_key') ||
                str_contains($lower, 'subscription') ||
                str_contains($lower, 'cvv') ||
                str_contains($lower, 'card_number') ||
                str_contains($lower, 'pan') ||
                str_contains($lower, 'password') ||
                str_contains($lower, 'secret')
            ) {
                continue;
            }
            $out[$k] = $v;
        }
        return $out;
    }

    /**
     * @param array<string, mixed> $input
     * @return array<string, mixed>
     */
    public static function createPaymentRequest(array $input): array
    {
        $cfg = self::config();
        if (!$cfg) {
            return ['ok' => false, 'error' => 'PayWise payment gateway is not configured yet.'];
        }

        $amountStr = number_format(((int) $input['amountCents']) / 100, 2, '.', '');
        $url = $cfg['apiBaseUrl'] . '/payments/request?version=' . rawurlencode($cfg['apiVersion']);

        $payload = [
            'api_key' => $cfg['apiKey'],
            'fraud_check' => 0,
            'transaction_request' => [
                'id' => $input['merchantTransactionRef'],
                'amount' => $amountStr,
                'currency' => 'TTD',
                'description' => substr((string) $input['description'], 0, 200),
                'fees' => ['pays_fees' => 1, 'payer_covers' => 0],
                'payees' => [[
                    'mobile_number' => $cfg['merchantMobile'],
                    'amount' => $amountStr,
                    'delay_days' => 0,
                ]],
                'payers' => [[
                    'mobile_number' => self::normalizeTrinidadMobile((string) $input['payerMobile']),
                    'first_name' => trim((string) $input['payerFirstName']),
                    'last_name' => trim((string) $input['payerLastName']),
                    'email' => trim((string) $input['payerEmail']),
                    'payment_channel' => 'payment_link',
                    'payment_method' => 'card',
                    'amount' => $amountStr,
                ]],
                'urls' => [
                    'success' => $input['successUrl'],
                    'notify' => $input['notifyUrl'],
                    'error' => $input['errorUrl'],
                    'callback' => $input['callbackUrl'],
                ],
            ],
        ];

        $res = self::httpRequest('POST', $url, $cfg, $payload);
        if (!$res['ok']) {
            return ['ok' => false, 'error' => $res['error'] ?? 'PayWise request failed.'];
        }

        $body = $res['body'];
        $details = is_array($body['payment_details'] ?? null) ? $body['payment_details'] : [];
        $payers = is_array($details['payers'] ?? null) ? $details['payers'] : [];
        $firstPayer = is_array($payers[0] ?? null) ? $payers[0] : [];

        $paywisePaymentId = is_string($details['id'] ?? null) ? $details['id'] : null;
        $checkoutUrl = is_string($firstPayer['url'] ?? null) ? $firstPayer['url'] : null;

        if (!$paywisePaymentId || !$checkoutUrl) {
            return ['ok' => false, 'error' => 'PayWise response did not include a hosted checkout URL.'];
        }

        return [
            'ok' => true,
            'paywisePaymentId' => $paywisePaymentId,
            'transactionId' => $details['transaction_id'] ?? $input['merchantTransactionRef'],
            'checkoutUrl' => $checkoutUrl,
            'rawStatus' => $firstPayer['status'] ?? 'Pending',
        ];
    }

    /**
     * Parse both documented PayWise 2024-10-01 status shapes.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public static function parseStatusResponse(array $body): array
    {
        $txReq = is_array($body['transaction_request'] ?? null) ? $body['transaction_request'] : [];
        $details = is_array($body['payment_details'] ?? null) ? $body['payment_details'] : [];
        $payStatusObj = is_array($body['payments_status'] ?? null) ? $body['payments_status'] : [];
        $payers = is_array($body['payers'] ?? null)
            ? $body['payers']
            : (is_array($details['payers'] ?? null) ? $details['payers'] : []);
        $payees = is_array($body['payees'] ?? null) ? $body['payees'] : [];

        $firstPayer = is_array($payers[0] ?? null) ? $payers[0] : [];
        $firstPayee = is_array($payees[0] ?? null) ? $payees[0] : [];

        $paywisePaymentId = $details['id'] ?? $body['id'] ?? null;
        $merchantRef = $txReq['id'] ?? $body['transaction_id'] ?? $details['transaction_id'] ?? null;

        $rawStatus = $details['status'] ?? $txReq['status'] ?? null;
        if ($rawStatus === null && is_string($body['status'] ?? null)) {
            $low = strtolower($body['status']);
            if ($low !== 'success' && $low !== 'error') {
                $rawStatus = $body['status'];
            }
        }

        $currency = $details['currency'] ?? $body['currency'] ?? null;
        $amountCents = self::parseMoneyToCents($details['amount'] ?? $body['amount'] ?? null);
        $paidAmountCents = self::parseMoneyToCents($payStatusObj['paid'] ?? null) ?? $amountCents;
        $remainingCents = self::parseMoneyToCents($payStatusObj['remaining'] ?? null);

        return [
            'ok' => true,
            'paywisePaymentId' => is_string($paywisePaymentId) ? $paywisePaymentId : null,
            'merchantTransactionRef' => is_string($merchantRef) ? $merchantRef : null,
            'rawStatus' => is_string($rawStatus) ? $rawStatus : null,
            'payerStatus' => is_string($firstPayer['status'] ?? null) ? $firstPayer['status'] : null,
            'currency' => is_string($currency) ? strtoupper($currency) : null,
            'amountCents' => $amountCents,
            'paidAmountCents' => $paidAmountCents,
            'remainingAmountCents' => $remainingCents,
            'paymentMethod' => is_string($firstPayer['payment_method'] ?? null)
                ? strtolower($firstPayer['payment_method'])
                : null,
            'payeeMobile' => is_string($firstPayee['mobile_number'] ?? null)
                ? self::normalizeTrinidadMobile($firstPayee['mobile_number'])
                : null,
            'sanitizedPayload' => self::sanitizePayload($body),
        ];
    }

    /** @return array<string, mixed> */
    public static function fetchPaymentStatus(string $paywisePaymentId): array
    {
        $cfg = self::config();
        if (!$cfg) {
            return ['ok' => false, 'error' => 'PayWise payment gateway credentials are not configured.'];
        }

        $qs = http_build_query([
            'version' => $cfg['apiVersion'],
            'api_key' => $cfg['apiKey'],
            'payment_details_id' => $paywisePaymentId,
        ]);
        $url = $cfg['apiBaseUrl'] . '/payments/status?' . $qs;

        $res = self::httpRequest('GET', $url, $cfg, null);
        if (!$res['ok']) {
            return ['ok' => false, 'error' => $res['error'] ?? 'PayWise status lookup failed.'];
        }
        return self::parseStatusResponse($res['body']);
    }

    /**
     * @param array<string, string> $cfg
     * @param array<string, mixed>|null $payload
     * @return array{ok: bool, body: array<string, mixed>, error?: string}
     */
    private static function httpRequest(string $method, string $url, array $cfg, ?array $payload): array
    {
        $ch = curl_init($url);
        if ($ch === false) {
            return ['ok' => false, 'body' => [], 'error' => 'cURL initialization failed'];
        }

        $headers = [
            'Content-Type: application/json',
            'PW-subscription-key: ' . $cfg['subscriptionKey'],
            'PW-origin-country: TT',
            'PW-request-date: ' . gmdate('Y-m-d H:i:s'),
            'PW-ip-address: ' . $cfg['ipAddress'],
            'User-Agent: Mozilla/5.0 (compatible; TheCuteticleCo/1.0)',
        ];

        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);

        if ($method === 'POST') {
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload, JSON_UNESCAPED_SLASHES));
        }

        $raw = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr = curl_error($ch);
        curl_close($ch);

        if ($raw === false) {
            return ['ok' => false, 'body' => [], 'error' => "Network error contacting PayWise: {$curlErr}"];
        }

        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            $decoded = [];
        }

        if ($httpCode < 200 || $httpCode >= 300 || (($decoded['status'] ?? null) === 'error')) {
            $msg = is_string($decoded['message'] ?? null)
                ? $decoded['message']
                : "PayWise returned HTTP {$httpCode}";
            return ['ok' => false, 'body' => $decoded, 'error' => $msg];
        }

        return ['ok' => true, 'body' => $decoded];
    }
}
