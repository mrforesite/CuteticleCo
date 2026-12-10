import { boolean, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const staffMembersTable = pgTable("staff_members", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  title: text("title"),
  isDefault: boolean("is_default").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StaffMemberRow = typeof staffMembersTable.$inferSelect;
export type InsertStaffMemberRow = typeof staffMembersTable.$inferInsert;
