import { useEffect, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Home,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { SiteLayout } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";
import { BASE, formatDuration } from "@/lib/site";

interface PaymentStatusPayload {
  booking: {
    id: number;
    bookingReference: string | null;
    managementToken: string | null;
    clientName: string;
    firstName: string | null;
    lastName: string | null;
    clientEmail: string;
    clientPhone: string | null;
    serviceCategory: string;
    serviceName: string;
    preferredDate: string;
    preferredTimeWindow: string;
    startTime: string | null;
    endTime: string | null;
    durationMinutes: number | null;
    totalPriceCents: number;
    requiredAmountCents: number;
    amountPaidCents: number;
    remainingBalanceCents: number;
    currency: string;
    depositRequired: boolean;
    status: string;
    paymentStatus: string;
    paymentMethod: string | null;
    receiptNumber: string | null;
    reservationExpiresAt: string | null;
    paidAt: string | null;
  };
  latestAttempt: {
    id: number;
    merchantTransactionRef: string;
    paywisePaymentId: string | null;
    checkoutUrl: string | null;
    status: string;
    failureReason: string | null;
  } | null;
}

const MAX_POLL_ATTEMPTS = 12;
const POLL_INTERVAL_MS = 4000;

function formatTtdCents(cents: number, currency = "TTD"): string {
  return `${currency} ${(cents / 100).toFixed(2)}`;
}

export default function PaymentResultPage() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const token = params.get("token") || "";

  const [data, setData] = useState<PaymentStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [pollCount, setPollCount] = useState(0);
  const timerRef = useRef<number | null>(null);

  const fetchStatus = async () => {
    if (!token) {
      setError("Missing booking reference token.");
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(
        `${BASE}/api/bookings/payment-status/${encodeURIComponent(token)}`,
      );
      if (!res.ok) {
        setError("We could not find this appointment reservation.");
        setLoading(false);
        return;
      }
      const json = (await res.json()) as PaymentStatusPayload;
      setData(json);
      setLoading(false);
      setError(null);
    } catch {
      setError("Unable to check payment status right now.");
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchStatus();
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Bounded polling while payment verification is pending
  useEffect(() => {
    if (!data) return;
    const isPending =
      (data.booking.status === "awaiting_payment" ||
        data.booking.status === "payment_verification_in_progress") &&
      data.booking.paymentStatus === "pending";

    if (isPending && pollCount < MAX_POLL_ATTEMPTS) {
      timerRef.current = window.setTimeout(() => {
        setPollCount((c) => c + 1);
        void fetchStatus();
      }, POLL_INTERVAL_MS);
    }
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, pollCount]);

  const handleRetryPayment = async () => {
    if (!token) return;
    setRetrying(true);
    try {
      const res = await fetch(
        `${BASE}/api/bookings/manage/${encodeURIComponent(token)}/retry-payment`,
        { method: "POST" },
      );
      const json = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        error?: string;
      };
      if (res.ok && json.checkoutUrl) {
        window.location.href = json.checkoutUrl;
        return;
      }
      setError(json.error || "Could not start a new payment attempt.");
      void fetchStatus();
    } catch {
      setError("Network error while retrying payment.");
    } finally {
      setRetrying(false);
    }
  };

  const b = data?.booking;
  const att = data?.latestAttempt;
  const isConfirmed =
    b && b.status === "confirmed" && b.paymentStatus === "paid";
  const isExpired =
    b &&
    (b.status === "expired" ||
      (b.reservationExpiresAt &&
        new Date(b.reservationExpiresAt).getTime() < Date.now() &&
        !isConfirmed));
  const isFailed =
    b &&
    !isConfirmed &&
    (b.paymentStatus === "failed" ||
      b.paymentStatus === "cancelled" ||
      att?.status === "failed" ||
      att?.status === "cancelled");
  const isRequiresResolution =
    b &&
    (b.status === "requires_resolution" ||
      b.paymentStatus === "requires_review");
  const isPending = b && !isConfirmed && !isExpired && !isFailed && !isRequiresResolution;

  return (
    <SiteLayout>
      <SeoHead
        title="Payment Status | The Cuteticle Co."
        description="View your PayWise payment verification and appointment confirmation status at The Cuteticle Co."
        path="/book/payment-result"
        noindex
      />
      <section className="mx-auto max-w-2xl px-6 py-16 md:py-24">
        <div className="rounded-[2rem] border border-gold/30 bg-white p-8 shadow-sm md:p-12">
          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="mx-auto animate-spin text-gold" size={34} />
              <p className="mt-4 font-serif text-2xl text-espresso">
                Checking payment status...
              </p>
            </div>
          ) : error && !b ? (
            <div className="py-8 text-center">
              <AlertCircle className="mx-auto text-destructive" size={34} />
              <h1 className="mt-4 font-serif text-3xl text-espresso">
                Unable to load booking
              </h1>
              <p className="mt-3 text-sm text-espresso/70">{error}</p>
              <div className="mt-8">
                <Link href="/book" className="btn-primary">
                  Return to Booking
                </Link>
              </div>
            </div>
          ) : isConfirmed && b ? (
            <div>
              <div className="text-center">
                <CheckCircle2 className="mx-auto text-gold" size={44} />
                <p className="eyebrow mt-4">Verified Payment Received</p>
                <h1 className="mt-2 font-serif text-3xl text-espresso sm:text-4xl">
                  Your appointment is confirmed!
                </h1>
                <p className="mt-3 text-sm leading-relaxed text-espresso/75">
                  Thank you for making a little time for yourself. Your payment
                  has been successfully received, and we look forward to
                  welcoming you to The Cuteticle Co.
                </p>
              </div>

              <div className="mt-8 divide-y divide-border rounded-2xl border border-gold/25 bg-ivory/60 p-5 text-sm">
                <div className="flex justify-between py-2.5">
                  <span className="text-espresso/60">Booking reference</span>
                  <strong className="text-espresso">
                    {b.bookingReference}
                  </strong>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-espresso/60">Service</span>
                  <strong className="text-espresso">{b.serviceName}</strong>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-espresso/60">Date &amp; time</span>
                  <strong className="text-espresso">
                    {b.preferredDate} &middot; {b.preferredTimeWindow}
                    {b.durationMinutes
                      ? ` (${formatDuration(b.durationMinutes)})`
                      : ""}
                  </strong>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-espresso/60">Amount paid</span>
                  <strong className="text-espresso">
                    {formatTtdCents(b.amountPaidCents, b.currency)}
                  </strong>
                </div>
                {b.depositRequired && b.remainingBalanceCents > 0 && (
                  <div className="flex justify-between py-2.5">
                    <span className="text-espresso/60">Remaining balance</span>
                    <strong className="text-espresso">
                      {formatTtdCents(b.remainingBalanceCents, b.currency)}
                    </strong>
                  </div>
                )}
                {att?.merchantTransactionRef && (
                  <div className="flex justify-between py-2.5">
                    <span className="text-espresso/60">Payment reference</span>
                    <strong className="text-espresso">
                      {att.merchantTransactionRef}
                    </strong>
                  </div>
                )}
              </div>

              <div className="mt-8 grid gap-3 sm:grid-cols-2">
                <a
                  href={`${BASE}/api/bookings/receipt/${encodeURIComponent(token)}`}
                  className="btn-primary justify-center text-xs"
                >
                  <Download size={14} /> Download Receipt
                </a>
                <a
                  href={`${BASE}/api/bookings/manage/${encodeURIComponent(token)}/calendar.ics`}
                  className="btn-ghost justify-center text-xs"
                >
                  <Calendar size={14} /> Add to Calendar
                </a>
                <Link
                  href={`/booking/${encodeURIComponent(token)}`}
                  className="btn-ghost justify-center text-xs"
                >
                  <ShieldCheck size={14} /> Manage Appointment
                </Link>
                <Link href="/" className="btn-ghost justify-center text-xs">
                  <Home size={14} /> Return to Homepage
                </Link>
              </div>
            </div>
          ) : isPending && b ? (
            <div className="py-6 text-center">
              <Loader2 className="mx-auto animate-spin text-gold" size={40} />
              <p className="eyebrow mt-4">PayWise Verification</p>
              <h1 className="mt-2 font-serif text-3xl text-espresso">
                We're verifying your payment.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-espresso/75">
                Please allow a moment for your payment to be verified. Your
                appointment will be confirmed automatically once verification is
                complete.
              </p>
              <p className="mt-4 text-xs text-taupe">
                Booking reference: {b.bookingReference} &middot; Verification
                check {Math.min(pollCount + 1, MAX_POLL_ATTEMPTS)} of{" "}
                {MAX_POLL_ATTEMPTS}
              </p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void fetchStatus()}
                  className="btn-primary text-xs"
                >
                  <RefreshCw size={13} /> Check Status Now
                </button>
                {att?.checkoutUrl && (
                  <a
                    href={att.checkoutUrl}
                    className="btn-ghost text-xs"
                  >
                    Return to PayWise Checkout
                  </a>
                )}
              </div>
            </div>
          ) : isRequiresResolution && b ? (
            <div className="py-6 text-center">
              <AlertCircle className="mx-auto text-amber-700" size={40} />
              <p className="eyebrow mt-4">Studio Assistance Needed</p>
              <h1 className="mt-2 font-serif text-3xl text-espresso">
                We're reviewing your payment.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-espresso/75">
                Please do not pay again. Our studio has been notified about your
                transaction ({b.bookingReference}) and will reach out promptly
                to confirm your time or arrange a refund.
              </p>
              <div className="mt-8 flex justify-center gap-3">
                <Link href="/contact" className="btn-primary text-xs">
                  Contact The Cuteticle Co.
                </Link>
                <Link href="/" className="btn-ghost text-xs">
                  Return to Homepage
                </Link>
              </div>
            </div>
          ) : isExpired && b ? (
            <div className="py-6 text-center">
              <Clock className="mx-auto text-taupe" size={40} />
              <p className="eyebrow mt-4">Reservation Timed Out</p>
              <h1 className="mt-2 font-serif text-3xl text-espresso">
                Your appointment reservation has expired.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-espresso/75">
                Your temporary 15-minute hold has ended and the time slot has
                been released. You can select another available time without
                re-entering your details.
              </p>
              <div className="mt-8 flex justify-center gap-3">
                <Link href="/book" className="btn-primary text-xs">
                  Select Another Available Time
                </Link>
                <Link href="/" className="btn-ghost text-xs">
                  Return to Homepage
                </Link>
              </div>
            </div>
          ) : (
            <div className="py-6 text-center">
              <AlertCircle className="mx-auto text-destructive" size={40} />
              <p className="eyebrow mt-4">Payment Not Completed</p>
              <h1 className="mt-2 font-serif text-3xl text-espresso">
                Your payment was unsuccessful.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-espresso/75">
                We couldn't complete your payment. Your appointment has not been
                confirmed. Please try again or use another card.
              </p>
              {att?.failureReason && (
                <p className="mt-3 text-xs text-destructive">
                  {att.failureReason}
                </p>
              )}
              {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  disabled={retrying}
                  onClick={handleRetryPayment}
                  className="btn-primary text-xs"
                >
                  {retrying ? "Preparing checkout..." : "Try Payment Again"}
                </button>
                <Link href="/book" className="btn-ghost text-xs">
                  Start New Booking
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
    </SiteLayout>
  );
}
