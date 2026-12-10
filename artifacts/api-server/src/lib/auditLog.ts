import { adminUsersTable, auditLogsTable, db } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { Request } from "express";
import { getClerkUserId } from "../middlewares/auth";
import { logger } from "./logger";

export async function recordAuditLog(params: {
  req?: Request;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  summary: string;
}): Promise<void> {
  try {
    const actorId = params.req ? getClerkUserId(params.req) : null;
    let actorEmail: string | null = null;
    if (actorId) {
      const [admin] = await db
        .select({ email: adminUsersTable.email })
        .from(adminUsersTable)
        .where(eq(adminUsersTable.clerkUserId, actorId))
        .limit(1);
      actorEmail = admin?.email ?? null;
    }

    await db.insert(auditLogsTable).values({
      actorId,
      actorEmail,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId != null ? String(params.entityId) : null,
      summary: params.summary,
    });
  } catch (err) {
    logger.warn({ err }, "Failed to write audit log entry");
  }
}
