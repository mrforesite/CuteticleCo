import {
  CreatePromotionBody,
  CreatePromotionResponse,
  DeletePromotionParams,
  DeletePromotionResponse,
  ListPromotionsQueryParams,
  ListPromotionsResponse,
  UpdatePromotionBody,
  UpdatePromotionParams,
  UpdatePromotionResponse,
} from "@workspace/api-zod";
import { adminUsersTable, db, promotionsTable } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { recordAuditLog } from "../lib/auditLog";
import { getClerkUserId, requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function formatPromotion(row: typeof promotionsTable.$inferSelect) {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    description: row.description,
    ctaLabel: row.ctaLabel ?? null,
    ctaLink: row.ctaLink ?? null,
    startsAt: row.startsAt ?? null,
    endsAt: row.endsAt ?? null,
    showAsBanner: row.showAsBanner,
    isPublished: row.isPublished,
    createdAt: row.createdAt.toISOString(),
  };
}

function isWithinDateWindow(row: typeof promotionsTable.$inferSelect): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (row.startsAt && row.startsAt > today) return false;
  if (row.endsAt && row.endsAt < today) return false;
  return true;
}

router.get("/promotions", async (req: Request, res: Response) => {
  try {
    const parsed = ListPromotionsQueryParams.safeParse(req.query);
    let includeUnpublished = false;
    if (parsed.success && parsed.data.includeUnpublished) {
      const userId = getClerkUserId(req);
      if (userId) {
        const [admin] = await db
          .select({ id: adminUsersTable.id })
          .from(adminUsersTable)
          .where(eq(adminUsersTable.clerkUserId, userId))
          .limit(1);
        if (admin) includeUnpublished = true;
      }
    }

    const rows = includeUnpublished
      ? await db
          .select()
          .from(promotionsTable)
          .orderBy(desc(promotionsTable.createdAt))
      : (
          await db
            .select()
            .from(promotionsTable)
            .where(eq(promotionsTable.isPublished, true))
            .orderBy(desc(promotionsTable.createdAt))
        ).filter(isWithinDateWindow);

    res.json(ListPromotionsResponse.parse(rows.map(formatPromotion)));
  } catch (err) {
    req.log.error({ err }, "Error listing promotions");
    res.status(500).json({ error: "Failed to load promotions" });
  }
});

router.post("/promotions", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = CreatePromotionBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please complete the promotion details." });
      return;
    }

    const [created] = await db
      .insert(promotionsTable)
      .values({
        title: parsed.data.title.trim(),
        category: parsed.data.category.trim(),
        description: parsed.data.description.trim(),
        ctaLabel: parsed.data.ctaLabel?.trim() || null,
        ctaLink: parsed.data.ctaLink?.trim() || null,
        startsAt: parsed.data.startsAt || null,
        endsAt: parsed.data.endsAt || null,
        showAsBanner: parsed.data.showAsBanner ?? false,
        isPublished: parsed.data.isPublished ?? false,
      })
      .returning();

    await recordAuditLog({
      req,
      action: "promotion.create",
      entityType: "promotion",
      entityId: created.id,
      summary: `Created promotion "${created.title}" (${created.category})`,
    });

    res.status(201).json(CreatePromotionResponse.parse(formatPromotion(created)));
  } catch (err) {
    req.log.error({ err }, "Error creating promotion");
    res.status(500).json({ error: "Failed to create promotion" });
  }
});

router.patch(
  "/promotions/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = UpdatePromotionParams.safeParse(req.params);
      const bodyParsed = UpdatePromotionBody.safeParse(req.body);
      if (!paramsParsed.success || !bodyParsed.success) {
        res.status(400).json({ error: "Invalid promotion update" });
        return;
      }

      const [updated] = await db
        .update(promotionsTable)
        .set({ ...bodyParsed.data, updatedAt: new Date() })
        .where(eq(promotionsTable.id, paramsParsed.data.id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: "Promotion not found" });
        return;
      }

      await recordAuditLog({
        req,
        action: "promotion.update",
        entityType: "promotion",
        entityId: updated.id,
        summary: `Updated promotion "${updated.title}" (published: ${updated.isPublished})`,
      });

      res.json(UpdatePromotionResponse.parse(formatPromotion(updated)));
    } catch (err) {
      req.log.error({ err }, "Error updating promotion");
      res.status(500).json({ error: "Failed to update promotion" });
    }
  },
);

router.delete(
  "/promotions/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = DeletePromotionParams.safeParse(req.params);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid promotion ID" });
        return;
      }

      const [deleted] = await db
        .delete(promotionsTable)
        .where(eq(promotionsTable.id, parsed.data.id))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: "Promotion not found" });
        return;
      }

      await recordAuditLog({
        req,
        action: "promotion.delete",
        entityType: "promotion",
        entityId: deleted.id,
        summary: `Deleted promotion "${deleted.title}"`,
      });

      res.json(DeletePromotionResponse.parse({ deleted: true, id: deleted.id }));
    } catch (err) {
      req.log.error({ err }, "Error deleting promotion");
      res.status(500).json({ error: "Failed to delete promotion" });
    }
  },
);

export default router;
