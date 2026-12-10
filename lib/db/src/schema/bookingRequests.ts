import { integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { studioServicesTable } from "./studioServices";

export const bookingRequestsTable = pgTable("booking_requests", {
  id: serial("id").primaryKey(),
  clientName: text("client_name").notNull(),
  clientEmail: text("client_email").notNull(),
  clientPhone: text("client_phone"),
  serviceId: integer("service_id").references(() => studioServicesTable.id, {
    onDelete: "set null",
  }),
  serviceCategory: text("service_category").notNull(),
  serviceName: text("service_name").notNull(),
  preferredDate: text("preferred_date").notNull(),
  preferredTimeWindow: text("preferred_time_window").notNull(),
  notes: text("notes"),
  status: text("status").notNull().default("pending"),
  adminNotes: text("admin_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type BookingRequestRow = typeof bookingRequestsTable.$inferSelect;
export type InsertBookingRequestRow = typeof bookingRequestsTable.$inferInsert;
