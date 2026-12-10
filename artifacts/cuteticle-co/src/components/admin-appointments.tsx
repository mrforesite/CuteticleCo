import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Calendar as CalendarIcon,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  List,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import {
  getGetAdminSummaryQueryKey,
  getListBookingsQueryKey,
  useCreateAdminBooking,
  useDeleteBooking,
  useGetStudioSettings,
  useListBookings,
  useListServiceCategories,
  useListServices,
  useUpdateBooking,
  type BookingRequest,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  ConfirmDelete,
  Empty,
  Panel,
  Skeletons,
  StatusPill,
} from "@/components/admin-kit";
import { formatDuration, formatMoney } from "@/lib/site";

const BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "rescheduled",
  "completed",
  "cancelled",
  "no_show",
] as const;

const PAYMENT_METHODS = ["Cash", "LINX / Card", "Bank Transfer", "Online", "Other"];

const iconBtn =
  "flex h-9 w-9 items-center justify-center rounded-full border border-border text-espresso/70 hover:border-gold hover:text-espresso transition-colors";

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function AdminAppointmentsSection() {
  const { data: bookings, isLoading } = useListBookings();
  const { data: settings } = useGetStudioSettings();
  const { data: categories } = useListServiceCategories();
  const { data: services } = useListServices({ includeInactive: true });
  const createManual = useCreateAdminBooking();
  const update = useUpdateBooking();
  const del = useDeleteBooking();
  const qc = useQueryClient();
  const { toast } = useToast();

  const currency = settings?.defaultCurrency || "TTD";
  const [view, setView] = useState<"list" | "day" | "week" | "month">("list");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [anchorDate, setAnchorDate] = useState(() => toYmd(new Date()));

  const [createOpen, setCreateOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<BookingRequest | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<BookingRequest | null>(null);

  const [manualForm, setManualForm] = useState({
    clientName: "",
    clientEmail: "",
    clientPhone: "",
    serviceId: "",
    serviceCategory: "Nail Care & Enhancements",
    serviceName: "",
    preferredDate: toYmd(new Date()),
    startTime: "10:00",
    durationMinutes: "60",
    totalPriceAmount: "",
    status: "confirmed",
    notes: "",
    adminNotes: "",
  });

  const [rescheduleForm, setRescheduleForm] = useState({
    preferredDate: "",
    startTime: "",
  });

  const [paymentForm, setPaymentForm] = useState({
    amountPaid: "",
    paymentMethod: "Cash",
    paymentStatus: "paid",
  });

  const inv = () => {
    qc.invalidateQueries({ queryKey: getListBookingsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetAdminSummaryQueryKey() });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (bookings ?? []).filter((b) => {
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.clientName.toLowerCase().includes(q) ||
        b.clientEmail.toLowerCase().includes(q) ||
        (b.clientPhone ?? "").toLowerCase().includes(q) ||
        b.serviceName.toLowerCase().includes(q) ||
        (b.bookingReference ?? "").toLowerCase().includes(q)
      );
    });
  }, [bookings, statusFilter, search]);

  const shiftAnchor = (deltaDays: number) => {
    const [y, m, d] = anchorDate.split("-").map(Number);
    const next = new Date(y, m - 1, d + deltaDays);
    setAnchorDate(toYmd(next));
  };

  const shiftMonth = (deltaMonths: number) => {
    const [y, m] = anchorDate.split("-").map(Number);
    const next = new Date(y, m - 1 + deltaMonths, 1);
    setAnchorDate(toYmd(next));
  };

  const handleManualCreate = (e: FormEvent) => {
    e.preventDefault();
    const chosenService = (services ?? []).find(
      (s) => String(s.id) === manualForm.serviceId,
    );
    createManual.mutate(
      {
        data: {
          clientName: manualForm.clientName.trim(),
          clientEmail: manualForm.clientEmail.trim(),
          clientPhone: manualForm.clientPhone.trim() || null,
          serviceId: chosenService?.id ?? null,
          serviceCategory: chosenService?.category ?? manualForm.serviceCategory,
          serviceName:
            chosenService?.name ?? (manualForm.serviceName.trim() || "Custom Appointment"),
          preferredDate: manualForm.preferredDate,
          startTime: manualForm.startTime || null,
          durationMinutes: Number(manualForm.durationMinutes) || 60,
          totalPriceAmount: manualForm.totalPriceAmount
            ? Number(manualForm.totalPriceAmount)
            : null,
          status: manualForm.status,
          notes: manualForm.notes.trim() || null,
          adminNotes: manualForm.adminNotes.trim() || null,
        },
      },
      {
        onSuccess: () => {
          inv();
          setCreateOpen(false);
          toast({ title: "Appointment created" });
        },
        onError: () =>
          toast({
            title: "Could not create appointment (check for overlapping times)",
            variant: "destructive",
          }),
      },
    );
  };

  const handleRescheduleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    update.mutate(
      {
        id: rescheduleTarget.id,
        data: {
          preferredDate: rescheduleForm.preferredDate,
          startTime: rescheduleForm.startTime || null,
          status: "rescheduled",
        },
      },
      {
        onSuccess: () => {
          inv();
          setRescheduleTarget(null);
          toast({ title: "Appointment rescheduled" });
        },
        onError: () =>
          toast({
            title: "Could not reschedule (time slot may overlap)",
            variant: "destructive",
          }),
      },
    );
  };

  const handlePaymentSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    update.mutate(
      {
        id: paymentTarget.id,
        data: {
          amountPaid: Math.max(0, Number(paymentForm.amountPaid) || 0),
          paymentMethod: paymentForm.paymentMethod,
          paymentStatus: paymentForm.paymentStatus,
        },
      },
      {
        onSuccess: () => {
          inv();
          setPaymentTarget(null);
          toast({ title: "Payment recorded" });
        },
      },
    );
  };

  // Week range calculation (Sun-Sat around anchorDate)
  const weekDays = useMemo(() => {
    const [y, m, d] = anchorDate.split("-").map(Number);
    const base = new Date(y, m - 1, d);
    const start = new Date(base);
    start.setDate(base.getDate() - base.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(start);
      dt.setDate(start.getDate() + i);
      return { ymd: toYmd(dt), date: dt };
    });
  }, [anchorDate]);

  // Month grid cells
  const monthCells = useMemo(() => {
    const [y, m] = anchorDate.split("-").map(Number);
    const firstDow = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const cells: Array<{ ymd: string; day: number } | null> = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ ymd: toYmd(new Date(y, m - 1, d)), day: d });
    }
    return cells;
  }, [anchorDate]);

  return (
    <Panel
      eyebrow="Schedule & Calendar"
      title="Appointments"
      action={
        <button
          type="button"
          className="btn-primary !py-2.5 text-xs"
          onClick={() => setCreateOpen(true)}
          data-testid="button-create-manual-appointment"
        >
          <Plus size={14} /> New appointment
        </button>
      }
    >
      {/* View Switcher + Search */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["list", "List", List],
              ["day", "Day", CalendarIcon],
              ["week", "Week", CalendarIcon],
              ["month", "Month", CalendarIcon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className="chip inline-flex items-center gap-1.5"
              data-active={view === id}
              onClick={() => setView(id)}
              data-testid={`button-view-${id}`}
            >
              <Icon size={12} /> {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search
            size={14}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-taupe"
          />
          <input
            className="field !py-2 !pl-9 text-xs"
            placeholder="Search client, service, ref..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Status filter pills */}
      <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto pb-1">
        {["all", ...BOOKING_STATUSES].map((st) => (
          <button
            key={st}
            type="button"
            className="chip shrink-0 capitalize"
            data-active={statusFilter === st}
            onClick={() => setStatusFilter(st)}
          >
            {st.replace("_", " ")}
          </button>
        ))}
      </div>

      {isLoading ? (
        <Skeletons />
      ) : view === "list" ? (
        !filtered.length ? (
          <Empty
            title="No appointments match"
            text="New online bookings and manually scheduled appointments will appear here."
          />
        ) : (
          <div className="space-y-4">
            {filtered.map((b) => (
              <AppointmentRowCard
                key={b.id}
                b={b}
                currency={currency}
                onUpdate={(patch) =>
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
                onOpenReschedule={() => {
                  setRescheduleTarget(b);
                  setRescheduleForm({
                    preferredDate: b.preferredDate,
                    startTime: b.startTime ?? "10:00",
                  });
                }}
                onOpenPayment={() => {
                  setPaymentTarget(b);
                  setPaymentForm({
                    amountPaid: String(
                      b.amountPaid > 0
                        ? b.amountPaid
                        : (b.totalPriceAmount ?? ""),
                    ),
                    paymentMethod: b.paymentMethod || "Cash",
                    paymentStatus: "paid",
                  });
                }}
                onDelete={() => del.mutate({ id: b.id }, { onSuccess: inv })}
              />
            ))}
          </div>
        )
      ) : view === "day" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-2xl border border-gold/25 bg-ivory/60 px-4 py-3">
            <button
              type="button"
              onClick={() => shiftAnchor(-1)}
              className={iconBtn}
              aria-label="Previous day"
            >
              <ChevronLeft size={15} />
            </button>
            <div className="flex items-center gap-3">
              <input
                type="date"
                className="field !w-auto !py-1.5 text-sm"
                value={anchorDate}
                onChange={(e) => setAnchorDate(e.target.value)}
              />
              <button
                type="button"
                className="text-xs uppercase tracking-wider text-gold"
                onClick={() => setAnchorDate(toYmd(new Date()))}
              >
                Today
              </button>
            </div>
            <button
              type="button"
              onClick={() => shiftAnchor(1)}
              className={iconBtn}
              aria-label="Next day"
            >
              <ChevronRight size={15} />
            </button>
          </div>
          {filtered.filter((b) => b.preferredDate === anchorDate).length === 0 ? (
            <Empty
              title={`No appointments on ${anchorDate}`}
              text="Click New appointment above to schedule a client for this date."
            />
          ) : (
            <div className="space-y-3">
              {filtered
                .filter((b) => b.preferredDate === anchorDate)
                .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""))
                .map((b) => (
                  <AppointmentRowCard
                    key={b.id}
                    b={b}
                    currency={currency}
                    onUpdate={(patch) =>
                      update.mutate({ id: b.id, data: patch }, { onSuccess: inv })
                    }
                    onOpenReschedule={() => {
                      setRescheduleTarget(b);
                      setRescheduleForm({
                        preferredDate: b.preferredDate,
                        startTime: b.startTime ?? "10:00",
                      });
                    }}
                    onOpenPayment={() => {
                      setPaymentTarget(b);
                      setPaymentForm({
                        amountPaid: String(b.amountPaid || b.totalPriceAmount || ""),
                        paymentMethod: b.paymentMethod || "Cash",
                        paymentStatus: "paid",
                      });
                    }}
                    onDelete={() => del.mutate({ id: b.id }, { onSuccess: inv })}
                  />
                ))}
            </div>
          )}
        </div>
      ) : view === "week" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-2xl border border-gold/25 bg-ivory/60 px-4 py-3">
            <button
              type="button"
              onClick={() => shiftAnchor(-7)}
              className={iconBtn}
              aria-label="Previous week"
            >
              <ChevronLeft size={15} />
            </button>
            <p className="font-serif text-lg text-espresso">
              {weekDays[0].ymd} &ndash; {weekDays[6].ymd}
            </p>
            <button
              type="button"
              onClick={() => shiftAnchor(7)}
              className={iconBtn}
              aria-label="Next week"
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
            {weekDays.map(({ ymd, date }) => {
              const dayItems = filtered
                .filter((b) => b.preferredDate === ymd)
                .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
              return (
                <div
                  key={ymd}
                  className="min-h-[140px] rounded-2xl border border-border bg-ivory/40 p-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setAnchorDate(ymd);
                      setView("day");
                    }}
                    className="mb-2 text-left"
                  >
                    <p className="text-[0.65rem] uppercase tracking-wider text-taupe">
                      {date.toLocaleDateString("en-US", { weekday: "short" })}
                    </p>
                    <p className="font-serif text-lg text-espresso">
                      {date.getDate()}
                    </p>
                  </button>
                  <div className="space-y-1.5">
                    {dayItems.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setAnchorDate(ymd);
                          setView("day");
                        }}
                        className="block w-full rounded-lg border border-gold/30 bg-white p-2 text-left text-xs hover:border-gold"
                      >
                        <p className="font-medium text-espresso">
                          {b.preferredTimeWindow}
                        </p>
                        <p className="truncate text-espresso/75">{b.clientName}</p>
                        <p className="truncate text-[0.65rem] text-taupe">
                          {b.serviceName}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-2xl border border-gold/25 bg-ivory/60 px-4 py-3">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className={iconBtn}
              aria-label="Previous month"
            >
              <ChevronLeft size={15} />
            </button>
            <p className="font-serif text-lg text-espresso">
              {new Date(
                Number(anchorDate.slice(0, 4)),
                Number(anchorDate.slice(5, 7)) - 1,
                1,
              ).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
            </p>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className={iconBtn}
              aria-label="Next month"
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1.5 text-center text-[0.65rem] uppercase tracking-wider text-taupe">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthCells.map((cell, idx) => {
              if (!cell) return <div key={`m-empty-${idx}`} />;
              const count = filtered.filter(
                (b) => b.preferredDate === cell.ymd,
              ).length;
              return (
                <button
                  key={cell.ymd}
                  type="button"
                  onClick={() => {
                    setAnchorDate(cell.ymd);
                    setView("day");
                  }}
                  className={`flex min-h-[68px] flex-col items-start justify-between rounded-xl border p-2 text-left transition-colors ${
                    count > 0
                      ? "border-gold/45 bg-blush/20 hover:border-gold"
                      : "border-border bg-white hover:border-gold/40"
                  }`}
                >
                  <span className="text-xs font-medium text-espresso">
                    {cell.day}
                  </span>
                  {count > 0 && (
                    <span className="rounded-full bg-espresso px-2 py-0.5 text-[0.62rem] text-ivory">
                      {count} appt{count > 1 ? "s" : ""}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Manual Appointment Creation Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-2xl border-gold/30 bg-ivory sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              Schedule appointment manually
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleManualCreate} className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="field-label">Client name *</label>
              <input
                required
                className="field"
                value={manualForm.clientName}
                onChange={(e) =>
                  setManualForm({ ...manualForm, clientName: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Client email *</label>
              <input
                required
                type="email"
                className="field"
                value={manualForm.clientEmail}
                onChange={(e) =>
                  setManualForm({ ...manualForm, clientEmail: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Phone / WhatsApp</label>
              <input
                className="field"
                value={manualForm.clientPhone}
                onChange={(e) =>
                  setManualForm({ ...manualForm, clientPhone: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Initial status</label>
              <select
                className="field capitalize"
                value={manualForm.status}
                onChange={(e) =>
                  setManualForm({ ...manualForm, status: e.target.value })
                }
              >
                {BOOKING_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st.replace("_", " ")}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Select service (optional)</label>
              <select
                className="field"
                value={manualForm.serviceId}
                onChange={(e) => {
                  const s = (services ?? []).find(
                    (x) => String(x.id) === e.target.value,
                  );
                  setManualForm({
                    ...manualForm,
                    serviceId: e.target.value,
                    serviceCategory: s?.category ?? manualForm.serviceCategory,
                    serviceName: s?.name ?? manualForm.serviceName,
                    durationMinutes: s?.durationMinutes
                      ? String(s.durationMinutes)
                      : manualForm.durationMinutes,
                    totalPriceAmount: s?.priceAmount
                      ? String(s.priceAmount)
                      : manualForm.totalPriceAmount,
                  });
                }}
              >
                <option value="">Custom / manual service entry</option>
                {(services ?? []).map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name} ({s.category})
                  </option>
                ))}
              </select>
            </div>
            {!manualForm.serviceId && (
              <>
                <div>
                  <label className="field-label">Category *</label>
                  <select
                    className="field"
                    value={manualForm.serviceCategory}
                    onChange={(e) =>
                      setManualForm({
                        ...manualForm,
                        serviceCategory: e.target.value,
                      })
                    }
                  >
                    {(categories ?? []).map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Service name *</label>
                  <input
                    required
                    className="field"
                    value={manualForm.serviceName}
                    onChange={(e) =>
                      setManualForm({
                        ...manualForm,
                        serviceName: e.target.value,
                      })
                    }
                  />
                </div>
              </>
            )}
            <div>
              <label className="field-label">Date *</label>
              <input
                required
                type="date"
                className="field"
                value={manualForm.preferredDate}
                onChange={(e) =>
                  setManualForm({ ...manualForm, preferredDate: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Start time *</label>
              <input
                required
                type="time"
                className="field"
                value={manualForm.startTime}
                onChange={(e) =>
                  setManualForm({ ...manualForm, startTime: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Duration (min)</label>
              <input
                type="number"
                min="15"
                className="field"
                value={manualForm.durationMinutes}
                onChange={(e) =>
                  setManualForm({
                    ...manualForm,
                    durationMinutes: e.target.value,
                  })
                }
              />
            </div>
            <div>
              <label className="field-label">Estimated price ({currency})</label>
              <input
                type="number"
                min="0"
                step="0.01"
                className="field"
                value={manualForm.totalPriceAmount}
                onChange={(e) =>
                  setManualForm({
                    ...manualForm,
                    totalPriceAmount: e.target.value,
                  })
                }
              />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Private admin notes</label>
              <textarea
                rows={2}
                className="field resize-none"
                value={manualForm.adminNotes}
                onChange={(e) =>
                  setManualForm({ ...manualForm, adminNotes: e.target.value })
                }
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={createManual.isPending}
                className="btn-primary"
              >
                {createManual.isPending ? "Saving..." : "Create appointment"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reschedule Modal */}
      <Dialog
        open={rescheduleTarget !== null}
        onOpenChange={(o) => !o && setRescheduleTarget(null)}
      >
        <DialogContent className="rounded-2xl border-gold/30 bg-ivory sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              Reschedule appointment
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRescheduleSubmit} className="space-y-4">
            <div>
              <label className="field-label">New date</label>
              <input
                required
                type="date"
                className="field"
                value={rescheduleForm.preferredDate}
                onChange={(e) =>
                  setRescheduleForm({
                    ...rescheduleForm,
                    preferredDate: e.target.value,
                  })
                }
              />
            </div>
            <div>
              <label className="field-label">New start time</label>
              <input
                required
                type="time"
                className="field"
                value={rescheduleForm.startTime}
                onChange={(e) =>
                  setRescheduleForm({
                    ...rescheduleForm,
                    startTime: e.target.value,
                  })
                }
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={update.isPending}
                className="btn-primary"
              >
                Save new time
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Payment Modal */}
      <Dialog
        open={paymentTarget !== null}
        onOpenChange={(o) => !o && setPaymentTarget(null)}
      >
        <DialogContent className="rounded-2xl border-gold/30 bg-ivory sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              Record payment received
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handlePaymentSubmit} className="space-y-4">
            <p className="text-xs text-espresso/65">
              Recording a payment updates your actual Recorded Revenue in
              Overview and Reports.
            </p>
            <div>
              <label className="field-label">Amount received ({currency})</label>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                className="field"
                value={paymentForm.amountPaid}
                onChange={(e) =>
                  setPaymentForm({ ...paymentForm, amountPaid: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Payment method</label>
              <select
                className="field"
                value={paymentForm.paymentMethod}
                onChange={(e) =>
                  setPaymentForm({
                    ...paymentForm,
                    paymentMethod: e.target.value,
                  })
                }
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Payment status</label>
              <select
                className="field"
                value={paymentForm.paymentStatus}
                onChange={(e) =>
                  setPaymentForm({
                    ...paymentForm,
                    paymentStatus: e.target.value,
                  })
                }
              >
                <option value="paid">Paid in full</option>
                <option value="partial">Deposit / Partial payment</option>
                <option value="unpaid">Unpaid</option>
              </select>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={update.isPending}
                className="btn-primary"
              >
                Save payment
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function AppointmentRowCard({
  b,
  currency,
  onUpdate,
  onOpenReschedule,
  onOpenPayment,
  onDelete,
}: {
  b: BookingRequest;
  currency: string;
  onUpdate: (patch: { status?: string; adminNotes?: string | null }) => void;
  onOpenReschedule: () => void;
  onOpenPayment: () => void;
  onDelete: () => void;
}) {
  const [notes, setNotes] = useState(b.adminNotes ?? "");
  const phoneDigits = b.clientPhone?.replace(/[^\d]/g, "") || "";

  return (
    <div
      className="rounded-2xl border border-border p-5"
      data-testid={`card-booking-${b.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-serif text-xl text-espresso">{b.clientName}</p>
            {b.bookingReference && (
              <span className="rounded-full bg-ivory px-2.5 py-0.5 text-[0.68rem] text-taupe">
                {b.bookingReference}
              </span>
            )}
            <StatusPill status={b.status} />
          </div>
          <p className="mt-1 text-sm text-espresso/85">
            {b.serviceName} &middot;{" "}
            <span className="text-taupe">{b.serviceCategory}</span>
            {b.durationMinutes ? ` · ${formatDuration(b.durationMinutes)}` : ""}
          </p>
          <p className="mt-1 text-xs text-espresso/65">
            Estimated: {b.priceLabel ?? "Price on request"} &middot;{" "}
            <span className="font-medium text-espresso">
              Recorded paid:{" "}
              {b.amountPaid > 0
                ? formatMoney(b.amountPaid, b.currency || currency)
                : `${b.currency || currency} 0`}
              {b.paymentMethod ? ` (${b.paymentMethod})` : ""}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-espresso/65">
            <span>
              {b.preferredDate} &middot; {b.preferredTimeWindow}
            </span>
            <a
              href={`mailto:${b.clientEmail}`}
              className="inline-flex items-center gap-1 hover:text-gold"
            >
              <Mail size={12} className="text-gold" /> {b.clientEmail}
            </a>
            {b.clientPhone && (
              <>
                <a
                  href={`tel:${b.clientPhone}`}
                  className="inline-flex items-center gap-1 hover:text-gold"
                >
                  <Phone size={12} className="text-gold" /> {b.clientPhone}
                </a>
                {phoneDigits && (
                  <a
                    href={`https://wa.me/${phoneDigits}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-800 hover:underline"
                  >
                    <MessageCircle size={12} /> WhatsApp
                  </a>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {b.status === "pending" && (
            <button
              type="button"
              onClick={() => onUpdate({ status: "confirmed" })}
              className="rounded-full bg-espresso px-3.5 py-1.5 text-[0.7rem] uppercase tracking-wider text-ivory"
            >
              Confirm
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPayment}
            className="btn-ghost !px-3 !py-1.5 text-[0.7rem]"
          >
            <Wallet size={12} /> Record payment
          </button>
          <button
            type="button"
            onClick={onOpenReschedule}
            className="btn-ghost !px-3 !py-1.5 text-[0.7rem]"
          >
            <CalendarClock size={12} /> Reschedule
          </button>
          <ConfirmDelete label={b.clientName} onConfirm={onDelete}>
            <button type="button" className={iconBtn} aria-label="Delete">
              <Trash2 size={13} />
            </button>
          </ConfirmDelete>
        </div>
      </div>

      {b.notes && (
        <p className="mt-3 rounded-xl bg-ivory p-3 text-xs text-espresso/75">
          Guest note: {b.notes}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <select
          className="field !w-auto !py-2 text-xs capitalize"
          value={b.status}
          onChange={(e) => onUpdate({ status: e.target.value })}
        >
          {BOOKING_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st.replace("_", " ")}
            </option>
          ))}
        </select>
        <input
          className="field !py-2 text-xs"
          placeholder="Private administrative note..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <button
          type="button"
          className="btn-ghost !px-4 !py-2 text-xs"
          onClick={() => onUpdate({ adminNotes: notes.trim() || null })}
        >
          Save note
        </button>
      </div>
    </div>
  );
}
