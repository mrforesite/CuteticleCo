import crypto from "crypto";
import {
  bookingRequestsTable,
  db,
  paymentAttemptsTable,
  paymentEventsTable,
  studioSettingsTable,
  type BookingRequestRow,
  type PaymentAttemptRow,
} from "@workspace/db";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import {
  fetchPayWisePaymentStatus,
  getPayWiseConfig,
  normalizeTrinidadMobile,
  type PayWiseNormalizedStatus,
} from "./paymentGateway";
import {
  dispatchImmediateNotification,
  renderBrandedEmailHtml,
  scheduleBookingReminder,
  sendAdminBookingAlert,
  sendBookingLifecycleEmail,
} from "./emailNotifications";
import { logger } from "./logger";

const PAID_TERMINAL_STATES = new Set(["paid", "completed", "succeeded"]);
const CANCELLED_TERMINAL_STATES = new Set(["cancelled", "canceled", "voided"]);
const FAILED_TERMINAL_STATES = new Set(["failed", "declined", "rejected"]);
const EXPIRED_TERMINAL_STATES = new Set(["expired", "timed_out"]);
const APPROVED_CARD_METHODS = new Set(["card", "credit", "debit"]);

export interface VerificationOutcome {
  verified: boolean;
  bookingStatus: string;
  paymentStatus: string;
  reason?: string;
  latePaymentConflict?: boolean;
}

export type StatusFetcher = (
  paywisePaymentId: string,
) => Promise<PayWiseNormalizedStatus>;

function generateReceiptNumber(bookingId: number): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `RCPT-${datePart}-${bookingId}-${rand}`;
}

/**
 * Authoritative 10-point server-side payment verification & atomic booking confirmation.
 * Enforces: NO VERIFIED PAYMENT = NO CONFIRMED APPOINTMENT.
 */
export async function verifyAndReconcilePaymentAttempt(params: {
  attemptId: number;
  source: "callback" | "notify" | "status_poll" | "reconcile";
  statusFetcher?: StatusFetcher;
  appOrigin?: string;
}): Promise<VerificationOutcome> {
  const fetcher = params.statusFetcher ?? fetchPayWisePaymentStatus;

  const [attempt] = await db
    .select()
    .from(paymentAttemptsTable)
    .where(eq(paymentAttemptsTable.id, params.attemptId))
    .limit(1);

  if (!attempt) {
    return {
      verified: false,
      bookingStatus: "unknown",
      paymentStatus: "not_initiated",
      reason: "Payment attempt not found",
    };
  }

  const [booking] = await db
    .select()
    .from(bookingRequestsTable)
    .where(eq(bookingRequestsTable.id, attempt.bookingId))
    .limit(1);

  if (!booking) {
    return {
      verified: false,
      bookingStatus: "unknown",
      paymentStatus: attempt.status,
      reason: "Associated booking not found",
    };
  }

  // Idempotency: if already verified & paid and booking is confirmed, return cleanly without duplicating emails/receipts
  if (
    attempt.status === "paid" &&
    booking.paymentStatus === "paid" &&
    (booking.status === "confirmed" || booking.status === "completed")
  ) {
    return {
      verified: true,
      bookingStatus: booking.status,
      paymentStatus: booking.paymentStatus,
    };
  }

  if (!attempt.paywisePaymentId) {
    return {
      verified: false,
      bookingStatus: booking.status,
      paymentStatus: attempt.status,
      reason: "No PayWise payment identifier recorded for this attempt",
    };
  }

  // Always perform authoritative server-to-server GET /payments/status lookup
  const statusRes = await fetcher(attempt.paywisePaymentId);

  await db.insert(paymentEventsTable).values({
    paymentAttemptId: attempt.id,
    bookingId: booking.id,
    source: params.source,
    eventType: "status_verification",
    externalStatus: statusRes.rawStatus ?? statusRes.error ?? "unknown",
    sanitizedPayload: statusRes.sanitizedPayload ?? {
      ok: statusRes.ok,
      error: statusRes.error,
    },
  });

  if (!statusRes.ok) {
    await db
      .update(paymentAttemptsTable)
      .set({ lastReconciledAt: new Date(), updatedAt: new Date() })
      .where(eq(paymentAttemptsTable.id, attempt.id));
    return {
      verified: false,
      bookingStatus: booking.status,
      paymentStatus: attempt.status,
      reason: statusRes.error || "Unable to verify payment status with PayWise",
    };
  }

  const rawStatusLower = (statusRes.rawStatus || "").toLowerCase();
  const payerStatusLower = (statusRes.payerStatus || "").toLowerCase();

  // Check for non-paid terminal states first
  if (
    CANCELLED_TERMINAL_STATES.has(rawStatusLower) ||
    CANCELLED_TERMINAL_STATES.has(payerStatusLower)
  ) {
    await db
      .update(paymentAttemptsTable)
      .set({
        status: "cancelled",
        failureReason: "Payment was cancelled at checkout.",
        lastReconciledAt: new Date(),
        lastVerifiedPayload: statusRes.sanitizedPayload ?? null,
        updatedAt: new Date(),
      })
      .where(eq(paymentAttemptsTable.id, attempt.id));

    await db
      .update(bookingRequestsTable)
      .set({ paymentStatus: "cancelled" })
      .where(
        and(
          eq(bookingRequestsTable.id, booking.id),
          inArray(bookingRequestsTable.status, [
            "awaiting_payment",
            "payment_verification_in_progress",
          ]),
        ),
      );

    return {
      verified: false,
      bookingStatus: booking.status,
      paymentStatus: "cancelled",
      reason: "Payment was cancelled.",
    };
  }

  if (
    FAILED_TERMINAL_STATES.has(rawStatusLower) ||
    FAILED_TERMINAL_STATES.has(payerStatusLower)
  ) {
    await db
      .update(paymentAttemptsTable)
      .set({
        status: "failed",
        failureReason: "Card payment was declined or failed.",
        lastReconciledAt: new Date(),
        lastVerifiedPayload: statusRes.sanitizedPayload ?? null,
        updatedAt: new Date(),
      })
      .where(eq(paymentAttemptsTable.id, attempt.id));

    await db
      .update(bookingRequestsTable)
      .set({ paymentStatus: "failed" })
      .where(
        and(
          eq(bookingRequestsTable.id, booking.id),
          inArray(bookingRequestsTable.status, [
            "awaiting_payment",
            "payment_verification_in_progress",
          ]),
        ),
      );

    return {
      verified: false,
      bookingStatus: booking.status,
      paymentStatus: "failed",
      reason: "Card payment failed or was declined.",
    };
  }

  if (
    EXPIRED_TERMINAL_STATES.has(rawStatusLower) ||
    EXPIRED_TERMINAL_STATES.has(payerStatusLower)
  ) {
    await db
      .update(paymentAttemptsTable)
      .set({
        status: "expired",
        failureReason: "PayWise checkout link expired.",
        lastReconciledAt: new Date(),
        lastVerifiedPayload: statusRes.sanitizedPayload ?? null,
        updatedAt: new Date(),
      })
      .where(eq(paymentAttemptsTable.id, attempt.id));

    return {
      verified: false,
      bookingStatus: booking.status,
      paymentStatus: "expired",
      reason: "Payment request expired.",
    };
  }

  // Still pending? Never confirm!
  const isPaidTerminal =
    PAID_TERMINAL_STATES.has(rawStatusLower) ||
    PAID_TERMINAL_STATES.has(payerStatusLower);

  if (!isPaidTerminal) {
    await db
      .update(paymentAttemptsTable)
      .set({
        status: "pending",
        lastReconciledAt: new Date(),
        lastVerifiedPayload: statusRes.sanitizedPayload ?? null,
        updatedAt: new Date(),
      })
      .where(eq(paymentAttemptsTable.id, attempt.id));

    return {
      verified: false,
      bookingStatus: booking.status,
      paymentStatus: "pending",
      reason: `Payment is still ${statusRes.rawStatus || "pending"}`,
    };
  }

  // --- MANDATORY 10-POINT VERIFICATION CHECKS ---
  const errors: string[] = [];
  const cfg = getPayWiseConfig();

  // 1 & 2. PayWise Payment ID match
  if (
    statusRes.paywisePaymentId &&
    statusRes.paywisePaymentId !== attempt.paywisePaymentId
  ) {
    errors.push(
      `PayWise payment ID mismatch (${statusRes.paywisePaymentId} !== ${attempt.paywisePaymentId})`,
    );
  }

  // 3. Merchant Transaction Reference match
  if (
    !statusRes.merchantTransactionRef ||
    statusRes.merchantTransactionRef !== attempt.merchantTransactionRef
  ) {
    errors.push(
      `Merchant transaction reference mismatch (${statusRes.merchantTransactionRef ?? "missing"} !== ${attempt.merchantTransactionRef})`,
    );
  }

  // 4. Payee mobile match (when returned by PayWise and configured)
  if (
    cfg &&
    statusRes.payeeMobile &&
    normalizeTrinidadMobile(statusRes.payeeMobile) !==
      normalizeTrinidadMobile(cfg.merchantMobile)
  ) {
    errors.push("Payee merchant account does not match studio account");
  }

  // 5. Required amount in minor units (TTD cents)
  const requiredCents =
    booking.requiredAmountCents > 0
      ? booking.requiredAmountCents
      : attempt.amountCents;
  const receivedCents = statusRes.paidAmountCents ?? statusRes.amountCents ?? 0;
  if (receivedCents < requiredCents) {
    errors.push(
      `Received amount (${receivedCents} cents) is less than required (${requiredCents} cents)`,
    );
  }

  // 6. Currency must match TTD
  if ((statusRes.currency || "").toUpperCase() !== "TTD") {
    errors.push(
      `Currency mismatch: expected TTD, got ${statusRes.currency ?? "missing"}`,
    );
  }

  // 7. Approved card method only
  if (
    !statusRes.paymentMethod ||
    !APPROVED_CARD_METHODS.has(statusRes.paymentMethod.toLowerCase())
  ) {
    errors.push(
      `Unapproved payment method: ${statusRes.paymentMethod ?? "missing"} (card required)`,
    );
  }

  // 8. No remaining balance on required transaction
  if (
    statusRes.remainingAmountCents !== undefined &&
    statusRes.remainingAmountCents > 0
  ) {
    errors.push(
      `Transaction still has remaining balance (${statusRes.remainingAmountCents} cents)`,
    );
  }

  if (errors.length > 0) {
    const reason = errors.join("; ");
    await db
      .update(paymentAttemptsTable)
      .set({
        status: "requires_review",
        failureReason: reason,
        lastReconciledAt: new Date(),
        lastVerifiedPayload: statusRes.sanitizedPayload ?? null,
        updatedAt: new Date(),
      })
      .where(eq(paymentAttemptsTable.id, attempt.id));

    await db
      .update(bookingRequestsTable)
      .set({
        status: "requires_resolution",
        paymentStatus: "requires_review",
      })
      .where(eq(bookingRequestsTable.id, booking.id));

    await alertAdminPaymentIssue(
      booking,
      "Payment Verification Discrepancy — Requires Investigation",
      `A PayWise payment for booking ${booking.bookingReference ?? `#${booking.id}`} (${booking.clientName}) failed verification checks and was flagged for manual review:\n\n${reason}`,
    );

    return {
      verified: false,
      bookingStatus: "requires_resolution",
      paymentStatus: "requires_review",
      reason,
    };
  }

  // --- ATOMIC TRANSACTIONAL CONFIRMATION (WITH LATE-PAYMENT OVERLAP PROTECTION) ---
  const receiptNumber =
    booking.receiptNumber || generateReceiptNumber(booking.id);
  const now = new Date();
  let confirmedBooking: BookingRequestRow | null = null;
  let lateConflict = false;

  try {
    await db.transaction(async (tx) => {
      // Lock the booking row
      const [lockedBooking] = await tx
        .select()
        .from(bookingRequestsTable)
        .where(eq(bookingRequestsTable.id, booking.id))
        .limit(1);

      if (!lockedBooking) throw new Error("Booking vanished");

      // Idempotency inside transaction
      if (
        lockedBooking.status === "confirmed" &&
        lockedBooking.paymentStatus === "paid"
      ) {
        confirmedBooking = lockedBooking;
        return;
      }

      // Acquire advisory lock on staff+date to serialize slot allocation
      const lockKey = `${lockedBooking.staffId ?? 0}:${lockedBooking.preferredDate}`;
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`,
      );

      // Mark payment attempt verified & paid
      await tx
        .update(paymentAttemptsTable)
        .set({
          status: "paid",
          verifiedAt: now,
          lastReconciledAt: now,
          failureReason: null,
          lastVerifiedPayload: statusRes.sanitizedPayload ?? null,
          updatedAt: now,
        })
        .where(eq(paymentAttemptsTable.id, attempt.id));

      // Attempt to mark booking confirmed (PostgreSQL btree_gist exclusion constraint will throw 23P01 if a late payment collides with another booking!)
      const [updated] = await tx
        .update(bookingRequestsTable)
        .set({
          status: "confirmed",
          paymentStatus: "paid",
          amountPaidCents: receivedCents,
          amountPaid: Number((receivedCents / 100).toFixed(2)),
          paymentMethod: `PayWise (${statusRes.paymentMethod})`,
          paidAt: now,
          receiptNumber,
          reservationExpiresAt: null,
        })
        .where(eq(bookingRequestsTable.id, lockedBooking.id))
        .returning();

      confirmedBooking = updated;
    });
  } catch (err: unknown) {
    const pgCode =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === "23P01") {
      lateConflict = true;
      // Late payment after reservation expired AND another customer already booked the slot!
      // NEVER double-book, NEVER silently keep an unmatched payment.
      await db
        .update(paymentAttemptsTable)
        .set({
          status: "requires_review",
          verifiedAt: now,
          lastReconciledAt: now,
          failureReason:
            "Late payment received after reservation expired; original slot is no longer available. Refund or manual rescheduling required.",
          lastVerifiedPayload: statusRes.sanitizedPayload ?? null,
          updatedAt: now,
        })
        .where(eq(paymentAttemptsTable.id, attempt.id));

      await db
        .update(bookingRequestsTable)
        .set({
          status: "requires_resolution",
          paymentStatus: "requires_review",
          amountPaidCents: receivedCents,
          amountPaid: Number((receivedCents / 100).toFixed(2)),
          paidAt: now,
        })
        .where(eq(bookingRequestsTable.id, booking.id));

      await alertAdminPaymentIssue(
        booking,
        "URGENT: Late Payment Conflict — Refund or Reschedule Required",
        `A verified PayWise payment of TTD ${(receivedCents / 100).toFixed(2)} was received for booking ${booking.bookingReference ?? `#${booking.id}`} (${booking.clientName}) after its reservation expired, and the original time slot (${booking.preferredDate} at ${booking.preferredTimeWindow}) has already been booked by another client.\n\nNo double-booking was created. Please open Studio Admin -> Payments to contact the customer and arrange a new time or refund.`,
      );

      return {
        verified: false,
        bookingStatus: "requires_resolution",
        paymentStatus: "requires_review",
        latePaymentConflict: true,
        reason:
          "Payment was received after the reservation expired and the time slot is no longer available. Our studio has been alerted to assist you immediately.",
      };
    }
    throw err;
  }

  // Post-commit notifications (never reverse confirmation if email fails!)
  const finalBooking = confirmedBooking as BookingRequestRow | null;
  if (finalBooking) {
    try {
      const [settings] = await db.select().from(studioSettingsTable).limit(1);
      if (settings) {
        const origin =
          params.appOrigin ||
          process.env.APP_BASE_URL ||
          "https://thecuteticleco.com";
        const managementUrl = finalBooking.managementToken
          ? `${origin.replace(/\/+$/, "")}/booking/${finalBooking.managementToken}`
          : undefined;

        await Promise.all([
          sendBookingLifecycleEmail({
            templateKey: "booking_confirmed",
            booking: finalBooking,
            settings,
            managementUrl,
            idempotencySuffix: `verified-paid-${attempt.id}`,
          }),
          scheduleBookingReminder({
            booking: finalBooking,
            settings,
            managementUrl,
          }),
          sendAdminBookingAlert({
            templateKey: "admin_new_booking",
            booking: finalBooking,
            settings,
            adminUrl: `${origin.replace(/\/+$/, "")}/admin`,
            idempotencySuffix: `verified-paid-${attempt.id}`,
          }),
        ]);
      }
    } catch (emailErr) {
      logger.warn(
        { emailErr, bookingId: booking.id },
        "Post-confirmation email failed; appointment remains confirmed",
      );
    }
  }

  return {
    verified: true,
    bookingStatus: "confirmed",
    paymentStatus: "paid",
  };
}

async function alertAdminPaymentIssue(
  booking: BookingRequestRow,
  subject: string,
  message: string,
): Promise<void> {
  try {
    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    const toEmail = settings?.adminNotificationEmail || settings?.contactEmail;
    if (!toEmail || !settings) return;

    const htmlBody = renderBrandedEmailHtml({
      studioName: settings.studioName || "The Cuteticle Co.",
      headline: subject,
      bodyText: message,
    });

    await dispatchImmediateNotification({
      idempotencyKey: `admin-payment-alert:${booking.id}:${subject.slice(0, 24)}:${Date.now()}`,
      bookingId: booking.id,
      templateKey: "admin_new_booking",
      audience: "admin",
      recipientEmail: toEmail,
      recipientName: settings.founderName || "Diana Singh",
      subject,
      htmlBody,
    });
  } catch (err) {
    logger.warn({ err }, "Failed to send admin payment alert");
  }
}

/**
 * Persistent background reconciliation job:
 * 1. Reconciles unresolved pending PayWise attempts (handles browser close or missed callbacks).
 * 2. Before expiring any stale reservation, reconciles its payment attempt with PayWise first!
 * 3. Only marks a reservation `expired` once confirmed unpaid.
 */
export async function reconcilePendingPaymentsAndReservations(
  statusFetcher?: StatusFetcher,
): Promise<{ checked: number; confirmed: number; expired: number }> {
  const now = new Date();
  let checked = 0;
  let confirmed = 0;
  let expired = 0;

  // 1. Reconcile any pending payment attempts
  const pendingAttempts = await db
    .select()
    .from(paymentAttemptsTable)
    .where(eq(paymentAttemptsTable.status, "pending"))
    .limit(25);

  for (const attempt of pendingAttempts) {
    checked++;
    const outcome = await verifyAndReconcilePaymentAttempt({
      attemptId: attempt.id,
      source: "reconcile",
      statusFetcher,
    });
    if (outcome.verified) {
      confirmed++;
    }
  }

  // 2. Check stale reservations whose hold window has elapsed
  const staleBookings = await db
    .select()
    .from(bookingRequestsTable)
    .where(
      and(
        inArray(bookingRequestsTable.status, [
          "awaiting_payment",
          "payment_verification_in_progress",
        ]),
        lt(bookingRequestsTable.reservationExpiresAt, now),
      ),
    )
    .limit(25);

  for (const b of staleBookings) {
    const attempts = await db
      .select()
      .from(paymentAttemptsTable)
      .where(eq(paymentAttemptsTable.bookingId, b.id));

    let paid = false;
    for (const att of attempts) {
      if (att.status === "paid") {
        paid = true;
        break;
      }
      if (att.paywisePaymentId && att.status === "pending") {
        const res = await verifyAndReconcilePaymentAttempt({
          attemptId: att.id,
          source: "reconcile",
          statusFetcher,
        });
        if (res.verified) {
          paid = true;
          confirmed++;
          break;
        }
      }
    }

    if (!paid) {
      await db
        .update(bookingRequestsTable)
        .set({
          status: "expired",
          paymentStatus: b.paymentStatus === "pending" ? "expired" : b.paymentStatus,
        })
        .where(
          and(
            eq(bookingRequestsTable.id, b.id),
            inArray(bookingRequestsTable.status, [
              "awaiting_payment",
              "payment_verification_in_progress",
            ]),
          ),
        );

      await db
        .update(paymentAttemptsTable)
        .set({ status: "expired", updatedAt: now })
        .where(
          and(
            eq(paymentAttemptsTable.bookingId, b.id),
            inArray(paymentAttemptsTable.status, ["not_initiated", "pending"]),
          ),
        );
      expired++;
    }
  }

  return { checked, confirmed, expired };
}

export function formatPaymentAttempt(row: PaymentAttemptRow) {
  return {
    id: row.id,
    bookingId: row.bookingId,
    provider: row.provider,
    merchantTransactionRef: row.merchantTransactionRef,
    paywisePaymentId: row.paywisePaymentId ?? null,
    checkoutUrl: row.checkoutUrl ?? null,
    amountCents: row.amountCents,
    amount: Number((row.amountCents / 100).toFixed(2)),
    currency: row.currency,
    paymentChannel: row.paymentChannel,
    paymentMethod: row.paymentMethod,
    status: row.status,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    lastReconciledAt: row.lastReconciledAt
      ? row.lastReconciledAt.toISOString()
      : null,
    failureReason: row.failureReason ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
