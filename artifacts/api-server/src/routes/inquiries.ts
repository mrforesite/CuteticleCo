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
import { contactInquiriesTable, db } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

export function formatInquiry(row: typeof contactInquiriesTable.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone ?? null,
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
    const parsed = CreateInquiryBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please complete all required message fields" });
      return;
    }

    const [created] = await db
      .insert(contactInquiriesTable)
      .values({
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone ?? null,
        subject: parsed.data.subject,
        message: parsed.data.message,
        status: "new",
      })
      .returning();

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
