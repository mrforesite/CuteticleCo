import { boolean, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const clientReviewsTable = pgTable("client_reviews", {
  id: serial("id").primaryKey(),
  clientName: text("client_name").notNull(),
  serviceCategory: text("service_category"),
  rating: integer("rating").notNull(),
  quote: text("quote").notNull(),
  isPublished: boolean("is_published").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ClientReviewRow = typeof clientReviewsTable.$inferSelect;
export type InsertClientReviewRow = typeof clientReviewsTable.$inferInsert;
