import {
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { bookingRequestsTable } from "./bookingRequests";

export const paymentAttemptsTable = pgTable("payment_attempts", {
  id: serial("id").primaryKey(),
  bookingId: integer("booking_id")
    .notNull()
    .references(() => bookingRequestsTable.id, { onDelete: "cascade" }),
  provider: text("provider").notNull().default("paywise"),
  merchantTransactionRef: text("merchant_transaction_ref").notNull().unique(),
  paywisePaymentId: text("paywise_payment_id").unique(),
  checkoutUrl: text("checkout_url"),
  amountCents: integer("amount_cents").notNull(),
  currency: text("currency").notNull().default("TTD"),
  paymentChannel: text("payment_channel").notNull().default("payment_link"),
  paymentMethod: text("payment_method").notNull().default("card"),
  status: text("status").notNull().default("not_initiated"), // not_initiated | pending | paid | failed | cancelled | expired | refund_pending | refunded | partially_refunded | requires_review
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  lastReconciledAt: timestamp("last_reconciled_at", { withTimezone: true }),
  failureReason: text("failure_reason"),
  lastVerifiedPayload: jsonb("last_verified_payload").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const paymentEventsTable = pgTable("payment_events", {
  id: serial("id").primaryKey(),
  paymentAttemptId: integer("payment_attempt_id").references(
    () => paymentAttemptsTable.id,
    { onDelete: "set null" },
  ),
  bookingId: integer("booking_id").references(() => bookingRequestsTable.id, {
    onDelete: "set null",
  }),
  source: text("source").notNull(), // callback | notify | status_poll | reconcile | refund
  eventType: text("event_type").notNull(),
  externalStatus: text("external_status"),
  sanitizedPayload: jsonb("sanitized_payload")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  receivedAt: timestamp("received_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const refundRecordsTable = pgTable("refund_records", {
  id: serial("id").primaryKey(),
  bookingId: integer("booking_id")
    .notNull()
    .references(() => bookingRequestsTable.id, { onDelete: "cascade" }),
  paymentAttemptId: integer("payment_attempt_id")
    .notNull()
    .references(() => paymentAttemptsTable.id, { onDelete: "cascade" }),
  amountCents: integer("amount_cents").notNull(),
  currency: text("currency").notNull().default("TTD"),
  status: text("status").notNull().default("refund_pending"), // refund_pending | refunded | partially_refunded
  reason: text("reason").notNull(),
  externalRefundRef: text("external_refund_ref"),
  notes: text("notes"),
  resolvedBy: text("resolved_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type PaymentAttemptRow = typeof paymentAttemptsTable.$inferSelect;
export type InsertPaymentAttemptRow = typeof paymentAttemptsTable.$inferInsert;
export type PaymentEventRow = typeof paymentEventsTable.$inferSelect;
export type RefundRecordRow = typeof refundRecordsTable.$inferSelect;
