import { jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export interface BusinessHourRow {
  day: string;
  openTime: string | null;
  closeTime: string | null;
  isClosed: boolean;
  note: string | null;
}

export const studioSettingsTable = pgTable("studio_settings", {
  id: serial("id").primaryKey(),
  studioName: text("studio_name").notNull().default("The Cuteticle Co."),
  founderName: text("founder_name").notNull().default("Diana Singh"),
  tagline: text("tagline"),
  aboutSummary: text("about_summary"),
  logoObjectPath: text("logo_object_path"),
  instagramUrl: text("instagram_url")
    .notNull()
    .default("https://www.instagram.com/thecuteticleco/"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  whatsappNumber: text("whatsapp_number"),
  address: text("address"),
  bookingPolicyNote: text("booking_policy_note"),
  privacyPolicyNote: text("privacy_policy_note"),
  defaultCurrency: text("default_currency").notNull().default("TTD"),
  businessHours: jsonb("business_hours")
    .$type<BusinessHourRow[]>()
    .notNull()
    .default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StudioSettingsRow = typeof studioSettingsTable.$inferSelect;
export type InsertStudioSettingsRow = typeof studioSettingsTable.$inferInsert;
