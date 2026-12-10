import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  CalendarOff,
  Clock,
  Mail,
  Phone,
  Plus,
  Settings2,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  getGetAdminSummaryQueryKey,
  getGetStudioSettingsQueryKey,
  getListBlockedTimesQueryKey,
  getListBookingsQueryKey,
  useCreateBlockedTime,
  useDeleteBlockedTime,
  useDeleteBooking,
  useGetStudioSettings,
  useListBlockedTimes,
  useListBookings,
  useUpdateBooking,
  useUpdateStudioSettings,
  type BookingRequest,
  type DailyBreakEntry,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import {
  ConfirmDelete,
  Empty,
  Panel,
  Skeletons,
  StatusPill,
  Toggle,
} from "@/components/admin-kit";
import { DAYS, formatDuration, formatMoney } from "@/lib/site";

const BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "rescheduled",
  "completed",
  "cancelled",
  "no_show",
] as const;

const iconBtn =
  "flex h-9 w-9 items-center justify-center rounded-full border border-border text-espresso/70 hover:border-gold hover:text-espresso transition-colors";

export function AdminBookingsSection() {
  const [subTab, setSubTab] = useState<"appointments" | "controls" | "blocked">(
    "appointments",
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="chip inline-flex items-center gap-2"
          data-active={subTab === "appointments"}
          onClick={() => setSubTab("appointments")}
        >
          <CalendarDays size={13} /> Appointments
        </button>
        <button
          type="button"
          className="chip inline-flex items-center gap-2"
          data-active={subTab === "controls"}
          onClick={() => setSubTab("controls")}
        >
          <Settings2 size={13} /> Booking Controls &amp; Policies
        </button>
        <button
          type="button"
          className="chip inline-flex items-center gap-2"
          data-active={subTab === "blocked"}
          onClick={() => setSubTab("blocked")}
        >
          <CalendarOff size={13} /> Blocked Dates &amp; Breaks
        </button>
      </div>

      {subTab === "appointments" && <AppointmentsList />}
      {subTab === "controls" && <BookingControlsPanel />}
      {subTab === "blocked" && <BlockedDatesAndBreaksPanel />}
    </div>
  );
}

function AppointmentsList() {
  const [filter, setFilter] = useState<string>("all");
  const { data, isLoading } = useListBookings();
  const update = useUpdateBooking();
  const del = useDeleteBooking();
  const qc = useQueryClient();
  const { toast } = useToast();

  const inv = () => {
    qc.invalidateQueries({ queryKey: getListBookingsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetAdminSummaryQueryKey() });
  };

  const list = (data ?? []).filter(
    (b) => filter === "all" || b.status === filter,
  );

  return (
    <Panel eyebrow="Appointments" title="Online bookings & requests">
      <div className="mb-6 flex flex-wrap gap-2">
        {["all", ...BOOKING_STATUSES].map((st) => (
          <button
            key={st}
            type="button"
            className="chip capitalize"
            data-active={filter === st}
            onClick={() => setFilter(st)}
            data-testid={`button-filter-bookings-${st}`}
          >
            {st.replace("_", " ")}
          </button>
        ))}
      </div>

      {isLoading ? (
        <Skeletons />
      ) : !list.length ? (
        <Empty
          title="No appointments here"
          text="Client bookings from your online booking page will appear here."
        />
      ) : (
        <div className="space-y-4">
          {list.map((b) => (
            <BookingCard
              key={b.id}
              b={b}
              onSave={(patch) =>
                update.mutate(
                  { id: b.id, data: patch },
                  {
                    onSuccess: () => {
                      inv();
                      toast({ title: "Appointment updated" });
                    },
                  },
                )
              }
              onDelete={() => del.mutate({ id: b.id }, { onSuccess: inv })}
            />
          ))}
        </div>
      )}
    </Panel>
  );
}

function BookingCard({
  b,
  onSave,
  onDelete,
}: {
  b: BookingRequest;
  onSave: (p: { status?: string; adminNotes?: string | null }) => void;
  onDelete: () => void;
}) {
  const [notes, setNotes] = useState(b.adminNotes ?? "");

  return (
    <div
      className="rounded-2xl border border-border p-5"
      data-testid={`card-booking-${b.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="font-serif text-xl text-espresso">{b.clientName}</p>
            {b.bookingReference && (
              <span className="rounded-full bg-ivory px-2.5 py-0.5 text-[0.68rem] font-medium tracking-wider text-taupe">
                {b.bookingReference}
              </span>
            )}
            <StatusPill status={b.status} />
          </div>
          <p className="mt-1 text-sm text-espresso/80">
            {b.serviceName} &middot;{" "}
            <span className="text-taupe">{b.serviceCategory}</span>
            {b.priceLabel ? ` · ${b.priceLabel}` : ""}
            {b.durationMinutes ? ` · ${formatDuration(b.durationMinutes)}` : ""}
          </p>
          {b.selectedAddons.length > 0 && (
            <p className="mt-1 text-xs text-taupe">
              Add-ons: {b.selectedAddons.map((a) => a.name).join(", ")}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-espresso/65">
            <span className="flex items-center gap-1.5">
              <CalendarDays size={13} className="text-gold" />
              {b.preferredDate} &middot; {b.preferredTimeWindow}
              {b.startTime && b.endTime ? ` (${b.startTime}–${b.endTime})` : ""}
            </span>
            <a
              href={`mailto:${b.clientEmail}`}
              className="flex items-center gap-1.5 hover:text-gold"
            >
              <Mail size={13} className="text-gold" />
              {b.clientEmail}
            </a>
            {b.clientPhone && (
              <a
                href={`tel:${b.clientPhone}`}
                className="flex items-center gap-1.5 hover:text-gold"
              >
                <Phone size={13} className="text-gold" />
                {b.clientPhone}
              </a>
            )}
          </div>
        </div>

        <ConfirmDelete label={b.clientName} onConfirm={onDelete}>
          <button
            type="button"
            className={iconBtn}
            aria-label="Delete booking"
            data-testid={`button-delete-booking-${b.id}`}
          >
            <Trash2 size={14} />
          </button>
        </ConfirmDelete>
      </div>

      {b.depositRequired && (
        <p className="mt-3 text-xs text-espresso/75">
          Deposit:{" "}
          {b.depositAmount
            ? formatMoney(b.depositAmount, b.currency)
            : "Required"}{" "}
          &middot; Payment status: {b.paymentStatus}
        </p>
      )}
      {b.notes && (
        <p className="mt-3 rounded-xl bg-ivory p-3 text-sm text-espresso/75">
          Guest notes: {b.notes}
        </p>
      )}
      {b.rescheduleReason && (
        <p className="mt-2 rounded-xl bg-blush/30 p-3 text-xs text-espresso/80">
          Reschedule note: {b.rescheduleReason}
        </p>
      )}
      {b.cancellationReason && (
        <p className="mt-2 rounded-xl bg-destructive/10 p-3 text-xs text-destructive">
          Cancellation reason: {b.cancellationReason}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <select
          className="field !w-auto !py-2 text-xs capitalize"
          value={b.status}
          onChange={(e) => onSave({ status: e.target.value })}
          data-testid={`select-booking-status-${b.id}`}
        >
          {BOOKING_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st.replace("_", " ")}
            </option>
          ))}
        </select>

        <input
          className="field !py-2 text-xs"
          placeholder="Internal admin note..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <button
          type="button"
          className="btn-ghost !px-4 !py-2 text-xs"
          onClick={() => onSave({ adminNotes: notes || null })}
        >
          Save note
        </button>
      </div>
    </div>
  );
}

function BookingControlsPanel() {
  const { data: s, isLoading } = useGetStudioSettings();
  const update = useUpdateStudioSettings();
  const qc = useQueryClient();
  const { toast } = useToast();
  const initRef = useRef(false);

  const [f, setF] = useState({
    timezone: "America/Port_of_Spain",
    onlineBookingsEnabled: true,
    autoConfirmBookings: false,
    allowCancellationRequests: true,
    allowRescheduleRequests: true,
    emailRemindersEnabled: false,
    depositRequired: false,
    depositPercentage: "",
    depositFixedAmount: "",
    depositInstructions: "",
    bufferMinutes: "15",
    slotIntervalMinutes: "30",
    minBookingNoticeHours: "24",
    cancellationWindowHours: "24",
    maxAdvanceBookingDays: "60",
    paymentGatewayProvider: "paywise",
  });

  useEffect(() => {
    if (!s || initRef.current) return;
    initRef.current = true;
    setF({
      timezone: s.timezone || "America/Port_of_Spain",
      onlineBookingsEnabled: s.onlineBookingsEnabled,
      autoConfirmBookings: s.autoConfirmBookings,
      allowCancellationRequests: s.allowCancellationRequests,
      allowRescheduleRequests: s.allowRescheduleRequests,
      emailRemindersEnabled: s.emailRemindersEnabled,
      depositRequired: s.depositRequired,
      depositPercentage: s.depositPercentage ? String(s.depositPercentage) : "",
      depositFixedAmount: s.depositFixedAmount ? String(s.depositFixedAmount) : "",
      depositInstructions: s.depositInstructions ?? "",
      bufferMinutes: String(s.bufferMinutes ?? 15),
      slotIntervalMinutes: String(s.slotIntervalMinutes ?? 30),
      minBookingNoticeHours: String(s.minBookingNoticeHours ?? 24),
      cancellationWindowHours: String(s.cancellationWindowHours ?? 24),
      maxAdvanceBookingDays: String(s.maxAdvanceBookingDays ?? 60),
      paymentGatewayProvider: s.paymentGatewayProvider || "paywise",
    });
  }, [s]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate(
      {
        data: {
          timezone: f.timezone.trim() || "America/Port_of_Spain",
          onlineBookingsEnabled: f.onlineBookingsEnabled,
          autoConfirmBookings: f.autoConfirmBookings,
          allowCancellationRequests: f.allowCancellationRequests,
          allowRescheduleRequests: f.allowRescheduleRequests,
          emailRemindersEnabled: f.emailRemindersEnabled,
          depositRequired: f.depositRequired,
          depositPercentage: f.depositPercentage
            ? Number(f.depositPercentage)
            : null,
          depositFixedAmount: f.depositFixedAmount
            ? Number(f.depositFixedAmount)
            : null,
          depositInstructions: f.depositInstructions.trim() || null,
          bufferMinutes: Math.max(0, Number(f.bufferMinutes) || 0),
          slotIntervalMinutes: Math.max(10, Number(f.slotIntervalMinutes) || 30),
          minBookingNoticeHours: Math.max(0, Number(f.minBookingNoticeHours) || 0),
          cancellationWindowHours: Math.max(
            0,
            Number(f.cancellationWindowHours) || 0,
          ),
          maxAdvanceBookingDays: Math.max(
            1,
            Number(f.maxAdvanceBookingDays) || 60,
          ),
          paymentGatewayProvider: f.paymentGatewayProvider || null,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetStudioSettingsQueryKey() });
          toast({ title: "Booking controls saved" });
        },
        onError: () =>
          toast({ title: "Could not save settings", variant: "destructive" }),
      },
    );
  };

  if (isLoading) return <Skeletons />;

  return (
    <form onSubmit={submit} className="space-y-6">
      <Panel eyebrow="Booking Controls" title="Feature toggles">
        <div className="grid gap-4 sm:grid-cols-2">
          <Toggle
            checked={f.onlineBookingsEnabled}
            onChange={(v) => setF({ ...f, onlineBookingsEnabled: v })}
            label="Enable online bookings"
          />
          <Toggle
            checked={f.autoConfirmBookings}
            onChange={(v) => setF({ ...f, autoConfirmBookings: v })}
            label="Automatic confirmation (off = manual approval)"
          />
          <Toggle
            checked={f.allowCancellationRequests}
            onChange={(v) => setF({ ...f, allowCancellationRequests: v })}
            label="Allow guest cancellation requests"
          />
          <Toggle
            checked={f.allowRescheduleRequests}
            onChange={(v) => setF({ ...f, allowRescheduleRequests: v })}
            label="Allow guest rescheduling requests"
          />
          <Toggle
            checked={f.emailRemindersEnabled}
            onChange={(v) => setF({ ...f, emailRemindersEnabled: v })}
            label="Enable email reminders (when email is configured)"
          />
          <Toggle
            checked={f.depositRequired}
            onChange={(v) => setF({ ...f, depositRequired: v })}
            label="Require booking deposit"
          />
        </div>
      </Panel>

      <Panel eyebrow="Scheduling Rules" title="Timing, notice & timezone">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="field-label">Business timezone</label>
            <input
              className="field"
              value={f.timezone}
              onChange={(e) => setF({ ...f, timezone: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">Buffer between appointments (min)</label>
            <input
              type="number"
              min="0"
              className="field"
              value={f.bufferMinutes}
              onChange={(e) => setF({ ...f, bufferMinutes: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">Time slot interval (min)</label>
            <input
              type="number"
              min="10"
              className="field"
              value={f.slotIntervalMinutes}
              onChange={(e) =>
                setF({ ...f, slotIntervalMinutes: e.target.value })
              }
            />
          </div>
          <div>
            <label className="field-label">Minimum booking notice (hours)</label>
            <input
              type="number"
              min="0"
              className="field"
              value={f.minBookingNoticeHours}
              onChange={(e) =>
                setF({ ...f, minBookingNoticeHours: e.target.value })
              }
            />
          </div>
          <div>
            <label className="field-label">Cancellation window (hours)</label>
            <input
              type="number"
              min="0"
              className="field"
              value={f.cancellationWindowHours}
              onChange={(e) =>
                setF({ ...f, cancellationWindowHours: e.target.value })
              }
            />
          </div>
          <div>
            <label className="field-label">Max advance booking (days)</label>
            <input
              type="number"
              min="1"
              className="field"
              value={f.maxAdvanceBookingDays}
              onChange={(e) =>
                setF({ ...f, maxAdvanceBookingDays: e.target.value })
              }
            />
          </div>
        </div>
      </Panel>

      {f.depositRequired && (
        <Panel eyebrow="Deposit Policy" title="Deposit configuration">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="field-label">Deposit percentage (%)</label>
              <input
                type="number"
                min="1"
                max="100"
                className="field"
                placeholder="e.g. 25"
                value={f.depositPercentage}
                onChange={(e) =>
                  setF({ ...f, depositPercentage: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">
                Or fixed deposit amount ({s?.defaultCurrency || "TTD"})
              </label>
              <input
                type="number"
                min="1"
                step="0.01"
                className="field"
                placeholder="Overrides percentage if set"
                value={f.depositFixedAmount}
                onChange={(e) =>
                  setF({ ...f, depositFixedAmount: e.target.value })
                }
              />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Deposit instructions</label>
              <textarea
                rows={3}
                className="field resize-none"
                placeholder="Explain how clients submit their deposit once their booking is reviewed."
                value={f.depositInstructions}
                onChange={(e) =>
                  setF({ ...f, depositInstructions: e.target.value })
                }
              />
            </div>
          </div>
        </Panel>
      )}

      <Panel eyebrow="Payment Gateway" title="Online payment integration">
        <div className="flex items-start gap-3 rounded-2xl border border-gold/25 bg-ivory/70 p-4 text-sm text-espresso/80">
          <ShieldAlert size={18} className="mt-0.5 shrink-0 text-gold" />
          <div>
            <p className="font-medium text-espresso">
              Online payments are disabled
            </p>
            <p className="mt-1 text-xs leading-relaxed text-espresso/65">
              A payment adapter interface is ready for PayWise or another
              approved Trinidad &amp; Tobago gateway. Online card checkout stays
              disabled until verified merchant credentials are configured and
              tested.
            </p>
          </div>
        </div>
      </Panel>

      <div className="flex justify-end">
        <button
          type="submit"
          className="btn-primary"
          disabled={update.isPending}
          data-testid="button-save-booking-controls"
        >
          {update.isPending ? "Saving..." : "Save booking controls"}
        </button>
      </div>
    </form>
  );
}

function BlockedDatesAndBreaksPanel() {
  const { data: blocked, isLoading } = useListBlockedTimes();
  const { data: settings } = useGetStudioSettings();
  const createBlock = useCreateBlockedTime();
  const deleteBlock = useDeleteBlockedTime();
  const updateSettings = useUpdateStudioSettings();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [blockForm, setBlockForm] = useState({
    date: "",
    fullDay: true,
    startTime: "12:00",
    endTime: "13:00",
    reason: "",
  });

  const [breaks, setBreaks] = useState<DailyBreakEntry[]>([]);
  const initBreaks = useRef(false);

  useEffect(() => {
    if (!settings || initBreaks.current) return;
    initBreaks.current = true;
    setBreaks(settings.dailyBreaks ?? []);
  }, [settings]);

  const addBlock = (e: FormEvent) => {
    e.preventDefault();
    if (!blockForm.date) return;
    createBlock.mutate(
      {
        data: {
          date: blockForm.date,
          startTime: blockForm.fullDay ? null : blockForm.startTime,
          endTime: blockForm.fullDay ? null : blockForm.endTime,
          reason: blockForm.reason.trim() || null,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListBlockedTimesQueryKey() });
          setBlockForm({
            date: "",
            fullDay: true,
            startTime: "12:00",
            endTime: "13:00",
            reason: "",
          });
          toast({ title: "Blocked date added" });
        },
      },
    );
  };

  const saveBreaks = () => {
    updateSettings.mutate(
      { data: { dailyBreaks: breaks } },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetStudioSettingsQueryKey() });
          toast({ title: "Daily breaks saved" });
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <Panel eyebrow="Availability" title="Blocked dates & time off">
        <form onSubmit={addBlock} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="field-label">Date</label>
            <input
              required
              type="date"
              className="field"
              value={blockForm.date}
              onChange={(e) =>
                setBlockForm({ ...blockForm, date: e.target.value })
              }
            />
          </div>
          <div className="flex items-end pb-3">
            <Toggle
              checked={blockForm.fullDay}
              onChange={(v) => setBlockForm({ ...blockForm, fullDay: v })}
              label="Full day"
            />
          </div>
          {!blockForm.fullDay && (
            <>
              <div>
                <label className="field-label">Start time</label>
                <input
                  type="time"
                  className="field"
                  value={blockForm.startTime}
                  onChange={(e) =>
                    setBlockForm({ ...blockForm, startTime: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="field-label">End time</label>
                <input
                  type="time"
                  className="field"
                  value={blockForm.endTime}
                  onChange={(e) =>
                    setBlockForm({ ...blockForm, endTime: e.target.value })
                  }
                />
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <label className="field-label">Reason (optional)</label>
            <input
              className="field"
              placeholder="e.g. Public holiday, personal appointment"
              value={blockForm.reason}
              onChange={(e) =>
                setBlockForm({ ...blockForm, reason: e.target.value })
              }
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="btn-primary w-full justify-center"
              disabled={createBlock.isPending}
            >
              <Plus size={14} /> Block time
            </button>
          </div>
        </form>

        <div className="mt-6">
          {isLoading ? (
            <Skeletons n={2} />
          ) : !blocked?.length ? (
            <p className="text-sm text-espresso/60">No blocked dates scheduled.</p>
          ) : (
            <div className="divide-y divide-border rounded-2xl border border-border">
              {blocked.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 p-4 text-sm"
                >
                  <div>
                    <p className="font-medium text-espresso">
                      {b.date}{" "}
                      <span className="font-normal text-taupe">
                        {b.startTime && b.endTime
                          ? `· ${b.startTime}–${b.endTime}`
                          : "· Full day"}
                      </span>
                    </p>
                    {b.reason && (
                      <p className="text-xs text-espresso/60">{b.reason}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    className={iconBtn}
                    onClick={() =>
                      deleteBlock.mutate(
                        { id: b.id },
                        {
                          onSuccess: () =>
                            qc.invalidateQueries({
                              queryKey: getListBlockedTimesQueryKey(),
                            }),
                        },
                      )
                    }
                    aria-label="Remove block"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Panel>

      <Panel
        eyebrow="Recurring Breaks"
        title="Daily studio breaks"
        action={
          <button
            type="button"
            className="btn-ghost !py-2 text-xs"
            onClick={() =>
              setBreaks([
                ...breaks,
                { day: "All", startTime: "12:00", endTime: "13:00", label: "Lunch break" },
              ])
            }
          >
            <Plus size={13} /> Add break
          </button>
        }
      >
        {breaks.length === 0 ? (
          <p className="text-sm text-espresso/60">
            No recurring breaks configured. Add one if you block off lunch or
            sanitizing windows on working days.
          </p>
        ) : (
          <div className="space-y-3">
            {breaks.map((br, idx) => (
              <div
                key={idx}
                className="grid items-center gap-2 sm:grid-cols-[1fr_8rem_8rem_1fr_auto]"
              >
                <select
                  className="field !py-2 text-sm"
                  value={br.day}
                  onChange={(e) => {
                    const next = [...breaks];
                    next[idx] = { ...br, day: e.target.value };
                    setBreaks(next);
                  }}
                >
                  <option value="All">Every working day</option>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  type="time"
                  className="field !py-2 text-sm"
                  value={br.startTime}
                  onChange={(e) => {
                    const next = [...breaks];
                    next[idx] = { ...br, startTime: e.target.value };
                    setBreaks(next);
                  }}
                />
                <input
                  type="time"
                  className="field !py-2 text-sm"
                  value={br.endTime}
                  onChange={(e) => {
                    const next = [...breaks];
                    next[idx] = { ...br, endTime: e.target.value };
                    setBreaks(next);
                  }}
                />
                <input
                  className="field !py-2 text-sm"
                  placeholder="Label (optional)"
                  value={br.label ?? ""}
                  onChange={(e) => {
                    const next = [...breaks];
                    next[idx] = { ...br, label: e.target.value || null };
                    setBreaks(next);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setBreaks(breaks.filter((_, j) => j !== idx))}
                  className={iconBtn}
                  aria-label="Remove break"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={saveBreaks}
            disabled={updateSettings.isPending}
            className="btn-primary !py-2.5 text-xs"
          >
            <Clock size={13} /> Save breaks
          </button>
        </div>
      </Panel>
    </div>
  );
}
