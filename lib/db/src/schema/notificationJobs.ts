import { integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const notificationJobsTable = pgTable("notification_jobs", {
  id: serial("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  bookingId: integer("booking_id"),
  templateKey: text("template_key").notNull(),
  audience: text("audience").notNull().default("client"),
  recipientEmail: text("recipient_email").notNull(),
  recipientName: text("recipient_name"),
  subject: text("subject").notNull(),
  htmlBody: text("html_body").notNull(),
  status: text("status").notNull().default("scheduled"), // scheduled | processing | sent | failed | cancelled
  scheduledFor: timestamp("scheduled_for", { withTimezone: true })
    .notNull()
    .defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  providerMessageId: text("provider_message_id"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type NotificationJobRow = typeof notificationJobsTable.$inferSelect;
export type InsertNotificationJobRow = typeof notificationJobsTable.$inferInsert;
