import {
  GetAdminReportsQueryParams,
  GetAdminReportsResponse,
  ListAuditLogsResponse,
} from "@workspace/api-zod";
import {
  auditLogsTable,
  bookingRequestsTable,
  db,
  studioSettingsTable,
} from "@workspace/db";
import { desc } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { getTodayDateString } from "../lib/bookingEngine";
import { requireAdmin } from "../middlewares/auth";
import { formatBooking } from "./bookings";

const router: IRouter = Router();

function csvEscape(val: unknown): string {
  const s = val == null ? "" : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function computeReport(fromParam?: string, toParam?: string) {
  const [settingsRows, allBookings] = await Promise.all([
    db.select().from(studioSettingsTable).limit(1),
    db
      .select()
      .from(bookingRequestsTable)
      .orderBy(desc(bookingRequestsTable.preferredDate), desc(bookingRequestsTable.createdAt)),
  ]);

  const settings = settingsRows[0];
  const tz = settings?.timezone || "America/Port_of_Spain";
  const currency = settings?.defaultCurrency || "TTD";
  const today = getTodayDateString(tz);

  const defaultFrom = `${today.slice(0, 7)}-01`;
  const from =
    fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam)
      ? fromParam
      : defaultFrom;
  const to =
    toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : today;

  const filtered = allBookings.filter(
    (b) => b.preferredDate >= from && b.preferredDate <= to,
  );

  // Track first booking date per customer email across all history
  const firstBookingDateByEmail = new Map<string, string>();
  for (const b of allBookings) {
    const key = b.clientEmail.toLowerCase();
    const existing = firstBookingDateByEmail.get(key);
    if (!existing || b.preferredDate < existing) {
      firstBookingDateByEmail.set(key, b.preferredDate);
    }
  }

  const uniqueEmailsInRange = new Set(
    filtered.map((b) => b.clientEmail.toLowerCase()),
  );
  let newCustomersCount = 0;
  let returningCustomersCount = 0;
  for (const email of uniqueEmailsInRange) {
    const firstDate = firstBookingDateByEmail.get(email);
    if (firstDate && firstDate >= from && firstDate <= to) {
      newCustomersCount++;
    } else {
      returningCustomersCount++;
    }
  }

  const completedCount = filtered.filter((b) => b.status === "completed").length;
  const cancelledCount = filtered.filter((b) => b.status === "cancelled").length;
  const noShowCount = filtered.filter((b) => b.status === "no_show").length;
  const pendingCount = filtered.filter((b) => b.status === "pending").length;
  const confirmedCount = filtered.filter((b) => b.status === "confirmed").length;

  const nonCancelled = filtered.filter(
    (b) => b.status !== "cancelled" && b.status !== "no_show",
  );
  const estimatedRevenue =
    Math.round(
      nonCancelled.reduce(
        (sum, b) => sum + Number(b.totalPriceAmount || 0),
        0,
      ) * 100,
    ) / 100;
  const recordedRevenue =
    Math.round(
      filtered.reduce((sum, b) => sum + Number(b.amountPaid || 0), 0) * 100,
    ) / 100;

  const serviceMap = new Map<
    string,
    { serviceName: string; category: string; count: number; recordedRevenue: number }
  >();
  for (const b of filtered) {
    if (b.status === "cancelled") continue;
    const key = `${b.serviceCategory}::${b.serviceName}`;
    const entry = serviceMap.get(key) ?? {
      serviceName: b.serviceName,
      category: b.serviceCategory,
      count: 0,
      recordedRevenue: 0,
    };
    entry.count += 1;
    entry.recordedRevenue =
      Math.round((entry.recordedRevenue + Number(b.amountPaid || 0)) * 100) /
      100;
    serviceMap.set(key, entry);
  }

  const popularServices = Array.from(serviceMap.values()).sort(
    (a, b) => b.count - a.count || b.recordedRevenue - a.recordedRevenue,
  );

  return {
    from,
    to,
    currency,
    totalAppointments: filtered.length,
    completedCount,
    cancelledCount,
    noShowCount,
    pendingCount,
    confirmedCount,
    estimatedRevenue,
    recordedRevenue,
    newCustomersCount,
    returningCustomersCount,
    popularServices,
    appointments: filtered.map((b) => formatBooking(b)),
  };
}

router.get("/admin/reports", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = GetAdminReportsQueryParams.safeParse(req.query);
    const from = parsed.success ? parsed.data.from : undefined;
    const to = parsed.success ? parsed.data.to : undefined;
    const report = await computeReport(from, to);
    res.json(GetAdminReportsResponse.parse(report));
  } catch (err) {
    req.log.error({ err }, "Error generating studio report");
    res.status(500).json({ error: "Failed to generate report" });
  }
});

router.get(
  "/admin/reports/export.csv",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const from =
        typeof req.query.from === "string" ? req.query.from : undefined;
      const to = typeof req.query.to === "string" ? req.query.to : undefined;
      const report = await computeReport(from, to);

      const header = [
        "Reference",
        "Date",
        "Time",
        "Client Name",
        "Client Email",
        "Client Phone",
        "Category",
        "Service",
        "Status",
        "Estimated Value",
        "Recorded Payment",
        "Currency",
        "Payment Method",
        "Payment Status",
      ];

      const rows = report.appointments.map((a) => [
        a.bookingReference ?? `#${a.id}`,
        a.preferredDate,
        a.startTime ?? a.preferredTimeWindow,
        a.clientName,
        a.clientEmail,
        a.clientPhone ?? "",
        a.serviceCategory,
        a.serviceName,
        a.status,
        a.totalPriceAmount ?? "",
        a.amountPaid,
        a.currency,
        a.paymentMethod ?? "",
        a.paymentStatus,
      ]);

      const csv = [header, ...rows]
        .map((r) => r.map(csvEscape).join(","))
        .join("\r\n");

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="cuteticle-co-report-${report.from}-to-${report.to}.csv"`,
      );
      res.send(csv);
    } catch (err) {
      req.log.error({ err }, "Error exporting CSV report");
      res.status(500).json({ error: "Failed to export report" });
    }
  },
);

router.get(
  "/admin/audit-logs",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(auditLogsTable)
        .orderBy(desc(auditLogsTable.createdAt))
        .limit(50);

      res.json(
        ListAuditLogsResponse.parse(
          rows.map((r) => ({
            id: r.id,
            actorEmail: r.actorEmail ?? null,
            action: r.action,
            entityType: r.entityType,
            entityId: r.entityId ?? null,
            summary: r.summary,
            createdAt: r.createdAt.toISOString(),
          })),
        ),
      );
    } catch (err) {
      req.log.error({ err }, "Error loading audit logs");
      res.status(500).json({ error: "Failed to load audit logs" });
    }
  },
);

export default router;
