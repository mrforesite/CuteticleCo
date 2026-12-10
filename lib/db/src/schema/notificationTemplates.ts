import { boolean, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const notificationTemplatesTable = pgTable("notification_templates", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  audience: text("audience").notNull().default("client"), // client | admin
  label: text("label").notNull(),
  description: text("description").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type NotificationTemplateRow =
  typeof notificationTemplatesTable.$inferSelect;
export type InsertNotificationTemplateRow =
  typeof notificationTemplatesTable.$inferInsert;
