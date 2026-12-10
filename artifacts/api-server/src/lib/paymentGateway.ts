/**
 * Official Trinidad & Tobago PayWise API Wrapper Client (Contract 2024-10-01)
 * Docs:
 *  - POST /payments/request?version=2024-10-01
 *  - GET  /payments/status?version=2024-10-01&api_key=...&payment_details_id=...
 *
 * Security:
 *  - Credentials live exclusively in Replit Secrets / environment variables.
 *  - Never collects, stores, or logs card numbers, CVVs, or expiration dates.
 *  - Never simulates a successful payment in production.
 */

import { logger } from "./logger";

export interface PayWiseConfig {
  env: "sandbox" | "production";
  apiBaseUrl: string;
  apiVersion: string;
  subscriptionKey: string;
  apiKey: string;
  merchantMobile: string;
  ipAddress: string;
  appBaseUrl: string;
}

export interface PayWiseCreateRequestInput {
  merchantTransactionRef: string;
  amountCents: number;
  currency: "TTD";
  description: string;
  payerFirstName: string;
  payerLastName: string;
  payerEmail: string;
  payerMobile: string;
  successUrl: string;
  errorUrl: string;
  notifyUrl: string;
  callbackUrl: string;
}

export interface PayWiseCreateRequestResult {
  ok: boolean;
  paywisePaymentId?: string;
  transactionId?: string;
  checkoutUrl?: string;
  rawStatus?: string;
  error?: string;
}

export interface PayWiseNormalizedStatus {
  ok: boolean;
  paywisePaymentId?: string;
  merchantTransactionRef?: string;
  rawStatus?: string;
  payerStatus?: string;
  currency?: string;
  amountCents?: number;
  paidAmountCents?: number;
  remainingAmountCents?: number;
  paymentMethod?: string;
  payeeMobile?: string;
  sanitizedPayload?: Record<string, unknown>;
  error?: string;
}

function formatUtcPayWiseDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

export function formatCentsToDecimalString(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2);
}

export function parsePayWiseMoneyToCents(
  value: unknown,
): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value * 100);
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]/g, "").trim();
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return Math.round(parsed * 100);
  }
  return undefined;
}

export function normalizeTrinidadMobile(phone?: string | null): string {
  const digits = (phone || "").replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.length === 7) return `+1868${digits}`;
  if (digits.length === 10 && digits.startsWith("868")) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return phone?.trim().startsWith("+") ? `+${digits}` : `+${digits}`;
}

export function getPayWiseConfig(): PayWiseConfig | null {
  const subscriptionKey = process.env.PAYWISE_SUBSCRIPTION_KEY?.trim() || "";
  const apiKey = process.env.PAYWISE_API_KEY?.trim() || "";
  const merchantMobile = process.env.PAYWISE_MERCHANT_MOBILE?.trim() || "";

  if (!subscriptionKey || !apiKey || !merchantMobile) {
    return null;
  }

  const rawEnv = (process.env.PAYWISE_ENV || "sandbox").trim().toLowerCase();
  const env: "sandbox" | "production" =
    rawEnv === "production" || rawEnv === "prod" ? "production" : "sandbox";

  const defaultBase =
    env === "production"
      ? "https://api.paywise.co"
      : "https://sandbox-api.paywise.co";

  const apiBaseUrl = (process.env.PAYWISE_API_BASE_URL?.trim() || defaultBase).replace(
    /\/+$/,
    "",
  );

  // Enforce HTTPS-only endpoints in production
  if (env === "production" && !apiBaseUrl.startsWith("https://")) {
    logger.error("PAYWISE_API_BASE_URL must use HTTPS in production");
    return null;
  }

  return {
    env,
    apiBaseUrl,
    apiVersion: process.env.PAYWISE_API_VERSION?.trim() || "2024-10-01",
    subscriptionKey,
    apiKey,
    merchantMobile: normalizeTrinidadMobile(merchantMobile),
    ipAddress: process.env.PAYWISE_IP_ADDRESS?.trim() || "127.0.0.1",
    appBaseUrl: (process.env.APP_BASE_URL?.trim() || "").replace(/\/+$/, ""),
  };
}

export function isPayWiseConfigured(): boolean {
  return getPayWiseConfig() !== null;
}

export function getPayWisePublicInfo(): {
  provider: "paywise";
  configured: boolean;
  environment: "sandbox" | "production";
} {
  const cfg = getPayWiseConfig();
  return {
    provider: "paywise",
    configured: cfg !== null,
    environment: cfg?.env ?? "sandbox",
  };
}

function buildPayWiseHeaders(cfg: PayWiseConfig): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "PW-subscription-key": cfg.subscriptionKey,
    "PW-origin-country": "TT",
    "PW-request-date": formatUtcPayWiseDate(),
    "PW-ip-address": cfg.ipAddress,
    "User-Agent": "Mozilla/5.0 (compatible; TheCuteticleCo/1.0)",
  };
}

export async function createPayWisePaymentRequest(
  input: PayWiseCreateRequestInput,
): Promise<PayWiseCreateRequestResult> {
  const cfg = getPayWiseConfig();
  if (!cfg) {
    return {
      ok: false,
      error:
        "PayWise payment gateway is not configured yet. Please contact the studio.",
    };
  }

  const amountStr = formatCentsToDecimalString(input.amountCents);
  const url = `${cfg.apiBaseUrl}/payments/request?version=${encodeURIComponent(cfg.apiVersion)}`;

  const payload = {
    api_key: cfg.apiKey,
    fraud_check: 0,
    transaction_request: {
      id: input.merchantTransactionRef,
      amount: amountStr,
      currency: input.currency,
      description: input.description.slice(0, 200),
      fees: {
        pays_fees: 1,
        payer_covers: 0,
      },
      payees: [
        {
          mobile_number: cfg.merchantMobile,
          amount: amountStr,
          delay_days: 0,
        },
      ],
      payers: [
        {
          mobile_number: normalizeTrinidadMobile(input.payerMobile),
          first_name: input.payerFirstName.trim(),
          last_name: input.payerLastName.trim(),
          email: input.payerEmail.trim(),
          payment_channel: "payment_link",
          payment_method: "card",
          amount: amountStr,
        },
      ],
      urls: {
        success: input.successUrl,
        notify: input.notifyUrl,
        error: input.errorUrl,
        callback: input.callbackUrl,
      },
    },
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: buildPayWiseHeaders(cfg),
      body: JSON.stringify(payload),
    });

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || body.status === "error") {
      const msg =
        typeof body.message === "string"
          ? body.message
          : `PayWise returned HTTP ${res.status}`;
      logger.warn(
        { status: res.status, merchantTransactionRef: input.merchantTransactionRef },
        "PayWise create payment request failed",
      );
      return { ok: false, error: msg };
    }

    const details = (body.payment_details ?? {}) as Record<string, unknown>;
    const payers = Array.isArray(details.payers)
      ? (details.payers as Array<Record<string, unknown>>)
      : [];
    const firstPayer = payers[0] ?? {};
    const checkoutUrl =
      typeof firstPayer.url === "string" ? firstPayer.url : undefined;
    const paywisePaymentId =
      typeof details.id === "string" ? details.id : undefined;
    const transactionId =
      typeof details.transaction_id === "string"
        ? details.transaction_id
        : input.merchantTransactionRef;

    if (!paywisePaymentId || !checkoutUrl) {
      return {
        ok: false,
        error: "PayWise response did not include a hosted checkout URL.",
      };
    }

    return {
      ok: true,
      paywisePaymentId,
      transactionId,
      checkoutUrl,
      rawStatus:
        typeof firstPayer.status === "string" ? firstPayer.status : "Pending",
    };
  } catch (err) {
    logger.error({ err }, "Network error contacting PayWise /payments/request");
    return {
      ok: false,
      error: "Unable to reach PayWise right now. Please try again shortly.",
    };
  }
}

export function sanitizePayWisePayload(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const lower = k.toLowerCase();
    if (
      lower.includes("api_key") ||
      lower.includes("subscription") ||
      lower.includes("cvv") ||
      lower.includes("card_number") ||
      lower.includes("pan") ||
      lower.includes("password") ||
      lower.includes("secret")
    ) {
      continue;
    }
    clone[k] = v;
  }
  return clone;
}

export function parsePayWiseStatusResponse(
  body: Record<string, unknown>,
): PayWiseNormalizedStatus {
  // Supports BOTH documented PayWise shapes:
  // 1) Wrapper envelope: { transaction_request: { id, status }, payment_details: { id, status, currency, amount }, payers: [...] }
  // 2) Request-level snapshot: { id, transaction_id, amount, currency, status, payments_status: { paid, remaining }, payers: [...], payees: [...] }
  const txReq = (body.transaction_request ?? {}) as Record<string, unknown>;
  const details = (body.payment_details ?? {}) as Record<string, unknown>;
  const payStatusObj = (body.payments_status ?? {}) as Record<string, unknown>;
  const payers = Array.isArray(body.payers)
    ? (body.payers as Array<Record<string, unknown>>)
    : Array.isArray(details.payers)
      ? (details.payers as Array<Record<string, unknown>>)
      : [];
  const payees = Array.isArray(body.payees)
    ? (body.payees as Array<Record<string, unknown>>)
    : [];

  const firstPayer = payers[0] ?? {};
  const firstPayee = payees[0] ?? {};

  const paywisePaymentId =
    (typeof details.id === "string" ? details.id : undefined) ||
    (typeof body.id === "string" ? body.id : undefined);

  const merchantTransactionRef =
    (typeof txReq.id === "string" ? txReq.id : undefined) ||
    (typeof body.transaction_id === "string" ? body.transaction_id : undefined) ||
    (typeof details.transaction_id === "string"
      ? details.transaction_id
      : undefined);

  const rawStatus =
    (typeof details.status === "string" ? details.status : undefined) ||
    (typeof txReq.status === "string" ? txReq.status : undefined) ||
    (typeof body.status === "string" &&
    body.status.toLowerCase() !== "success" &&
    body.status.toLowerCase() !== "error"
      ? body.status
      : undefined);

  const payerStatus =
    typeof firstPayer.status === "string" ? firstPayer.status : undefined;

  const currency =
    (typeof details.currency === "string" ? details.currency : undefined) ||
    (typeof body.currency === "string" ? body.currency : undefined);

  const amountCents =
    parsePayWiseMoneyToCents(details.amount) ??
    parsePayWiseMoneyToCents(body.amount);

  const paidAmountCents =
    parsePayWiseMoneyToCents(payStatusObj.paid) ?? amountCents;

  const remainingAmountCents = parsePayWiseMoneyToCents(payStatusObj.remaining);

  const paymentMethod =
    typeof firstPayer.payment_method === "string"
      ? firstPayer.payment_method.toLowerCase()
      : undefined;

  const payeeMobile =
    typeof firstPayee.mobile_number === "string"
      ? normalizeTrinidadMobile(firstPayee.mobile_number)
      : undefined;

  return {
    ok: true,
    paywisePaymentId,
    merchantTransactionRef,
    rawStatus,
    payerStatus,
    currency: currency?.toUpperCase(),
    amountCents,
    paidAmountCents,
    remainingAmountCents,
    paymentMethod,
    payeeMobile,
    sanitizedPayload: sanitizePayWisePayload(body),
  };
}

export async function fetchPayWisePaymentStatus(
  paywisePaymentId: string,
): Promise<PayWiseNormalizedStatus> {
  const cfg = getPayWiseConfig();
  if (!cfg) {
    return {
      ok: false,
      error: "PayWise payment gateway credentials are not configured.",
    };
  }

  const params = new URLSearchParams({
    version: cfg.apiVersion,
    api_key: cfg.apiKey,
    payment_details_id: paywisePaymentId,
  });

  const url = `${cfg.apiBaseUrl}/payments/status?${params.toString()}`;

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: buildPayWiseHeaders(cfg),
    });

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || body.status === "error") {
      const msg =
        typeof body.message === "string"
          ? body.message
          : `PayWise status lookup failed (HTTP ${res.status})`;
      return { ok: false, error: msg };
    }

    return parsePayWiseStatusResponse(body);
  } catch (err) {
    logger.error({ err, paywisePaymentId }, "Network error querying PayWise /payments/status");
    return { ok: false, error: "Network error querying PayWise status" };
  }
}

/**
 * Legacy compatibility helper used by studio.ts
 */
export function getPaymentGateway(provider?: string | null) {
  if (!provider || provider.toLowerCase() !== "paywise") return null;
  return {
    provider: "paywise",
    isConfigured: isPayWiseConfigured,
  };
}
