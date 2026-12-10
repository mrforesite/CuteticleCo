import {
  CreateReviewBody,
  CreateReviewResponse,
  DeleteReviewParams,
  DeleteReviewResponse,
  ListReviewsQueryParams,
  ListReviewsResponse,
  UpdateReviewBody,
  UpdateReviewParams,
  UpdateReviewResponse,
} from "@workspace/api-zod";
import { clientReviewsTable, db } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function formatReview(row: typeof clientReviewsTable.$inferSelect) {
  return {
    id: row.id,
    clientName: row.clientName,
    serviceCategory: row.serviceCategory ?? null,
    rating: row.rating,
    quote: row.quote,
    isPublished: row.isPublished,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/reviews", async (req: Request, res: Response) => {
  try {
    const queryParsed = ListReviewsQueryParams.safeParse(req.query);
    const includeUnpublished = queryParsed.success
      ? queryParsed.data.includeUnpublished
      : false;

    const rows = includeUnpublished
      ? await db
          .select()
          .from(clientReviewsTable)
          .orderBy(desc(clientReviewsTable.createdAt))
      : await db
          .select()
          .from(clientReviewsTable)
          .where(eq(clientReviewsTable.isPublished, true))
          .orderBy(desc(clientReviewsTable.createdAt));

    res.json(ListReviewsResponse.parse(rows.map(formatReview)));
  } catch (err) {
    req.log.error({ err }, "Error listing client reviews");
    res.status(500).json({ error: "Failed to load client reviews" });
  }
});

router.post("/reviews", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = CreateReviewBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid review details" });
      return;
    }

    const [created] = await db
      .insert(clientReviewsTable)
      .values({
        clientName: parsed.data.clientName,
        serviceCategory: parsed.data.serviceCategory ?? null,
        rating: parsed.data.rating,
        quote: parsed.data.quote,
        isPublished: parsed.data.isPublished ?? true,
      })
      .returning();

    res.status(201).json(CreateReviewResponse.parse(formatReview(created)));
  } catch (err) {
    req.log.error({ err }, "Error creating review");
    res.status(500).json({ error: "Failed to create review" });
  }
});

router.patch("/reviews/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = UpdateReviewParams.safeParse(req.params);
    const bodyParsed = UpdateReviewBody.safeParse(req.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      res.status(400).json({ error: "Invalid review update" });
      return;
    }

    const [updated] = await db
      .update(clientReviewsTable)
      .set(bodyParsed.data)
      .where(eq(clientReviewsTable.id, paramsParsed.data.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Review not found" });
      return;
    }

    res.json(UpdateReviewResponse.parse(formatReview(updated)));
  } catch (err) {
    req.log.error({ err }, "Error updating review");
    res.status(500).json({ error: "Failed to update review" });
  }
});

router.delete("/reviews/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = DeleteReviewParams.safeParse(req.params);
    if (!paramsParsed.success) {
      res.status(400).json({ error: "Invalid review ID" });
      return;
    }

    const [deleted] = await db
      .delete(clientReviewsTable)
      .where(eq(clientReviewsTable.id, paramsParsed.data.id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Review not found" });
      return;
    }

    res.json(DeleteReviewResponse.parse({ deleted: true, id: deleted.id }));
  } catch (err) {
    req.log.error({ err }, "Error deleting review");
    res.status(500).json({ error: "Failed to delete review" });
  }
});

export default router;
