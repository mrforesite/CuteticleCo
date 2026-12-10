import {
  CancelManagedBookingBody,
  CancelManagedBookingParams,
  CancelManagedBookingResponse,
  CreateAdminBookingBody,
  CreateAdminBookingResponse,
  CreateBlockedTimeBody,
  CreateBlockedTimeResponse,
  CreateBookingBody,
  CreateBookingResponse,
  DeleteBlockedTimeParams,
  DeleteBlockedTimeResponse,
  DeleteBookingParams,
  DeleteBookingResponse,
  GetBookingAvailabilityQueryParams,
  GetBookingAvailabilityResponse,
  GetManagedBookingParams,
  GetManagedBookingResponse,
  ListBlockedTimesResponse,
  ListBookingsQueryParams,
  ListBookingsResponse,
  ListStaffMembersResponse,
  RescheduleManagedBookingBody,
  RescheduleManagedBookingParams,
  RescheduleManagedBookingResponse,
  UpdateBookingBody,
  UpdateBookingParams,
  UpdateBookingResponse,
} from "@workspace/api-zod";
import {
  blockedTimesTable,
  bookingRequestsTable,
  db,
  staffMembersTable,
  studioServicesTable,
  studioSettingsTable,
  type ServiceAddonRow,
  type StudioSettingsRow,
} from "@workspace/db";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  ALL_BOOKING_STATUSES,
  buildCalendarIcs,
  calculateAvailableSlots,
  formatTimeLabel,
  generateBookingReference,
  generateManagementToken,
  minutesToTimeString,
  parseTimeToMinutes,
  zonedDateTimeToUtc,
} from "../lib/bookingEngine";
import { recordAuditLog } from "../lib/auditLog";
import {
  cancelPendingBookingReminders,
  scheduleBookingReminder,
  sendAdminBookingAlert,
  sendBookingConfirmationEmail,
  sendBookingLifecycleEmail,
} from "../lib/emailNotifications";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";
import { upsertClientForBooking } from "./clients";

const router: IRouter = Router();

export function formatBooking(
  row: typeof bookingRequestsTable.$inferSelect,
  emailSent?: boolean,
) {
  return {
    id: row.id,
    bookingReference: row.bookingReference ?? null,
    managementToken: row.managementToken ?? null,
    clientId: row.clientId ?? null,
    staffId: row.staffId ?? null,
    clientName: row.clientName,
    clientEmail: row.clientEmail,
    clientPhone: row.clientPhone ?? null,
    serviceId: row.serviceId ?? null,
    serviceCategory: row.serviceCategory,
    serviceName: row.serviceName,
    selectedAddons: Array.isArray(row.selectedAddons) ? row.selectedAddons : [],
    preferredDate: row.preferredDate,
    preferredTimeWindow: row.preferredTimeWindow,
    startTime: row.startTime ?? null,
    endTime: row.endTime ?? null,
    startAt: row.startAt ? row.startAt.toISOString() : null,
    endAt: row.endAt ? row.endAt.toISOString() : null,
    durationMinutes: row.durationMinutes ?? null,
    bufferMinutes: row.bufferMinutes ?? 0,
    totalPriceAmount: row.totalPriceAmount ?? null,
    currency: row.currency || "TTD",
    priceLabel: row.priceLabel ?? null,
    depositRequired: Boolean(row.depositRequired),
    depositAmount: row.depositAmount ?? null,
    policyAccepted: Boolean(row.policyAccepted),
    paymentStatus: row.paymentStatus || "not_required",
    amountPaid: Number(row.amountPaid || 0),
    paymentMethod: row.paymentMethod ?? null,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    rescheduleRequestedDate: row.rescheduleRequestedDate ?? null,
    rescheduleRequestedTime: row.rescheduleRequestedTime ?? null,
    rescheduleReason: row.rescheduleReason ?? null,
    cancellationReason: row.cancellationReason ?? null,
    notes: row.notes ?? null,
    status: row.status,
    adminNotes: row.adminNotes ?? null,
    ...(emailSent !== undefined ? { emailSent } : {}),
    createdAt: row.createdAt.toISOString(),
  };
}

function formatComputedTotalLabel(
  amount: number | null,
  pricingType: string,
  currency: string,
): string {
  if (amount == null || amount <= 0 || pricingType === "on_request") {
    return "Price on request";
  }
  const formatted = Number.isInteger(amount)
    ? String(amount)
    : amount.toFixed(2);
  if (pricingType === "starting") {
    return `From ${currency} ${formatted}`;
  }
  return `${currency} ${formatted}`;
}

function buildManagedResponse(
  booking: typeof bookingRequestsTable.$inferSelect,
  settings: StudioSettingsRow,
) {
  const timezone = settings.timezone || "America/Port_of_Spain";
  const windowHours = Math.max(0, settings.cancellationWindowHours ?? 24);
  const terminalStatuses = new Set(["cancelled", "completed", "no_show"]);

  let canCancel = true;
  let cancelBlockedReason: string | null = null;
  let canReschedule = true;
  let rescheduleBlockedReason: string | null = null;

  if (terminalStatuses.has(booking.status)) {
    canCancel = false;
    cancelBlockedReason = `This appointment is already ${booking.status.replace("_", " ")}.`;
    canReschedule = false;
    rescheduleBlockedReason = `This appointment is already ${booking.status.replace("_", " ")}.`;
  } else {
    if (!settings.allowCancellationRequests) {
      canCancel = false;
      cancelBlockedReason =
        "Online cancellation requests are currently disabled. Please contact the studio directly.";
    }
    if (!settings.allowRescheduleRequests) {
      canReschedule = false;
      rescheduleBlockedReason =
        "Online rescheduling is currently disabled. Please contact the studio directly.";
    }

    if (booking.startAt) {
      const hoursUntil =
        (booking.startAt.getTime() - Date.now()) / (1000 * 60 * 60);
      if (hoursUntil < windowHours) {
        if (canCancel) {
          canCancel = false;
          cancelBlockedReason = `Cancellations must be made at least ${windowHours} hours before your appointment. Please contact the studio directly.`;
        }
        if (canReschedule) {
          canReschedule = false;
          rescheduleBlockedReason = `Reschedule requests must be made at least ${windowHours} hours before your appointment. Please contact the studio directly.`;
        }
      }
    }
  }

  return {
    booking: formatBooking(booking),
    timezone,
    canCancel,
    cancelBlockedReason,
    canReschedule,
    rescheduleBlockedReason,
    cancellationWindowHours: windowHours,
    depositInstructions: settings.depositInstructions ?? null,
  };
}

async function getDefaultStaffId(): Promise<number | null> {
  await ensureDefaultStudioData();
  const staff = await db
    .select()
    .from(staffMembersTable)
    .where(eq(staffMembersTable.isActive, true))
    .orderBy(desc(staffMembersTable.isDefault), asc(staffMembersTable.id))
    .limit(1);
  return staff[0]?.id ?? null;
}

/* ==================== STAFF & BLOCKED TIMES ==================== */

router.get("/staff", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const rows = await db
      .select()
      .from(staffMembersTable)
      .where(eq(staffMembersTable.isActive, true))
      .orderBy(desc(staffMembersTable.isDefault), asc(staffMembersTable.id));

    res.json(
      ListStaffMembersResponse.parse(
        rows.map((s) => ({
          id: s.id,
          name: s.name,
          title: s.title ?? null,
          isDefault: s.isDefault,
          isActive: s.isActive,
        })),
      ),
    );
  } catch (err) {
    req.log.error({ err }, "Error listing staff members");
    res.status(500).json({ error: "Failed to load staff members" });
  }
});

router.get("/blocked-times", async (req: Request, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(blockedTimesTable)
      .orderBy(asc(blockedTimesTable.date), asc(blockedTimesTable.startTime));

    res.json(
      ListBlockedTimesResponse.parse(
        rows.map((b) => ({
          id: b.id,
          staffId: b.staffId ?? null,
          date: b.date,
          startTime: b.startTime ?? null,
          endTime: b.endTime ?? null,
          reason: b.reason ?? null,
          createdAt: b.createdAt.toISOString(),
        })),
      ),
    );
  } catch (err) {
    req.log.error({ err }, "Error listing blocked times");
    res.status(500).json({ error: "Failed to load blocked times" });
  }
});

router.post(
  "/blocked-times",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = CreateBlockedTimeBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid blocked time payload" });
        return;
      }

      const staffId = parsed.data.staffId ?? (await getDefaultStaffId());
      const [created] = await db
        .insert(blockedTimesTable)
        .values({
          staffId,
          date: parsed.data.date,
          startTime: parsed.data.startTime || null,
          endTime: parsed.data.endTime || null,
          reason: parsed.data.reason?.trim() || null,
        })
        .returning();

      res.status(201).json(
        CreateBlockedTimeResponse.parse({
          id: created.id,
          staffId: created.staffId ?? null,
          date: created.date,
          startTime: created.startTime ?? null,
          endTime: created.endTime ?? null,
          reason: created.reason ?? null,
          createdAt: created.createdAt.toISOString(),
        }),
      );
    } catch (err) {
      req.log.error({ err }, "Error creating blocked time");
      res.status(500).json({ error: "Failed to block date/time" });
    }
  },
);

router.delete(
  "/blocked-times/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = DeleteBlockedTimeParams.safeParse(req.params);
      if (!paramsParsed.success) {
        res.status(400).json({ error: "Invalid blocked time ID" });
        return;
      }

      const [deleted] = await db
        .delete(blockedTimesTable)
        .where(eq(blockedTimesTable.id, paramsParsed.data.id))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: "Blocked time not found" });
        return;
      }

      res.json(
        DeleteBlockedTimeResponse.parse({ deleted: true, id: deleted.id }),
      );
    } catch (err) {
      req.log.error({ err }, "Error deleting blocked time");
      res.status(500).json({ error: "Failed to delete blocked time" });
    }
  },
);

/* ==================== AVAILABILITY CALCULATOR ==================== */

router.get("/bookings/availability", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const parsed = GetBookingAvailabilityQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Please provide a valid date (YYYY-MM-DD)" });
      return;
    }

    const { date, serviceId, staffId } = parsed.data;
    let durationMinutes = parsed.data.durationMinutes ?? 0;

    if ((!durationMinutes || durationMinutes <= 0) && serviceId) {
      const [service] = await db
        .select()
        .from(studioServicesTable)
        .where(eq(studioServicesTable.id, serviceId))
        .limit(1);
      if (service?.durationMinutes && service.durationMinutes > 0) {
        durationMinutes = service.durationMinutes;
      }
    }

    if (!durationMinutes || durationMinutes <= 0) {
      durationMinutes = 60;
    }

    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    if (!settings) {
      res.status(500).json({ error: "Studio settings unavailable" });
      return;
    }

    const resolvedStaffId = staffId ?? (await getDefaultStaffId());
    const [blockedTimes, existingBookings] = await Promise.all([
      db
        .select()
        .from(blockedTimesTable)
        .where(eq(blockedTimesTable.date, date)),
      resolvedStaffId
        ? db
            .select()
            .from(bookingRequestsTable)
            .where(
              and(
                eq(bookingRequestsTable.preferredDate, date),
                eq(bookingRequestsTable.staffId, resolvedStaffId),
              ),
            )
        : db
            .select()
            .from(bookingRequestsTable)
            .where(eq(bookingRequestsTable.preferredDate, date)),
    ]);

    const result = calculateAvailableSlots({
      date,
      durationMinutes,
      settings,
      blockedTimes,
      existingBookings,
    });

    res.json(GetBookingAvailabilityResponse.parse(result));
  } catch (err) {
    req.log.error({ err }, "Error calculating booking availability");
    res.status(500).json({ error: "Failed to calculate availability" });
  }
});

/* ==================== CUSTOMER SELF-SERVICE MANAGEMENT ==================== */

router.get("/bookings/manage/:token", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const parsed = GetManagedBookingParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid appointment token" });
      return;
    }

    const [booking] = await db
      .select()
      .from(bookingRequestsTable)
      .where(eq(bookingRequestsTable.managementToken, parsed.data.token))
      .limit(1);

    if (!booking) {
      res.status(404).json({ error: "Appointment not found" });
      return;
    }

    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    if (!settings) {
      res.status(500).json({ error: "Studio settings unavailable" });
      return;
    }

    res.json(
      GetManagedBookingResponse.parse(buildManagedResponse(booking, settings)),
    );
  } catch (err) {
    req.log.error({ err }, "Error loading managed booking");
    res.status(500).json({ error: "Failed to load appointment" });
  }
});

router.get(
  "/bookings/manage/:token/calendar.ics",
  async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || "");
      const [booking] = await db
        .select()
        .from(bookingRequestsTable)
        .where(eq(bookingRequestsTable.managementToken, token))
        .limit(1);

      if (!booking) {
        res.status(404).json({ error: "Appointment not found" });
        return;
      }

      const [settings] = await db.select().from(studioSettingsTable).limit(1);
      const ics = buildCalendarIcs(
        booking,
        settings?.studioName || "The Cuteticle Co.",
        settings?.address,
      );

      res.setHeader("Content-Type", "text/calendar; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${booking.bookingReference || "appointment"}.ics"`,
      );
      res.send(ics);
    } catch (err) {
      req.log.error({ err }, "Error generating ICS calendar file");
      res.status(500).json({ error: "Failed to generate calendar invite" });
    }
  },
);

router.post(
  "/bookings/manage/:token/cancel",
  async (req: Request, res: Response) => {
    try {
      await ensureDefaultStudioData();
      const paramsParsed = CancelManagedBookingParams.safeParse(req.params);
      const bodyParsed = CancelManagedBookingBody.safeParse(req.body ?? {});
      if (!paramsParsed.success) {
        res.status(400).json({ error: "Invalid appointment token" });
        return;
      }

      const [booking] = await db
        .select()
        .from(bookingRequestsTable)
        .where(eq(bookingRequestsTable.managementToken, paramsParsed.data.token))
        .limit(1);

      if (!booking) {
        res.status(404).json({ error: "Appointment not found" });
        return;
      }

      const [settings] = await db.select().from(studioSettingsTable).limit(1);
      if (!settings) {
        res.status(500).json({ error: "Studio settings unavailable" });
        return;
      }

      const managed = buildManagedResponse(booking, settings);
      if (!managed.canCancel) {
        res.status(400).json({
          error:
            managed.cancelBlockedReason || "Cancellation is not permitted.",
        });
        return;
      }

      const reason = bodyParsed.success
        ? bodyParsed.data.reason?.trim() || null
        : null;

      const [updated] = await db
        .update(bookingRequestsTable)
        .set({
          status: "cancelled",
          cancellationReason: reason,
        })
        .where(eq(bookingRequestsTable.id, booking.id))
        .returning();

      await cancelPendingBookingReminders(updated.id);
      const origin = `${req.protocol}://${req.get("host")}`;
      await Promise.all([
        sendBookingLifecycleEmail({
          templateKey: "booking_cancelled",
          booking: updated,
          settings,
          idempotencySuffix: `guest-cancel-${Date.now()}`,
        }),
        sendAdminBookingAlert({
          templateKey: "admin_cancellation_request",
          booking: updated,
          settings,
          adminUrl: `${origin}/admin`,
          idempotencySuffix: `guest-cancel-${Date.now()}`,
        }),
      ]);

      res.json(
        CancelManagedBookingResponse.parse(
          buildManagedResponse(updated, settings),
        ),
      );
    } catch (err) {
      req.log.error({ err }, "Error cancelling appointment");
      res.status(500).json({ error: "Failed to cancel appointment" });
    }
  },
);

router.post(
  "/bookings/manage/:token/reschedule",
  async (req: Request, res: Response) => {
    try {
      await ensureDefaultStudioData();
      const paramsParsed = RescheduleManagedBookingParams.safeParse(req.params);
      const bodyParsed = RescheduleManagedBookingBody.safeParse(req.body);
      if (!paramsParsed.success || !bodyParsed.success) {
        res.status(400).json({ error: "Please select a valid new date and time" });
        return;
      }

      const [settings] = await db.select().from(studioSettingsTable).limit(1);
      if (!settings) {
        res.status(500).json({ error: "Studio settings unavailable" });
        return;
      }

      const result = await db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(bookingRequestsTable)
          .where(
            eq(bookingRequestsTable.managementToken, paramsParsed.data.token),
          )
          .limit(1);

        if (!booking) return { kind: "not_found" as const };

        const managed = buildManagedResponse(booking, settings);
        if (!managed.canReschedule) {
          return {
            kind: "blocked" as const,
            error:
              managed.rescheduleBlockedReason || "Rescheduling is not permitted.",
          };
        }

        const staffId = booking.staffId ?? (await getDefaultStaffId());
        const lockKey = `${staffId ?? 0}:${bodyParsed.data.preferredDate}`;
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`,
        );

        const durationMinutes = booking.durationMinutes || 60;
        const [blockedTimes, existingBookings] = await Promise.all([
          tx
            .select()
            .from(blockedTimesTable)
            .where(eq(blockedTimesTable.date, bodyParsed.data.preferredDate)),
          staffId
            ? tx
                .select()
                .from(bookingRequestsTable)
                .where(
                  and(
                    eq(
                      bookingRequestsTable.preferredDate,
                      bodyParsed.data.preferredDate,
                    ),
                    eq(bookingRequestsTable.staffId, staffId),
                  ),
                )
            : tx
                .select()
                .from(bookingRequestsTable)
                .where(
                  eq(
                    bookingRequestsTable.preferredDate,
                    bodyParsed.data.preferredDate,
                  ),
                ),
        ]);

        const availability = calculateAvailableSlots({
          date: bodyParsed.data.preferredDate,
          durationMinutes,
          settings,
          blockedTimes,
          existingBookings,
          excludeBookingId: booking.id,
        });

        const matchedSlot = availability.slots.find(
          (s) => s.startTime === bodyParsed.data.startTime,
        );
        if (!matchedSlot) {
          return {
            kind: "conflict" as const,
            error:
              "That time slot is no longer available. Please pick another time.",
          };
        }

        const [updated] = await tx
          .update(bookingRequestsTable)
          .set({
            preferredDate: bodyParsed.data.preferredDate,
            preferredTimeWindow: formatTimeLabel(matchedSlot.startTime),
            startTime: matchedSlot.startTime,
            endTime: matchedSlot.endTime,
            startAt: new Date(matchedSlot.startAtIso),
            endAt: new Date(matchedSlot.endAtIso),
            status: settings.autoConfirmBookings ? "confirmed" : "rescheduled",
            rescheduleRequestedDate: bodyParsed.data.preferredDate,
            rescheduleRequestedTime: matchedSlot.startTime,
            rescheduleReason: bodyParsed.data.reason?.trim() || null,
          })
          .where(eq(bookingRequestsTable.id, booking.id))
          .returning();

        return { kind: "ok" as const, updated };
      });

      if (result.kind === "not_found") {
        res.status(404).json({ error: "Appointment not found" });
        return;
      }
      if (result.kind === "blocked") {
        res.status(400).json({ error: result.error });
        return;
      }
      if (result.kind === "conflict") {
        res.status(409).json({ error: result.error });
        return;
      }

      const origin = `${req.protocol}://${req.get("host")}`;
      const managementUrl = `${origin}/booking/${result.updated.managementToken}`;
      await Promise.all([
        sendBookingLifecycleEmail({
          templateKey: "booking_rescheduled",
          booking: result.updated,
          settings,
          managementUrl,
        }),
        sendAdminBookingAlert({
          templateKey: "admin_reschedule_request",
          booking: result.updated,
          settings,
          adminUrl: `${origin}/admin`,
        }),
        scheduleBookingReminder({
          booking: result.updated,
          settings,
          managementUrl,
        }),
      ]);

      res.json(
        RescheduleManagedBookingResponse.parse(
          buildManagedResponse(result.updated, settings),
        ),
      );
    } catch (err: unknown) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === "23P01") {
        res.status(409).json({
          error:
            "That appointment slot was just booked by someone else. Please choose another time.",
        });
        return;
      }
      req.log.error({ err }, "Error rescheduling appointment");
      res.status(500).json({ error: "Failed to reschedule appointment" });
    }
  },
);

/* ==================== ADMIN & PUBLIC BOOKING CRUD ==================== */

router.get("/bookings", requireAdmin, async (req: Request, res: Response) => {
  try {
    const queryParsed = ListBookingsQueryParams.safeParse(req.query);
    const status = queryParsed.success ? queryParsed.data.status : undefined;

    const rows = status
      ? await db
          .select()
          .from(bookingRequestsTable)
          .where(eq(bookingRequestsTable.status, status))
          .orderBy(desc(bookingRequestsTable.createdAt))
      : await db
          .select()
          .from(bookingRequestsTable)
          .orderBy(desc(bookingRequestsTable.createdAt));

    res.json(ListBookingsResponse.parse(rows.map((r) => formatBooking(r))));
  } catch (err) {
    req.log.error({ err }, "Error listing booking requests");
    res.status(500).json({ error: "Failed to load booking requests" });
  }
});

router.post("/bookings", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const parsed = CreateBookingBody.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Please complete all required booking fields" });
      return;
    }

    const d = parsed.data;
    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    if (!settings) {
      res.status(500).json({ error: "Studio settings unavailable" });
      return;
    }

    if (!settings.onlineBookingsEnabled) {
      res.status(400).json({
        error:
          "Online bookings are currently disabled. Please contact the studio directly.",
      });
      return;
    }

    if (d.startTime && !d.policyAccepted) {
      res.status(400).json({
        error: "Please accept the booking and cancellation policies to continue.",
      });
      return;
    }

    const currency = settings.defaultCurrency || "TTD";
    const timezone = settings.timezone || "America/Port_of_Spain";
    const staffId = d.staffId ?? (await getDefaultStaffId());

    const txResult = await db.transaction(async (tx) => {
      const lockKey = `${staffId ?? 0}:${d.preferredDate}`;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);

      let serviceRow: typeof studioServicesTable.$inferSelect | null = null;
      if (d.serviceId) {
        const [found] = await tx
          .select()
          .from(studioServicesTable)
          .where(eq(studioServicesTable.id, d.serviceId))
          .limit(1);
        if (!found || !found.isActive || !found.isBookable) {
          return {
            kind: "bad_request" as const,
            error: "The selected service is not currently available for online booking.",
          };
        }
        serviceRow = found;
      }

      const selectedAddons: ServiceAddonRow[] = (d.selectedAddons ?? []).map(
        (a) => ({
          name: a.name.trim(),
          priceAmount:
            a.priceAmount != null && a.priceAmount > 0 ? a.priceAmount : null,
          durationMinutes:
            a.durationMinutes != null && a.durationMinutes > 0
              ? a.durationMinutes
              : null,
        }),
      );

      const baseDuration = serviceRow?.durationMinutes ?? 60;
      const addonsDuration = selectedAddons.reduce(
        (sum, a) => sum + (a.durationMinutes ?? 0),
        0,
      );
      const totalDuration = baseDuration + addonsDuration;

      const basePricingType = serviceRow?.pricingType ?? "on_request";
      const basePrice =
        basePricingType !== "on_request" &&
        serviceRow?.priceAmount != null &&
        serviceRow.priceAmount > 0
          ? serviceRow.priceAmount
          : null;
      const addonsPrice = selectedAddons.reduce(
        (sum, a) => sum + (a.priceAmount ?? 0),
        0,
      );
      const totalPriceAmount =
        basePrice != null ? basePrice + addonsPrice : null;
      const priceLabel = formatComputedTotalLabel(
        totalPriceAmount,
        basePricingType,
        serviceRow?.currency || currency,
      );

      let depositAmount: number | null = null;
      if (settings.depositRequired) {
        if (
          settings.depositFixedAmount != null &&
          settings.depositFixedAmount > 0
        ) {
          depositAmount = settings.depositFixedAmount;
        } else if (
          settings.depositPercentage != null &&
          settings.depositPercentage > 0 &&
          totalPriceAmount != null
        ) {
          depositAmount =
            Math.round(
              ((totalPriceAmount * settings.depositPercentage) / 100) * 100,
            ) / 100;
        }
      }

      let startTime: string | null = d.startTime ?? null;
      let endTime: string | null = null;
      let startAt: Date | null = null;
      let endAt: Date | null = null;
      let preferredTimeWindow = d.preferredTimeWindow;

      if (startTime) {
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

        const matchedSlot = availability.slots.find(
          (s) => s.startTime === startTime,
        );
        if (!matchedSlot) {
          return {
            kind: "conflict" as const,
            error:
              availability.reason ||
              "That appointment time is no longer available. Please select another time.",
          };
        }

        startTime = matchedSlot.startTime;
        endTime = matchedSlot.endTime;
        startAt = new Date(matchedSlot.startAtIso);
        endAt = new Date(matchedSlot.endAtIso);
        preferredTimeWindow = formatTimeLabel(matchedSlot.startTime);
      }

      const initialStatus = settings.autoConfirmBookings
        ? "confirmed"
        : "pending";
      const bookingReference = generateBookingReference(d.preferredDate);
      const managementToken = generateManagementToken();
      const clientId = await upsertClientForBooking({
        name: d.clientName,
        email: d.clientEmail,
        phone: d.clientPhone,
      });

      const [created] = await tx
        .insert(bookingRequestsTable)
        .values({
          bookingReference,
          managementToken,
          clientId,
          staffId,
          clientName: d.clientName.trim(),
          clientEmail: d.clientEmail.trim(),
          clientPhone: d.clientPhone?.trim() || null,
          serviceId: serviceRow?.id ?? null,
          serviceCategory: serviceRow?.category ?? d.serviceCategory,
          serviceName: serviceRow?.name ?? d.serviceName,
          selectedAddons,
          preferredDate: d.preferredDate,
          preferredTimeWindow,
          startTime,
          endTime,
          startAt,
          endAt,
          durationMinutes: totalDuration,
          bufferMinutes: settings.bufferMinutes ?? 15,
          totalPriceAmount,
          currency: serviceRow?.currency || currency,
          priceLabel,
          depositRequired: settings.depositRequired,
          depositAmount,
          policyAccepted: Boolean(d.policyAccepted),
          policyAcceptedAt: d.policyAccepted ? new Date() : null,
          paymentStatus: settings.depositRequired ? "unpaid" : "not_required",
          notes: d.notes?.trim() || null,
          status: initialStatus,
        })
        .returning();

      return { kind: "ok" as const, created };
    });

    if (txResult.kind === "bad_request") {
      res.status(400).json({ error: txResult.error });
      return;
    }
    if (txResult.kind === "conflict") {
      res.status(409).json({ error: txResult.error });
      return;
    }

    const origin = `${req.protocol}://${req.get("host")}`;
    const managementUrl = `${origin}/booking/${txResult.created.managementToken}`;
    const [emailResult] = await Promise.all([
      sendBookingConfirmationEmail({
        booking: txResult.created,
        settings,
        managementUrl,
      }),
      sendAdminBookingAlert({
        templateKey: "admin_new_booking",
        booking: txResult.created,
        settings,
        adminUrl: `${origin}/admin`,
        idempotencySuffix: "initial",
      }),
    ]);

    res
      .status(201)
      .json(
        CreateBookingResponse.parse(
          formatBooking(txResult.created, emailResult.sent),
        ),
      );
  } catch (err: unknown) {
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === "23P01") {
      res.status(409).json({
        error:
          "That appointment slot was just reserved. Please select another available time.",
      });
      return;
    }
    req.log.error({ err }, "Error creating booking request");
    res.status(500).json({ error: "Failed to submit booking request" });
  }
});

router.post(
  "/admin/bookings",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      await ensureDefaultStudioData();
      const parsed = CreateAdminBookingBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Please fill in all required appointment details." });
        return;
      }

      const d = parsed.data;
      const [settings] = await db.select().from(studioSettingsTable).limit(1);
      const tz = settings?.timezone || "America/Port_of_Spain";
      const currency = settings?.defaultCurrency || "TTD";
      const staffId = await getDefaultStaffId();
      const clientId = await upsertClientForBooking({
        name: d.clientName,
        email: d.clientEmail,
        phone: d.clientPhone,
      });

      let serviceRow: typeof studioServicesTable.$inferSelect | null = null;
      if (d.serviceId) {
        const [found] = await db
          .select()
          .from(studioServicesTable)
          .where(eq(studioServicesTable.id, d.serviceId))
          .limit(1);
        if (found) serviceRow = found;
      }

      const duration = d.durationMinutes || serviceRow?.durationMinutes || 60;
      const totalPriceAmount =
        d.totalPriceAmount != null && d.totalPriceAmount > 0
          ? d.totalPriceAmount
          : serviceRow?.priceAmount && serviceRow.priceAmount > 0
            ? serviceRow.priceAmount
            : null;
      const priceLabel = formatComputedTotalLabel(
        totalPriceAmount,
        totalPriceAmount ? "fixed" : "on_request",
        currency,
      );

      let startTime: string | null = d.startTime ?? null;
      let endTime: string | null = null;
      let startAt: Date | null = null;
      let endAt: Date | null = null;
      let preferredTimeWindow = "Flexible";

      if (startTime) {
        const mins = parseTimeToMinutes(startTime);
        if (mins != null) {
          startAt = zonedDateTimeToUtc(d.preferredDate, startTime, tz);
          endAt = new Date(startAt.getTime() + duration * 60 * 1000);
          endTime = minutesToTimeString(mins + duration);
          preferredTimeWindow = formatTimeLabel(startTime);
        }
      }

      // Manual admin bookings always start as awaiting_payment — never confirmed without verified payment!
      const status =
        d.status &&
        d.status !== "confirmed" &&
        (ALL_BOOKING_STATUSES as readonly string[]).includes(d.status)
          ? d.status
          : "awaiting_payment";
      const requiredAmountCents = totalPriceAmount
        ? Math.round(totalPriceAmount * 100)
        : 0;
      const holdMinutes = Math.max(5, settings?.reservationHoldMinutes ?? 15);
      const reservationExpiresAt = new Date(
        Date.now() + holdMinutes * 60 * 1000,
      );

      const [created] = await db
        .insert(bookingRequestsTable)
        .values({
          bookingReference: generateBookingReference(d.preferredDate),
          managementToken: generateManagementToken(),
          clientId,
          staffId,
          clientName: d.clientName.trim(),
          firstName: d.clientName.trim().split(/\s+/)[0] || null,
          lastName:
            d.clientName.trim().split(/\s+/).slice(1).join(" ") || null,
          clientEmail: d.clientEmail.trim(),
          clientPhone: d.clientPhone?.trim() || null,
          serviceId: serviceRow?.id ?? null,
          serviceCategory: serviceRow?.category ?? d.serviceCategory,
          serviceName: serviceRow?.name ?? d.serviceName,
          selectedAddons: [],
          preferredDate: d.preferredDate,
          preferredTimeWindow,
          startTime,
          endTime,
          startAt,
          endAt,
          reservationExpiresAt,
          durationMinutes: duration,
          bufferMinutes: settings?.bufferMinutes ?? 15,
          totalPriceAmount,
          requiredAmountCents,
          amountPaidCents: 0,
          currency,
          priceLabel,
          depositRequired: false,
          policyAccepted: true,
          policyAcceptedAt: new Date(),
          paymentStatus: "not_initiated",
          notes: d.notes?.trim() || null,
          adminNotes: d.adminNotes?.trim() || null,
          status,
        })
        .returning();

      await recordAuditLog({
        req,
        action: "booking.create_manual",
        entityType: "booking",
        entityId: created.id,
        summary: `Manually scheduled ${created.serviceName} for ${created.clientName} on ${created.preferredDate}`,
      });

      res.status(201).json(CreateAdminBookingResponse.parse(formatBooking(created)));
    } catch (err: unknown) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === "23P01") {
        res.status(409).json({
          error: "That appointment time overlaps with another active booking.",
        });
        return;
      }
      req.log.error({ err }, "Error creating manual admin booking");
      res.status(500).json({ error: "Failed to create appointment" });
    }
  },
);

router.patch(
  "/bookings/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = UpdateBookingParams.safeParse(req.params);
      const bodyParsed = UpdateBookingBody.safeParse(req.body);
      if (!paramsParsed.success || !bodyParsed.success) {
        res.status(400).json({ error: "Invalid booking update" });
        return;
      }

      const d = bodyParsed.data;
      if (
        d.status !== undefined &&
        !(ALL_BOOKING_STATUSES as readonly string[]).includes(d.status)
      ) {
        res.status(400).json({ error: "Invalid booking status" });
        return;
      }

      const [existing] = await db
        .select()
        .from(bookingRequestsTable)
        .where(eq(bookingRequestsTable.id, paramsParsed.data.id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: "Booking request not found" });
        return;
      }

      // Core business rule: NO VERIFIED PAYMENT = NO CONFIRMED APPOINTMENT.
      // Administrators cannot manually confirm an unpaid appointment or bypass PayWise verification.
      if (d.status === "confirmed") {
        const hasVerifiedPayment =
          existing.paymentStatus === "paid" &&
          (existing.requiredAmountCents <= 0 ||
            existing.amountPaidCents >= existing.requiredAmountCents);
        if (!hasVerifiedPayment) {
          res.status(403).json({
            error:
              "Appointments cannot be confirmed without a verified PayWise payment. Please reconcile payment or send a payment link to the customer.",
          });
          return;
        }
      }

      const patch: Partial<typeof bookingRequestsTable.$inferInsert> = {};
      if (d.status !== undefined) patch.status = d.status;
      if (d.adminNotes !== undefined) patch.adminNotes = d.adminNotes;
      if (d.preferredDate !== undefined) patch.preferredDate = d.preferredDate;
      if (d.preferredTimeWindow !== undefined)
        patch.preferredTimeWindow = d.preferredTimeWindow;
      if (d.amountPaid !== undefined) {
        patch.amountPaid = Math.max(0, d.amountPaid);
        patch.paidAt = d.amountPaid > 0 ? new Date() : null;
        if (d.paymentStatus === undefined) {
          patch.paymentStatus =
            d.amountPaid > 0
              ? existing.totalPriceAmount && d.amountPaid < existing.totalPriceAmount
                ? "partial"
                : "paid"
              : "unpaid";
        }
      }
      if (d.paymentMethod !== undefined) patch.paymentMethod = d.paymentMethod;
      if (d.paymentStatus !== undefined) patch.paymentStatus = d.paymentStatus;

      if (d.startTime !== undefined) {
        const [settings] = await db.select().from(studioSettingsTable).limit(1);
        const tz = settings?.timezone || "America/Port_of_Spain";
        const targetDate = d.preferredDate ?? existing.preferredDate;
        const mins = d.startTime ? parseTimeToMinutes(d.startTime) : null;
        if (d.startTime && mins != null) {
          const dur = existing.durationMinutes || 60;
          const startUtc = zonedDateTimeToUtc(targetDate, d.startTime, tz);
          const endUtc = new Date(startUtc.getTime() + dur * 60 * 1000);
          patch.startTime = d.startTime;
          patch.endTime = minutesToTimeString(mins + dur);
          patch.startAt = startUtc;
          patch.endAt = endUtc;
          patch.preferredTimeWindow = formatTimeLabel(d.startTime);
        }
      }

      const [updated] = await db
        .update(bookingRequestsTable)
        .set(patch)
        .where(eq(bookingRequestsTable.id, paramsParsed.data.id))
        .returning();

      await recordAuditLog({
        req,
        action: "booking.update",
        entityType: "booking",
        entityId: updated.id,
        summary: `Updated booking ${updated.bookingReference ?? `#${updated.id}`} (${updated.clientName}) — status: ${updated.status}${d.amountPaid !== undefined ? `, payment recorded: ${updated.currency} ${updated.amountPaid}` : ""}`,
      });

      const [settings] = await db.select().from(studioSettingsTable).limit(1);
      if (settings) {
        const origin = `${req.protocol}://${req.get("host")}`;
        const managementUrl = updated.managementToken
          ? `${origin}/booking/${updated.managementToken}`
          : undefined;
        const timeChanged =
          (d.preferredDate !== undefined &&
            d.preferredDate !== existing.preferredDate) ||
          (d.startTime !== undefined && d.startTime !== existing.startTime);
        const statusChanged =
          d.status !== undefined && d.status !== existing.status;

        if (timeChanged || (statusChanged && updated.status === "rescheduled")) {
          await sendBookingLifecycleEmail({
            templateKey: "booking_rescheduled",
            booking: updated,
            settings,
            managementUrl,
          });
          await scheduleBookingReminder({
            booking: updated,
            settings,
            managementUrl,
          });
        } else if (statusChanged && updated.status === "confirmed") {
          await sendBookingLifecycleEmail({
            templateKey: "booking_confirmed",
            booking: updated,
            settings,
            managementUrl,
            idempotencySuffix: "confirmed",
          });
          await scheduleBookingReminder({
            booking: updated,
            settings,
            managementUrl,
          });
        } else if (statusChanged && updated.status === "cancelled") {
          await cancelPendingBookingReminders(updated.id);
          await sendBookingLifecycleEmail({
            templateKey:
              existing.status === "pending"
                ? "booking_declined"
                : "booking_cancelled",
            booking: updated,
            settings,
            idempotencySuffix: `admin-${updated.status}`,
          });
        } else if (statusChanged && updated.status === "completed") {
          await cancelPendingBookingReminders(updated.id);
          await sendBookingLifecycleEmail({
            templateKey: "post_appointment_thank_you",
            booking: updated,
            settings,
            idempotencySuffix: "completed",
          });
        }
      }

      res.json(UpdateBookingResponse.parse(formatBooking(updated)));
    } catch (err: unknown) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === "23P01") {
        res.status(409).json({
          error: "That appointment time overlaps with another active booking.",
        });
        return;
      }
      req.log.error({ err }, "Error updating booking request");
      res.status(500).json({ error: "Failed to update booking request" });
    }
  },
);

router.delete(
  "/bookings/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = DeleteBookingParams.safeParse(req.params);
      if (!paramsParsed.success) {
        res.status(400).json({ error: "Invalid booking ID" });
        return;
      }

      const [deleted] = await db
        .delete(bookingRequestsTable)
        .where(eq(bookingRequestsTable.id, paramsParsed.data.id))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: "Booking request not found" });
        return;
      }

      await recordAuditLog({
        req,
        action: "booking.delete",
        entityType: "booking",
        entityId: deleted.id,
        summary: `Deleted booking ${deleted.bookingReference ?? `#${deleted.id}`} for ${deleted.clientName}`,
      });

      res.json(DeleteBookingResponse.parse({ deleted: true, id: deleted.id }));
    } catch (err) {
      req.log.error({ err }, "Error deleting booking request");
      res.status(500).json({ error: "Failed to delete booking request" });
    }
  },
);

export default router;
