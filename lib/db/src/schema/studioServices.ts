import { boolean, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const studioServicesTable = pgTable("studio_services", {
  id: serial("id").primaryKey(),
  category: text("category").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  priceLabel: text("price_label"),
  durationMinutes: integer("duration_minutes"),
  isFeatured: boolean("is_featured").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StudioServiceRow = typeof studioServicesTable.$inferSelect;
export type InsertStudioServiceRow = typeof studioServicesTable.$inferInsert;
