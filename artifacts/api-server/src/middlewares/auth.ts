import { getAuth } from "@clerk/express";
import { db, adminUsersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";

export function getClerkUserId(req: Request): string | null {
  const auth = getAuth(req);
  const userId =
    (auth?.sessionClaims?.userId as string | undefined) || auth?.userId || null;
  return userId;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const userId = getClerkUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const userId = getClerkUserId(req);
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const [admin] = await db
      .select()
      .from(adminUsersTable)
      .where(eq(adminUsersTable.clerkUserId, userId))
      .limit(1);

    if (!admin) {
      res.status(403).json({ error: "Forbidden: studio admin access required" });
      return;
    }

    next();
  } catch (err) {
    req.log.error({ err }, "Failed to verify studio admin access");
    res.status(500).json({ error: "Internal server error" });
  }
}
