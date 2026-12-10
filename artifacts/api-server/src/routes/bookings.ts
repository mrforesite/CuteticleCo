import {
  CreateBookingBody,
  CreateBookingResponse,
  DeleteBookingParams,
  DeleteBookingResponse,
  ListBookingsQueryParams,
  ListBookingsResponse,
  UpdateBookingBody,
  UpdateBookingParams,
  UpdateBookingResponse,
} from "@workspace/api-zod";
import { bookingRequestsTable, db } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

export function formatBooking(row: typeof bookingRequestsTable.$inferSelect) {
  return {
    id: row.id,
    clientName: row.clientName,
    clientEmail: row.clientEmail,
    clientPhone: row.clientPhone ?? null,
    serviceId: row.serviceId ?? null,
    serviceCategory: row.serviceCategory,
    serviceName: row.serviceName,
    preferredDate: row.preferredDate,
    preferredTimeWindow: row.preferredTimeWindow,
    notes: row.notes ?? null,
    status: row.status,
    adminNotes: row.adminNotes ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/bookings", requireAdmin, async (req: Request, res: Response) => {
  try {
    const queryParsed = ListBookingsQueryParams.safeParse(req.query);
    const status = queryParsed.success ? queryParsed.data.status : undefined;

    const rows = status
      ? await db
          .select()
          .from(bookingRequestsTable)
          .where(eq(bookingRequestsTable.status, status))
          .orderBy(desc(bookingRequestsTable.createdAt))
      : await db
          .select()
          .from(bookingRequestsTable)
          .orderBy(desc(bookingRequestsTable.createdAt));

    res.json(ListBookingsResponse.parse(rows.map(formatBooking)));
  } catch (err) {
    req.log.error({ err }, "Error listing booking requests");
    res.status(500).json({ error: "Failed to load booking requests" });
  }
});

router.post("/bookings", async (req: Request, res: Response) => {
  try {
    const parsed = CreateBookingBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please complete all required booking fields" });
      return;
    }

    const [created] = await db
      .insert(bookingRequestsTable)
      .values({
        clientName: parsed.data.clientName,
        clientEmail: parsed.data.clientEmail,
        clientPhone: parsed.data.clientPhone ?? null,
        serviceId: parsed.data.serviceId ?? null,
        serviceCategory: parsed.data.serviceCategory,
        serviceName: parsed.data.serviceName,
        preferredDate: parsed.data.preferredDate,
        preferredTimeWindow: parsed.data.preferredTimeWindow,
        notes: parsed.data.notes ?? null,
        status: "pending",
      })
      .returning();

    res.status(201).json(CreateBookingResponse.parse(formatBooking(created)));
  } catch (err) {
    req.log.error({ err }, "Error creating booking request");
    res.status(500).json({ error: "Failed to submit booking request" });
  }
});

router.patch("/bookings/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = UpdateBookingParams.safeParse(req.params);
    const bodyParsed = UpdateBookingBody.safeParse(req.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      res.status(400).json({ error: "Invalid booking update" });
      return;
    }

    const [updated] = await db
      .update(bookingRequestsTable)
      .set(bodyParsed.data)
      .where(eq(bookingRequestsTable.id, paramsParsed.data.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Booking request not found" });
      return;
    }

    res.json(UpdateBookingResponse.parse(formatBooking(updated)));
  } catch (err) {
    req.log.error({ err }, "Error updating booking request");
    res.status(500).json({ error: "Failed to update booking request" });
  }
});

router.delete("/bookings/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const paramsParsed = DeleteBookingParams.safeParse(req.params);
    if (!paramsParsed.success) {
      res.status(400).json({ error: "Invalid booking ID" });
      return;
    }

    const [deleted] = await db
      .delete(bookingRequestsTable)
      .where(eq(bookingRequestsTable.id, paramsParsed.data.id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Booking request not found" });
      return;
    }

    res.json(DeleteBookingResponse.parse({ deleted: true, id: deleted.id }));
  } catch (err) {
    req.log.error({ err }, "Error deleting booking request");
    res.status(500).json({ error: "Failed to delete booking request" });
  }
});

export default router;
