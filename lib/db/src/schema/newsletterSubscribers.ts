import { boolean, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const newsletterSubscribersTable = pgTable("newsletter_subscribers", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  firstName: text("first_name"),
  marketingConsent: boolean("marketing_consent").notNull().default(true),
  consentText: text("consent_text").notNull(),
  consentedAt: timestamp("consented_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  status: text("status").notNull().default("subscribed"), // subscribed | unsubscribed
  unsubscribeToken: text("unsubscribe_token").notNull().unique(),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type NewsletterSubscriberRow =
  typeof newsletterSubscribersTable.$inferSelect;
export type InsertNewsletterSubscriberRow =
  typeof newsletterSubscribersTable.$inferInsert;
