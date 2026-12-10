import { integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { staffMembersTable } from "./staffMembers";

export const blockedTimesTable = pgTable("blocked_times", {
  id: serial("id").primaryKey(),
  staffId: integer("staff_id").references(() => staffMembersTable.id, {
    onDelete: "cascade",
  }),
  date: text("date").notNull(), // YYYY-MM-DD
  startTime: text("start_time"), // HH:MM or null for full day
  endTime: text("end_time"), // HH:MM or null for full day
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type BlockedTimeRow = typeof blockedTimesTable.$inferSelect;
export type InsertBlockedTimeRow = typeof blockedTimesTable.$inferInsert;
