import {
  CreateServiceBody,
  CreateServiceResponse,
  DeleteServiceParams,
  DeleteServiceResponse,
  ListServicesQueryParams,
  ListServicesResponse,
  UpdateServiceBody,
  UpdateServiceParams,
  UpdateServiceResponse,
} from "@workspace/api-zod";
import { db, studioServicesTable } from "@workspace/db";
import { and, asc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function formatService(row: typeof studioServicesTable.$inferSelect) {
  return {
    id: row.id,
    category: row.category,
    name: row.name,
    description: row.description,
    priceLabel: row.priceLabel ?? null,
    durationMinutes: row.durationMinutes ?? null,
    isFeatured: row.isFeatured,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/services", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const queryParsed = ListServicesQueryParams.safeParse(req.query);
    const category = queryParsed.success ? queryParsed.data.category : undefined;
    const includeInactive = queryParsed.success
      ? queryParsed.data.includeInactive
      : false;

    const conditions = [];
    if (category) {
      conditions.push(eq(studioServicesTable.category, category));
    }
    if (!includeInactive) {
      conditions.push(eq(studioServicesTable.isActive, true));
    }

    const rows =
      conditions.length > 0
        ? await db
            .select()
            .from(studioServicesTable)
            .where(and(...conditions))
            .orderBy(asc(studioServicesTable.sortOrder), asc(studioServicesTable.id))
        : await db
            .select()
            .from(studioServicesTable)
            .orderBy(asc(studioServicesTable.sortOrder), asc(studioServicesTable.id));

    res.json(ListServicesResponse.parse(rows.map(formatService)));
  } catch (err) {
    req.log.error({ err }, "Error listing studio services");
    res.status(500).json({ error: "Failed to load studio services" });
  }
});

router.post("/services", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = CreateServiceBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid service details" });
      return;
    }

    const [created] = await db
      .insert(studioServicesTable)
      .values({
        category: parsed.data.category,
        name: parsed.data.name,
        description: parsed.data.description,
        priceLabel: parsed.data.priceLabel ?? null,
        durationMinutes: parsed.data.durationMinutes ?? null,
        isFeatured: parsed.data.isFeatured ?? false,
        isActive: parsed.data.isActive ?? true,
        sortOrder: parsed.data.sortOrder ?? 0,
      })
      .returning();

    res.status(201).json(CreateServiceResponse.parse(formatService(created)));
  } catch (err) {
    req.log.error({ err }, "Error creating service");
    res.status(500).json({ error: "Failed to create service" });
  }
});

router.patch("/services/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = UpdateServiceParams.safeParse(req.params);
    const bodyParsed = UpdateServiceBody.safeParse(req.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      res.status(400).json({ error: "Invalid service update" });
      return;
    }

    const [updated] = await db
      .update(studioServicesTable)
      .set(bodyParsed.data)
      .where(eq(studioServicesTable.id, paramsParsed.data.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Service not found" });
      return;
    }

    res.json(UpdateServiceResponse.parse(formatService(updated)));
  } catch (err) {
    req.log.error({ err }, "Error updating service");
    res.status(500).json({ error: "Failed to update service" });
  }
});

router.delete("/services/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = DeleteServiceParams.safeParse(req.params);
    if (!paramsParsed.success) {
      res.status(400).json({ error: "Invalid service ID" });
      return;
    }

    const [deleted] = await db
      .delete(studioServicesTable)
      .where(eq(studioServicesTable.id, paramsParsed.data.id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Service not found" });
      return;
    }

    res.json(DeleteServiceResponse.parse({ deleted: true, id: deleted.id }));
  } catch (err) {
    req.log.error({ err }, "Error deleting service");
    res.status(500).json({ error: "Failed to delete service" });
  }
});

export default router;
