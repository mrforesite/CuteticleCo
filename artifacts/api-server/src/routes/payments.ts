import crypto from "crypto";
import {
  bookingRequestsTable,
  db,
  paymentAttemptsTable,
  paymentEventsTable,
  refundRecordsTable,
  staffMembersTable,
  studioServicesTable,
  studioSettingsTable,
  blockedTimesTable,
  type ServiceAddonRow,
} from "@workspace/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { recordAuditLog } from "../lib/auditLog";
import {
  calculateAvailableSlots,
  formatTimeLabel,
  generateBookingReference,
  generateManagementToken,
} from "../lib/bookingEngine";
import { upsertClientForBooking } from "./clients";
import {
  dispatchImmediateNotification,
  renderBrandedEmailHtml,
} from "../lib/emailNotifications";
import {
  createPayWisePaymentRequest,
  getPayWiseConfig,
  getPayWisePublicInfo,
  isPayWiseConfigured,
  sanitizePayWisePayload,
} from "../lib/paymentGateway";
import {
  formatPaymentAttempt,
  reconcilePendingPaymentsAndReservations,
  verifyAndReconcilePaymentAttempt,
} from "../lib/paymentVerification";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

interface ReserveInput {
  serviceId: number;
  selectedAddonNames: string[];
  preferredDate: string;
  startTime: string;
  firstName: string;
  lastName: string;
  clientEmail: string;
  clientPhone: string;
  notes: string | null;
}

function parseReserveInput(raw: unknown): ReserveInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const serviceId = Number(r.serviceId);
  const preferredDate = typeof r.preferredDate === "string" ? r.preferredDate.trim() : "";
  const startTime = typeof r.startTime === "string" ? r.startTime.trim() : "";
  const firstName = typeof r.firstName === "string" ? r.firstName.trim() : "";
  const lastName = typeof r.lastName === "string" ? r.lastName.trim() : "";
  const clientEmail = typeof r.clientEmail === "string" ? r.clientEmail.trim() : "";
  const clientPhone = typeof r.clientPhone === "string" ? r.clientPhone.trim() : "";
  const policyAccepted = r.policyAccepted === true;
  if (
    !Number.isInteger(serviceId) ||
    serviceId <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate) ||
    !/^\d{2}:\d{2}$/.test(startTime) ||
    !firstName ||
    !lastName ||
    !clientEmail.includes("@") ||
    clientPhone.length < 7 ||
    !policyAccepted
  ) {
    return null;
  }
  const rawAddons = Array.isArray(r.selectedAddonNames)
    ? r.selectedAddonNames
    : Array.isArray(r.selectedAddonIds)
      ? r.selectedAddonIds
      : [];
  return {
    serviceId,
    selectedAddonNames: rawAddons.filter((x): x is string => typeof x === "string"),
    preferredDate,
    startTime,
    firstName: firstName.slice(0, 80),
    lastName: lastName.slice(0, 80),
    clientEmail: clientEmail.slice(0, 160),
    clientPhone: clientPhone.slice(0, 30),
    notes: typeof r.notes === "string" && r.notes.trim() ? r.notes.trim().slice(0, 1000) : null,
  };
}

interface RefundInput {
  amountCents: number;
  status: "refund_pending" | "refunded" | "partially_refunded";
  reason: string;
  externalRefundRef: string | null;
  notes: string | null;
}

function parseRefundInput(raw: unknown): RefundInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const amountCents = Number(r.amountCents);
  const status = r.status;
  const reason = typeof r.reason === "string" ? r.reason.trim() : "";
  if (
    !Number.isInteger(amountCents) ||
    amountCents <= 0 ||
    (status !== "refund_pending" &&
      status !== "refunded" &&
      status !== "partially_refunded") ||
    reason.length < 2
  ) {
    return null;
  }
  return {
    amountCents,
    status,
    reason: reason.slice(0, 500),
    externalRefundRef:
      typeof r.externalRefundRef === "string" && r.externalRefundRef.trim()
        ? r.externalRefundRef.trim().slice(0, 120)
        : null,
    notes:
      typeof r.notes === "string" && r.notes.trim()
        ? r.notes.trim().slice(0, 1000)
        : null,
  };
}

function formatPriceLabel(amount: number, currency: string): string {
  return `${currency} ${amount.toFixed(2)}`;
}

function getOrigin(req: Request): string {
  const configured = process.env.APP_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const proto =
    (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim() ||
    req.protocol ||
    "https";
  return `${proto}://${req.get("host")}`;
}

function generateMerchantTransactionRef(bookingRef: string): string {
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${bookingRef}-${rand}`;
}

async function getDefaultStaffId(): Promise<number | null> {
  const [staff] = await db
    .select({ id: staffMembersTable.id })
    .from(staffMembersTable)
    .where(eq(staffMembersTable.isActive, true))
    .limit(1);
  return staff?.id ?? null;
}

function escapeCsv(val: unknown): string {
  const s = val == null ? "" : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Public safe PayWise configuration status (never exposes secrets) */
router.get("/payments/config", async (_req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    const info = getPayWisePublicInfo();
    res.json({
      ...info,
      reservationHoldMinutes: settings?.reservationHoldMinutes ?? 15,
      depositRequired: settings?.depositRequired ?? false,
      depositPercentage: settings?.depositPercentage ?? null,
      depositFixedAmount: settings?.depositFixedAmount ?? null,
      currency: settings?.defaultCurrency || "TTD",
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to load payment configuration" });
  }
});

/**
 * Step 4 -> Create temporary 15-minute appointment reservation & initiate PayWise card checkout.
 * Prices, durations, and required payment amounts are computed exclusively on the backend in integer minor units (cents).
 */
router.post("/bookings/reserve", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    if (!settings) {
      res.status(500).json({ error: "Studio settings unavailable" });
      return;
    }

    if (!settings.onlineBookingsEnabled) {
      res.status(403).json({ error: "Online bookings are currently paused." });
      return;
    }

    if (!isPayWiseConfigured()) {
      res.status(503).json({
        error:
          "Online card payments via PayWise are not yet configured. Please contact The Cuteticle Co. to arrange your appointment.",
      });
      return;
    }

    const d = parseReserveInput(req.body);
    if (!d) {
      res.status(400).json({
        error:
          "Please complete all required customer details and accept the booking policy.",
      });
      return;
    }

    const [serviceRow] = await db
      .select()
      .from(studioServicesTable)
      .where(eq(studioServicesTable.id, d.serviceId))
      .limit(1);

    if (!serviceRow || !serviceRow.isActive || !serviceRow.isBookable) {
      res.status(400).json({
        error: "This service is not available for online booking.",
      });
      return;
    }

    if (
      serviceRow.pricingType === "on_request" ||
      !serviceRow.priceAmount ||
      serviceRow.priceAmount <= 0 ||
      !serviceRow.durationMinutes ||
      serviceRow.durationMinutes <= 0
    ) {
      res.status(400).json({
        error:
          "Services without confirmed pricing and duration are enquiry-only. Please contact the studio.",
      });
      return;
    }

    // Backend-only price & duration calculation in integer cents
    const availableAddons: ServiceAddonRow[] = Array.isArray(serviceRow.addons)
      ? serviceRow.addons
      : [];
    const selectedAddons: ServiceAddonRow[] = d.selectedAddonNames
      .map((name) => availableAddons.find((a) => a.name === name))
      .filter((a): a is ServiceAddonRow => Boolean(a));

    const baseCents = Math.round(serviceRow.priceAmount * 100);
    const addonCents = selectedAddons.reduce(
      (sum, a) => sum + Math.round((a.priceAmount || 0) * 100),
      0,
    );
    const totalPriceCents = baseCents + addonCents;
    const totalDuration =
      serviceRow.durationMinutes +
      selectedAddons.reduce((sum, a) => sum + (a.durationMinutes || 0), 0);

    // Full payment by default; optional deposit if admin enabled it
    let requiredAmountCents = totalPriceCents;
    if (settings.depositRequired) {
      if (settings.depositFixedAmount && settings.depositFixedAmount > 0) {
        requiredAmountCents = Math.min(
          totalPriceCents,
          Math.round(settings.depositFixedAmount * 100),
        );
      } else if (settings.depositPercentage && settings.depositPercentage > 0) {
        requiredAmountCents = Math.min(
          totalPriceCents,
          Math.round((totalPriceCents * settings.depositPercentage) / 100),
        );
      }
    }

    const holdMinutes = Math.max(5, settings.reservationHoldMinutes ?? 15);
    const reservationExpiresAt = new Date(Date.now() + holdMinutes * 60 * 1000);
    const fullName = `${d.firstName} ${d.lastName}`.trim();
    const staffId = await getDefaultStaffId();

    const txResult = await db.transaction(async (tx) => {
      const lockKey = `${staffId ?? 0}:${d.preferredDate}`;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);

      const [blockedTimes, existingBookings] = await Promise.all([
        tx
          .select()
          .from(blockedTimesTable)
          .where(eq(blockedTimesTable.date, d.preferredDate)),
        staffId
          ? tx
              .select()
              .from(bookingRequestsTable)
              .where(
                and(
                  eq(bookingRequestsTable.preferredDate, d.preferredDate),
                  eq(bookingRequestsTable.staffId, staffId),
                ),
              )
          : tx
              .select()
              .from(bookingRequestsTable)
              .where(eq(bookingRequestsTable.preferredDate, d.preferredDate)),
      ]);

      const availability = calculateAvailableSlots({
        date: d.preferredDate,
        durationMinutes: totalDuration,
        settings,
        blockedTimes,
        existingBookings,
      });

      const matched = availability.slots.find(
        (s) => s.startTime === d.startTime,
      );
      if (!matched) {
        return {
          kind: "conflict" as const,
          error:
            "That appointment time was just reserved by another guest. Please select another available slot.",
        };
      }

      const clientId = await upsertClientForBooking({
        name: fullName,
        email: d.clientEmail,
        phone: d.clientPhone,
      });

      const bookingReference = generateBookingReference(d.preferredDate);
      const managementToken = generateManagementToken();
      const totalPriceAmount = Number((totalPriceCents / 100).toFixed(2));
      const depositAmount = settings.depositRequired
        ? Number((requiredAmountCents / 100).toFixed(2))
        : null;

      // Immutable service snapshot so future price edits never alter historical bookings or receipts
      const serviceSnapshot = {
        serviceId: serviceRow.id,
        serviceName: serviceRow.name,
        serviceCategory: serviceRow.category,
        basePriceCents: baseCents,
        baseDurationMinutes: serviceRow.durationMinutes,
        addons: selectedAddons,
        totalPriceCents,
        requiredAmountCents,
        depositRequired: settings.depositRequired,
        currency: "TTD",
        capturedAt: new Date().toISOString(),
      };

      const [created] = await tx
        .insert(bookingRequestsTable)
        .values({
          bookingReference,
          managementToken,
          clientId,
          staffId,
          clientName: fullName,
          firstName: d.firstName,
          lastName: d.lastName,
          clientEmail: d.clientEmail.trim(),
          clientPhone: d.clientPhone.trim(),
          serviceId: serviceRow.id,
          serviceCategory: serviceRow.category,
          serviceName: serviceRow.name,
          selectedAddons,
          serviceSnapshot,
          preferredDate: d.preferredDate,
          preferredTimeWindow: formatTimeLabel(matched.startTime),
          startTime: matched.startTime,
          endTime: matched.endTime,
          startAt: new Date(matched.startAtIso),
          endAt: new Date(matched.endAtIso),
          reservationExpiresAt,
          durationMinutes: totalDuration,
          bufferMinutes: settings.bufferMinutes ?? 15,
          totalPriceAmount,
          requiredAmountCents,
          amountPaidCents: 0,
          currency: "TTD",
          priceLabel: formatPriceLabel(totalPriceAmount, "TTD"),
          depositRequired: settings.depositRequired,
          depositAmount,
          policyAccepted: true,
          policyAcceptedAt: new Date(),
          paymentStatus: "not_initiated",
          amountPaid: 0,
          notes: d.notes?.trim() || null,
          status: "awaiting_payment",
        })
        .returning();

      return { kind: "ok" as const, booking: created };
    });

    if (txResult.kind === "conflict") {
      res.status(409).json({ error: txResult.error });
      return;
    }

    const booking = txResult.booking;
    const origin = getOrigin(req);
    const merchantTransactionRef = generateMerchantTransactionRef(
      booking.bookingReference ?? `TCC-${booking.id}`,
    );

    // Call official PayWise POST /payments/request?version=2024-10-01
    const pwRes = await createPayWisePaymentRequest({
      merchantTransactionRef,
      amountCents: requiredAmountCents,
      currency: "TTD",
      description: `${settings.studioName}: ${booking.serviceName} (${booking.preferredDate})`,
      payerFirstName: d.firstName,
      payerLastName: d.lastName,
      payerEmail: d.clientEmail,
      payerMobile: d.clientPhone,
      successUrl: `${origin}/book/payment-result?token=${encodeURIComponent(booking.managementToken!)}&outcome=return`,
      errorUrl: `${origin}/book/payment-result?token=${encodeURIComponent(booking.managementToken!)}&outcome=error`,
      notifyUrl: `${origin}/api/payments/paywise/notify`,
      callbackUrl: `${origin}/api/payments/paywise/callback`,
    });

    if (!pwRes.ok || !pwRes.checkoutUrl || !pwRes.paywisePaymentId) {
      // Release reservation cleanly if PayWise could not even initiate the checkout
      await db
        .update(bookingRequestsTable)
        .set({ status: "cancelled", paymentStatus: "failed" })
        .where(eq(bookingRequestsTable.id, booking.id));

      res.status(502).json({
        error:
          pwRes.error ||
          "Could not start PayWise card checkout. Please try again.",
      });
      return;
    }

    const [attempt] = await db
      .insert(paymentAttemptsTable)
      .values({
        bookingId: booking.id,
        provider: "paywise",
        merchantTransactionRef,
        paywisePaymentId: pwRes.paywisePaymentId,
        checkoutUrl: pwRes.checkoutUrl,
        amountCents: requiredAmountCents,
        currency: "TTD",
        paymentChannel: "payment_link",
        paymentMethod: "card",
        status: "pending",
        expiresAt: reservationExpiresAt,
      })
      .returning();

    await db
      .update(bookingRequestsTable)
      .set({ paymentStatus: "pending" })
      .where(eq(bookingRequestsTable.id, booking.id));

    res.status(201).json({
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      managementToken: booking.managementToken,
      status: booking.status,
      paymentStatus: "pending",
      reservationExpiresAt: reservationExpiresAt.toISOString(),
      requiredAmountCents,
      totalPriceCents,
      currency: "TTD",
      checkoutUrl: attempt.checkoutUrl,
      merchantTransactionRef: attempt.merchantTransactionRef,
    });
  } catch (err: unknown) {
    const pgCode =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === "23P01") {
      res.status(409).json({
        error:
          "That appointment interval was just reserved. Please pick another time.",
      });
      return;
    }
    req.log.error({ err }, "Error reserving appointment & initiating PayWise");
    res.status(500).json({ error: "Failed to initiate booking payment" });
  }
});

/**
 * Bounded polling endpoint for Payment Result screen.
 * Triggers authoritative server-to-server PayWise status verification when payment is unresolved.
 */
router.get(
  "/bookings/payment-status/:token",
  async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || "").trim();
      if (!token) {
        res.status(400).json({ error: "Missing booking token" });
        return;
      }

      const [booking] = await db
        .select()
        .from(bookingRequestsTable)
        .where(eq(bookingRequestsTable.managementToken, token))
        .limit(1);

      if (!booking) {
        res.status(404).json({ error: "Appointment not found" });
        return;
      }

      const attempts = await db
        .select()
        .from(paymentAttemptsTable)
        .where(eq(paymentAttemptsTable.bookingId, booking.id))
        .orderBy(desc(paymentAttemptsTable.createdAt));

      let latestAttempt = attempts[0] ?? null;

      // If still awaiting payment and we have a pending PayWise attempt, verify server-to-server!
      if (
        latestAttempt &&
        latestAttempt.status === "pending" &&
        latestAttempt.paywisePaymentId &&
        isPayWiseConfigured()
      ) {
        await verifyAndReconcilePaymentAttempt({
          attemptId: latestAttempt.id,
          source: "status_poll",
          appOrigin: getOrigin(req),
        });
      }

      // Re-fetch fresh booking & attempt state
      const [freshBooking] = await db
        .select()
        .from(bookingRequestsTable)
        .where(eq(bookingRequestsTable.id, booking.id))
        .limit(1);

      const [freshAttempt] = latestAttempt
        ? await db
            .select()
            .from(paymentAttemptsTable)
            .where(eq(paymentAttemptsTable.id, latestAttempt.id))
            .limit(1)
        : [null];

      const totalCents = freshBooking.totalPriceAmount
        ? Math.round(freshBooking.totalPriceAmount * 100)
        : freshBooking.requiredAmountCents;

      res.json({
        booking: {
          id: freshBooking.id,
          bookingReference: freshBooking.bookingReference,
          managementToken: freshBooking.managementToken,
          clientName: freshBooking.clientName,
          firstName: freshBooking.firstName,
          lastName: freshBooking.lastName,
          clientEmail: freshBooking.clientEmail,
          clientPhone: freshBooking.clientPhone,
          serviceCategory: freshBooking.serviceCategory,
          serviceName: freshBooking.serviceName,
          selectedAddons: freshBooking.selectedAddons,
          preferredDate: freshBooking.preferredDate,
          preferredTimeWindow: freshBooking.preferredTimeWindow,
          startTime: freshBooking.startTime,
          endTime: freshBooking.endTime,
          durationMinutes: freshBooking.durationMinutes,
          totalPriceCents: totalCents,
          requiredAmountCents: freshBooking.requiredAmountCents,
          amountPaidCents: freshBooking.amountPaidCents,
          remainingBalanceCents: Math.max(
            0,
            totalCents - freshBooking.amountPaidCents,
          ),
          currency: freshBooking.currency,
          depositRequired: freshBooking.depositRequired,
          status: freshBooking.status,
          paymentStatus: freshBooking.paymentStatus,
          paymentMethod: freshBooking.paymentMethod,
          receiptNumber: freshBooking.receiptNumber,
          reservationExpiresAt: freshBooking.reservationExpiresAt
            ? freshBooking.reservationExpiresAt.toISOString()
            : null,
          paidAt: freshBooking.paidAt ? freshBooking.paidAt.toISOString() : null,
        },
        latestAttempt: freshAttempt ? formatPaymentAttempt(freshAttempt) : null,
      });
    } catch (err) {
      req.log.error({ err }, "Error checking booking payment status");
      res.status(500).json({ error: "Could not check payment status" });
    }
  },
);

/**
 * Safe retry endpoint: reconciles existing payment attempt first before creating a new PayWise request.
 */
router.post(
  "/bookings/manage/:token/retry-payment",
  async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || "").trim();
      const [booking] = await db
        .select()
        .from(bookingRequestsTable)
        .where(eq(bookingRequestsTable.managementToken, token))
        .limit(1);

      if (!booking) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }

      if (booking.status === "confirmed" && booking.paymentStatus === "paid") {
        res.status(409).json({
          error: "This appointment is already paid and confirmed.",
        });
        return;
      }

      if (
        booking.status === "expired" ||
        (booking.reservationExpiresAt &&
          booking.reservationExpiresAt.getTime() < Date.now())
      ) {
        res.status(410).json({
          error:
            "Your appointment reservation has expired. Please select another available time.",
        });
        return;
      }

      // Reconcile any existing pending attempt before issuing a new checkout link
      const existingAttempts = await db
        .select()
        .from(paymentAttemptsTable)
        .where(eq(paymentAttemptsTable.bookingId, booking.id))
        .orderBy(desc(paymentAttemptsTable.createdAt));

      const latest = existingAttempts[0];
      if (latest && latest.status === "pending" && latest.paywisePaymentId) {
        const reconciled = await verifyAndReconcilePaymentAttempt({
          attemptId: latest.id,
          source: "reconcile",
          appOrigin: getOrigin(req),
        });
        if (reconciled.verified) {
          res.status(409).json({
            error: "Your previous payment was verified! Appointment is confirmed.",
          });
          return;
        }
        // If PayWise says the existing link is still pending/payable, return the existing checkout URL instead of creating a duplicate!
        if (reconciled.paymentStatus === "pending" && latest.checkoutUrl) {
          res.json({
            checkoutUrl: latest.checkoutUrl,
            merchantTransactionRef: latest.merchantTransactionRef,
            reservationExpiresAt: booking.reservationExpiresAt?.toISOString() ?? null,
          });
          return;
        }
      }

      const [settings] = await db.select().from(studioSettingsTable).limit(1);
      const origin = getOrigin(req);
      const merchantTransactionRef = generateMerchantTransactionRef(
        booking.bookingReference ?? `TCC-${booking.id}`,
      );

      const pwRes = await createPayWisePaymentRequest({
        merchantTransactionRef,
        amountCents: booking.requiredAmountCents,
        currency: "TTD",
        description: `${settings?.studioName || "The Cuteticle Co."}: ${booking.serviceName} (${booking.preferredDate})`,
        payerFirstName:
          booking.firstName || booking.clientName.split(/\s+/)[0] || "Guest",
        payerLastName:
          booking.lastName ||
          booking.clientName.split(/\s+/).slice(1).join(" ") ||
          "Client",
        payerEmail: booking.clientEmail,
        payerMobile: booking.clientPhone || "",
        successUrl: `${origin}/book/payment-result?token=${encodeURIComponent(booking.managementToken!)}&outcome=return`,
        errorUrl: `${origin}/book/payment-result?token=${encodeURIComponent(booking.managementToken!)}&outcome=error`,
        notifyUrl: `${origin}/api/payments/paywise/notify`,
        callbackUrl: `${origin}/api/payments/paywise/callback`,
      });

      if (!pwRes.ok || !pwRes.checkoutUrl || !pwRes.paywisePaymentId) {
        res.status(502).json({
          error: pwRes.error || "Could not create a new payment attempt.",
        });
        return;
      }

      const [newAttempt] = await db
        .insert(paymentAttemptsTable)
        .values({
          bookingId: booking.id,
          provider: "paywise",
          merchantTransactionRef,
          paywisePaymentId: pwRes.paywisePaymentId,
          checkoutUrl: pwRes.checkoutUrl,
          amountCents: booking.requiredAmountCents,
          currency: "TTD",
          paymentChannel: "payment_link",
          paymentMethod: "card",
          status: "pending",
          expiresAt: booking.reservationExpiresAt,
        })
        .returning();

      await db
        .update(bookingRequestsTable)
        .set({ paymentStatus: "pending" })
        .where(eq(bookingRequestsTable.id, booking.id));

      res.json({
        checkoutUrl: newAttempt.checkoutUrl,
        merchantTransactionRef: newAttempt.merchantTransactionRef,
        reservationExpiresAt: booking.reservationExpiresAt?.toISOString() ?? null,
      });
    } catch (err) {
      req.log.error({ err }, "Error retrying payment");
      res.status(500).json({ error: "Could not retry payment" });
    }
  },
);

/** Downloadable branded HTML receipt for verified paid appointments ONLY */
router.get("/bookings/receipt/:token", async (req: Request, res: Response) => {
  try {
    const token = String(req.params.token || "").trim();
    const [booking] = await db
      .select()
      .from(bookingRequestsTable)
      .where(eq(bookingRequestsTable.managementToken, token))
      .limit(1);

    if (!booking || booking.paymentStatus !== "paid" || booking.amountPaidCents <= 0) {
      res.status(404).json({ error: "Verified payment receipt not available." });
      return;
    }

    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    const [paidAttempt] = await db
      .select()
      .from(paymentAttemptsTable)
      .where(
        and(
          eq(paymentAttemptsTable.bookingId, booking.id),
          eq(paymentAttemptsTable.status, "paid"),
        ),
      )
      .limit(1);

    const totalCents = booking.totalPriceAmount
      ? Math.round(booking.totalPriceAmount * 100)
      : booking.requiredAmountCents;
    const balanceCents = Math.max(0, totalCents - booking.amountPaidCents);

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Payment Receipt — ${booking.receiptNumber || booking.bookingReference}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #FAF7F2; color: #342B29; padding: 32px 16px; }
  .card { max-width: 600px; margin: 0 auto; background: #fff; border: 1px solid #EAD4D5; border-radius: 20px; padding: 36px; }
  h1 { font-family: Georgia, serif; font-weight: normal; margin: 0 0 6px; font-size: 28px; }
  .eyebrow { text-transform: uppercase; letter-spacing: 2px; font-size: 11px; color: #C5A059; }
  .row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #F3EDE4; font-size: 14px; }
  .total { font-weight: 600; font-size: 16px; }
</style>
</head>
<body>
  <div class="card">
    <p class="eyebrow">${settings?.studioName || "The Cuteticle Co."} &middot; Verified Receipt</p>
    <h1>Payment Receipt</h1>
    <p style="color:#6b5d58;font-size:13px;margin:0 0 24px;">Receipt #${booking.receiptNumber || booking.bookingReference} &middot; Paid ${booking.paidAt ? booking.paidAt.toISOString().slice(0, 10) : ""}</p>
    <div class="row"><span>Client</span><strong>${booking.clientName}</strong></div>
    <div class="row"><span>Booking Reference</span><strong>${booking.bookingReference}</strong></div>
    <div class="row"><span>Service</span><strong>${booking.serviceName}</strong></div>
    <div class="row"><span>Appointment</span><strong>${booking.preferredDate} · ${booking.preferredTimeWindow}</strong></div>
    <div class="row"><span>Payment Method</span><strong>${booking.paymentMethod || "Credit/Debit Card (PayWise)"}</strong></div>
    ${paidAttempt ? `<div class="row"><span>Transaction Reference</span><strong>${paidAttempt.merchantTransactionRef}</strong></div>` : ""}
    <div class="row total"><span>Amount Paid</span><strong>${booking.currency} ${(booking.amountPaidCents / 100).toFixed(2)}</strong></div>
    ${balanceCents > 0 ? `<div class="row"><span>Remaining Balance</span><strong>${booking.currency} ${(balanceCents / 100).toFixed(2)}</strong></div>` : ""}
    <p style="margin-top:28px;font-size:12px;color:#8D7E7A;text-align:center;">Thank you for making a little time for yourself at ${settings?.studioName || "The Cuteticle Co."}</p>
  </div>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="receipt-${booking.bookingReference || booking.id}.html"`,
    );
    res.send(html);
  } catch (err) {
    req.log.error({ err }, "Error generating payment receipt");
    res.status(500).json({ error: "Failed to generate receipt" });
  }
});

/**
 * PayWise Callback & Notify Receivers.
 * NEVER confirm an appointment directly from inbound payload!
 * Always log sanitized event and trigger authoritative server-to-server GET /payments/status verification.
 */
async function handlePayWiseInbound(
  source: "callback" | "notify",
  req: Request,
  res: Response,
) {
  try {
    const raw = (req.body && typeof req.body === "object" ? req.body : {}) as Record<
      string,
      unknown
    >;
    const sanitized = sanitizePayWisePayload(raw);

    const paymentId =
      (typeof raw.id === "string" ? raw.id : undefined) ||
      (typeof (raw.payment_details as Record<string, unknown> | undefined)?.id === "string"
        ? String((raw.payment_details as Record<string, unknown>).id)
        : undefined);

    const txRef =
      (typeof raw.transaction_id === "string" ? raw.transaction_id : undefined) ||
      (typeof (raw.transaction_request as Record<string, unknown> | undefined)?.id === "string"
        ? String((raw.transaction_request as Record<string, unknown>).id)
        : undefined);

    let attempt = paymentId
      ? (
          await db
            .select()
            .from(paymentAttemptsTable)
            .where(eq(paymentAttemptsTable.paywisePaymentId, paymentId))
            .limit(1)
        )[0]
      : undefined;

    if (!attempt && txRef) {
      attempt = (
        await db
          .select()
          .from(paymentAttemptsTable)
          .where(eq(paymentAttemptsTable.merchantTransactionRef, txRef))
          .limit(1)
      )[0];
    }

    await db.insert(paymentEventsTable).values({
      paymentAttemptId: attempt?.id ?? null,
      bookingId: attempt?.bookingId ?? null,
      source,
      eventType:
        typeof raw.event_type === "string" ? raw.event_type : `paywise_${source}`,
      externalStatus: typeof raw.status === "string" ? raw.status : null,
      sanitizedPayload: sanitized,
    });

    if (!attempt) {
      res.status(202).json({ received: true, matched: false });
      return;
    }

    // Authoritative server-to-server verification!
    const outcome = await verifyAndReconcilePaymentAttempt({
      attemptId: attempt.id,
      source,
      appOrigin: getOrigin(req),
    });

    res.status(200).json({
      received: true,
      matched: true,
      verified: outcome.verified,
      bookingStatus: outcome.bookingStatus,
    });
  } catch (err) {
    req.log.error({ err, source }, "Error processing PayWise inbound webhook");
    res.status(500).json({ error: "Webhook processing error" });
  }
}

router.post("/payments/paywise/callback", (req, res) =>
  handlePayWiseInbound("callback", req, res),
);
router.post("/payments/paywise/notify", (req, res) =>
  handlePayWiseInbound("notify", req, res),
);

/* ---------------- ADMIN PAYMENTS & RECONCILIATION ---------------- */

router.get("/admin/payments", requireAdmin, async (req: Request, res: Response) => {
  try {
    const [attempts, bookings, events, refunds] = await Promise.all([
      db
        .select()
        .from(paymentAttemptsTable)
        .orderBy(desc(paymentAttemptsTable.createdAt))
        .limit(200),
      db.select().from(bookingRequestsTable),
      db
        .select()
        .from(paymentEventsTable)
        .orderBy(desc(paymentEventsTable.receivedAt))
        .limit(300),
      db
        .select()
        .from(refundRecordsTable)
        .orderBy(desc(refundRecordsTable.createdAt)),
    ]);

    const bookingById = new Map(bookings.map((b) => [b.id, b]));
    const eventsByAttempt = new Map<number, typeof events>();
    for (const ev of events) {
      if (ev.paymentAttemptId == null) continue;
      const list = eventsByAttempt.get(ev.paymentAttemptId) ?? [];
      list.push(ev);
      eventsByAttempt.set(ev.paymentAttemptId, list);
    }

    const refundsByAttempt = new Map<number, typeof refunds>();
    for (const rf of refunds) {
      const list = refundsByAttempt.get(rf.paymentAttemptId) ?? [];
      list.push(rf);
      refundsByAttempt.set(rf.paymentAttemptId, list);
    }

    res.json(
      attempts.map((a) => {
        const b = bookingById.get(a.bookingId);
        return {
          ...formatPaymentAttempt(a),
          bookingReference: b?.bookingReference ?? `#${a.bookingId}`,
          managementToken: b?.managementToken ?? null,
          clientName: b?.clientName ?? "Unknown",
          clientEmail: b?.clientEmail ?? "",
          serviceName: b?.serviceName ?? "",
          appointmentDate: b?.preferredDate ?? "",
          bookingStatus: b?.status ?? "unknown",
          receiptNumber: b?.receiptNumber ?? null,
          events: (eventsByAttempt.get(a.id) ?? []).slice(0, 10).map((e) => ({
            id: e.id,
            source: e.source,
            eventType: e.eventType,
            externalStatus: e.externalStatus,
            receivedAt: e.receivedAt.toISOString(),
          })),
          refunds: (refundsByAttempt.get(a.id) ?? []).map((r) => ({
            id: r.id,
            amountCents: r.amountCents,
            currency: r.currency,
            status: r.status,
            reason: r.reason,
            externalRefundRef: r.externalRefundRef,
            notes: r.notes,
            resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
            createdAt: r.createdAt.toISOString(),
          })),
        };
      }),
    );
  } catch (err) {
    req.log.error({ err }, "Error listing admin payments");
    res.status(500).json({ error: "Failed to load payments" });
  }
});

/** Reconcile Payment button — performs actual server-side PayWise GET /payments/status lookup! */
router.post(
  "/admin/payments/:id/reconcile",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Invalid payment attempt ID" });
        return;
      }

      const outcome = await verifyAndReconcilePaymentAttempt({
        attemptId: id,
        source: "reconcile",
        appOrigin: getOrigin(req),
      });

      await recordAuditLog({
        req,
        action: "payment.reconcile",
        entityType: "payment_attempt",
        entityId: id,
        summary: `Reconciled payment #${id} via PayWise — verified: ${outcome.verified}, status: ${outcome.paymentStatus}`,
      });

      res.json(outcome);
    } catch (err) {
      req.log.error({ err }, "Error reconciling payment");
      res.status(500).json({ error: "Failed to reconcile payment" });
    }
  },
);

/** Trigger batch reconciliation of all pending payments & expired reservations */
router.post(
  "/admin/payments/reconcile-all",
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const result = await reconcilePendingPaymentsAndReservations();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: "Failed to run batch reconciliation" });
    }
  },
);

/** Refund resolution workflow (never falsely marks a payment refunded until verified) */
router.post(
  "/admin/payments/:id/refunds",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const d = parseRefundInput(req.body);
      if (!Number.isInteger(id) || id <= 0 || !d) {
        res.status(400).json({ error: "Invalid refund details" });
        return;
      }

      const [attempt] = await db
        .select()
        .from(paymentAttemptsTable)
        .where(eq(paymentAttemptsTable.id, id))
        .limit(1);

      if (!attempt) {
        res.status(404).json({ error: "Payment attempt not found" });
        return;
      }

      const isResolved =
        d.status === "refunded" || d.status === "partially_refunded";

      const [refund] = await db
        .insert(refundRecordsTable)
        .values({
          bookingId: attempt.bookingId,
          paymentAttemptId: attempt.id,
          amountCents: d.amountCents,
          currency: attempt.currency,
          status: d.status,
          reason: d.reason,
          externalRefundRef: d.externalRefundRef ?? null,
          notes: d.notes ?? null,
          resolvedAt: isResolved ? new Date() : null,
        })
        .returning();

      await db
        .update(paymentAttemptsTable)
        .set({ status: d.status, updatedAt: new Date() })
        .where(eq(paymentAttemptsTable.id, attempt.id));

      await db
        .update(bookingRequestsTable)
        .set({ paymentStatus: d.status })
        .where(eq(bookingRequestsTable.id, attempt.bookingId));

      await db.insert(paymentEventsTable).values({
        paymentAttemptId: attempt.id,
        bookingId: attempt.bookingId,
        source: "refund",
        eventType: d.status,
        externalStatus: d.externalRefundRef ?? d.status,
        sanitizedPayload: {
          amountCents: d.amountCents,
          reason: d.reason,
          externalRefundRef: d.externalRefundRef ?? null,
        },
      });

      await recordAuditLog({
        req,
        action: "payment.refund_update",
        entityType: "refund",
        entityId: refund.id,
        summary: `Recorded ${d.status} (${attempt.currency} ${(d.amountCents / 100).toFixed(2)}) for payment #${attempt.id}`,
      });

      // Send refund confirmation email ONLY when verified refunded
      if (isResolved) {
        const [booking] = await db
          .select()
          .from(bookingRequestsTable)
          .where(eq(bookingRequestsTable.id, attempt.bookingId))
          .limit(1);
        const [settings] = await db.select().from(studioSettingsTable).limit(1);
        if (booking && settings) {
          const htmlBody = renderBrandedEmailHtml({
            studioName: settings.studioName || "The Cuteticle Co.",
            headline: "Refund Confirmation",
            bodyText: `Hi ${booking.firstName || booking.clientName.split(/\s+/)[0]},\n\nA ${d.status === "partially_refunded" ? "partial " : ""}refund of ${attempt.currency} ${(d.amountCents / 100).toFixed(2)} has been recorded for your booking ${booking.bookingReference ?? `#${booking.id}`} (${booking.serviceName}).\n\n${d.externalRefundRef ? `Refund Reference: ${d.externalRefundRef}\n\n` : ""}With love,\n${settings.studioName || "The Cuteticle Co."}`,
          });
          await dispatchImmediateNotification({
            idempotencyKey: `refund-confirm:${refund.id}`,
            bookingId: booking.id,
            templateKey: "booking_cancelled",
            audience: "client",
            recipientEmail: booking.clientEmail,
            recipientName: booking.clientName,
            subject: `Refund Confirmation — ${settings.studioName || "The Cuteticle Co."}`,
            htmlBody,
          });
        }
      }

      res.status(201).json(refund);
    } catch (err) {
      req.log.error({ err }, "Error recording refund");
      res.status(500).json({ error: "Failed to record refund" });
    }
  },
);

router.get(
  "/admin/payments/export.csv",
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const [attempts, bookings] = await Promise.all([
        db
          .select()
          .from(paymentAttemptsTable)
          .orderBy(desc(paymentAttemptsTable.createdAt)),
        db.select().from(bookingRequestsTable),
      ]);
      const bookingById = new Map(bookings.map((b) => [b.id, b]));

      const headers = [
        "Booking Reference",
        "Customer Name",
        "Customer Email",
        "Service",
        "Appointment Date",
        "PayWise Payment ID",
        "Merchant Transaction Ref",
        "Amount",
        "Currency",
        "Method",
        "Payment Status",
        "Verified At",
        "Created At",
      ];

      const rows = attempts.map((a) => {
        const b = bookingById.get(a.bookingId);
        return [
          b?.bookingReference ?? `#${a.bookingId}`,
          b?.clientName ?? "",
          b?.clientEmail ?? "",
          b?.serviceName ?? "",
          b?.preferredDate ?? "",
          a.paywisePaymentId ?? "",
          a.merchantTransactionRef,
          (a.amountCents / 100).toFixed(2),
          a.currency,
          a.paymentMethod,
          a.status,
          a.verifiedAt ? a.verifiedAt.toISOString() : "",
          a.createdAt.toISOString(),
        ]
          .map(escapeCsv)
          .join(",");
      });

      const csv = [headers.join(","), ...rows].join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="cuteticle-payments.csv"`,
      );
      res.send(csv);
    } catch {
      res.status(500).json({ error: "Failed to export payments CSV" });
    }
  },
);

export default router;
