import {
  CreateInquiryBody,
  CreateInquiryResponse,
  DeleteInquiryParams,
  DeleteInquiryResponse,
  ListInquiriesQueryParams,
  ListInquiriesResponse,
  UpdateInquiryBody,
  UpdateInquiryParams,
  UpdateInquiryResponse,
} from "@workspace/api-zod";
import { contactInquiriesTable, db, studioSettingsTable } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { sendInquiryAdminNotification } from "../lib/emailNotifications";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

// Sliding-window rate limiter: max 5 enquiries per IP per 15 minutes
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_REQUESTS = 5;
const inquiryRateMap = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (inquiryRateMap.get(ip) ?? []).filter(
    (t) => now - t < RATE_WINDOW_MS,
  );
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    inquiryRateMap.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  inquiryRateMap.set(ip, timestamps);
  return false;
}

export function formatInquiry(row: typeof contactInquiriesTable.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone ?? null,
    category: row.category || "General Enquiry",
    subject: row.subject,
    message: row.message,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/inquiries", requireAdmin, async (req: Request, res: Response) => {
  try {
    const queryParsed = ListInquiriesQueryParams.safeParse(req.query);
    const status = queryParsed.success ? queryParsed.data.status : undefined;

    const rows = status
      ? await db
          .select()
          .from(contactInquiriesTable)
          .where(eq(contactInquiriesTable.status, status))
          .orderBy(desc(contactInquiriesTable.createdAt))
      : await db
          .select()
          .from(contactInquiriesTable)
          .orderBy(desc(contactInquiriesTable.createdAt));

    res.json(ListInquiriesResponse.parse(rows.map(formatInquiry)));
  } catch (err) {
    req.log.error({ err }, "Error listing contact inquiries");
    res.status(500).json({ error: "Failed to load contact inquiries" });
  }
});

router.post("/inquiries", async (req: Request, res: Response) => {
  try {
    const clientIp =
      String(req.headers["x-forwarded-for"] || req.ip || "unknown")
        .split(",")[0]
        .trim();

    if (isRateLimited(clientIp)) {
      res.status(429).json({
        error:
          "Too many enquiries sent from this connection. Please wait a few minutes before trying again.",
      });
      return;
    }

    const parsed = CreateInquiryBody.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Please complete all required enquiry fields." });
      return;
    }

    // Honeypot spam protection: reject automated bot submissions that fill hidden field
    if (parsed.data.website && parsed.data.website.trim().length > 0) {
      res.status(400).json({ error: "Unable to process submission." });
      return;
    }

    const name = parsed.data.name.trim();
    const email = parsed.data.email.trim();
    const phone = parsed.data.phone?.trim() || null;
    const category = parsed.data.category?.trim() || "General Enquiry";
    const subject = parsed.data.subject.trim();
    const message = parsed.data.message.trim();

    if (message.length < 5 || message.length > 4000) {
      res.status(400).json({
        error: "Please enter a message between 5 and 4,000 characters.",
      });
      return;
    }

    const [created] = await db
      .insert(contactInquiriesTable)
      .values({
        name,
        email,
        phone,
        category,
        subject,
        message,
        status: "new",
      })
      .returning();

    await ensureDefaultStudioData();
    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    if (settings) {
      await sendInquiryAdminNotification({
        inquiry: { id: created.id, name, email, phone, category, subject, message },
        settings,
      });
    }

    res.status(201).json(CreateInquiryResponse.parse(formatInquiry(created)));
  } catch (err) {
    req.log.error({ err }, "Error creating contact inquiry");
    res.status(500).json({ error: "Failed to send message" });
  }
});

router.patch("/inquiries/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = UpdateInquiryParams.safeParse(req.params);
    const bodyParsed = UpdateInquiryBody.safeParse(req.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      res.status(400).json({ error: "Invalid inquiry update" });
      return;
    }

    const [updated] = await db
      .update(contactInquiriesTable)
      .set(bodyParsed.data)
      .where(eq(contactInquiriesTable.id, paramsParsed.data.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Inquiry not found" });
      return;
    }

    res.json(UpdateInquiryResponse.parse(formatInquiry(updated)));
  } catch (err) {
    req.log.error({ err }, "Error updating inquiry");
    res.status(500).json({ error: "Failed to update inquiry" });
  }
});

router.delete("/inquiries/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = DeleteInquiryParams.safeParse(req.params);
    if (!paramsParsed.success) {
      res.status(400).json({ error: "Invalid inquiry ID" });
      return;
    }

    const [deleted] = await db
      .delete(contactInquiriesTable)
      .where(eq(contactInquiriesTable.id, paramsParsed.data.id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Inquiry not found" });
      return;
    }

    res.json(DeleteInquiryResponse.parse({ deleted: true, id: deleted.id }));
  } catch (err) {
    req.log.error({ err }, "Error deleting inquiry");
    res.status(500).json({ error: "Failed to delete inquiry" });
  }
});

export default router;
