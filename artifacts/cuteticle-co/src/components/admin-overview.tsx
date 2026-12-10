import { Link } from "wouter";
import {
  CalendarCheck,
  CalendarClock,
  Check,
  Circle,
  ExternalLink,
  Mail,
  Plus,
  Scissors,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useGetAdminSummary } from "@workspace/api-client-react";
import { Panel, Skeletons, StatusPill } from "@/components/admin-kit";
import { formatMoney } from "@/lib/site";

export function AdminOverview({ go }: { go: (tab: string) => void }) {
  const { data, isLoading } = useGetAdminSummary();
  if (isLoading || !data) return <Skeletons n={4} />;

  const currency = data.currency || "TTD";
  const fmtMoney = (n: number) =>
    n > 0 ? formatMoney(n, currency) ?? `${currency} 0` : `${currency} 0`;

  const metrics = [
    {
      label: "Today's appointments",
      value: data.todayAppointmentsCount,
      tab: "appointments",
    },
    {
      label: "Upcoming appointments",
      value: data.upcomingAppointmentsCount,
      tab: "appointments",
    },
    {
      label: "Pending requests",
      value: data.pendingBookingsCount,
      tab: "appointments",
    },
    {
      label: "Completed appointments",
      value: data.completedBookingsCount,
      tab: "appointments",
    },
    {
      label: "New enquiries",
      value: data.unreadInquiriesCount,
      tab: "enquiries",
    },
  ];

  const checklist = [
    [data.setupChecklist.hasLogo, "Upload your brand logo", "settings"],
    [
      data.setupChecklist.hasContactDetails,
      "Add contact details & studio location",
      "settings",
    ],
    [
      data.setupChecklist.hasBusinessHours,
      "Configure weekly business hours",
      "availability",
    ],
    [
      data.setupChecklist.hasPricing,
      "Publish services & TTD pricing",
      "services",
    ],
    [
      data.setupChecklist.hasReviews,
      "Publish your first client testimonial",
      "content",
    ],
  ] as const;

  return (
    <div className="space-y-6">
      {/* Quick Actions */}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => go("appointments")}
          className="btn-primary !py-2.5 text-xs"
          data-testid="quick-action-appointments"
        >
          <Plus size={14} /> Manage Appointments
        </button>
        <button
          type="button"
          onClick={() => go("services")}
          className="btn-ghost !py-2.5 text-xs"
        >
          <Scissors size={14} /> Services &amp; Pricing
        </button>
        <button
          type="button"
          onClick={() => go("availability")}
          className="btn-ghost !py-2.5 text-xs"
        >
          <CalendarClock size={14} /> Block Dates &amp; Hours
        </button>
        <button
          type="button"
          onClick={() => go("reports")}
          className="btn-ghost !py-2.5 text-xs"
        >
          <TrendingUp size={14} /> View Reports
        </button>
        <Link href="/" className="btn-ghost !py-2.5 text-xs">
          <ExternalLink size={14} /> View Public Site
        </Link>
      </div>

      {/* Core Activity KPIs */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {metrics.map((m) => (
          <button
            key={m.label}
            type="button"
            onClick={() => go(m.tab)}
            className="rounded-2xl border border-gold/25 bg-white p-5 text-left transition-colors hover:border-gold"
          >
            <p className="font-serif text-3xl text-espresso sm:text-4xl">
              {m.value}
            </p>
            <p className="mt-1.5 text-[0.68rem] uppercase tracking-[0.16em] text-taupe">
              {m.label}
            </p>
          </button>
        ))}
      </div>

      {/* Revenue Clarity: Estimated Booked Value vs Recorded Revenue */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-[1.5rem] border border-gold/25 bg-white p-6">
          <div className="flex items-center justify-between">
            <p className="eyebrow">Estimated Booked Revenue</p>
            <CalendarCheck size={18} className="text-gold" />
          </div>
          <p className="mt-3 font-serif text-4xl text-espresso">
            {fmtMoney(data.estimatedBookedRevenue)}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-espresso/60">
            Estimated service value of active and completed appointments. This
            is not money collected yet.
          </p>
        </div>

        <div className="rounded-[1.5rem] border border-gold/40 bg-blush/25 p-6">
          <div className="flex items-center justify-between">
            <p className="eyebrow">Recorded Revenue</p>
            <Wallet size={18} className="text-gold" />
          </div>
          <p className="mt-3 font-serif text-4xl text-espresso">
            {fmtMoney(data.recordedRevenue)}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-espresso/70">
            Actual payments recorded as received in Appointment Management.
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Today's Schedule */}
        <Panel
          eyebrow="Today"
          title="Today's appointments"
          action={
            <button
              type="button"
              onClick={() => go("appointments")}
              className="text-xs uppercase tracking-[0.16em] text-gold hover:text-espresso"
            >
              View calendar
            </button>
          }
        >
          {data.todayAppointments.length === 0 ? (
            <p className="text-sm text-espresso/60">
              No appointments scheduled for today.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {data.todayAppointments.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-espresso">
                      {b.preferredTimeWindow} &middot; {b.clientName}
                    </p>
                    <p className="text-xs text-espresso/60">{b.serviceName}</p>
                  </div>
                  <StatusPill status={b.status} />
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* Setup Checklist */}
        <Panel eyebrow="Studio readiness" title="Setup checklist">
          <ul className="divide-y divide-border">
            {checklist.map(([done, label, tab]) => (
              <li
                key={label}
                className="flex items-center justify-between py-3 text-sm"
              >
                <span
                  className={`flex items-center gap-3 ${
                    done ? "text-espresso/45 line-through" : "text-espresso"
                  }`}
                >
                  {done ? (
                    <Check size={16} className="text-gold" />
                  ) : (
                    <Circle size={16} className="text-gold/50" />
                  )}
                  {label}
                </span>
                {!done && (
                  <button
                    type="button"
                    onClick={() => go(tab)}
                    className="text-xs uppercase tracking-[0.16em] text-gold hover:text-espresso"
                  >
                    Set up
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {/* Recent Enquiries */}
      <Panel
        eyebrow="Messages"
        title="Recent enquiries"
        action={
          <button
            type="button"
            onClick={() => go("enquiries")}
            className="text-xs uppercase tracking-[0.16em] text-gold hover:text-espresso"
          >
            All enquiries
          </button>
        }
      >
        {data.recentInquiries.length === 0 ? (
          <p className="text-sm text-espresso/60">No enquiries yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {data.recentInquiries.map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-espresso">
                    {q.name} &middot; {q.subject}
                  </p>
                  <p className="truncate text-xs text-espresso/60">
                    {q.category} &middot; {q.email}
                  </p>
                </div>
                <StatusPill status={q.status} />
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
