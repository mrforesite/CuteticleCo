import { boolean, doublePrecision, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { clientsTable } from "./clients";
import { staffMembersTable } from "./staffMembers";
import { studioServicesTable, type ServiceAddonRow } from "./studioServices";

export const bookingRequestsTable = pgTable("booking_requests", {
  id: serial("id").primaryKey(),
  bookingReference: text("booking_reference").unique(),
  managementToken: text("management_token").unique(),
  clientId: integer("client_id").references(() => clientsTable.id, {
    onDelete: "set null",
  }),
  staffId: integer("staff_id").references(() => staffMembersTable.id, {
    onDelete: "set null",
  }),
  clientName: text("client_name").notNull(),
  firstName: text("first_name"),
  lastName: text("last_name"),
  clientEmail: text("client_email").notNull(),
  clientPhone: text("client_phone"),
  serviceId: integer("service_id").references(() => studioServicesTable.id, {
    onDelete: "set null",
  }),
  serviceCategory: text("service_category").notNull(),
  serviceName: text("service_name").notNull(),
  selectedAddons: jsonb("selected_addons")
    .$type<ServiceAddonRow[]>()
    .notNull()
    .default([]),
  serviceSnapshot: jsonb("service_snapshot").$type<Record<string, unknown> | null>(),
  preferredDate: text("preferred_date").notNull(), // YYYY-MM-DD
  preferredTimeWindow: text("preferred_time_window").notNull(),
  startTime: text("start_time"), // HH:MM
  endTime: text("end_time"), // HH:MM
  startAt: timestamp("start_at", { withTimezone: true }),
  endAt: timestamp("end_at", { withTimezone: true }),
  reservationExpiresAt: timestamp("reservation_expires_at", { withTimezone: true }),
  durationMinutes: integer("duration_minutes"),
  bufferMinutes: integer("buffer_minutes").notNull().default(0),
  totalPriceAmount: doublePrecision("total_price_amount"),
  requiredAmountCents: integer("required_amount_cents").notNull().default(0),
  amountPaidCents: integer("amount_paid_cents").notNull().default(0),
  currency: text("currency").notNull().default("TTD"),
  priceLabel: text("price_label"),
  depositRequired: boolean("deposit_required").notNull().default(false),
  depositAmount: doublePrecision("deposit_amount"),
  policyAccepted: boolean("policy_accepted").notNull().default(false),
  policyAcceptedAt: timestamp("policy_accepted_at", { withTimezone: true }),
  paymentStatus: text("payment_status").notNull().default("not_initiated"),
  amountPaid: doublePrecision("amount_paid").notNull().default(0),
  paymentMethod: text("payment_method"),
  receiptNumber: text("receipt_number").unique(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  rescheduleRequestedDate: text("reschedule_requested_date"),
  rescheduleRequestedTime: text("reschedule_requested_time"),
  rescheduleReason: text("reschedule_reason"),
  cancellationReason: text("cancellation_reason"),
  notes: text("notes"),
  status: text("status").notNull().default("pending"),
  adminNotes: text("admin_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type BookingRequestRow = typeof bookingRequestsTable.$inferSelect;
export type InsertBookingRequestRow = typeof bookingRequestsTable.$inferInsert;
