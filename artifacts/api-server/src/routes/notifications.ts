import {
  GetNotificationProviderStatusResponse,
  ListNotificationJobsQueryParams,
  ListNotificationJobsResponse,
  ListNotificationTemplatesResponse,
  ProcessDueNotificationsResponse,
  RetryNotificationJobParams,
  RetryNotificationJobResponse,
  UpdateNotificationTemplateBody,
  UpdateNotificationTemplateParams,
  UpdateNotificationTemplateResponse,
} from "@workspace/api-zod";
import {
  db,
  notificationJobsTable,
  notificationTemplatesTable,
  studioSettingsTable,
} from "@workspace/db";
import { asc, desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { recordAuditLog } from "../lib/auditLog";
import {
  ensureDefaultNotificationTemplates,
  processDueNotificationJobs,
  retryNotificationJobById,
} from "../lib/emailNotifications";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function formatTemplate(row: typeof notificationTemplatesTable.$inferSelect) {
  return {
    id: row.id,
    key: row.key,
    audience: row.audience,
    label: row.label,
    description: row.description,
    enabled: row.enabled,
    subject: row.subject,
    body: row.body,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function formatJob(row: typeof notificationJobsTable.$inferSelect) {
  return {
    id: row.id,
    idempotencyKey: row.idempotencyKey,
    bookingId: row.bookingId ?? null,
    templateKey: row.templateKey,
    audience: row.audience,
    recipientEmail: row.recipientEmail,
    recipientName: row.recipientName ?? null,
    subject: row.subject,
    status: row.status,
    scheduledFor: row.scheduledFor.toISOString(),
    attempts: row.attempts,
    lastError: row.lastError ?? null,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get(
  "/admin/notifications/status",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const [settings] = await db.select().from(studioSettingsTable).limit(1);
      const jobs = await db.select().from(notificationJobsTable);

      const apiKeyConfigured = Boolean(process.env.RESEND_API_KEY);
      const fromEmailConfigured = Boolean(process.env.BOOKING_FROM_EMAIL);
      const adminEmailConfigured = Boolean(
        settings?.adminNotificationEmail || settings?.contactEmail,
      );

      res.json(
        GetNotificationProviderStatusResponse.parse({
          provider: "Resend",
          configured: apiKeyConfigured && fromEmailConfigured,
          fromEmailConfigured,
          adminEmailConfigured,
          failedCount: jobs.filter((j) => j.status === "failed").length,
          scheduledCount: jobs.filter((j) => j.status === "scheduled").length,
          sentCount: jobs.filter((j) => j.status === "sent").length,
        }),
      );
    } catch (err) {
      req.log.error({ err }, "Error getting notification status");
      res.status(500).json({ error: "Failed to load notification status" });
    }
  },
);

router.get(
  "/admin/notifications/templates",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      await ensureDefaultNotificationTemplates();
      const rows = await db
        .select()
        .from(notificationTemplatesTable)
        .orderBy(asc(notificationTemplatesTable.id));
      res.json(ListNotificationTemplatesResponse.parse(rows.map(formatTemplate)));
    } catch (err) {
      req.log.error({ err }, "Error listing notification templates");
      res.status(500).json({ error: "Failed to load notification templates" });
    }
  },
);

router.patch(
  "/admin/notifications/templates/:key",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      await ensureDefaultNotificationTemplates();
      const paramsParsed = UpdateNotificationTemplateParams.safeParse(req.params);
      const bodyParsed = UpdateNotificationTemplateBody.safeParse(req.body);
      if (!paramsParsed.success || !bodyParsed.success) {
        res.status(400).json({ error: "Invalid template update" });
        return;
      }

      const [updated] = await db
        .update(notificationTemplatesTable)
        .set({
          ...bodyParsed.data,
          updatedAt: new Date(),
        })
        .where(eq(notificationTemplatesTable.key, paramsParsed.data.key))
        .returning();

      if (!updated) {
        res.status(404).json({ error: "Notification template not found" });
        return;
      }

      await recordAuditLog({
        req,
        action: "notification_template.update",
        entityType: "notification_template",
        entityId: updated.key,
        summary: `Updated "${updated.label}" notification template (enabled: ${updated.enabled})`,
      });

      res.json(UpdateNotificationTemplateResponse.parse(formatTemplate(updated)));
    } catch (err) {
      req.log.error({ err }, "Error updating notification template");
      res.status(500).json({ error: "Failed to update notification template" });
    }
  },
);

router.get(
  "/admin/notifications/jobs",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = ListNotificationJobsQueryParams.safeParse(req.query);
      const status = parsed.success ? parsed.data.status : undefined;

      const rows = status
        ? await db
            .select()
            .from(notificationJobsTable)
            .where(eq(notificationJobsTable.status, status))
            .orderBy(desc(notificationJobsTable.createdAt))
            .limit(100)
        : await db
            .select()
            .from(notificationJobsTable)
            .orderBy(desc(notificationJobsTable.createdAt))
            .limit(100);

      res.json(ListNotificationJobsResponse.parse(rows.map(formatJob)));
    } catch (err) {
      req.log.error({ err }, "Error listing notification jobs");
      res.status(500).json({ error: "Failed to load notification jobs" });
    }
  },
);

router.post(
  "/admin/notifications/jobs/:id/retry",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const parsed = RetryNotificationJobParams.safeParse(req.params);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid job ID" });
        return;
      }

      const updated = await retryNotificationJobById(parsed.data.id);
      if (!updated) {
        res.status(404).json({ error: "Notification job not found" });
        return;
      }

      await recordAuditLog({
        req,
        action: "notification_job.retry",
        entityType: "notification_job",
        entityId: updated.id,
        summary: `Retried email "${updated.subject}" to ${updated.recipientEmail} (result: ${updated.status})`,
      });

      res.json(RetryNotificationJobResponse.parse(formatJob(updated)));
    } catch (err) {
      req.log.error({ err }, "Error retrying notification job");
      res.status(500).json({ error: "Failed to retry notification" });
    }
  },
);

router.post(
  "/admin/notifications/process-due",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const result = await processDueNotificationJobs();
      res.json(ProcessDueNotificationsResponse.parse(result));
    } catch (err) {
      req.log.error({ err }, "Error processing due notification jobs");
      res.status(500).json({ error: "Failed to process due notifications" });
    }
  },
);

export default router;
