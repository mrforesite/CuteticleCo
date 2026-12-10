import {
  GetStudioSettingsResponse,
  UpdateStudioSettingsBody,
  UpdateStudioSettingsResponse,
} from "@workspace/api-zod";
import { db, studioSettingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function formatStudioSettings(row: typeof studioSettingsTable.$inferSelect) {
  return {
    id: row.id,
    studioName: row.studioName,
    founderName: row.founderName,
    tagline: row.tagline ?? null,
    aboutSummary: row.aboutSummary ?? null,
    logoObjectPath: row.logoObjectPath ?? null,
    instagramUrl: row.instagramUrl,
    contactEmail: row.contactEmail ?? null,
    contactPhone: row.contactPhone ?? null,
    whatsappNumber: row.whatsappNumber ?? null,
    address: row.address ?? null,
    bookingPolicyNote: row.bookingPolicyNote ?? null,
    privacyPolicyNote: row.privacyPolicyNote ?? null,
    defaultCurrency: row.defaultCurrency || "TTD",
    businessHours: Array.isArray(row.businessHours) ? row.businessHours : [],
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
        res
          .status(400)
          .json({ error: "Invalid studio settings payload" });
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
      if (data.tagline !== undefined) updatePayload.tagline = data.tagline;
      if (data.aboutSummary !== undefined) updatePayload.aboutSummary = data.aboutSummary;
      if (data.logoObjectPath !== undefined) updatePayload.logoObjectPath = data.logoObjectPath;
      if (data.instagramUrl !== undefined) updatePayload.instagramUrl = data.instagramUrl;
      if (data.contactEmail !== undefined) updatePayload.contactEmail = data.contactEmail;
      if (data.contactPhone !== undefined) updatePayload.contactPhone = data.contactPhone;
      if (data.whatsappNumber !== undefined) updatePayload.whatsappNumber = data.whatsappNumber;
      if (data.address !== undefined) updatePayload.address = data.address;
      if (data.bookingPolicyNote !== undefined)
        updatePayload.bookingPolicyNote = data.bookingPolicyNote;
      if (data.privacyPolicyNote !== undefined)
        updatePayload.privacyPolicyNote = data.privacyPolicyNote;
      if (data.defaultCurrency !== undefined)
        updatePayload.defaultCurrency = data.defaultCurrency.trim().toUpperCase() || "TTD";
      if (data.businessHours !== undefined) {
        updatePayload.businessHours = data.businessHours.map((h) => ({
          day: h.day,
          openTime: h.openTime ?? null,
          closeTime: h.closeTime ?? null,
          isClosed: h.isClosed,
          note: h.note ?? null,
        }));
      }

      const [updated] = await db
        .update(studioSettingsTable)
        .set(updatePayload)
        .where(eq(studioSettingsTable.id, current.id))
        .returning();

      res.json(UpdateStudioSettingsResponse.parse(formatStudioSettings(updated)));
    } catch (err) {
      req.log.error({ err }, "Error updating studio settings");
      res.status(500).json({ error: "Failed to update studio settings" });
    }
  },
);

export default router;
