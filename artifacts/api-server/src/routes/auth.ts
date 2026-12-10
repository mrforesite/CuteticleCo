import { clerkClient } from "@clerk/express";
import { ClaimStudioAdminResponse, GetAuthStatusResponse } from "@workspace/api-zod";
import { adminUsersTable, db } from "@workspace/db";
import { eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { getClerkUserId } from "../middlewares/auth";

const router: IRouter = Router();

router.get("/auth/me", async (req: Request, res: Response) => {
  try {
    const userId = getClerkUserId(req);
    const allAdmins = await db.select().from(adminUsersTable).limit(1);
    const hasAnyAdmin = allAdmins.length > 0;

    if (!userId) {
      res.json(
        GetAuthStatusResponse.parse({
          authenticated: false,
          userId: null,
          email: null,
          isAdmin: false,
          hasAnyAdmin,
        }),
      );
      return;
    }

    const [adminRecord] = await db
      .select()
      .from(adminUsersTable)
      .where(eq(adminUsersTable.clerkUserId, userId))
      .limit(1);

    let email: string | null = adminRecord?.email ?? null;
    if (!email) {
      try {
        const user = await clerkClient.users.getUser(userId);
        email = user.primaryEmailAddress?.emailAddress ?? null;
      } catch {
        // Fallback if Clerk user lookup is unavailable
      }
    }

    res.json(
      GetAuthStatusResponse.parse({
        authenticated: true,
        userId,
        email,
        isAdmin: Boolean(adminRecord),
        hasAnyAdmin,
      }),
    );
  } catch (err) {
    req.log.error({ err }, "Failed to fetch auth status");
    res.status(500).json({ error: "Failed to check authentication status" });
  }
});

router.post("/auth/claim-admin", async (req: Request, res: Response) => {
  try {
    const userId = getClerkUserId(req);
    if (!userId) {
      res.status(401).json({ error: "Please sign in first" });
      return;
    }

    const existingAdmins = await db.select().from(adminUsersTable);
    const alreadyThisUser = existingAdmins.find((a) => a.clerkUserId === userId);

    if (alreadyThisUser) {
      res.json(
        ClaimStudioAdminResponse.parse({
          authenticated: true,
          userId,
          email: alreadyThisUser.email,
          isAdmin: true,
          hasAnyAdmin: true,
        }),
      );
      return;
    }

    if (existingAdmins.length > 0) {
      res
        .status(403)
        .json({ error: "Studio admin access has already been claimed" });
      return;
    }

    let email: string | null = null;
    try {
      const user = await clerkClient.users.getUser(userId);
      email = user.primaryEmailAddress?.emailAddress ?? null;
    } catch {
      // Optional metadata
    }

    await db.insert(adminUsersTable).values({
      clerkUserId: userId,
      email,
      role: "admin",
    });

    res.json(
      ClaimStudioAdminResponse.parse({
        authenticated: true,
        userId,
        email,
        isAdmin: true,
        hasAnyAdmin: true,
      }),
    );
  } catch (err) {
    req.log.error({ err }, "Failed to claim studio admin");
    res.status(500).json({ error: "Failed to claim studio admin access" });
  }
});

export default router;
