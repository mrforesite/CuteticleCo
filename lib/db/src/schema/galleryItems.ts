import { boolean, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const galleryItemsTable = pgTable("gallery_items", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  altText: text("alt_text"),
  category: text("category").notNull(),
  caption: text("caption"),
  imageUrl: text("image_url").notNull(),
  isFeatured: boolean("is_featured").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type GalleryItemRow = typeof galleryItemsTable.$inferSelect;
export type InsertGalleryItemRow = typeof galleryItemsTable.$inferInsert;
