import {
  CreateClientBody,
  CreateClientResponse,
  DeleteClientParams,
  DeleteClientResponse,
  GetClientParams,
  GetClientResponse,
  ListClientsResponse,
  UpdateClientBody,
  UpdateClientParams,
  UpdateClientResponse,
} from "@workspace/api-zod";
import { bookingRequestsTable, clientsTable, db } from "@workspace/db";
import { desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { recordAuditLog } from "../lib/auditLog";
import { requireAdmin } from "../middlewares/auth";
import { formatBooking } from "./bookings";

const router: IRouter = Router();

export async function upsertClientForBooking(params: {
  name: string;
  email: string;
  phone?: string | null;
}): Promise<number | null> {
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!normalizedEmail) return null;

  const [existing] = await db
    .select()
    .from(clientsTable)
    .where(sql`lower(${clientsTable.email}) = ${normalizedEmail}`)
    .limit(1);

  if (existing) {
    if (params.phone && !existing.phone) {
      await db
        .update(clientsTable)
        .set({ phone: params.phone.trim(), updatedAt: new Date() })
        .where(eq(clientsTable.id, existing.id));
    }
    return existing.id;
  }

  const [created] = await db
    .insert(clientsTable)
    .values({
      name: params.name.trim(),
      email: normalizedEmail,
      phone: params.phone?.trim() || null,
    })
    .returning();

  return created.id;
}

function buildClientProfile(
  row: typeof clientsTable.$inferSelect,
  bookings: (typeof bookingRequestsTable.$inferSelect)[],
) {
  const matched = bookings.filter(
    (b) =>
      b.clientId === row.id ||
      b.clientEmail.toLowerCase() === row.email.toLowerCase(),
  );
  const completedCount = matched.filter((b) => b.status === "completed").length;
  const recordedSpend =
    Math.round(
      matched.reduce((sum, b) => sum + Number(b.amountPaid || 0), 0) * 100,
    ) / 100;
  const sortedDates = matched
    .map((b) => b.preferredDate)
    .filter(Boolean)
    .sort()
    .reverse();

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone ?? null,
    preferredContactMethod: row.preferredContactMethod || "email",
    emailOptIn: row.emailOptIn,
    whatsappOptIn: row.whatsappOptIn,
    smsOptIn: row.smsOptIn,
    privateNotes: row.privateNotes ?? null,
    appointmentCount: matched.length,
    completedCount,
    recordedSpend,
    lastAppointmentDate: sortedDates[0] ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/admin/clients", requireAdmin, async (req: Request, res: Response) => {
  try {
    const [clients, bookings] = await Promise.all([
      db.select().from(clientsTable).orderBy(desc(clientsTable.createdAt)),
      db.select().from(bookingRequestsTable),
    ]);

    res.json(
      ListClientsResponse.parse(
        clients.map((c) => buildClientProfile(c, bookings)),
      ),
    );
  } catch (err) {
    req.log.error({ err }, "Error listing clients");
    res.status(500).json({ error: "Failed to load clients" });
  }
});

router.post("/admin/clients", requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = CreateClientBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter a valid client name and email" });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [existing] = await db
      .select()
      .from(clientsTable)
      .where(sql`lower(${clientsTable.email}) = ${email}`)
      .limit(1);
    if (existing) {
      res.status(400).json({ error: "A client with this email already exists." });
      return;
    }

    const [created] = await db
      .insert(clientsTable)
      .values({
        name: parsed.data.name.trim(),
        email,
        phone: parsed.data.phone?.trim() || null,
        preferredContactMethod: parsed.data.preferredContactMethod || "email",
        emailOptIn: parsed.data.emailOptIn ?? true,
        whatsappOptIn: parsed.data.whatsappOptIn ?? false,
        smsOptIn: parsed.data.smsOptIn ?? false,
        privateNotes: parsed.data.privateNotes?.trim() || null,
      })
      .returning();

    await recordAuditLog({
      req,
      action: "client.create",
      entityType: "client",
      entityId: created.id,
      summary: `Created client profile for ${created.name}`,
    });

    const bookings = await db.select().from(bookingRequestsTable);
    res
      .status(201)
      .json(CreateClientResponse.parse(buildClientProfile(created, bookings)));
  } catch (err) {
    req.log.error({ err }, "Error creating client");
    res.status(500).json({ error: "Failed to create client" });
  }
});

router.get(
  "/admin/clients/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = GetClientParams.safeParse(req.params);
      if (!paramsParsed.success) {
        res.status(400).json({ error: "Invalid client ID" });
        return;
      }

      const [client] = await db
        .select()
        .from(clientsTable)
        .where(eq(clientsTable.id, paramsParsed.data.id))
        .limit(1);

      if (!client) {
        res.status(404).json({ error: "Client not found" });
        return;
      }

      const allBookings = await db
        .select()
        .from(bookingRequestsTable)
        .orderBy(desc(bookingRequestsTable.preferredDate), desc(bookingRequestsTable.createdAt));

      const clientBookings = allBookings.filter(
        (b) =>
          b.clientId === client.id ||
          b.clientEmail.toLowerCase() === client.email.toLowerCase(),
      );

      res.json(
        GetClientResponse.parse({
          client: buildClientProfile(client, clientBookings),
          appointments: clientBookings.map((b) => formatBooking(b)),
        }),
      );
    } catch (err) {
      req.log.error({ err }, "Error fetching client detail");
      res.status(500).json({ error: "Failed to load client details" });
    }
  },
);

router.patch(
  "/admin/clients/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = UpdateClientParams.safeParse(req.params);
      const bodyParsed = UpdateClientBody.safeParse(req.body);
      if (!paramsParsed.success || !bodyParsed.success) {
        res.status(400).json({ error: "Invalid client update" });
        return;
      }

      const d = bodyParsed.data;
      const patch: Partial<typeof clientsTable.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (d.name !== undefined) patch.name = d.name.trim();
      if (d.email !== undefined) patch.email = d.email.trim().toLowerCase();
      if (d.phone !== undefined) patch.phone = d.phone?.trim() || null;
      if (d.preferredContactMethod !== undefined)
        patch.preferredContactMethod = d.preferredContactMethod;
      if (d.emailOptIn !== undefined) patch.emailOptIn = d.emailOptIn;
      if (d.whatsappOptIn !== undefined) patch.whatsappOptIn = d.whatsappOptIn;
      if (d.smsOptIn !== undefined) patch.smsOptIn = d.smsOptIn;
      if (d.privateNotes !== undefined)
        patch.privateNotes = d.privateNotes?.trim() || null;

      const [updated] = await db
        .update(clientsTable)
        .set(patch)
        .where(eq(clientsTable.id, paramsParsed.data.id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: "Client not found" });
        return;
      }

      await recordAuditLog({
        req,
        action: "client.update",
        entityType: "client",
        entityId: updated.id,
        summary: `Updated client profile for ${updated.name}`,
      });

      const bookings = await db.select().from(bookingRequestsTable);
      res.json(
        UpdateClientResponse.parse(buildClientProfile(updated, bookings)),
      );
    } catch (err) {
      req.log.error({ err }, "Error updating client");
      res.status(500).json({ error: "Failed to update client" });
    }
  },
);

router.delete(
  "/admin/clients/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const paramsParsed = DeleteClientParams.safeParse(req.params);
      if (!paramsParsed.success) {
        res.status(400).json({ error: "Invalid client ID" });
        return;
      }

      const [deleted] = await db
        .delete(clientsTable)
        .where(eq(clientsTable.id, paramsParsed.data.id))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: "Client not found" });
        return;
      }

      await recordAuditLog({
        req,
        action: "client.delete",
        entityType: "client",
        entityId: deleted.id,
        summary: `Deleted client profile for ${deleted.name}`,
      });

      res.json(DeleteClientResponse.parse({ deleted: true, id: deleted.id }));
    } catch (err) {
      req.log.error({ err }, "Error deleting client");
      res.status(500).json({ error: "Failed to delete client" });
    }
  },
);

export default router;
