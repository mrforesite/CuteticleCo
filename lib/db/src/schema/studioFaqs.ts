import { boolean, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const studioFaqsTable = pgTable("studio_faqs", {
  id: serial("id").primaryKey(),
  question: text("question").notNull(),
  answer: text("answer"),
  category: text("category").notNull().default("General"),
  isPublished: boolean("is_published").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StudioFaqRow = typeof studioFaqsTable.$inferSelect;
export type InsertStudioFaqRow = typeof studioFaqsTable.$inferInsert;
