import { GetAdminSummaryResponse } from "@workspace/api-zod";
import {
  bookingRequestsTable,
  clientReviewsTable,
  contactInquiriesTable,
  db,
  galleryItemsTable,
  studioServicesTable,
  studioSettingsTable,
} from "@workspace/db";
import { desc } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { ACTIVE_BOOKING_STATUSES, getTodayDateString } from "../lib/bookingEngine";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";
import { formatBooking } from "./bookings";
import { formatInquiry } from "./inquiries";

const router: IRouter = Router();

router.get("/admin/summary", requireAdmin, async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();

    const [
      settingsRows,
      services,
      gallery,
      reviews,
      bookings,
      inquiries,
    ] = await Promise.all([
      db.select().from(studioSettingsTable).limit(1),
      db.select().from(studioServicesTable),
      db.select().from(galleryItemsTable),
      db.select().from(clientReviewsTable),
      db
        .select()
        .from(bookingRequestsTable)
        .orderBy(desc(bookingRequestsTable.createdAt)),
      db
        .select()
        .from(contactInquiriesTable)
        .orderBy(desc(contactInquiriesTable.createdAt)),
    ]);

    const settings = settingsRows[0];
    const tz = settings?.timezone || "America/Port_of_Spain";
    const currency = settings?.defaultCurrency || "TTD";
    const todayStr = getTodayDateString(tz);

    const todayAppointments = bookings
      .filter(
        (b) =>
          b.preferredDate === todayStr &&
          b.status !== "cancelled" &&
          b.status !== "no_show",
      )
      .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));

    const upcomingAppointmentsCount = bookings.filter(
      (b) =>
        b.preferredDate >= todayStr && ACTIVE_BOOKING_STATUSES.has(b.status),
    ).length;

    const pendingBookingsCount = bookings.filter(
      (b) => b.status === "pending",
    ).length;
    const confirmedBookingsCount = bookings.filter(
      (b) => b.status === "confirmed",
    ).length;
    const completedBookingsCount = bookings.filter(
      (b) => b.status === "completed",
    ).length;
    const unreadInquiriesCount = inquiries.filter(
      (i) => i.status === "new" || i.status === "unread",
    ).length;
    const activeServicesCount = services.filter((s) => s.isActive).length;
    const publishedReviewsCount = reviews.filter((r) => r.isPublished).length;

    const estimatedBookedRevenue =
      Math.round(
        bookings
          .filter((b) => b.status !== "cancelled" && b.status !== "no_show")
          .reduce((sum, b) => sum + Number(b.totalPriceAmount || 0), 0) * 100,
      ) / 100;

    const recordedRevenue =
      Math.round(
        bookings.reduce((sum, b) => sum + Number(b.amountPaid || 0), 0) * 100,
      ) / 100;

    const hasLogo = Boolean(settings?.logoObjectPath);
    const hasContactDetails = Boolean(
      settings?.contactEmail || settings?.contactPhone || settings?.address,
    );
    const hasBusinessHours =
      Array.isArray(settings?.businessHours) && settings.businessHours.length > 0;
    const hasPricing = services.some(
      (s) =>
        s.pricingType !== "on_request" &&
        s.priceAmount != null &&
        s.priceAmount > 0,
    );
    const hasReviews = publishedReviewsCount > 0;

    res.json(
      GetAdminSummaryResponse.parse({
        todayAppointmentsCount: todayAppointments.length,
        upcomingAppointmentsCount,
        pendingBookingsCount,
        confirmedBookingsCount,
        completedBookingsCount,
        unreadInquiriesCount,
        activeServicesCount,
        galleryCount: gallery.length,
        publishedReviewsCount,
        estimatedBookedRevenue,
        recordedRevenue,
        currency,
        setupChecklist: {
          hasLogo,
          hasContactDetails,
          hasBusinessHours,
          hasPricing,
          hasReviews,
        },
        todayAppointments: todayAppointments.map((b) => formatBooking(b)),
        recentBookings: bookings.slice(0, 5).map((b) => formatBooking(b)),
        recentInquiries: inquiries.slice(0, 5).map(formatInquiry),
      }),
    );
  } catch (err) {
    req.log.error({ err }, "Error building admin summary");
    res.status(500).json({ error: "Failed to load admin summary" });
  }
});

export default router;
