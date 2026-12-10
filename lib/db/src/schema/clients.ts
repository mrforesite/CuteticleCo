import { boolean, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const clientsTable = pgTable("clients", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  preferredContactMethod: text("preferred_contact_method")
    .notNull()
    .default("email"),
  emailOptIn: boolean("email_opt_in").notNull().default(true),
  whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(false),
  smsOptIn: boolean("sms_opt_in").notNull().default(false),
  privateNotes: text("private_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ClientRow = typeof clientsTable.$inferSelect;
export type InsertClientRow = typeof clientsTable.$inferInsert;
