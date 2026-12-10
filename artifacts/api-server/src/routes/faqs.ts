import {
  CreateFaqBody,
  CreateFaqResponse,
  DeleteFaqParams,
  DeleteFaqResponse,
  ListFaqsQueryParams,
  ListFaqsResponse,
  ReorderFaqsBody,
  ReorderFaqsResponse,
  UpdateFaqBody,
  UpdateFaqParams,
  UpdateFaqResponse,
} from "@workspace/api-zod";
import { db, studioFaqsTable } from "@workspace/db";
import { asc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function formatFaq(row: typeof studioFaqsTable.$inferSelect) {
  return {
    id: row.id,
    question: row.question,
    answer: row.answer ?? null,
    category: row.category || "General",
    isPublished: row.isPublished,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/faqs", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const parsed = ListFaqsQueryParams.safeParse(req.query);
    const includeUnpublished = parsed.success
      ? parsed.data.includeUnpublished
      : false;

    const rows = includeUnpublished
      ? await db
          .select()
          .from(studioFaqsTable)
          .orderBy(asc(studioFaqsTable.sortOrder), asc(studioFaqsTable.id))
      : await db
          .select()
          .from(studioFaqsTable)
          .where(eq(studioFaqsTable.isPublished, true))
          .orderBy(asc(studioFaqsTable.sortOrder), asc(studioFaqsTable.id));

    res.json(ListFaqsResponse.parse(rows.map(formatFaq)));
  } catch (err) {
    req.log.error({ err }, "Error listing FAQs");
    res.status(500).json({ error: "Failed to load FAQs" });
  }
});

router.post("/faqs", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = CreateFaqBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter a valid FAQ question" });
      return;
    }

    const answer = parsed.data.answer?.trim() || null;
    const isPublished = parsed.data.isPublished ?? false;
    if (isPublished && !answer) {
      res.status(400).json({
        error: "An FAQ must have a written answer before it can be published.",
      });
      return;
    }

    const [created] = await db
      .insert(studioFaqsTable)
      .values({
        question: parsed.data.question.trim(),
        answer,
        category: parsed.data.category?.trim() || "General",
        isPublished,
        sortOrder: parsed.data.sortOrder ?? 0,
      })
      .returning();

    res.status(201).json(CreateFaqResponse.parse(formatFaq(created)));
  } catch (err) {
    req.log.error({ err }, "Error creating FAQ");
    res.status(500).json({ error: "Failed to create FAQ" });
  }
});

router.post("/faqs/reorder", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = ReorderFaqsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid reorder payload" });
      return;
    }

    await Promise.all(
      parsed.data.items.map((item) =>
        db
          .update(studioFaqsTable)
          .set({ sortOrder: item.sortOrder })
          .where(eq(studioFaqsTable.id, item.id)),
      ),
    );

    const rows = await db
      .select()
      .from(studioFaqsTable)
      .orderBy(asc(studioFaqsTable.sortOrder), asc(studioFaqsTable.id));

    res.json(ReorderFaqsResponse.parse(rows.map(formatFaq)));
  } catch (err) {
    req.log.error({ err }, "Error reordering FAQs");
    res.status(500).json({ error: "Failed to reorder FAQs" });
  }
});

router.patch("/faqs/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = UpdateFaqParams.safeParse(req.params);
    const bodyParsed = UpdateFaqBody.safeParse(req.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      res.status(400).json({ error: "Invalid FAQ update" });
      return;
    }

    const [existing] = await db
      .select()
      .from(studioFaqsTable)
      .where(eq(studioFaqsTable.id, paramsParsed.data.id))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: "FAQ not found" });
      return;
    }

    const nextAnswer =
      bodyParsed.data.answer !== undefined
        ? bodyParsed.data.answer?.trim() || null
        : existing.answer;
    const nextPublished =
      bodyParsed.data.isPublished !== undefined
        ? bodyParsed.data.isPublished
        : existing.isPublished;

    if (nextPublished && !nextAnswer) {
      res.status(400).json({
        error: "An FAQ must have a written answer before it can be published.",
      });
      return;
    }

    const patch: Partial<typeof studioFaqsTable.$inferInsert> = {
      answer: nextAnswer,
      isPublished: nextPublished,
    };
    if (bodyParsed.data.question !== undefined)
      patch.question = bodyParsed.data.question.trim();
    if (bodyParsed.data.category !== undefined)
      patch.category = bodyParsed.data.category.trim() || "General";
    if (bodyParsed.data.sortOrder !== undefined)
      patch.sortOrder = bodyParsed.data.sortOrder;

    const [updated] = await db
      .update(studioFaqsTable)
      .set(patch)
      .where(eq(studioFaqsTable.id, paramsParsed.data.id))
      .returning();

    res.json(UpdateFaqResponse.parse(formatFaq(updated)));
  } catch (err) {
    req.log.error({ err }, "Error updating FAQ");
    res.status(500).json({ error: "Failed to update FAQ" });
  }
});

router.delete("/faqs/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = DeleteFaqParams.safeParse(req.params);
    if (!paramsParsed.success) {
      res.status(400).json({ error: "Invalid FAQ ID" });
      return;
    }

    const [deleted] = await db
      .delete(studioFaqsTable)
      .where(eq(studioFaqsTable.id, paramsParsed.data.id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "FAQ not found" });
      return;
    }

    res.json(DeleteFaqResponse.parse({ deleted: true, id: deleted.id }));
  } catch (err) {
    req.log.error({ err }, "Error deleting FAQ");
    res.status(500).json({ error: "Failed to delete FAQ" });
  }
});

export default router;
