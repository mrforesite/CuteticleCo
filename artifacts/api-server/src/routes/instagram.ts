import {
  CreateInstagramPostBody,
  CreateInstagramPostResponse,
  DeleteInstagramPostParams,
  DeleteInstagramPostResponse,
  ListInstagramPostsQueryParams,
  ListInstagramPostsResponse,
  UpdateInstagramPostBody,
  UpdateInstagramPostParams,
  UpdateInstagramPostResponse,
} from "@workspace/api-zod";
import { db, instagramPostsTable } from "@workspace/db";
import { asc, desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function formatPost(row: typeof instagramPostsTable.$inferSelect) {
  return {
    id: row.id,
    imageUrl: row.imageUrl,
    caption: row.caption ?? null,
    postUrl: row.postUrl,
    isPublished: row.isPublished,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/instagram-posts", async (req: Request, res: Response) => {
  try {
    const queryParsed = ListInstagramPostsQueryParams.safeParse(req.query);
    const includeUnpublished = queryParsed.success
      ? queryParsed.data.includeUnpublished
      : false;

    const rows = includeUnpublished
      ? await db
          .select()
          .from(instagramPostsTable)
          .orderBy(asc(instagramPostsTable.sortOrder), desc(instagramPostsTable.createdAt))
      : await db
          .select()
          .from(instagramPostsTable)
          .where(eq(instagramPostsTable.isPublished, true))
          .orderBy(asc(instagramPostsTable.sortOrder), desc(instagramPostsTable.createdAt));

    res.json(ListInstagramPostsResponse.parse(rows.map(formatPost)));
  } catch (err) {
    req.log.error({ err }, "Error listing Instagram posts");
    res.status(500).json({ error: "Failed to load Instagram feed" });
  }
});

router.post("/instagram-posts", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = CreateInstagramPostBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid Instagram post details" });
      return;
    }

    const [created] = await db
      .insert(instagramPostsTable)
      .values({
        imageUrl: parsed.data.imageUrl,
        caption: parsed.data.caption ?? null,
        postUrl: parsed.data.postUrl,
        isPublished: parsed.data.isPublished ?? true,
        sortOrder: parsed.data.sortOrder ?? 0,
      })
      .returning();

    res.status(201).json(CreateInstagramPostResponse.parse(formatPost(created)));
  } catch (err) {
    req.log.error({ err }, "Error creating Instagram post");
    res.status(500).json({ error: "Failed to create Instagram post" });
  }
});

router.patch("/instagram-posts/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = UpdateInstagramPostParams.safeParse(req.params);
    const bodyParsed = UpdateInstagramPostBody.safeParse(req.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      res.status(400).json({ error: "Invalid Instagram post update" });
      return;
    }

    const [updated] = await db
      .update(instagramPostsTable)
      .set(bodyParsed.data)
      .where(eq(instagramPostsTable.id, paramsParsed.data.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Instagram post not found" });
      return;
    }

    res.json(UpdateInstagramPostResponse.parse(formatPost(updated)));
  } catch (err) {
    req.log.error({ err }, "Error updating Instagram post");
    res.status(500).json({ error: "Failed to update Instagram post" });
  }
});

router.delete("/instagram-posts/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = DeleteInstagramPostParams.safeParse(req.params);
    if (!paramsParsed.success) {
      res.status(400).json({ error: "Invalid Instagram post ID" });
      return;
    }

    const [deleted] = await db
      .delete(instagramPostsTable)
      .where(eq(instagramPostsTable.id, paramsParsed.data.id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Instagram post not found" });
      return;
    }

    res.json(DeleteInstagramPostResponse.parse({ deleted: true, id: deleted.id }));
  } catch (err) {
    req.log.error({ err }, "Error deleting Instagram post");
    res.status(500).json({ error: "Failed to delete Instagram post" });
  }
});

export default router;
