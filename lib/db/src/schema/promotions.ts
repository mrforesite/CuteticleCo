import { boolean, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const promotionsTable = pgTable("promotions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  category: text("category").notNull().default("Seasonal Promotion"),
  description: text("description").notNull(),
  ctaLabel: text("cta_label"),
  ctaLink: text("cta_link"),
  startsAt: text("starts_at"),
  endsAt: text("ends_at"),
  showAsBanner: boolean("show_as_banner").notNull().default(false),
  isPublished: boolean("is_published").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type PromotionRow = typeof promotionsTable.$inferSelect;
export type InsertPromotionRow = typeof promotionsTable.$inferInsert;
