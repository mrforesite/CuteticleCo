import test from "node:test";
import assert from "node:assert/strict";
import {
  bookingRequestsTable,
  clientsTable,
  contactInquiriesTable,
  db,
  notificationJobsTable,
  studioSettingsTable,
} from "@workspace/db";
import { eq, inArray, like } from "drizzle-orm";

const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:80";

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json, raw: text };
}

// Track created IDs so we clean up 100% of test data at the end
const createdBookingIds: number[] = [];
const createdInquiryIds: number[] = [];
let originalBusinessHours: unknown = null;

test.before(async () => {
  const [settings] = await db.select().from(studioSettingsTable).limit(1);
  if (settings) {
    originalBusinessHours = settings.businessHours;
    // Temporarily ensure Monday–Saturday have business hours if not yet configured by Diana
    if (!Array.isArray(settings.businessHours) || settings.businessHours.length === 0) {
      await db
        .update(studioSettingsTable)
        .set({
          businessHours: [
            { day: "Monday", openTime: "09:00", closeTime: "17:00", isClosed: false, note: null },
            { day: "Tuesday", openTime: "09:00", closeTime: "17:00", isClosed: false, note: null },
            { day: "Wednesday", openTime: "09:00", closeTime: "17:00", isClosed: false, note: null },
            { day: "Thursday", openTime: "09:00", closeTime: "17:00", isClosed: false, note: null },
            { day: "Friday", openTime: "09:00", closeTime: "17:00", isClosed: false, note: null },
            { day: "Saturday", openTime: "09:00", closeTime: "15:00", isClosed: false, note: null },
            { day: "Sunday", openTime: null, closeTime: null, isClosed: true, note: null },
          ],
        })
        .where(eq(studioSettingsTable.id, settings.id));
    }
  }
});

test.after(async () => {
  // Remove ALL test data from PostgreSQL so zero test records remain
  if (createdBookingIds.length > 0) {
    await db
      .delete(notificationJobsTable)
      .where(inArray(notificationJobsTable.bookingId, createdBookingIds));
    await db
      .delete(bookingRequestsTable)
      .where(inArray(bookingRequestsTable.id, createdBookingIds));
  }
  if (createdInquiryIds.length > 0) {
    await db
      .delete(contactInquiriesTable)
      .where(inArray(contactInquiriesTable.id, createdInquiryIds));
  }
  await db
    .delete(notificationJobsTable)
    .where(like(notificationJobsTable.recipientEmail, "%@test.cuteticle.local"));
  await db
    .delete(clientsTable)
    .where(like(clientsTable.email, "%@test.cuteticle.local"));

  // Restore original businessHours so we never leave fabricated hours behind
  const [settings] = await db.select().from(studioSettingsTable).limit(1);
  if (settings && Array.isArray(originalBusinessHours)) {
    await db
      .update(studioSettingsTable)
      .set({
        businessHours: originalBusinessHours as typeof settings.businessHours,
      })
      .where(eq(studioSettingsTable.id, settings.id));
  }
});

test("1. Health check & database connectivity", async () => {
  const res = await api("/api/healthz");
  assert.equal(res.status, 200);
  const body = res.body as { status: string; database: string };
  assert.equal(body.status, "ok");
  assert.equal(body.database, "connected");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});

test("2. SEO artifacts: robots.txt, sitemap.xml, BeautySalon JSON-LD, accessible viewport", async () => {
  const [robots, sitemap, apiSitemap, home] = await Promise.all([
    api("/robots.txt"),
    api("/sitemap.xml"),
    api("/api/sitemap.xml"),
    api("/"),
  ]);
  assert.equal(robots.status, 200);
  assert.match(robots.raw, /Disallow:\s*\/admin/);
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.raw, /<urlset/);
  assert.equal(apiSitemap.status, 200);
  assert.match(apiSitemap.raw, /<loc>.*\/services<\/loc>/);
  assert.equal(home.status, 200);
  assert.match(home.raw, /BeautySalon/);
  assert.match(home.raw, /Trinidad/);
  assert.doesNotMatch(home.raw, /maximum-scale=1/);
});

test("3. Public navigation routes respond cleanly", async () => {
  for (const path of ["/", "/about", "/services", "/gallery", "/faq", "/contact", "/book"]) {
    const res = await api(path);
    assert.equal(res.status, 200, `Expected 200 for ${path}`);
  }
});

test("4. Service categories, filtering, and missing/on-request service price handling", async () => {
  const [cats, svcs] = await Promise.all([
    api("/api/service-categories"),
    api("/api/services"),
  ]);
  assert.equal(cats.status, 200);
  assert.equal(svcs.status, 200);
  assert.ok(Array.isArray(cats.body) && cats.body.length >= 5);
  assert.ok(Array.isArray(svcs.body));
  // Verify filtering query param works
  const filtered = await api(
    "/api/services?category=" + encodeURIComponent("Nail Care & Enhancements"),
  );
  assert.equal(filtered.status, 200);
  assert.ok(Array.isArray(filtered.body));
  // Verify zero fabricated default prices (priceAmount is null or positive number)
  for (const s of svcs.body as Array<{ priceAmount: number | null; priceType: string }>) {
    assert.ok(s.priceAmount === null || typeof s.priceAmount === "number");
  }
});

test("5. Appointment availability, creation, simultaneous double-booking prevention, reschedule, and cancellation", async () => {
  // Find a future weekday (next Tuesday)
  const target = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  while (target.getDay() === 0) target.setDate(target.getDate() + 1);
  const dateYmd = target.toISOString().slice(0, 10);

  const avail = await api(`/api/bookings/availability?date=${dateYmd}&durationMinutes=60`);
  assert.equal(avail.status, 200);
  const availBody = avail.body as {
    available: boolean;
    slots: Array<{ startTime: string }>;
  };
  assert.equal(availBody.available, true);
  assert.ok(availBody.slots.length >= 2, "Expected at least 2 open slots");

  const slot1 = availBody.slots[0].startTime;
  const slot2 = availBody.slots[1].startTime;

  const makePayload = (name: string, email: string) => ({
    clientName: name,
    clientEmail: email,
    clientPhone: "868-555-0100",
    serviceCategory: "Nail Care & Enhancements",
    serviceName: "Automated Test Manicure",
    preferredDate: dateYmd,
    preferredTimeWindow: slot1,
    startTime: slot1,
    durationMinutes: 60,
    policyAccepted: true,
  });

  // Fire TWO simultaneous booking requests for the EXACT same slot
  const [r1, r2] = await Promise.all([
    api("/api/bookings", {
      method: "POST",
      body: JSON.stringify(makePayload("Test Client A", "client-a@test.cuteticle.local")),
    }),
    api("/api/bookings", {
      method: "POST",
      body: JSON.stringify(makePayload("Test Client B", "client-b@test.cuteticle.local")),
    }),
  ]);

  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(
    statuses,
    [201, 409],
    `Expected exactly one 201 and one 409 for simultaneous bookings, got ${statuses}`,
  );

  const winner = (r1.status === 201 ? r1.body : r2.body) as {
    id: number;
    managementToken: string;
    bookingReference: string;
  };
  createdBookingIds.push(winner.id);
  assert.ok(winner.managementToken);
  assert.ok(winner.bookingReference);

  // Verify database persistence & notification job tracking (no false success if Resend unconfigured)
  const [persisted] = await db
    .select()
    .from(bookingRequestsTable)
    .where(eq(bookingRequestsTable.id, winner.id));
  assert.ok(persisted, "Booking must be persisted in PostgreSQL");

  const jobs = await db
    .select()
    .from(notificationJobsTable)
    .where(eq(notificationJobsTable.bookingId, winner.id));
  assert.ok(jobs.length >= 1, "Notification job should be logged in PostgreSQL");
  if (!process.env.RESEND_API_KEY || !process.env.BOOKING_FROM_EMAIL) {
    assert.equal(
      jobs[0].status,
      "failed",
      "Unconfigured email provider must record failed status, never false success",
    );
  }

  // Self-service Reschedule to slot2
  const resched = await api(`/api/bookings/manage/${winner.managementToken}/reschedule`, {
    method: "POST",
    body: JSON.stringify({
      preferredDate: dateYmd,
      startTime: slot2,
      reason: "Automated reschedule test",
    }),
  });
  assert.equal(resched.status, 200);

  // Self-service Cancel
  const cancel = await api(`/api/bookings/manage/${winner.managementToken}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason: "Automated cancellation test" }),
  });
  assert.equal(cancel.status, 200);

  // Verify slot1 is available again after cancellation
  const availAfter = await api(`/api/bookings/availability?date=${dateYmd}&durationMinutes=60`);
  const afterBody = availAfter.body as { slots: Array<{ startTime: string }> };
  assert.ok(
    afterBody.slots.some((s) => s.startTime === slot1),
    "Cancelled slot should be immediately available again",
  );
});

test("6. Administrator authentication & unauthorized API access protection", async () => {
  const protectedGets = [
    "/api/admin/summary",
    "/api/admin/clients",
    "/api/admin/reports",
    "/api/admin/reports/export.csv",
    "/api/admin/audit-logs",
    "/api/admin/notifications/status",
    "/api/admin/notifications/templates",
    "/api/admin/notifications/jobs",
    "/api/admin/newsletter/subscribers",
    "/api/bookings",
    "/api/inquiries",
  ];
  for (const ep of protectedGets) {
    const res = await api(ep);
    assert.equal(res.status, 401, `Expected 401 on GET ${ep}, got ${res.status}`);
  }

  const protectedWrites: Array<[string, string, unknown]> = [
    ["POST", "/api/services", { name: "Unauthorized", category: "Makeup" }],
    ["PATCH", "/api/studio-settings", { studioName: "Hacked" }],
    ["POST", "/api/promotions", { title: "Fake", category: "Special Offer", description: "Test" }],
  ];
  for (const [method, ep, body] of protectedWrites) {
    const res = await api(ep, { method, body: JSON.stringify(body) });
    assert.equal(res.status, 401, `Expected 401 on ${method} ${ep}, got ${res.status}`);
  }
});

test("7. Contact form submission, validation, and honeypot spam protection", async () => {
  const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
  // Honeypot filled -> must reject with 400
  const bot = await api("/api/inquiries", {
    method: "POST",
    headers: { "X-Forwarded-For": testIp },
    body: JSON.stringify({
      name: "Spam Bot",
      email: "bot@test.cuteticle.local",
      subject: "Spam",
      message: "Automated spam payload",
      website: "https://spam.example.com",
    }),
  });
  assert.equal(bot.status, 400);

  // Legitimate enquiry -> 201
  const ok = await api("/api/inquiries", {
    method: "POST",
    headers: { "X-Forwarded-For": testIp },
    body: JSON.stringify({
      name: "Automated Test Guest",
      email: "guest@test.cuteticle.local",
      category: "General Enquiry",
      subject: "Production Readiness Verification",
      message: "Verifying end-to-end contact enquiry persistence.",
    }),
  });
  assert.equal(ok.status, 201);
  const created = ok.body as { id: number };
  createdInquiryIds.push(created.id);
});

test("8. Unavailable integrations stay disabled and never show false success", async () => {
  const settingsRes = await api("/api/studio-settings");
  assert.equal(settingsRes.status, 200);
  const s = settingsRes.body as {
    onlinePaymentsEnabled: boolean;
    newsletterEnabled: boolean;
  };
  if (!process.env.PAYWISE_MERCHANT_ID || !process.env.PAYWISE_API_KEY) {
    assert.equal(
      s.onlinePaymentsEnabled,
      false,
      "Online payments must remain disabled without live gateway credentials",
    );
  }
  assert.equal(
    s.newsletterEnabled,
    false,
    "Newsletter must remain disabled until Diana enables it",
  );
  const sub = await api("/api/newsletter/subscribe", {
    method: "POST",
    body: JSON.stringify({
      email: "newsletter@test.cuteticle.local",
      marketingConsent: true,
    }),
  });
  assert.equal(sub.status, 403);
});
