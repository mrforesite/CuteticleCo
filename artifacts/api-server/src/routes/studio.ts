import {
  GetStudioSettingsResponse,
  UpdateStudioSettingsBody,
  UpdateStudioSettingsResponse,
} from "@workspace/api-zod";
import { db, studioSettingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { recordAuditLog } from "../lib/auditLog";
import { getPaymentGateway } from "../lib/paymentGateway";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

export function formatStudioSettings(row: typeof studioSettingsTable.$inferSelect) {
  const gateway = getPaymentGateway(row.paymentGatewayProvider);
  const canEnablePayments = Boolean(gateway && gateway.isConfigured());

  return {
    id: row.id,
    studioName: row.studioName,
    founderName: row.founderName,
    founderBio: row.founderBio ?? null,
    founderPhotoPath: row.founderPhotoPath ?? null,
    heroHeadline: row.heroHeadline ?? null,
    heroSubheadline: row.heroSubheadline ?? null,
    heroImageUrl: row.heroImageUrl ?? null,
    announcementEnabled: row.announcementEnabled,
    announcementText: row.announcementText ?? null,
    announcementLink: row.announcementLink ?? null,
    tagline: row.tagline ?? null,
    aboutSummary: row.aboutSummary ?? null,
    logoObjectPath: row.logoObjectPath ?? null,
    instagramUrl: row.instagramUrl,
    contactEmail: row.contactEmail ?? null,
    contactPhone: row.contactPhone ?? null,
    whatsappNumber: row.whatsappNumber ?? null,
    address: row.address ?? null,
    googleMapsEmbedUrl: row.googleMapsEmbedUrl ?? null,
    bookingPolicyNote: row.bookingPolicyNote ?? null,
    privacyPolicyNote: row.privacyPolicyNote ?? null,
    defaultCurrency: row.defaultCurrency || "TTD",
    timezone: row.timezone || "America/Port_of_Spain",
    onlineBookingsEnabled: row.onlineBookingsEnabled,
    autoConfirmBookings: row.autoConfirmBookings,
    allowCancellationRequests: row.allowCancellationRequests,
    allowRescheduleRequests: row.allowRescheduleRequests,
    emailRemindersEnabled: row.emailRemindersEnabled,
    reminderHoursBefore: row.reminderHoursBefore ?? 24,
    thankYouHoursAfter: row.thankYouHoursAfter ?? 2,
    adminNotificationEmail: row.adminNotificationEmail ?? null,
    newsletterEnabled: row.newsletterEnabled,
    whatsappDefaultMessage: row.whatsappDefaultMessage ?? null,
    depositRequired: row.depositRequired,
    depositPercentage: row.depositPercentage ?? null,
    depositFixedAmount: row.depositFixedAmount ?? null,
    depositInstructions: row.depositInstructions ?? null,
    bufferMinutes: row.bufferMinutes,
    slotIntervalMinutes: row.slotIntervalMinutes,
    minBookingNoticeHours: row.minBookingNoticeHours,
    cancellationWindowHours: row.cancellationWindowHours,
    maxAdvanceBookingDays: row.maxAdvanceBookingDays,
    paymentGatewayProvider: row.paymentGatewayProvider ?? null,
    onlinePaymentsEnabled: canEnablePayments ? row.onlinePaymentsEnabled : false,
    businessHours: Array.isArray(row.businessHours) ? row.businessHours : [],
    dailyBreaks: Array.isArray(row.dailyBreaks) ? row.dailyBreaks : [],
    updatedAt: row.updatedAt.toISOString(),
  };
}

router.get("/studio-settings", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    if (!settings) {
      res.status(404).json({ error: "Studio settings not initialized" });
      return;
    }

    res.json(GetStudioSettingsResponse.parse(formatStudioSettings(settings)));
  } catch (err) {
    req.log.error({ err }, "Error fetching studio settings");
    res.status(500).json({ error: "Failed to load studio settings" });
  }
});

router.patch(
  "/studio-settings",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = UpdateStudioSettingsBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid studio settings payload" });
        return;
      }

      await ensureDefaultStudioData();
      const [current] = await db.select().from(studioSettingsTable).limit(1);
      if (!current) {
        res.status(404).json({ error: "Studio settings not found" });
        return;
      }

      const data = parsed.data;
      const updatePayload: Partial<typeof studioSettingsTable.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (data.studioName !== undefined) updatePayload.studioName = data.studioName;
      if (data.founderName !== undefined) updatePayload.founderName = data.founderName;
      if (data.founderBio !== undefined) updatePayload.founderBio = data.founderBio;
      if (data.founderPhotoPath !== undefined)
        updatePayload.founderPhotoPath = data.founderPhotoPath;
      if (data.heroHeadline !== undefined)
        updatePayload.heroHeadline = data.heroHeadline;
      if (data.heroSubheadline !== undefined)
        updatePayload.heroSubheadline = data.heroSubheadline;
      if (data.heroImageUrl !== undefined)
        updatePayload.heroImageUrl = data.heroImageUrl;
      if (data.announcementEnabled !== undefined)
        updatePayload.announcementEnabled = data.announcementEnabled;
      if (data.announcementText !== undefined)
        updatePayload.announcementText = data.announcementText;
      if (data.announcementLink !== undefined)
        updatePayload.announcementLink = data.announcementLink;
      if (data.tagline !== undefined) updatePayload.tagline = data.tagline;
      if (data.aboutSummary !== undefined) updatePayload.aboutSummary = data.aboutSummary;
      if (data.logoObjectPath !== undefined) updatePayload.logoObjectPath = data.logoObjectPath;
      if (data.instagramUrl !== undefined) updatePayload.instagramUrl = data.instagramUrl;
      if (data.contactEmail !== undefined) updatePayload.contactEmail = data.contactEmail;
      if (data.contactPhone !== undefined) updatePayload.contactPhone = data.contactPhone;
      if (data.whatsappNumber !== undefined) updatePayload.whatsappNumber = data.whatsappNumber;
      if (data.address !== undefined) updatePayload.address = data.address;
      if (data.googleMapsEmbedUrl !== undefined)
        updatePayload.googleMapsEmbedUrl = data.googleMapsEmbedUrl;
      if (data.bookingPolicyNote !== undefined)
        updatePayload.bookingPolicyNote = data.bookingPolicyNote;
      if (data.privacyPolicyNote !== undefined)
        updatePayload.privacyPolicyNote = data.privacyPolicyNote;
      if (data.defaultCurrency !== undefined)
        updatePayload.defaultCurrency =
          data.defaultCurrency.trim().toUpperCase() || "TTD";
      if (data.timezone !== undefined)
        updatePayload.timezone = data.timezone.trim() || "America/Port_of_Spain";
      if (data.onlineBookingsEnabled !== undefined)
        updatePayload.onlineBookingsEnabled = data.onlineBookingsEnabled;
      if (data.autoConfirmBookings !== undefined)
        updatePayload.autoConfirmBookings = data.autoConfirmBookings;
      if (data.allowCancellationRequests !== undefined)
        updatePayload.allowCancellationRequests = data.allowCancellationRequests;
      if (data.allowRescheduleRequests !== undefined)
        updatePayload.allowRescheduleRequests = data.allowRescheduleRequests;
      if (data.emailRemindersEnabled !== undefined)
        updatePayload.emailRemindersEnabled = data.emailRemindersEnabled;
      if (data.reminderHoursBefore !== undefined)
        updatePayload.reminderHoursBefore = Math.max(1, data.reminderHoursBefore);
      if (data.thankYouHoursAfter !== undefined)
        updatePayload.thankYouHoursAfter = Math.max(0, data.thankYouHoursAfter);
      if (data.adminNotificationEmail !== undefined)
        updatePayload.adminNotificationEmail = data.adminNotificationEmail;
      if (data.newsletterEnabled !== undefined)
        updatePayload.newsletterEnabled = data.newsletterEnabled;
      if (data.whatsappDefaultMessage !== undefined)
        updatePayload.whatsappDefaultMessage = data.whatsappDefaultMessage;
      if (data.depositRequired !== undefined)
        updatePayload.depositRequired = data.depositRequired;
      if (data.depositPercentage !== undefined)
        updatePayload.depositPercentage = data.depositPercentage;
      if (data.depositFixedAmount !== undefined)
        updatePayload.depositFixedAmount = data.depositFixedAmount;
      if (data.depositInstructions !== undefined)
        updatePayload.depositInstructions = data.depositInstructions;
      if (data.bufferMinutes !== undefined)
        updatePayload.bufferMinutes = Math.max(0, data.bufferMinutes);
      if (data.slotIntervalMinutes !== undefined)
        updatePayload.slotIntervalMinutes = Math.max(10, data.slotIntervalMinutes);
      if (data.minBookingNoticeHours !== undefined)
        updatePayload.minBookingNoticeHours = Math.max(0, data.minBookingNoticeHours);
      if (data.cancellationWindowHours !== undefined)
        updatePayload.cancellationWindowHours = Math.max(
          0,
          data.cancellationWindowHours,
        );
      if (data.maxAdvanceBookingDays !== undefined)
        updatePayload.maxAdvanceBookingDays = Math.max(
          1,
          data.maxAdvanceBookingDays,
        );
      if (data.paymentGatewayProvider !== undefined)
        updatePayload.paymentGatewayProvider = data.paymentGatewayProvider;

      // Never allow enabling online payments unless merchant credentials are configured
      if (data.onlinePaymentsEnabled !== undefined) {
        const provider =
          data.paymentGatewayProvider ?? current.paymentGatewayProvider;
        const gateway = getPaymentGateway(provider);
        updatePayload.onlinePaymentsEnabled = Boolean(
          data.onlinePaymentsEnabled && gateway && gateway.isConfigured(),
        );
      }

      if (data.businessHours !== undefined) {
        updatePayload.businessHours = data.businessHours.map((h) => ({
          day: h.day,
          openTime: h.openTime ?? null,
          closeTime: h.closeTime ?? null,
          isClosed: h.isClosed,
          note: h.note ?? null,
        }));
      }

      if (data.dailyBreaks !== undefined) {
        updatePayload.dailyBreaks = data.dailyBreaks.map((b) => ({
          day: b.day,
          startTime: b.startTime,
          endTime: b.endTime,
          label: b.label ?? null,
        }));
      }

      const [updated] = await db
        .update(studioSettingsTable)
        .set(updatePayload)
        .where(eq(studioSettingsTable.id, current.id))
        .returning();

      await recordAuditLog({
        req,
        action: "settings.update",
        entityType: "studio_settings",
        entityId: updated.id,
        summary: "Updated studio settings, branding, availability, or website content",
      });

      res.json(UpdateStudioSettingsResponse.parse(formatStudioSettings(updated)));
    } catch (err) {
      req.log.error({ err }, "Error updating studio settings");
      res.status(500).json({ error: "Failed to update studio settings" });
    }
  },
);

export default router;
