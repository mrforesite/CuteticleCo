import crypto from "crypto";
import {
  DeleteNewsletterSubscriberParams,
  DeleteNewsletterSubscriberResponse,
  ListNewsletterSubscribersResponse,
  SubscribeNewsletterBody,
  SubscribeNewsletterResponse,
  UnsubscribeNewsletterParams,
  UnsubscribeNewsletterResponse,
} from "@workspace/api-zod";
import { db, newsletterSubscribersTable, studioSettingsTable } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { ensureDefaultStudioData } from "../lib/seedStudio";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

const CONSENT_STATEMENT =
  "I explicitly agree to receive occasional studio updates, seasonal offers, and availability announcements from The Cuteticle Co. I can unsubscribe at any time.";

function formatSubscriber(row: typeof newsletterSubscribersTable.$inferSelect) {
  return {
    id: row.id,
    email: row.email,
    firstName: row.firstName ?? null,
    marketingConsent: row.marketingConsent,
    consentText: row.consentText,
    consentedAt: row.consentedAt.toISOString(),
    status: row.status,
    unsubscribedAt: row.unsubscribedAt ? row.unsubscribedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

router.post("/newsletter/subscribe", async (req: Request, res: Response) => {
  try {
    await ensureDefaultStudioData();
    const [settings] = await db.select().from(studioSettingsTable).limit(1);
    if (!settings?.newsletterEnabled) {
      res.status(403).json({
        error: "Newsletter signups are currently disabled.",
      });
      return;
    }

    const parsed = SubscribeNewsletterBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    if (!parsed.data.marketingConsent) {
      res.status(400).json({
        error: "Explicit marketing consent is required to subscribe.",
      });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const firstName = parsed.data.firstName?.trim() || null;

    const [existing] = await db
      .select()
      .from(newsletterSubscribersTable)
      .where(eq(newsletterSubscribersTable.email, email))
      .limit(1);

    if (existing) {
      await db
        .update(newsletterSubscribersTable)
        .set({
          firstName: firstName ?? existing.firstName,
          marketingConsent: true,
          consentText: CONSENT_STATEMENT,
          consentedAt: new Date(),
          status: "subscribed",
          unsubscribedAt: null,
        })
        .where(eq(newsletterSubscribersTable.id, existing.id));
    } else {
      await db.insert(newsletterSubscribersTable).values({
        email,
        firstName,
        marketingConsent: true,
        consentText: CONSENT_STATEMENT,
        consentedAt: new Date(),
        status: "subscribed",
        unsubscribeToken: crypto.randomBytes(24).toString("hex"),
      });
    }

    res.status(201).json(
      SubscribeNewsletterResponse.parse({
        subscribed: true,
        message:
          "Thank you for joining The Cuteticle Co. You can unsubscribe anytime.",
      }),
    );
  } catch (err) {
    req.log.error({ err }, "Error subscribing to newsletter");
    res.status(500).json({ error: "Could not process newsletter signup" });
  }
});

router.post(
  "/newsletter/unsubscribe/:token",
  async (req: Request, res: Response) => {
    try {
      const parsed = UnsubscribeNewsletterParams.safeParse(req.params);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid unsubscribe link" });
        return;
      }

      const [existing] = await db
        .select()
        .from(newsletterSubscribersTable)
        .where(
          eq(newsletterSubscribersTable.unsubscribeToken, parsed.data.token),
        )
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: "Subscription record not found" });
        return;
      }

      await db
        .update(newsletterSubscribersTable)
        .set({
          status: "unsubscribed",
          unsubscribedAt: new Date(),
        })
        .where(eq(newsletterSubscribersTable.id, existing.id));

      res.json(
        UnsubscribeNewsletterResponse.parse({
          unsubscribed: true,
          message:
            "You have been unsubscribed from The Cuteticle Co. studio updates.",
        }),
      );
    } catch (err) {
      req.log.error({ err }, "Error unsubscribing from newsletter");
      res.status(500).json({ error: "Could not process unsubscribe request" });
    }
  },
);

router.get(
  "/admin/newsletter/subscribers",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(newsletterSubscribersTable)
        .orderBy(desc(newsletterSubscribersTable.createdAt));
      res.json(ListNewsletterSubscribersResponse.parse(rows.map(formatSubscriber)));
    } catch (err) {
      req.log.error({ err }, "Error listing newsletter subscribers");
      res.status(500).json({ error: "Failed to load newsletter subscribers" });
    }
  },
);

router.delete(
  "/admin/newsletter/subscribers/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = DeleteNewsletterSubscriberParams.safeParse(req.params);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid subscriber ID" });
        return;
      }

      const [deleted] = await db
        .delete(newsletterSubscribersTable)
        .where(eq(newsletterSubscribersTable.id, parsed.data.id))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: "Subscriber not found" });
        return;
      }

      res.json(
        DeleteNewsletterSubscriberResponse.parse({
          deleted: true,
          id: deleted.id,
        }),
      );
    } catch (err) {
      req.log.error({ err }, "Error deleting subscriber");
      res.status(500).json({ error: "Failed to delete subscriber" });
    }
  },
);

export default router;
