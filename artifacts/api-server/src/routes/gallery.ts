import {
  CreateGalleryItemBody,
  CreateGalleryItemResponse,
  DeleteGalleryItemParams,
  DeleteGalleryItemResponse,
  ListGalleryItemsQueryParams,
  ListGalleryItemsResponse,
  ReorderGalleryItemsBody,
  ReorderGalleryItemsResponse,
  UpdateGalleryItemBody,
  UpdateGalleryItemParams,
  UpdateGalleryItemResponse,
} from "@workspace/api-zod";
import { db, galleryItemsTable } from "@workspace/db";
import { asc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function formatGalleryItem(row: typeof galleryItemsTable.$inferSelect) {
  return {
    id: row.id,
    title: row.title,
    altText: row.altText ?? null,
    category: row.category,
    caption: row.caption ?? null,
    imageUrl: row.imageUrl,
    isFeatured: row.isFeatured,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/gallery", async (req: Request, res: Response) => {
  try {
    const queryParsed = ListGalleryItemsQueryParams.safeParse(req.query);
    const category = queryParsed.success ? queryParsed.data.category : undefined;

    const rows = category
      ? await db
          .select()
          .from(galleryItemsTable)
          .where(eq(galleryItemsTable.category, category))
          .orderBy(asc(galleryItemsTable.sortOrder), asc(galleryItemsTable.id))
      : await db
          .select()
          .from(galleryItemsTable)
          .orderBy(asc(galleryItemsTable.sortOrder), asc(galleryItemsTable.id));

    res.json(ListGalleryItemsResponse.parse(rows.map(formatGalleryItem)));
  } catch (err) {
    req.log.error({ err }, "Error listing gallery items");
    res.status(500).json({ error: "Failed to load gallery" });
  }
});

router.post("/gallery", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = CreateGalleryItemBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid gallery item details" });
      return;
    }

    const [created] = await db
      .insert(galleryItemsTable)
      .values({
        title: parsed.data.title.trim(),
        altText: parsed.data.altText?.trim() || null,
        category: parsed.data.category,
        caption: parsed.data.caption?.trim() || null,
        imageUrl: parsed.data.imageUrl,
        isFeatured: parsed.data.isFeatured ?? false,
        sortOrder: parsed.data.sortOrder ?? 0,
      })
      .returning();

    res.status(201).json(CreateGalleryItemResponse.parse(formatGalleryItem(created)));
  } catch (err) {
    req.log.error({ err }, "Error creating gallery item");
    res.status(500).json({ error: "Failed to create gallery item" });
  }
});

router.post(
  "/gallery/reorder",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = ReorderGalleryItemsBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid reorder payload" });
        return;
      }

      await Promise.all(
        parsed.data.items.map((item) =>
          db
            .update(galleryItemsTable)
            .set({ sortOrder: item.sortOrder })
            .where(eq(galleryItemsTable.id, item.id)),
        ),
      );

      const rows = await db
        .select()
        .from(galleryItemsTable)
        .orderBy(asc(galleryItemsTable.sortOrder), asc(galleryItemsTable.id));

      res.json(ReorderGalleryItemsResponse.parse(rows.map(formatGalleryItem)));
    } catch (err) {
      req.log.error({ err }, "Error reordering gallery");
      res.status(500).json({ error: "Failed to reorder gallery" });
    }
  },
);

router.patch("/gallery/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = UpdateGalleryItemParams.safeParse(req.params);
    const bodyParsed = UpdateGalleryItemBody.safeParse(req.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      res.status(400).json({ error: "Invalid gallery update" });
      return;
    }

    const [updated] = await db
      .update(galleryItemsTable)
      .set(bodyParsed.data)
      .where(eq(galleryItemsTable.id, paramsParsed.data.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Gallery item not found" });
      return;
    }

    res.json(UpdateGalleryItemResponse.parse(formatGalleryItem(updated)));
  } catch (err) {
    req.log.error({ err }, "Error updating gallery item");
    res.status(500).json({ error: "Failed to update gallery item" });
  }
});

router.delete("/gallery/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = DeleteGalleryItemParams.safeParse(req.params);
    if (!paramsParsed.success) {
      res.status(400).json({ error: "Invalid gallery item ID" });
      return;
    }

    const [deleted] = await db
      .delete(galleryItemsTable)
      .where(eq(galleryItemsTable.id, paramsParsed.data.id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Gallery item not found" });
      return;
    }

    res.json(DeleteGalleryItemResponse.parse({ deleted: true, id: deleted.id }));
  } catch (err) {
    req.log.error({ err }, "Error deleting gallery item");
    res.status(500).json({ error: "Failed to delete gallery item" });
  }
});

export default router;
