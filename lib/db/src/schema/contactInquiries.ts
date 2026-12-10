import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const contactInquiriesTable = pgTable("contact_inquiries", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  category: text("category").notNull().default("General Enquiry"),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  status: text("status").notNull().default("unread"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ContactInquiryRow = typeof contactInquiriesTable.$inferSelect;
export type InsertContactInquiryRow = typeof contactInquiriesTable.$inferInsert;
