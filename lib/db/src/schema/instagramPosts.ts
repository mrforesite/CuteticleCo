import { boolean, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const instagramPostsTable = pgTable("instagram_posts", {
  id: serial("id").primaryKey(),
  imageUrl: text("image_url").notNull(),
  caption: text("caption"),
  postUrl: text("post_url").notNull(),
  isPublished: boolean("is_published").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type InstagramPostRow = typeof instagramPostsTable.$inferSelect;
export type InsertInstagramPostRow = typeof instagramPostsTable.$inferInsert;
