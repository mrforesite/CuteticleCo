import { useState } from "react";
import { Link, useRoute } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Check,
  Download,
  XCircle,
} from "lucide-react";
import {
  getGetManagedBookingQueryKey,
  useCancelManagedBooking,
  useGetBookingAvailability,
  useGetManagedBooking,
  useRescheduleManagedBooking,
  type AvailableSlot,
} from "@workspace/api-client-react";
import { SiteLayout } from "@/components/site-layout";
import { BookingCalendar } from "@/pages/book";
import { BASE, formatDuration, formatMoney } from "@/lib/site";

export default function ManageBooking() {
  const [, params] = useRoute("/booking/:token");
  const token = params?.token ?? "";
  const qc = useQueryClient();

  const { data, isLoading, isError } = useGetManagedBooking(token, {
    query: { enabled: Boolean(token) },
  });
  const cancelMut = useCancelManagedBooking();
  const rescheduleMut = useRescheduleManagedBooking();

  const [mode, setMode] = useState<"view" | "cancel" | "reschedule">("view");
  const [cancelReason, setCancelReason] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newSlot, setNewSlot] = useState<AvailableSlot | null>(null);
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const booking = data?.booking;
  const { data: availability, isLoading: slotsLoading } =
    useGetBookingAvailability(
      {
        date: newDate,
        serviceId: booking?.serviceId ?? undefined,
        durationMinutes: booking?.durationMinutes ?? 60,
      },
      { query: { enabled: Boolean(mode === "reschedule" && newDate) } },
    );

  const refresh = () => {
    qc.invalidateQueries({ queryKey: getGetManagedBookingQueryKey(token) });
  };

  const handleCancel = () => {
    setActionError(null);
    cancelMut.mutate(
      { token, data: { reason: cancelReason.trim() || null } },
      {
        onSuccess: () => {
          refresh();
          setMode("view");
          setActionSuccess("Your appointment has been cancelled.");
        },
        onError: () =>
          setActionError("Could not cancel this appointment. Please contact the studio."),
      },
    );
  };

  const handleReschedule = () => {
    if (!newDate || !newSlot) return;
    setActionError(null);
    rescheduleMut.mutate(
      {
        token,
        data: {
          preferredDate: newDate,
          startTime: newSlot.startTime,
          reason: rescheduleReason.trim() || null,
        },
      },
      {
        onSuccess: () => {
          refresh();
          setMode("view");
          setNewDate("");
          setNewSlot(null);
          setActionSuccess("Your appointment has been rescheduled.");
        },
        onError: () =>
          setActionError(
            "That time slot is no longer available. Please choose another time.",
          ),
      },
    );
  };

  return (
    <SiteLayout>
      <section className="mx-auto max-w-2xl px-6 py-16 md:py-24">
        {isLoading ? (
          <div className="h-72 animate-pulse rounded-[2rem] bg-linen" />
        ) : isError || !data || !booking ? (
          <div className="rounded-[2rem] border border-gold/25 bg-white p-10 text-center">
            <p className="font-serif text-3xl text-espresso">
              Appointment not found.
            </p>
            <p className="mt-3 text-sm text-espresso/70">
              This management link may be invalid. Please contact the studio if
              you need help with your appointment.
            </p>
            <Link href="/contact" className="btn-primary mt-6">
              Contact Studio
            </Link>
          </div>
        ) : (
          <div className="rounded-[2rem] border border-gold/30 bg-white p-7 sm:p-10">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="eyebrow">
                  Reference: {booking.bookingReference ?? `#${booking.id}`}
                </p>
                <h1 className="mt-2 font-serif text-3xl text-espresso sm:text-4xl">
                  Manage your appointment
                </h1>
              </div>
              <span className="rounded-full border border-gold/35 bg-ivory px-3.5 py-1 text-xs font-medium uppercase tracking-[0.14em] text-espresso">
                {booking.status.replace(/_/g, " ")}
              </span>
            </div>

            {actionSuccess && (
              <div className="mt-5 flex items-center gap-2 rounded-2xl bg-blush/50 px-4 py-3 text-sm text-espresso">
                <Check size={16} className="text-gold" /> {actionSuccess}
              </div>
            )}

            <div className="mt-7 divide-y divide-border rounded-2xl border border-gold/20 bg-ivory/60 px-5 text-sm">
              <Row label="Service" value={booking.serviceName} />
              {booking.selectedAddons.length > 0 && (
                <Row
                  label="Add-ons"
                  value={booking.selectedAddons.map((a) => a.name).join(", ")}
                />
              )}
              <Row label="Date" value={booking.preferredDate} />
              <Row
                label="Time"
                value={`${booking.preferredTimeWindow} (${data.timezone.replace(/_/g, " ")})`}
              />
              {booking.durationMinutes && (
                <Row
                  label="Duration"
                  value={formatDuration(booking.durationMinutes) ?? ""}
                />
              )}
              <Row
                label="Total Price"
                value={booking.priceLabel ?? "Price on request"}
              />
              {booking.depositRequired && (
                <Row
                  label="Deposit"
                  value={
                    booking.depositAmount
                      ? formatMoney(booking.depositAmount, booking.currency) ??
                        "Required"
                      : "Required per studio policy"
                  }
                />
              )}
              <Row label="Guest" value={booking.clientName} />
            </div>

            {data.depositInstructions && booking.depositRequired && (
              <p className="mt-4 rounded-2xl bg-blush/30 p-4 text-xs leading-relaxed text-espresso/80">
                {data.depositInstructions}
              </p>
            )}

            {mode === "view" && (
              <div className="mt-7 space-y-4">
                <div className="flex flex-wrap gap-3">
                  <a
                    href={`${BASE}/api/bookings/manage/${token}/calendar.ics`}
                    download
                    className="btn-ghost !py-2.5 text-xs"
                  >
                    <Download size={14} /> Add to Calendar (.ics)
                  </a>
                  {data.canReschedule && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setActionSuccess(null);
                        setMode("reschedule");
                      }}
                      className="btn-primary !py-2.5 text-xs"
                      data-testid="button-open-reschedule"
                    >
                      <CalendarClock size={14} /> Reschedule
                    </button>
                  )}
                  {data.canCancel && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setActionSuccess(null);
                        setMode("cancel");
                      }}
                      className="btn-ghost !border-destructive/40 !py-2.5 text-xs !text-destructive hover:!bg-destructive/5"
                      data-testid="button-open-cancel"
                    >
                      <XCircle size={14} /> Cancel Appointment
                    </button>
                  )}
                </div>

                {(!data.canCancel || !data.canReschedule) && (
                  <p className="text-xs leading-relaxed text-espresso/60">
                    {data.cancelBlockedReason || data.rescheduleBlockedReason}
                  </p>
                )}
              </div>
            )}

            {mode === "cancel" && (
              <div className="mt-7 space-y-4 rounded-2xl border border-destructive/25 bg-ivory/70 p-5">
                <p className="font-serif text-xl text-espresso">
                  Cancel this appointment?
                </p>
                <div>
                  <label className="field-label">Reason (optional)</label>
                  <textarea
                    rows={2}
                    className="field resize-none"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                  />
                </div>
                {actionError && (
                  <p className="text-sm text-destructive">{actionError}</p>
                )}
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={cancelMut.isPending}
                    className="btn-primary !bg-destructive !text-white"
                    data-testid="button-confirm-cancel"
                  >
                    {cancelMut.isPending
                      ? "Cancelling..."
                      : "Confirm Cancellation"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("view")}
                    className="btn-ghost"
                  >
                    Keep Appointment
                  </button>
                </div>
              </div>
            )}

            {mode === "reschedule" && (
              <div className="mt-7 space-y-5 rounded-2xl border border-gold/25 bg-ivory/50 p-5">
                <p className="font-serif text-xl text-espresso">
                  Choose a new date &amp; time
                </p>
                <BookingCalendar
                  selectedDate={newDate}
                  onSelect={(d) => {
                    setNewDate(d);
                    setNewSlot(null);
                  }}
                />
                {newDate && (
                  <div>
                    <p className="eyebrow mb-2">Available Times</p>
                    {slotsLoading ? (
                      <div className="h-16 animate-pulse rounded-xl bg-linen" />
                    ) : !availability?.slots.length ? (
                      <p className="text-sm text-espresso/70">
                        {availability?.reason || "No slots available on this date."}
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {availability.slots.map((s) => (
                          <button
                            key={s.startTime}
                            type="button"
                            onClick={() => setNewSlot(s)}
                            className={`rounded-xl border px-3 py-2.5 text-sm ${
                              newSlot?.startTime === s.startTime
                                ? "border-espresso bg-espresso text-ivory"
                                : "border-border bg-white text-espresso hover:border-gold"
                            }`}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div>
                  <label className="field-label">Note / Reason (optional)</label>
                  <input
                    className="field"
                    value={rescheduleReason}
                    onChange={(e) => setRescheduleReason(e.target.value)}
                  />
                </div>
                {actionError && (
                  <p className="text-sm text-destructive">{actionError}</p>
                )}
                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={!newDate || !newSlot || rescheduleMut.isPending}
                    onClick={handleReschedule}
                    className="btn-primary disabled:opacity-45"
                    data-testid="button-confirm-reschedule"
                  >
                    {rescheduleMut.isPending
                      ? "Updating..."
                      : "Confirm New Time"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("view")}
                    className="btn-ghost"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </SiteLayout>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col justify-between gap-1 py-3 sm:flex-row">
      <span className="text-taupe">{label}</span>
      <span className="font-medium text-espresso sm:text-right">{value}</span>
    </div>
  );
}
