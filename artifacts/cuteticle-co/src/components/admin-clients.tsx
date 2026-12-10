import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  User,
} from "lucide-react";
import {
  getGetClientQueryKey,
  getListClientsQueryKey,
  useCreateClient,
  useDeleteClient,
  useGetClient,
  useGetStudioSettings,
  useListClients,
  useUpdateClient,
  type ClientProfile,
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
  Toggle,
} from "@/components/admin-kit";
import { formatMoney } from "@/lib/site";

const iconBtn =
  "flex h-9 w-9 items-center justify-center rounded-full border border-border text-espresso/70 hover:border-gold hover:text-espresso transition-colors";

export function AdminClientsSection() {
  const { data: clients, isLoading } = useListClients();
  const { data: settings } = useGetStudioSettings();
  const create = useCreateClient();
  const update = useUpdateClient();
  const del = useDeleteClient();
  const qc = useQueryClient();
  const { toast } = useToast();

  const currency = settings?.defaultCurrency || "TTD";
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [edit, setEdit] = useState<ClientProfile | "new" | null>(null);
  const [f, setF] = useState({
    name: "",
    email: "",
    phone: "",
    preferredContactMethod: "email",
    emailOptIn: true,
    whatsappOptIn: false,
    smsOptIn: false,
    privateNotes: "",
  });

  const { data: detail, isLoading: detailLoading } = useGetClient(
    selectedId ?? 0,
    { query: { enabled: selectedId != null } },
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clients ?? [];
    return (clients ?? []).filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.phone ?? "").toLowerCase().includes(q),
    );
  }, [clients, search]);

  const inv = (id?: number) => {
    qc.invalidateQueries({ queryKey: getListClientsQueryKey() });
    if (id) qc.invalidateQueries({ queryKey: getGetClientQueryKey(id) });
  };

  const openModal = (c: ClientProfile | "new") => {
    setEdit(c);
    if (c === "new") {
      setF({
        name: "",
        email: "",
        phone: "",
        preferredContactMethod: "email",
        emailOptIn: true,
        whatsappOptIn: false,
        smsOptIn: false,
        privateNotes: "",
      });
    } else {
      setF({
        name: c.name,
        email: c.email,
        phone: c.phone ?? "",
        preferredContactMethod: c.preferredContactMethod || "email",
        emailOptIn: c.emailOptIn,
        whatsappOptIn: c.whatsappOptIn,
        smsOptIn: c.smsOptIn,
        privateNotes: c.privateNotes ?? "",
      });
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const payload = {
      name: f.name.trim(),
      email: f.email.trim(),
      phone: f.phone.trim() || null,
      preferredContactMethod: f.preferredContactMethod,
      emailOptIn: f.emailOptIn,
      whatsappOptIn: f.whatsappOptIn,
      smsOptIn: f.smsOptIn,
      privateNotes: f.privateNotes.trim() || null,
    };

    const done = {
      onSuccess: () => {
        inv(edit !== "new" && edit ? edit.id : undefined);
        setEdit(null);
        toast({ title: "Client saved" });
      },
      onError: () =>
        toast({ title: "Could not save client", variant: "destructive" }),
    };

    if (edit === "new") create.mutate({ data: payload }, done);
    else if (edit) update.mutate({ id: edit.id, data: payload }, done);
  };

  return (
    <Panel
      eyebrow="Private Client Directory"
      title="Clients"
      action={
        <button
          type="button"
          className="btn-primary !py-2.5"
          onClick={() => openModal("new")}
          data-testid="button-add-client"
        >
          <Plus size={14} /> Add client
        </button>
      }
    >
      <div className="relative mb-6">
        <Search
          size={15}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-taupe"
        />
        <input
          className="field !pl-10"
          placeholder="Search by client name, email, or phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {isLoading ? (
        <Skeletons />
      ) : !filtered.length ? (
        <Empty
          title="No clients found"
          text="Clients are added automatically when appointments are booked, or you can add a client manually."
        />
      ) : (
        <div className="divide-y divide-border rounded-2xl border border-border">
          {filtered.map((c) => (
            <div
              key={c.id}
              className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
              data-testid={`row-client-${c.id}`}
            >
              <button
                type="button"
                onClick={() => setSelectedId(c.id)}
                className="flex items-start gap-3.5 text-left min-w-0"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blush/50 text-espresso">
                  <User size={16} />
                </span>
                <div className="min-w-0">
                  <p className="font-serif text-lg text-espresso hover:text-gold">
                    {c.name}
                  </p>
                  <p className="truncate text-xs text-espresso/65">
                    {c.email}
                    {c.phone ? ` · ${c.phone}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-taupe">
                    {c.appointmentCount} appointment
                    {c.appointmentCount === 1 ? "" : "s"} &middot; Recorded
                    spend:{" "}
                    <span className="font-medium text-espresso">
                      {c.recordedSpend > 0
                        ? formatMoney(c.recordedSpend, currency)
                        : `${currency} 0`}
                    </span>
                    {c.lastAppointmentDate
                      ? ` · Last visit ${c.lastAppointmentDate}`
                      : ""}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className="btn-ghost !px-3.5 !py-2 text-xs"
                >
                  History
                </button>
                <button
                  type="button"
                  className={iconBtn}
                  onClick={() => openModal(c)}
                  aria-label="Edit client"
                >
                  <Pencil size={14} />
                </button>
                <ConfirmDelete
                  label={c.name}
                  onConfirm={() =>
                    del.mutate({ id: c.id }, { onSuccess: () => inv() })
                  }
                >
                  <button
                    type="button"
                    className={iconBtn}
                    aria-label="Delete client"
                  >
                    <Trash2 size={14} />
                  </button>
                </ConfirmDelete>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Client History & Profile Modal */}
      <Dialog
        open={selectedId !== null}
        onOpenChange={(o) => !o && setSelectedId(null)}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl border-gold/30 bg-ivory sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              {detail?.client.name ?? "Client Profile"}
            </DialogTitle>
          </DialogHeader>
          {detailLoading || !detail ? (
            <Skeletons n={2} />
          ) : (
            <div className="space-y-6">
              <div className="rounded-2xl border border-gold/25 bg-white p-5 text-sm">
                <div className="flex flex-wrap gap-4 text-espresso/80">
                  <a
                    href={`mailto:${detail.client.email}`}
                    className="inline-flex items-center gap-1.5 hover:text-gold"
                  >
                    <Mail size={14} className="text-gold" />
                    {detail.client.email}
                  </a>
                  {detail.client.phone && (
                    <>
                      <a
                        href={`tel:${detail.client.phone}`}
                        className="inline-flex items-center gap-1.5 hover:text-gold"
                      >
                        <Phone size={14} className="text-gold" />
                        {detail.client.phone}
                      </a>
                      <a
                        href={`https://wa.me/${detail.client.phone.replace(/[^\d]/g, "")}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-emerald-800 hover:underline"
                      >
                        <MessageCircle size={14} /> WhatsApp
                      </a>
                    </>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-3 gap-3 border-t border-border pt-4 text-center">
                  <div>
                    <p className="font-serif text-2xl text-espresso">
                      {detail.client.appointmentCount}
                    </p>
                    <p className="text-[0.65rem] uppercase tracking-wider text-taupe">
                      Appointments
                    </p>
                  </div>
                  <div>
                    <p className="font-serif text-2xl text-espresso">
                      {detail.client.completedCount}
                    </p>
                    <p className="text-[0.65rem] uppercase tracking-wider text-taupe">
                      Completed
                    </p>
                  </div>
                  <div>
                    <p className="font-serif text-2xl text-espresso">
                      {detail.client.recordedSpend > 0
                        ? formatMoney(detail.client.recordedSpend, currency)
                        : `${currency} 0`}
                    </p>
                    <p className="text-[0.65rem] uppercase tracking-wider text-taupe">
                      Recorded Spend
                    </p>
                  </div>
                </div>

                <p className="mt-4 text-xs text-espresso/65">
                  Preferred contact: {detail.client.preferredContactMethod} ·
                  Email opt-in: {detail.client.emailOptIn ? "Yes" : "No"} ·
                  WhatsApp opt-in: {detail.client.whatsappOptIn ? "Yes" : "No"}
                </p>

                {detail.client.privateNotes && (
                  <p className="mt-3 rounded-xl bg-ivory p-3 text-xs leading-relaxed text-espresso/80">
                    <strong>Private notes:</strong> {detail.client.privateNotes}
                  </p>
                )}
              </div>

              <div>
                <p className="eyebrow mb-3">Appointment History</p>
                {detail.appointments.length === 0 ? (
                  <p className="text-sm text-espresso/60">
                    No appointments recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-border rounded-2xl border border-border bg-white">
                    {detail.appointments.map((a) => (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm"
                      >
                        <div>
                          <p className="font-medium text-espresso">
                            {a.serviceName}
                          </p>
                          <p className="text-xs text-espresso/60">
                            {a.preferredDate} &middot; {a.preferredTimeWindow}
                            {a.amountPaid > 0
                              ? ` · Paid ${formatMoney(a.amountPaid, a.currency)}`
                              : ""}
                          </p>
                        </div>
                        <StatusPill status={a.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Create / Edit Client Modal */}
      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="rounded-2xl border-gold/30 bg-ivory sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              {edit === "new" ? "Add client" : "Edit client"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="field-label">Full name *</label>
              <input
                required
                className="field"
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Email *</label>
              <input
                required
                type="email"
                className="field"
                value={f.email}
                onChange={(e) => setF({ ...f, email: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Phone / WhatsApp</label>
              <input
                className="field"
                value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Preferred contact</label>
              <select
                className="field"
                value={f.preferredContactMethod}
                onChange={(e) =>
                  setF({ ...f, preferredContactMethod: e.target.value })
                }
              >
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="phone">Phone call</option>
              </select>
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1">
              <Toggle
                checked={f.emailOptIn}
                onChange={(v) => setF({ ...f, emailOptIn: v })}
                label="Email updates"
              />
              <Toggle
                checked={f.whatsappOptIn}
                onChange={(v) => setF({ ...f, whatsappOptIn: v })}
                label="WhatsApp updates"
              />
              <Toggle
                checked={f.smsOptIn}
                onChange={(v) => setF({ ...f, smsOptIn: v })}
                label="SMS updates"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">
                Private administrative notes (allergies, preferences, formulas)
              </label>
              <textarea
                rows={3}
                className="field resize-none"
                value={f.privateNotes}
                onChange={(e) => setF({ ...f, privateNotes: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                className="btn-primary"
                disabled={create.isPending || update.isPending}
              >
                Save client
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
