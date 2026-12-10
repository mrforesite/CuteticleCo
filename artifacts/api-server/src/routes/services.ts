import {
  CreateServiceBody,
  CreateServiceCategoryBody,
  CreateServiceCategoryResponse,
  CreateServiceResponse,
  DeleteServiceCategoryParams,
  DeleteServiceCategoryResponse,
  DeleteServiceParams,
  DeleteServiceResponse,
  GetServiceParams,
  GetServiceResponse,
  ListServiceCategoriesQueryParams,
  ListServiceCategoriesResponse,
  ListServicesQueryParams,
  ListServicesResponse,
  ReorderServicesBody,
  ReorderServicesResponse,
  UpdateServiceBody,
  UpdateServiceCategoryBody,
  UpdateServiceCategoryParams,
  UpdateServiceCategoryResponse,
  UpdateServiceParams,
  UpdateServiceResponse,
} from "@workspace/api-zod";
import {
  db,
  serviceCategoriesTable,
  studioServicesTable,
  studioSettingsTable,
  type ServiceAddonRow,
} from "@workspace/db";
import { and, asc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatCategory(row: typeof serviceCategoriesTable.$inferSelect) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    imageUrl: row.imageUrl ?? null,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

function formatComputedPriceLabel(
  pricingType: string,
  priceAmount: number | null,
  currency: string,
): string | null {
  if (pricingType === "on_request" || priceAmount == null || priceAmount <= 0) {
    return null;
  }
  const formatted = Number.isInteger(priceAmount)
    ? String(priceAmount)
    : priceAmount.toFixed(2);
  if (pricingType === "starting") {
    return `From ${currency} ${formatted}`;
  }
  return `${currency} ${formatted}`;
}

function formatService(
  row: typeof studioServicesTable.$inferSelect,
  defaultCurrency = "TTD",
) {
  const effectiveCurrency = row.currency || defaultCurrency;
  const pricingType =
    row.pricingType === "fixed" || row.pricingType === "starting"
      ? row.pricingType
      : "on_request";
  const validAmount =
    row.priceAmount != null && row.priceAmount > 0 ? row.priceAmount : null;
  const effectivePricingType = validAmount == null ? "on_request" : pricingType;
  const computedPriceLabel = formatComputedPriceLabel(
    effectivePricingType,
    validAmount,
    effectiveCurrency,
  );
  const bookingMode =
    row.bookingMode === "bookable" ? "bookable" : "informational";
  const isBookable =
    bookingMode === "bookable" &&
    row.durationMinutes != null &&
    row.durationMinutes > 0;

  return {
    id: row.id,
    categoryId: row.categoryId ?? null,
    category: row.category,
    name: row.name,
    shortDescription: row.shortDescription || row.description,
    description: row.description || row.shortDescription,
    detailedDescription: row.detailedDescription ?? null,
    featuredImageUrl: row.featuredImageUrl ?? null,
    pricingType: effectivePricingType,
    priceAmount: validAmount,
    currency: row.currency ?? null,
    priceLabel: computedPriceLabel,
    durationMinutes: row.durationMinutes ?? null,
    preparationInstructions: row.preparationInstructions ?? null,
    aftercareInstructions: row.aftercareInstructions ?? null,
    addons: Array.isArray(row.addons) ? row.addons : [],
    bookingMode,
    bookingAvailabilityNote: row.bookingAvailabilityNote ?? null,
    isBookable,
    isFeatured: row.isFeatured,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

async function getDefaultCurrency(): Promise<string> {
  const [settings] = await db.select().from(studioSettingsTable).limit(1);
  return settings?.defaultCurrency || "TTD";
}

function validateServiceBusinessRules(input: {
  pricingType: string;
  priceAmount: number | null;
  bookingMode: string;
  durationMinutes: number | null;
}): string | null {
  if (
    (input.pricingType === "fixed" || input.pricingType === "starting") &&
    (input.priceAmount == null || input.priceAmount <= 0)
  ) {
    return "Please enter a price greater than 0, or select Price on request.";
  }

  if (
    input.bookingMode === "bookable" &&
    (input.durationMinutes == null || input.durationMinutes <= 0)
  ) {
    return "A valid duration (in minutes) is required before a service can be published as bookable online.";
  }

  return null;
}

/* ==================== SERVICE CATEGORIES ==================== */

router.get("/service-categories", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const queryParsed = ListServiceCategoriesQueryParams.safeParse(req.query);
    const includeInactive = queryParsed.success
      ? queryParsed.data.includeInactive
      : false;

    const rows = includeInactive
      ? await db
          .select()
          .from(serviceCategoriesTable)
          .orderBy(asc(serviceCategoriesTable.sortOrder), asc(serviceCategoriesTable.id))
      : await db
          .select()
          .from(serviceCategoriesTable)
          .where(eq(serviceCategoriesTable.isActive, true))
          .orderBy(asc(serviceCategoriesTable.sortOrder), asc(serviceCategoriesTable.id));

    res.json(ListServiceCategoriesResponse.parse(rows.map(formatCategory)));
  } catch (err) {
    req.log.error({ err }, "Error listing service categories");
    res.status(500).json({ error: "Failed to load service categories" });
  }
});

router.post(
  "/service-categories",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = CreateServiceCategoryBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid category details" });
        return;
      }

      const slug = parsed.data.slug?.trim() || toSlug(parsed.data.name);
      const [created] = await db
        .insert(serviceCategoriesTable)
        .values({
          slug,
          name: parsed.data.name.trim(),
          description: parsed.data.description.trim(),
          imageUrl: parsed.data.imageUrl ?? null,
          sortOrder: parsed.data.sortOrder ?? 0,
          isActive: parsed.data.isActive ?? true,
        })
        .returning();

      res.status(201).json(CreateServiceCategoryResponse.parse(formatCategory(created)));
    } catch (err) {
      req.log.error({ err }, "Error creating service category");
      res.status(500).json({ error: "Failed to create service category" });
    }
  },
);

router.patch(
  "/service-categories/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = UpdateServiceCategoryParams.safeParse(req.params);
      const bodyParsed = UpdateServiceCategoryBody.safeParse(req.body);
      if (!paramsParsed.success || !bodyParsed.success) {
        res.status(400).json({ error: "Invalid category update" });
        return;
      }

      const [existing] = await db
        .select()
        .from(serviceCategoriesTable)
        .where(eq(serviceCategoriesTable.id, paramsParsed.data.id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: "Category not found" });
        return;
      }

      const [updated] = await db
        .update(serviceCategoriesTable)
        .set(bodyParsed.data)
        .where(eq(serviceCategoriesTable.id, paramsParsed.data.id))
        .returning();

      if (bodyParsed.data.name && bodyParsed.data.name !== existing.name) {
        await db
          .update(studioServicesTable)
          .set({ category: bodyParsed.data.name })
          .where(eq(studioServicesTable.categoryId, updated.id));
      }

      res.json(UpdateServiceCategoryResponse.parse(formatCategory(updated)));
    } catch (err) {
      req.log.error({ err }, "Error updating service category");
      res.status(500).json({ error: "Failed to update service category" });
    }
  },
);

router.delete(
  "/service-categories/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = DeleteServiceCategoryParams.safeParse(req.params);
      if (!paramsParsed.success) {
        res.status(400).json({ error: "Invalid category ID" });
        return;
      }

      const [deleted] = await db
        .delete(serviceCategoriesTable)
        .where(eq(serviceCategoriesTable.id, paramsParsed.data.id))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: "Category not found" });
        return;
      }

      res.json(
        DeleteServiceCategoryResponse.parse({ deleted: true, id: deleted.id }),
      );
    } catch (err) {
      req.log.error({ err }, "Error deleting service category");
      res.status(500).json({ error: "Failed to delete service category" });
    }
  },
);

/* ==================== STUDIO SERVICES ==================== */

router.get("/services", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const queryParsed = ListServicesQueryParams.safeParse(req.query);
    const category = queryParsed.success ? queryParsed.data.category : undefined;
    const categoryId = queryParsed.success
      ? queryParsed.data.categoryId
      : undefined;
    const includeInactive = queryParsed.success
      ? queryParsed.data.includeInactive
      : false;
    const bookableOnly = queryParsed.success
      ? queryParsed.data.bookableOnly
      : false;

    const conditions = [];
    if (category) {
      conditions.push(eq(studioServicesTable.category, category));
    }
    if (categoryId) {
      conditions.push(eq(studioServicesTable.categoryId, categoryId));
    }
    if (!includeInactive) {
      conditions.push(eq(studioServicesTable.isActive, true));
    }
    if (bookableOnly) {
      conditions.push(eq(studioServicesTable.isBookable, true));
    }

    const defaultCurrency = await getDefaultCurrency();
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

    res.json(
      ListServicesResponse.parse(rows.map((r) => formatService(r, defaultCurrency))),
    );
  } catch (err) {
    req.log.error({ err }, "Error listing studio services");
    res.status(500).json({ error: "Failed to load studio services" });
  }
});

router.get("/services/:id", async (req: Request, res: Response) => {
  try {
    const paramsParsed = GetServiceParams.safeParse(req.params);
    if (!paramsParsed.success) {
      res.status(400).json({ error: "Invalid service ID" });
      return;
    }

    const [row] = await db
      .select()
      .from(studioServicesTable)
      .where(eq(studioServicesTable.id, paramsParsed.data.id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: "Service not found" });
      return;
    }

    const defaultCurrency = await getDefaultCurrency();
    res.json(GetServiceResponse.parse(formatService(row, defaultCurrency)));
  } catch (err) {
    req.log.error({ err }, "Error fetching service");
    res.status(500).json({ error: "Failed to load service" });
  }
});

router.post("/services", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = CreateServiceBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid service details" });
      return;
    }

    const d = parsed.data;
    const pricingType =
      d.pricingType === "fixed" || d.pricingType === "starting"
        ? d.pricingType
        : "on_request";
    const priceAmount =
      pricingType === "on_request" ? null : (d.priceAmount ?? null);
    const bookingMode =
      d.bookingMode === "bookable" ? "bookable" : "informational";
    const durationMinutes = d.durationMinutes ?? null;

    const ruleError = validateServiceBusinessRules({
      pricingType,
      priceAmount,
      bookingMode,
      durationMinutes,
    });
    if (ruleError) {
      res.status(400).json({ error: ruleError });
      return;
    }

    let resolvedCategoryId = d.categoryId ?? null;
    let resolvedCategoryName = d.category.trim();
    if (resolvedCategoryId) {
      const [cat] = await db
        .select()
        .from(serviceCategoriesTable)
        .where(eq(serviceCategoriesTable.id, resolvedCategoryId))
        .limit(1);
      if (cat) resolvedCategoryName = cat.name;
    } else {
      const [cat] = await db
        .select()
        .from(serviceCategoriesTable)
        .where(eq(serviceCategoriesTable.name, resolvedCategoryName))
        .limit(1);
      if (cat) resolvedCategoryId = cat.id;
    }

    const defaultCurrency = await getDefaultCurrency();
    const effectiveCurrency = d.currency?.trim().toUpperCase() || null;
    const computedPriceLabel = formatComputedPriceLabel(
      pricingType,
      priceAmount,
      effectiveCurrency || defaultCurrency,
    );

    const addons: ServiceAddonRow[] = (d.addons ?? []).map((a) => ({
      name: a.name.trim(),
      priceAmount:
        a.priceAmount != null && a.priceAmount > 0 ? a.priceAmount : null,
      durationMinutes:
        a.durationMinutes != null && a.durationMinutes > 0
          ? a.durationMinutes
          : null,
    }));

    const isBookable =
      bookingMode === "bookable" &&
      durationMinutes != null &&
      durationMinutes > 0;

    const [created] = await db
      .insert(studioServicesTable)
      .values({
        categoryId: resolvedCategoryId,
        category: resolvedCategoryName,
        name: d.name.trim(),
        shortDescription: d.shortDescription.trim(),
        description: (d.description || d.shortDescription).trim(),
        detailedDescription: d.detailedDescription?.trim() || null,
        featuredImageUrl: d.featuredImageUrl ?? null,
        pricingType,
        priceAmount,
        currency: effectiveCurrency,
        priceLabel: computedPriceLabel,
        durationMinutes,
        preparationInstructions: d.preparationInstructions?.trim() || null,
        aftercareInstructions: d.aftercareInstructions?.trim() || null,
        addons,
        bookingMode,
        bookingAvailabilityNote: d.bookingAvailabilityNote?.trim() || null,
        isBookable,
        isFeatured: d.isFeatured ?? false,
        isActive: d.isActive ?? true,
        sortOrder: d.sortOrder ?? 0,
      })
      .returning();

    res
      .status(201)
      .json(CreateServiceResponse.parse(formatService(created, defaultCurrency)));
  } catch (err) {
    req.log.error({ err }, "Error creating service");
    res.status(500).json({ error: "Failed to create service" });
  }
});

router.post(
  "/services/reorder",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = ReorderServicesBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid reorder payload" });
        return;
      }

      await Promise.all(
        parsed.data.items.map((item) =>
          db
            .update(studioServicesTable)
            .set({ sortOrder: item.sortOrder })
            .where(eq(studioServicesTable.id, item.id)),
        ),
      );

      const defaultCurrency = await getDefaultCurrency();
      const rows = await db
        .select()
        .from(studioServicesTable)
        .orderBy(asc(studioServicesTable.sortOrder), asc(studioServicesTable.id));

      res.json(
        ReorderServicesResponse.parse(
          rows.map((r) => formatService(r, defaultCurrency)),
        ),
      );
    } catch (err) {
      req.log.error({ err }, "Error reordering services");
      res.status(500).json({ error: "Failed to reorder services" });
    }
  },
);

router.patch("/services/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = UpdateServiceParams.safeParse(req.params);
    const bodyParsed = UpdateServiceBody.safeParse(req.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      res.status(400).json({ error: "Invalid service update" });
      return;
    }

    const [existing] = await db
      .select()
      .from(studioServicesTable)
      .where(eq(studioServicesTable.id, paramsParsed.data.id))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: "Service not found" });
      return;
    }

    const d = bodyParsed.data;
    const nextPricingType =
      d.pricingType !== undefined
        ? d.pricingType === "fixed" || d.pricingType === "starting"
          ? d.pricingType
          : "on_request"
        : existing.pricingType;
    const nextPriceAmount =
      nextPricingType === "on_request"
        ? null
        : d.priceAmount !== undefined
          ? d.priceAmount
          : existing.priceAmount;
    const nextBookingMode =
      d.bookingMode !== undefined
        ? d.bookingMode === "bookable"
          ? "bookable"
          : "informational"
        : existing.bookingMode;
    const nextDuration =
      d.durationMinutes !== undefined
        ? d.durationMinutes
        : existing.durationMinutes;

    const ruleError = validateServiceBusinessRules({
      pricingType: nextPricingType,
      priceAmount: nextPriceAmount,
      bookingMode: nextBookingMode,
      durationMinutes: nextDuration,
    });
    if (ruleError) {
      res.status(400).json({ error: ruleError });
      return;
    }

    const defaultCurrency = await getDefaultCurrency();
    const nextCurrency =
      d.currency !== undefined
        ? d.currency?.trim().toUpperCase() || null
        : existing.currency;
    const nextPriceLabel = formatComputedPriceLabel(
      nextPricingType,
      nextPriceAmount,
      nextCurrency || defaultCurrency,
    );
    const nextIsBookable =
      nextBookingMode === "bookable" && nextDuration != null && nextDuration > 0;

    const patch: Partial<typeof studioServicesTable.$inferInsert> = {
      pricingType: nextPricingType,
      priceAmount: nextPriceAmount,
      currency: nextCurrency,
      priceLabel: nextPriceLabel,
      durationMinutes: nextDuration,
      bookingMode: nextBookingMode,
      isBookable: nextIsBookable,
    };

    if (d.categoryId !== undefined) patch.categoryId = d.categoryId;
    if (d.category !== undefined) {
      patch.category = d.category.trim();
      if (d.categoryId === undefined) {
        const [cat] = await db
          .select()
          .from(serviceCategoriesTable)
          .where(eq(serviceCategoriesTable.name, d.category.trim()))
          .limit(1);
        if (cat) patch.categoryId = cat.id;
      }
    }
    if (d.name !== undefined) patch.name = d.name.trim();
    if (d.shortDescription !== undefined) {
      patch.shortDescription = d.shortDescription.trim();
      patch.description = d.shortDescription.trim();
    }
    if (d.description !== undefined) patch.description = d.description.trim();
    if (d.detailedDescription !== undefined)
      patch.detailedDescription = d.detailedDescription?.trim() || null;
    if (d.featuredImageUrl !== undefined)
      patch.featuredImageUrl = d.featuredImageUrl;
    if (d.preparationInstructions !== undefined)
      patch.preparationInstructions = d.preparationInstructions?.trim() || null;
    if (d.aftercareInstructions !== undefined)
      patch.aftercareInstructions = d.aftercareInstructions?.trim() || null;
    if (d.addons !== undefined) {
      patch.addons = d.addons.map((a) => ({
        name: a.name.trim(),
        priceAmount:
          a.priceAmount != null && a.priceAmount > 0 ? a.priceAmount : null,
        durationMinutes:
          a.durationMinutes != null && a.durationMinutes > 0
            ? a.durationMinutes
            : null,
      }));
    }
    if (d.bookingAvailabilityNote !== undefined)
      patch.bookingAvailabilityNote = d.bookingAvailabilityNote?.trim() || null;
    if (d.isFeatured !== undefined) patch.isFeatured = d.isFeatured;
    if (d.isActive !== undefined) patch.isActive = d.isActive;
    if (d.sortOrder !== undefined) patch.sortOrder = d.sortOrder;

    const [updated] = await db
      .update(studioServicesTable)
      .set(patch)
      .where(eq(studioServicesTable.id, paramsParsed.data.id))
      .returning();

    res.json(
      UpdateServiceResponse.parse(formatService(updated, defaultCurrency)),
    );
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
