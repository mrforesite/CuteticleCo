import { useEffect, useState, type FormEvent } from "react";
import {
  Download,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Empty, Panel, Skeletons, StatusPill } from "@/components/admin-kit";
import { BASE } from "@/lib/site";
import { format } from "date-fns";

interface AdminPaymentItem {
  id: number;
  bookingId: number;
  bookingReference: string;
  managementToken: string | null;
  clientName: string;
  clientEmail: string;
  serviceName: string;
  appointmentDate: string;
  bookingStatus: string;
  receiptNumber: string | null;
  provider: string;
  merchantTransactionRef: string;
  paywisePaymentId: string | null;
  amountCents: number;
  currency: string;
  paymentMethod: string;
  status: string;
  verifiedAt: string | null;
  lastReconciledAt: string | null;
  failureReason: string | null;
  createdAt: string;
  events: Array<{
    id: number;
    source: string;
    eventType: string;
    externalStatus: string | null;
    receivedAt: string;
  }>;
  refunds: Array<{
    id: number;
    amountCents: number;
    currency: string;
    status: string;
    reason: string;
    externalRefundRef: string | null;
    createdAt: string;
  }>;
}

const fmtDt = (d?: string | null) => {
  if (!d) return "—";
  try {
    return format(new Date(d), "MMM d, yyyy · h:mm a");
  } catch {
    return d;
  }
};

export function AdminPaymentsSection() {
  const [payments, setPayments] = useState<AdminPaymentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [reconcilingId, setReconcilingId] = useState<number | null>(null);
  const [refundTarget, setRefundTarget] = useState<AdminPaymentItem | null>(null);
  const [refundForm, setRefundForm] = useState({
    amount: "",
    status: "refund_pending",
    reason: "",
    externalRefundRef: "",
    notes: "",
  });
  const { toast } = useToast();

  const load = async () => {
    try {
      const res = await fetch(`${BASE}/api/admin/payments`);
      if (res.ok) {
        const json = (await res.json()) as AdminPaymentItem[];
        setPayments(json);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleReconcile = async (id: number) => {
    setReconcilingId(id);
    try {
      const res = await fetch(`${BASE}/api/admin/payments/${id}/reconcile`, {
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        paymentStatus?: string;
        reason?: string;
      };
      toast({
        title: json.verified
          ? "Payment verified via PayWise — appointment confirmed!"
          : `Reconciled: ${json.paymentStatus || "unverified"}`,
        description: json.reason,
        variant: json.verified ? "default" : "destructive",
      });
      await load();
    } finally {
      setReconcilingId(null);
    }
  };

  const handleRefundSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const amountCents = Math.round(Number(refundForm.amount) * 100);
    if (!Number.isFinite(amountCents) || amountCents <= 0) return;

    const res = await fetch(
      `${BASE}/api/admin/payments/${refundTarget.id}/refunds`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountCents,
          status: refundForm.status,
          reason: refundForm.reason.trim(),
          externalRefundRef: refundForm.externalRefundRef.trim() || null,
          notes: refundForm.notes.trim() || null,
        }),
      },
    );

    if (res.ok) {
      toast({ title: "Refund record updated" });
      setRefundTarget(null);
      await load();
    } else {
      toast({ title: "Could not save refund record", variant: "destructive" });
    }
  };

  const filtered = payments.filter(
    (p) => statusFilter === "all" || p.status === statusFilter,
  );

  const verifiedTotalCents = payments
    .filter((p) => p.status === "paid")
    .reduce((sum, p) => sum + p.amountCents, 0);
  const attentionCount = payments.filter(
    (p) =>
      p.status === "requires_review" ||
      p.status === "refund_pending" ||
      p.bookingStatus === "requires_resolution",
  ).length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-gold/35 bg-blush/20 p-5">
          <p className="eyebrow">Total Verified Revenue</p>
          <p className="mt-2 font-serif text-3xl text-espresso">
            TTD {(verifiedTotalCents / 100).toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-espresso/65">
            PayWise-verified card payments only.
          </p>
        </div>
        <div className="rounded-2xl border border-gold/25 bg-white p-5">
          <p className="eyebrow">Total Payment Attempts</p>
          <p className="mt-2 font-serif text-3xl text-espresso">
            {payments.length}
          </p>
        </div>
        <div className="rounded-2xl border border-gold/25 bg-white p-5">
          <p className="eyebrow">Transactions Requiring Attention</p>
          <p className="mt-2 font-serif text-3xl text-destructive">
            {attentionCount}
          </p>
        </div>
      </div>

      <Panel
        eyebrow="PayWise Gateway Ledger"
        title="Payments & Reconciliation"
        action={
          <a
            href={`${BASE}/api/admin/payments/export.csv`}
            download
            className="btn-primary !py-2.5 text-xs"
          >
            <Download size={14} /> Export CSV
          </a>
        }
      >
        <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto pb-1">
          {[
            "all",
            "paid",
            "pending",
            "failed",
            "cancelled",
            "expired",
            "requires_review",
            "refund_pending",
            "refunded",
          ].map((st) => (
            <button
              key={st}
              type="button"
              className="chip capitalize"
              data-active={statusFilter === st}
              onClick={() => setStatusFilter(st)}
            >
              {st.replace("_", " ")}
            </button>
          ))}
        </div>

        {loading ? (
          <Skeletons />
        ) : !filtered.length ? (
          <Empty
            title="No payment transactions yet"
            text="Online PayWise card transactions, verification events, and receipts will appear here."
          />
        ) : (
          <div className="space-y-4">
            {filtered.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl border border-border p-5 text-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-serif text-lg text-espresso">
                        {p.bookingReference} &middot; {p.clientName}
                      </p>
                      <StatusPill status={p.status} />
                    </div>
                    <p className="mt-1 text-xs text-espresso/70">
                      {p.serviceName} ({p.appointmentDate}) &middot;{" "}
                      <strong>
                        {p.currency} {(p.amountCents / 100).toFixed(2)}
                      </strong>{" "}
                      &middot; Method: {p.paymentMethod}
                    </p>
                    <p className="mt-1 text-xs text-taupe">
                      Merchant Ref: {p.merchantTransactionRef}
                      {p.paywisePaymentId
                        ? ` · PayWise ID: ${p.paywisePaymentId}`
                        : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-taupe">
                      Created: {fmtDt(p.createdAt)}
                      {p.verifiedAt ? ` · Verified: ${fmtDt(p.verifiedAt)}` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={reconcilingId === p.id}
                      onClick={() => void handleReconcile(p.id)}
                      className="btn-ghost !px-3.5 !py-2 text-xs"
                    >
                      <RefreshCw
                        size={12}
                        className={reconcilingId === p.id ? "animate-spin" : ""}
                      />{" "}
                      Reconcile Payment
                    </button>

                    {p.status === "paid" && p.managementToken && (
                      <a
                        href={`${BASE}/api/bookings/receipt/${encodeURIComponent(p.managementToken)}`}
                        className="btn-ghost !px-3.5 !py-2 text-xs"
                      >
                        <Download size={12} /> Receipt
                      </a>
                    )}

                    {(p.status === "paid" || p.status === "requires_review") && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundTarget(p);
                          setRefundForm({
                            amount: (p.amountCents / 100).toFixed(2),
                            status: "refund_pending",
                            reason: "",
                            externalRefundRef: "",
                            notes: "",
                          });
                        }}
                        className="btn-ghost !px-3.5 !py-2 text-xs"
                      >
                        <RotateCcw size={12} /> Refund Tracking
                      </button>
                    )}
                  </div>
                </div>

                {p.failureReason && (
                  <p className="mt-3 flex items-start gap-2 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive">
                    <ShieldAlert size={14} className="mt-0.5 shrink-0" />
                    <span>{p.failureReason}</span>
                  </p>
                )}

                {p.events.length > 0 && (
                  <div className="mt-3 rounded-xl bg-ivory/70 p-3 text-xs">
                    <p className="font-medium text-espresso/80">
                      Verification History ({p.events.length})
                    </p>
                    <ul className="mt-1.5 space-y-1 text-espresso/65">
                      {p.events.slice(0, 4).map((ev) => (
                        <li key={ev.id} className="flex justify-between gap-2">
                          <span>
                            <ShieldCheck
                              size={11}
                              className="mr-1 inline text-gold"
                            />
                            {ev.source}: {ev.eventType} ({ev.externalStatus ?? "—"})
                          </span>
                          <span className="text-taupe">
                            {fmtDt(ev.receivedAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Dialog
        open={refundTarget !== null}
        onOpenChange={(o) => !o && setRefundTarget(null)}
      >
        <DialogContent className="rounded-2xl border-gold/30 bg-ivory sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              Refund Resolution Tracking
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs leading-relaxed text-espresso/70">
            Process the actual card refund inside your PayWise Merchant
            Dashboard first, then record the verified refund reference here.
            Only select Refunded after the refund has actually been issued.
          </p>
          <form onSubmit={handleRefundSubmit} className="space-y-4">
            <div>
              <label className="field-label">Refund amount (TTD)</label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                className="field"
                value={refundForm.amount}
                onChange={(e) =>
                  setRefundForm({ ...refundForm, amount: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Refund status</label>
              <select
                className="field"
                value={refundForm.status}
                onChange={(e) =>
                  setRefundForm({ ...refundForm, status: e.target.value })
                }
              >
                <option value="refund_pending">Refund Pending</option>
                <option value="refunded">Refunded (Verified)</option>
                <option value="partially_refunded">
                  Partially Refunded (Verified)
                </option>
              </select>
            </div>
            <div>
              <label className="field-label">Reason *</label>
              <input
                required
                className="field"
                placeholder="e.g. Client cancelled within policy / late payment slot conflict"
                value={refundForm.reason}
                onChange={(e) =>
                  setRefundForm({ ...refundForm, reason: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">
                PayWise refund reference (when issued)
              </label>
              <input
                className="field"
                value={refundForm.externalRefundRef}
                onChange={(e) =>
                  setRefundForm({
                    ...refundForm,
                    externalRefundRef: e.target.value,
                  })
                }
              />
            </div>
            <div className="flex justify-end">
              <button type="submit" className="btn-primary">
                Save refund record
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
