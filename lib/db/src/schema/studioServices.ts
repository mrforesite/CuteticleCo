import { boolean, doublePrecision, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { serviceCategoriesTable } from "./serviceCategories";

export interface ServiceAddonRow {
  name: string;
  priceAmount: number | null;
  durationMinutes: number | null;
}

export const studioServicesTable = pgTable("studio_services", {
  id: serial("id").primaryKey(),
  categoryId: integer("category_id").references(() => serviceCategoriesTable.id, {
    onDelete: "set null",
  }),
  category: text("category").notNull(),
  name: text("name").notNull(),
  shortDescription: text("short_description").notNull().default(""),
  description: text("description").notNull(),
  detailedDescription: text("detailed_description"),
  featuredImageUrl: text("featured_image_url"),
  pricingType: text("pricing_type").notNull().default("on_request"),
  priceAmount: doublePrecision("price_amount"),
  currency: text("currency"),
  priceLabel: text("price_label"),
  durationMinutes: integer("duration_minutes"),
  preparationInstructions: text("preparation_instructions"),
  aftercareInstructions: text("aftercare_instructions"),
  addons: jsonb("addons").$type<ServiceAddonRow[]>().notNull().default([]),
  bookingMode: text("booking_mode").notNull().default("informational"),
  bookingAvailabilityNote: text("booking_availability_note"),
  isBookable: boolean("is_bookable").notNull().default(false),
  isFeatured: boolean("is_featured").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StudioServiceRow = typeof studioServicesTable.$inferSelect;
export type InsertStudioServiceRow = typeof studioServicesTable.$inferInsert;
