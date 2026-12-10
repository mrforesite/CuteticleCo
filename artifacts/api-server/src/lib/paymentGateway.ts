/**
 * Payment gateway abstraction for future PayWise or approved Trinidad & Tobago
 * merchant gateway integration.
 *
 * Online payments remain disabled until legitimate merchant credentials are
 * configured and verified. Never simulate a successful payment.
 */

export interface PaymentCheckoutRequest {
  bookingReference: string;
  amount: number;
  currency: string;
  customerEmail: string;
  customerName: string;
  description: string;
  returnUrl: string;
}

export interface PaymentCheckoutResult {
  configured: boolean;
  checkoutUrl?: string;
  transactionId?: string;
  error?: string;
}

export interface PaymentGatewayAdapter {
  readonly provider: string;
  isConfigured(): boolean;
  createCheckout(req: PaymentCheckoutRequest): Promise<PaymentCheckoutResult>;
}

class PayWiseGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = "paywise";

  isConfigured(): boolean {
    return Boolean(
      process.env.PAYWISE_MERCHANT_ID && process.env.PAYWISE_API_KEY,
    );
  }

  async createCheckout(
    _req: PaymentCheckoutRequest,
  ): Promise<PaymentCheckoutResult> {
    if (!this.isConfigured()) {
      return {
        configured: false,
        error:
          "PayWise merchant credentials are not configured. Online payments remain disabled.",
      };
    }

    return {
      configured: false,
      error:
        "PayWise checkout handoff requires verified live merchant endpoint configuration before charging clients.",
    };
  }
}

const adapters: Record<string, PaymentGatewayAdapter> = {
  paywise: new PayWiseGatewayAdapter(),
};

export function getPaymentGateway(
  provider?: string | null,
): PaymentGatewayAdapter | null {
  if (!provider) return null;
  return adapters[provider.toLowerCase()] ?? null;
}
