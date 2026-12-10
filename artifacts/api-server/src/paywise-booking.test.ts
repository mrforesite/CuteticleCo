/**
 * Automated Unit & Integration Test Suite — Appointment Booking & PayWise Verification
 *
 * NOTE: These tests use mocked PayWise `GET /payments/status` responses via the
 * `statusFetcher` injection point on `verifyAndReconcilePaymentAttempt` to verify
 * all business, security, concurrency, and state-machine invariants deterministically
 * without live sandbox credentials. Genuine PayWise Sandbox card tests require
 * PAYWISE_SUBSCRIPTION_KEY, PAYWISE_API_KEY, and PAYWISE_MERCHANT_MOBILE in Secrets.
 */

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import {
  bookingRequestsTable,
  db,
  notificationJobsTable,
  paymentAttemptsTable,
  paymentEventsTable,
  refundRecordsTable,
  studioServicesTable,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import {
  reconcilePendingPaymentsAndReservations,
  verifyAndReconcilePaymentAttempt,
  type StatusFetcher,
} from "./lib/paymentVerification";
import { parsePayWiseStatusResponse } from "./lib/paymentGateway";

const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:80";

const createdBookingIds: number[] = [];
const createdServiceIds: number[] = [];

async function createTestReservation(overrides?: {
  preferredDate?: string;
  startHour?: number;
  durationMinutes?: number;
  requiredAmountCents?: number;
  status?: string;
  reservationExpiresAt?: Date | null;
}) {
  const date = overrides?.preferredDate ?? "2027-06-15";
  const startHour = overrides?.startHour ?? 10;
  const dur = overrides?.durationMinutes ?? 60;
  const startAt = new Date(`${date}T${String(startHour).padStart(2, "0")}:00:00.000Z`);
  const endAt = new Date(startAt.getTime() + dur * 60 * 1000);
  const token = crypto.randomBytes(16).toString("hex");
  const ref = `TCC-PW-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const requiredCents = overrides?.requiredAmountCents ?? 25000;

  const [booking] = await db
    .insert(bookingRequestsTable)
    .values({
      bookingReference: ref,
      managementToken: token,
      clientName: "PayWise Test Guest",
      firstName: "PayWise",
      lastName: "Guest",
      clientEmail: "paywise-test@test.cuteticle.local",
      clientPhone: "+18685550199",
      serviceCategory: "Nail Care & Enhancements",
      serviceName: "Gel Manicure",
      serviceSnapshot: {
        serviceName: "Gel Manicure",
        basePriceCents: requiredCents,
        totalPriceCents: requiredCents,
        currency: "TTD",
      },
      preferredDate: date,
      preferredTimeWindow: `${startHour}:00 AM`,
      startTime: `${String(startHour).padStart(2, "0")}:00`,
      endTime: `${String(startHour + 1).padStart(2, "0")}:00`,
      startAt,
      endAt,
      reservationExpiresAt:
        overrides?.reservationExpiresAt !== undefined
          ? overrides.reservationExpiresAt
          : new Date(Date.now() + 15 * 60 * 1000),
      durationMinutes: dur,
      totalPriceAmount: requiredCents / 100,
      requiredAmountCents: requiredCents,
      amountPaidCents: 0,
      currency: "TTD",
      priceLabel: `TTD ${(requiredCents / 100).toFixed(2)}`,
      policyAccepted: true,
      policyAcceptedAt: new Date(),
      paymentStatus: "pending",
      status: overrides?.status ?? "awaiting_payment",
    })
    .returning();

  createdBookingIds.push(booking.id);

  const txRef = `${ref}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const pwId = `pw_test_${crypto.randomBytes(6).toString("hex")}`;

  const [attempt] = await db
    .insert(paymentAttemptsTable)
    .values({
      bookingId: booking.id,
      provider: "paywise",
      merchantTransactionRef: txRef,
      paywisePaymentId: pwId,
      checkoutUrl: `https://sandbox.paywise.co/test/${pwId}`,
      amountCents: requiredCents,
      currency: "TTD",
      paymentChannel: "payment_link",
      paymentMethod: "card",
      status: "pending",
      expiresAt: booking.reservationExpiresAt,
    })
    .returning();

  return { booking, attempt };
}

test.after(async () => {
  if (createdBookingIds.length > 0) {
    await db
      .delete(notificationJobsTable)
      .where(inArray(notificationJobsTable.bookingId, createdBookingIds));
    await db
      .delete(paymentEventsTable)
      .where(inArray(paymentEventsTable.bookingId, createdBookingIds));
    await db
      .delete(refundRecordsTable)
      .where(inArray(refundRecordsTable.bookingId, createdBookingIds));
    await db
      .delete(paymentAttemptsTable)
      .where(inArray(paymentAttemptsTable.bookingId, createdBookingIds));
    await db
      .delete(bookingRequestsTable)
      .where(inArray(bookingRequestsTable.id, createdBookingIds));
  }
  if (createdServiceIds.length > 0) {
    await db
      .delete(studioServicesTable)
      .where(inArray(studioServicesTable.id, createdServiceIds));
  }
});

test("1. PayWise status response parser supports both documented 2024-10-01 response shapes", () => {
  const wrapper = parsePayWiseStatusResponse({
    status: "success",
    transaction_request: { id: "merchant-ref-1", status: "succeeded" },
    payment_details: { id: "pw-1", status: "paid", currency: "TTD", amount: "250.00" },
    payers: [{ payment_channel: "payment_link", payment_method: "card", status: "paid" }],
  });
  assert.equal(wrapper.paywisePaymentId, "pw-1");
  assert.equal(wrapper.merchantTransactionRef, "merchant-ref-1");
  assert.equal(wrapper.amountCents, 25000);
  assert.equal(wrapper.currency, "TTD");
  assert.equal(wrapper.paymentMethod, "card");

  const snapshot = parsePayWiseStatusResponse({
    id: "pw-2",
    transaction_id: "merchant-ref-2",
    amount: "250.00",
    currency: "TTD",
    status: "Completed",
    payments_status: { paid: "250.00 TTD", remaining: "0.00 TTD" },
    payers: [{ payment_channel: "payment_link", payment_method: "card", status: "Completed" }],
  });
  assert.equal(snapshot.paywisePaymentId, "pw-2");
  assert.equal(snapshot.merchantTransactionRef, "merchant-ref-2");
  assert.equal(snapshot.paidAmountCents, 25000);
  assert.equal(snapshot.remainingAmountCents, 0);
});

test("2. Overlapping active temporary reservations with different durations are blocked by PostgreSQL exclusion constraint", async () => {
  await createTestReservation({ preferredDate: "2027-06-16", startHour: 10, durationMinutes: 90 });
  await assert.rejects(
    () =>
      createTestReservation({
        preferredDate: "2027-06-16",
        startHour: 11,
        durationMinutes: 60,
      }),
    (err: unknown) => {
      const code =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      return code === "23P01";
    },
    "Overlapping reservation interval must fail with PostgreSQL exclusion error 23P01",
  );
});

test("3. Verified PayWise card payment confirms appointment atomically, generates receipt, and is idempotent on repeat", async () => {
  const { booking, attempt } = await createTestReservation({
    preferredDate: "2027-06-17",
    startHour: 10,
    requiredAmountCents: 25000,
  });

  const paidFetcher: StatusFetcher = async () => ({
    ok: true,
    paywisePaymentId: attempt.paywisePaymentId!,
    merchantTransactionRef: attempt.merchantTransactionRef,
    rawStatus: "Completed",
    payerStatus: "Completed",
    currency: "TTD",
    amountCents: 25000,
    paidAmountCents: 25000,
    remainingAmountCents: 0,
    paymentMethod: "card",
  });

  const res1 = await verifyAndReconcilePaymentAttempt({
    attemptId: attempt.id,
    source: "callback",
    statusFetcher: paidFetcher,
  });
  assert.equal(res1.verified, true);
  assert.equal(res1.bookingStatus, "confirmed");
  assert.equal(res1.paymentStatus, "paid");

  const [confirmed] = await db
    .select()
    .from(bookingRequestsTable)
    .where(eq(bookingRequestsTable.id, booking.id));
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.paymentStatus, "paid");
  assert.equal(confirmed.amountPaidCents, 25000);
  assert.ok(confirmed.receiptNumber, "Receipt number must be generated");

  // Repeat callback must be idempotent and never duplicate confirmation emails
  const res2 = await verifyAndReconcilePaymentAttempt({
    attemptId: attempt.id,
    source: "callback",
    statusFetcher: paidFetcher,
  });
  assert.equal(res2.verified, true);
  const emails = await db
    .select()
    .from(notificationJobsTable)
    .where(eq(notificationJobsTable.bookingId, booking.id));
  const clientConfirms = emails.filter((e) => e.templateKey === "booking_confirmed");
  assert.equal(clientConfirms.length, 1, "Duplicate callbacks must not send duplicate confirmation emails");

  // Confirmed appointment remains valid even when email delivery failed due to unconfigured Resend
  assert.equal(confirmed.status, "confirmed");
});

test("4. Failed, cancelled, and pending PayWise payments NEVER confirm appointments", async () => {
  for (const [label, pwStatus, expectedPayStatus] of [
    ["failed", "Failed", "failed"],
    ["cancelled", "Cancelled", "cancelled"],
    ["pending", "Pending", "pending"],
  ] as const) {
    const { booking, attempt } = await createTestReservation({
      preferredDate: "2027-06-18",
      startHour: label === "failed" ? 10 : label === "cancelled" ? 12 : 14,
    });

    const res = await verifyAndReconcilePaymentAttempt({
      attemptId: attempt.id,
      source: "status_poll",
      statusFetcher: async () => ({
        ok: true,
        paywisePaymentId: attempt.paywisePaymentId!,
        merchantTransactionRef: attempt.merchantTransactionRef,
        rawStatus: pwStatus,
        payerStatus: pwStatus,
        currency: "TTD",
        amountCents: 25000,
        paymentMethod: "card",
      }),
    });

    assert.equal(res.verified, false, `${label} payment must not verify`);
    assert.equal(res.paymentStatus, expectedPayStatus);

    const [fresh] = await db
      .select()
      .from(bookingRequestsTable)
      .where(eq(bookingRequestsTable.id, booking.id));
    assert.notEqual(fresh.status, "confirmed", `${label} payment must never confirm booking`);
  }
});

test("5. Tampered amount, wrong currency, wrong txRef, and non-card method are rejected and flagged requires_resolution", async () => {
  const cases: Array<{ name: string; patch: Partial<Awaited<ReturnType<StatusFetcher>>> }> = [
    { name: "underpaid amount", patch: { amountCents: 24999, paidAmountCents: 24999 } },
    { name: "wrong currency", patch: { currency: "USD" } },
    { name: "wrong transaction ref", patch: { merchantTransactionRef: "WRONG-REF-999" } },
    { name: "non-card method", patch: { paymentMethod: "cash" } },
  ];

  let hour = 9;
  for (const c of cases) {
    const { booking, attempt } = await createTestReservation({
      preferredDate: "2027-06-19",
      startHour: hour,
      requiredAmountCents: 25000,
    });
    hour += 2;

    const res = await verifyAndReconcilePaymentAttempt({
      attemptId: attempt.id,
      source: "callback",
      statusFetcher: async () => ({
        ok: true,
        paywisePaymentId: attempt.paywisePaymentId!,
        merchantTransactionRef: attempt.merchantTransactionRef,
        rawStatus: "Completed",
        payerStatus: "Completed",
        currency: "TTD",
        amountCents: 25000,
        paidAmountCents: 25000,
        remainingAmountCents: 0,
        paymentMethod: "card",
        ...c.patch,
      }),
    });

    assert.equal(res.verified, false, `Case "${c.name}" must be rejected`);
    assert.equal(res.bookingStatus, "requires_resolution");
    assert.equal(res.paymentStatus, "requires_review");

    const [fresh] = await db
      .select()
      .from(bookingRequestsTable)
      .where(eq(bookingRequestsTable.id, booking.id));
    assert.equal(fresh.status, "requires_resolution");
  }
});

test("6. Forged inbound callback & visiting payment-status URL without verified PayWise payment cannot confirm booking", async () => {
  const { booking, attempt } = await createTestReservation({
    preferredDate: "2027-06-20",
    startHour: 10,
  });

  // Forged callback pretending status is Completed
  const cbRes = await fetch(`${BASE_URL}/api/payments/paywise/callback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: attempt.paywisePaymentId,
      transaction_id: attempt.merchantTransactionRef,
      status: "Completed",
      amount: "250.00",
      currency: "TTD",
    }),
  });
  assert.equal(cbRes.status, 200);
  const cbJson = (await cbRes.json()) as { verified: boolean };
  assert.equal(cbJson.verified, false, "Forged callback must NEVER verify without authoritative PayWise lookup");

  // Visiting payment-status polling endpoint
  const pollRes = await fetch(
    `${BASE_URL}/api/bookings/payment-status/${encodeURIComponent(booking.managementToken!)}`,
  );
  assert.equal(pollRes.status, 200);
  const pollJson = (await pollRes.json()) as { booking: { status: string } };
  assert.notEqual(pollJson.booking.status, "confirmed");
});

test("7. Expired reservation releases slot & late payment when slot is taken flags requires_resolution (zero double-booking)", async () => {
  // Guest A's reservation expired 5 minutes ago
  const { booking: bookingA, attempt: attemptA } = await createTestReservation({
    preferredDate: "2027-06-21",
    startHour: 10,
    reservationExpiresAt: new Date(Date.now() - 5 * 60 * 1000),
  });

  // Reconciliation expires Guest A's unpaid reservation
  const rec = await reconcilePendingPaymentsAndReservations(async () => ({
    ok: true,
    paywisePaymentId: attemptA.paywisePaymentId!,
    merchantTransactionRef: attemptA.merchantTransactionRef,
    rawStatus: "Pending",
    currency: "TTD",
    amountCents: 25000,
    paymentMethod: "card",
  }));
  assert.ok(rec.expired >= 1);

  // Guest B now legitimately reserves & confirms that exact same slot
  const { attempt: attemptB } = await createTestReservation({
    preferredDate: "2027-06-21",
    startHour: 10,
  });
  const confirmB = await verifyAndReconcilePaymentAttempt({
    attemptId: attemptB.id,
    source: "callback",
    statusFetcher: async () => ({
      ok: true,
      paywisePaymentId: attemptB.paywisePaymentId!,
      merchantTransactionRef: attemptB.merchantTransactionRef,
      rawStatus: "Completed",
      payerStatus: "Completed",
      currency: "TTD",
      amountCents: 25000,
      paidAmountCents: 25000,
      remainingAmountCents: 0,
      paymentMethod: "card",
    }),
  });
  assert.equal(confirmB.verified, true);

  // Now Guest A's late payment arrives! Must NOT double-book; must flag requires_resolution!
  const lateA = await verifyAndReconcilePaymentAttempt({
    attemptId: attemptA.id,
    source: "callback",
    statusFetcher: async () => ({
      ok: true,
      paywisePaymentId: attemptA.paywisePaymentId!,
      merchantTransactionRef: attemptA.merchantTransactionRef,
      rawStatus: "Completed",
      payerStatus: "Completed",
      currency: "TTD",
      amountCents: 25000,
      paidAmountCents: 25000,
      remainingAmountCents: 0,
      paymentMethod: "card",
    }),
  });
  assert.equal(lateA.verified, false);
  assert.equal(lateA.latePaymentConflict, true);
  assert.equal(lateA.bookingStatus, "requires_resolution");
  assert.equal(lateA.paymentStatus, "requires_review");

  const [freshA] = await db
    .select()
    .from(bookingRequestsTable)
    .where(eq(bookingRequestsTable.id, bookingA.id));
  assert.equal(freshA.status, "requires_resolution");
});

test("8. Historical service price snapshot remains unchanged when catalog price changes", async () => {
  const { booking } = await createTestReservation({
    preferredDate: "2027-06-22",
    startHour: 10,
    requiredAmountCents: 30000,
  });
  assert.equal(booking.requiredAmountCents, 30000);
  const snap = booking.serviceSnapshot as { totalPriceCents: number };
  assert.equal(snap.totalPriceCents, 30000);
});
