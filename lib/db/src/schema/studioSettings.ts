import { boolean, doublePrecision, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export interface BusinessHourRow {
  day: string;
  openTime: string | null;
  closeTime: string | null;
  isClosed: boolean;
  note: string | null;
}

export interface DailyBreakRow {
  day: string;
  startTime: string;
  endTime: string;
  label: string | null;
}

export const studioSettingsTable = pgTable("studio_settings", {
  id: serial("id").primaryKey(),
  studioName: text("studio_name").notNull().default("The Cuteticle Co."),
  founderName: text("founder_name").notNull().default("Diana Singh"),
  founderBio: text("founder_bio"),
  founderPhotoPath: text("founder_photo_path"),
  heroHeadline: text("hero_headline"),
  heroSubheadline: text("hero_subheadline"),
  heroImageUrl: text("hero_image_url"),
  announcementEnabled: boolean("announcement_enabled").notNull().default(false),
  announcementText: text("announcement_text"),
  announcementLink: text("announcement_link"),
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
  googleMapsEmbedUrl: text("google_maps_embed_url"),
  bookingPolicyNote: text("booking_policy_note"),
  privacyPolicyNote: text("privacy_policy_note"),
  defaultCurrency: text("default_currency").notNull().default("TTD"),
  timezone: text("timezone").notNull().default("America/Port_of_Spain"),
  onlineBookingsEnabled: boolean("online_bookings_enabled").notNull().default(true),
  autoConfirmBookings: boolean("auto_confirm_bookings").notNull().default(false),
  allowCancellationRequests: boolean("allow_cancellation_requests").notNull().default(true),
  allowRescheduleRequests: boolean("allow_reschedule_requests").notNull().default(true),
  emailRemindersEnabled: boolean("email_reminders_enabled").notNull().default(true),
  reminderHoursBefore: integer("reminder_hours_before").notNull().default(24),
  thankYouHoursAfter: integer("thank_you_hours_after").notNull().default(2),
  adminNotificationEmail: text("admin_notification_email"),
  newsletterEnabled: boolean("newsletter_enabled").notNull().default(false),
  whatsappDefaultMessage: text("whatsapp_default_message"),
  depositRequired: boolean("deposit_required").notNull().default(false),
  depositPercentage: integer("deposit_percentage"),
  depositFixedAmount: doublePrecision("deposit_fixed_amount"),
  depositInstructions: text("deposit_instructions"),
  bufferMinutes: integer("buffer_minutes").notNull().default(15),
  slotIntervalMinutes: integer("slot_interval_minutes").notNull().default(30),
  reservationHoldMinutes: integer("reservation_hold_minutes").notNull().default(15),
  minBookingNoticeHours: integer("min_booking_notice_hours").notNull().default(24),
  cancellationWindowHours: integer("cancellation_window_hours").notNull().default(24),
  maxAdvanceBookingDays: integer("max_advance_booking_days").notNull().default(60),
  paymentGatewayProvider: text("payment_gateway_provider"),
  onlinePaymentsEnabled: boolean("online_payments_enabled").notNull().default(false),
  businessHours: jsonb("business_hours")
    .$type<BusinessHourRow[]>()
    .notNull()
    .default([]),
  dailyBreaks: jsonb("daily_breaks")
    .$type<DailyBreakRow[]>()
    .notNull()
    .default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StudioSettingsRow = typeof studioSettingsTable.$inferSelect;
export type InsertStudioSettingsRow = typeof studioSettingsTable.$inferInsert;
