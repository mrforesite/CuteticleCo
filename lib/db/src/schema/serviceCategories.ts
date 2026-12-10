import { boolean, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const serviceCategoriesTable = pgTable("service_categories", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull().unique(),
  description: text("description").notNull(),
  imageUrl: text("image_url"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ServiceCategoryRow = typeof serviceCategoriesTable.$inferSelect;
export type InsertServiceCategoryRow = typeof serviceCategoriesTable.$inferInsert;
