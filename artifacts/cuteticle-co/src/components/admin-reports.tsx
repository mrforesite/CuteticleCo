import { useState } from "react";
import { Download } from "lucide-react";
import { useGetAdminReports } from "@workspace/api-client-react";
import { Panel, Skeletons } from "@/components/admin-kit";
import { BASE, formatMoney } from "@/lib/site";

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function AdminReportsSection() {
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const [from, setFrom] = useState(toYmd(monthStart));
  const [to, setTo] = useState(toYmd(today));

  const { data: report, isLoading } = useGetAdminReports({ from, to });

  const setPreset = (days: number | "month") => {
    const end = new Date();
    const start =
      days === "month"
        ? new Date(end.getFullYear(), end.getMonth(), 1)
        : new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
    setFrom(toYmd(start));
    setTo(toYmd(end));
  };

  const currency = report?.currency || "TTD";
  const fmt = (n: number) =>
    n > 0 ? formatMoney(n, currency) ?? `${currency} 0` : `${currency} 0`;

  const csvUrl = `${BASE}/api/admin/reports/export.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

  return (
    <div className="space-y-6">
      <Panel
        eyebrow="Business Analytics"
        title="Reports & CSV export"
        action={
          <a
            href={csvUrl}
            download
            className="btn-primary !py-2.5 text-xs"
            data-testid="link-export-csv"
          >
            <Download size={14} /> Export CSV
          </a>
        }
      >
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="field-label">From</label>
            <input
              type="date"
              className="field !py-2"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">To</label>
            <input
              type="date"
              className="field !py-2"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPreset(7)}
              className="chip"
            >
              Last 7 days
            </button>
            <button
              type="button"
              onClick={() => setPreset("month")}
              className="chip"
            >
              This month
            </button>
            <button
              type="button"
              onClick={() => setPreset(30)}
              className="chip"
            >
              Last 30 days
            </button>
          </div>
        </div>
      </Panel>

      {isLoading || !report ? (
        <Skeletons n={3} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Total bookings", report.totalAppointments],
              ["Completed", report.completedCount],
              ["Cancelled", report.cancelledCount],
              ["No-shows", report.noShowCount],
              ["New clients", report.newCustomersCount],
              ["Returning clients", report.returningCustomersCount],
            ].map(([label, value]) => (
              <div
                key={String(label)}
                className="rounded-2xl border border-gold/25 bg-white p-4"
              >
                <p className="font-serif text-3xl text-espresso">{value}</p>
                <p className="mt-1 text-[0.65rem] uppercase tracking-[0.15em] text-taupe">
                  {label}
                </p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-gold/25 bg-white p-6">
              <p className="eyebrow">Estimated Booked Value</p>
              <p className="mt-2 font-serif text-3xl text-espresso">
                {fmt(report.estimatedRevenue)}
              </p>
              <p className="mt-1 text-xs text-espresso/60">
                Value of non-cancelled appointments in this date range.
              </p>
            </div>
            <div className="rounded-2xl border border-gold/40 bg-blush/25 p-6">
              <p className="eyebrow">Recorded Revenue</p>
              <p className="mt-2 font-serif text-3xl text-espresso">
                {fmt(report.recordedRevenue)}
              </p>
              <p className="mt-1 text-xs text-espresso/70">
                Actual payments recorded as received in this date range.
              </p>
            </div>
          </div>

          <Panel eyebrow="Service Demand" title="Most popular services">
            {report.popularServices.length === 0 ? (
              <p className="text-sm text-espresso/60">
                No appointments in this date range yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-[0.68rem] uppercase tracking-[0.16em] text-taupe">
                    <tr>
                      <th className="py-3 pr-4">Service</th>
                      <th className="py-3 pr-4">Category</th>
                      <th className="py-3 pr-4">Bookings</th>
                      <th className="py-3 text-right">Recorded Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {report.popularServices.map((s) => (
                      <tr key={`${s.category}-${s.serviceName}`}>
                        <td className="py-3 pr-4 font-medium text-espresso">
                          {s.serviceName}
                        </td>
                        <td className="py-3 pr-4 text-espresso/70">
                          {s.category}
                        </td>
                        <td className="py-3 pr-4 text-espresso">{s.count}</td>
                        <td className="py-3 text-right text-espresso">
                          {fmt(s.recordedRevenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
