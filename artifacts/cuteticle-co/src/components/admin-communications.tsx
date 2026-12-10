import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Mail,
  Megaphone,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import {
  getGetNotificationProviderStatusQueryKey,
  getGetStudioSettingsQueryKey,
  getListNewsletterSubscribersQueryKey,
  getListNotificationJobsQueryKey,
  getListNotificationTemplatesQueryKey,
  getListPromotionsQueryKey,
  useCreatePromotion,
  useDeleteNewsletterSubscriber,
  useDeletePromotion,
  useGetNotificationProviderStatus,
  useGetStudioSettings,
  useListNewsletterSubscribers,
  useListNotificationJobs,
  useListNotificationTemplates,
  useListPromotions,
  useProcessDueNotifications,
  useRetryNotificationJob,
  useUpdateNotificationTemplate,
  useUpdatePromotion,
  useUpdateStudioSettings,
  type NotificationTemplate,
  type Promotion,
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
import { format } from "date-fns";

const PROMO_CATEGORIES = [
  "Seasonal Promotion",
  "Special Offer",
  "Holiday Availability",
  "New Service",
  "Limited-Time Package",
] as const;

const iconBtn =
  "flex h-9 w-9 items-center justify-center rounded-full border border-border text-espresso/70 hover:border-gold hover:text-espresso transition-colors";

const fmtDateTime = (d: string) => {
  try {
    return format(new Date(d), "MMM d, yyyy · h:mm a");
  } catch {
    return d;
  }
};

export function AdminCommunicationsSection() {
  const [subTab, setSubTab] = useState<
    "templates" | "delivery" | "promotions" | "newsletter"
  >("templates");

  return (
    <div className="space-y-6">
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ["templates", "Email Templates & Timing", Mail],
            ["delivery", "Delivery Log & Failures", Bell],
            ["promotions", "Promotional Announcements", Megaphone],
            ["newsletter", "Newsletter & Consent", Users],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            className="chip shrink-0 inline-flex items-center gap-1.5"
            data-active={subTab === id}
            onClick={() => setSubTab(id)}
            data-testid={`comms-subtab-${id}`}
          >
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>

      {subTab === "templates" && <TemplatesAndSettingsPanel />}
      {subTab === "delivery" && <DeliveryLogPanel />}
      {subTab === "promotions" && <PromotionsPanel />}
      {subTab === "newsletter" && <NewsletterPanel />}
    </div>
  );
}

function TemplatesAndSettingsPanel() {
  const { data: status } = useGetNotificationProviderStatus();
  const { data: templates, isLoading } = useListNotificationTemplates();
  const { data: settings } = useGetStudioSettings();
  const updateTpl = useUpdateNotificationTemplate();
  const updateSettings = useUpdateStudioSettings();
  const qc = useQueryClient();
  const { toast } = useToast();

  const initRef = useRef(false);
  const [cfg, setCfg] = useState({
    emailRemindersEnabled: true,
    reminderHoursBefore: "24",
    adminNotificationEmail: "",
    whatsappDefaultMessage: "",
  });

  const [editing, setEditing] = useState<NotificationTemplate | null>(null);
  const [tplForm, setTplForm] = useState({
    enabled: true,
    subject: "",
    body: "",
  });

  useEffect(() => {
    if (!settings || initRef.current) return;
    initRef.current = true;
    setCfg({
      emailRemindersEnabled: settings.emailRemindersEnabled ?? true,
      reminderHoursBefore: String(settings.reminderHoursBefore ?? 24),
      adminNotificationEmail:
        settings.adminNotificationEmail ?? settings.contactEmail ?? "",
      whatsappDefaultMessage: settings.whatsappDefaultMessage ?? "",
    });
  }, [settings]);

  const saveSettings = (e: FormEvent) => {
    e.preventDefault();
    updateSettings.mutate(
      {
        data: {
          emailRemindersEnabled: cfg.emailRemindersEnabled,
          reminderHoursBefore: Math.max(
            1,
            Number(cfg.reminderHoursBefore) || 24,
          ),
          adminNotificationEmail: cfg.adminNotificationEmail.trim() || null,
          whatsappDefaultMessage: cfg.whatsappDefaultMessage.trim() || null,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetStudioSettingsQueryKey() });
          qc.invalidateQueries({
            queryKey: getGetNotificationProviderStatusQueryKey(),
          });
          toast({ title: "Notification settings saved" });
        },
      },
    );
  };

  const saveTemplate = (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    updateTpl.mutate(
      {
        key: editing.key,
        data: {
          enabled: tplForm.enabled,
          subject: tplForm.subject.trim(),
          body: tplForm.body.trim(),
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({
            queryKey: getListNotificationTemplatesQueryKey(),
          });
          setEditing(null);
          toast({ title: "Email template updated" });
        },
      },
    );
  };

  const clientTemplates = (templates ?? []).filter(
    (t) => t.audience === "client",
  );
  const adminTemplates = (templates ?? []).filter((t) => t.audience === "admin");

  return (
    <div className="space-y-6">
      {/* Provider Health Banner */}
      {status && (
        <div
          className={`rounded-2xl border p-5 ${
            status.configured
              ? "border-emerald-200 bg-emerald-50/50"
              : "border-amber-200 bg-amber-50/70"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              {status.configured ? (
                <CheckCircle2
                  size={20}
                  className="mt-0.5 shrink-0 text-emerald-700"
                />
              ) : (
                <AlertTriangle
                  size={20}
                  className="mt-0.5 shrink-0 text-amber-700"
                />
              )}
              <div>
                <p className="font-medium text-espresso">
                  Email Provider ({status.provider}):{" "}
                  {status.configured ? "Connected" : "Credentials needed"}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-espresso/75">
                  {status.configured
                    ? "Automated client and administrator emails are active via your configured Resend credentials."
                    : "Add RESEND_API_KEY and BOOKING_FROM_EMAIL to your environment secrets to send live emails. Until configured, attempts are logged in Delivery Log so nothing is lost."}
                </p>
              </div>
            </div>
            <div className="flex gap-4 text-center text-xs">
              <div>
                <p className="font-serif text-xl text-espresso">
                  {status.sentCount}
                </p>
                <p className="text-taupe">Sent</p>
              </div>
              <div>
                <p className="font-serif text-xl text-espresso">
                  {status.scheduledCount}
                </p>
                <p className="text-taupe">Scheduled</p>
              </div>
              <div>
                <p className="font-serif text-xl text-destructive">
                  {status.failedCount}
                </p>
                <p className="text-taupe">Failed</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reminder Timing, Admin Alert Email & WhatsApp Click-to-Chat */}
      <Panel
        eyebrow="Automation & Channels"
        title="Reminder timing & channel preferences"
      >
        <form onSubmit={saveSettings} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Toggle
              checked={cfg.emailRemindersEnabled}
              onChange={(v) => setCfg({ ...cfg, emailRemindersEnabled: v })}
              label="Automatically schedule appointment reminder emails"
            />
          </div>
          <div>
            <label className="field-label">
              Send reminder (hours before appointment)
            </label>
            <input
              type="number"
              min="1"
              max="168"
              className="field"
              value={cfg.reminderHoursBefore}
              onChange={(e) =>
                setCfg({ ...cfg, reminderHoursBefore: e.target.value })
              }
            />
          </div>
          <div>
            <label className="field-label">
              Administrator alert email (receives booking &amp; enquiry alerts)
            </label>
            <input
              type="email"
              className="field"
              placeholder="diana@thecuteticleco.com"
              value={cfg.adminNotificationEmail}
              onChange={(e) =>
                setCfg({ ...cfg, adminNotificationEmail: e.target.value })
              }
            />
          </div>
          <div className="sm:col-span-2">
            <label className="field-label">
              WhatsApp click-to-chat prefilled enquiry message
            </label>
            <input
              className="field"
              placeholder="Hi The Cuteticle Co., I would love to enquire about booking an appointment."
              value={cfg.whatsappDefaultMessage}
              onChange={(e) =>
                setCfg({ ...cfg, whatsappDefaultMessage: e.target.value })
              }
            />
            <p className="mt-1.5 text-xs text-espresso/55">
              Opens WhatsApp directly with your business number and this
              prefilled message. Automated WhatsApp sending is disabled unless
              an approved WhatsApp Business API is connected.
            </p>
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={updateSettings.isPending}
              className="btn-primary"
            >
              Save communication settings
            </button>
          </div>
        </form>
      </Panel>

      {/* Client Templates */}
      <Panel
        eyebrow="Branded Client Emails (7)"
        title="Client appointment notifications"
      >
        {isLoading ? (
          <Skeletons />
        ) : (
          <div className="divide-y divide-border rounded-2xl border border-border">
            {clientTemplates.map((t) => (
              <div
                key={t.key}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-serif text-lg text-espresso">{t.label}</p>
                  <p className="text-xs text-espresso/60">{t.description}</p>
                  <p className="mt-1 truncate text-xs text-taupe">
                    Subject: {t.subject}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <Toggle
                    checked={t.enabled}
                    onChange={(enabled) =>
                      updateTpl.mutate(
                        { key: t.key, data: { enabled } },
                        {
                          onSuccess: () =>
                            qc.invalidateQueries({
                              queryKey: getListNotificationTemplatesQueryKey(),
                            }),
                        },
                      )
                    }
                    label={t.enabled ? "On" : "Off"}
                  />
                  <button
                    type="button"
                    className="btn-ghost !px-3.5 !py-2 text-xs"
                    onClick={() => {
                      setEditing(t);
                      setTplForm({
                        enabled: t.enabled,
                        subject: t.subject,
                        body: t.body,
                      });
                    }}
                  >
                    <Pencil size={12} /> Customise
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Admin Templates */}
      <Panel
        eyebrow="Studio Alerts (4)"
        title="Administrator email alerts"
      >
        {isLoading ? (
          <Skeletons n={2} />
        ) : (
          <div className="divide-y divide-border rounded-2xl border border-border">
            {adminTemplates.map((t) => (
              <div
                key={t.key}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-serif text-lg text-espresso">{t.label}</p>
                  <p className="text-xs text-espresso/60">{t.description}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <Toggle
                    checked={t.enabled}
                    onChange={(enabled) =>
                      updateTpl.mutate(
                        { key: t.key, data: { enabled } },
                        {
                          onSuccess: () =>
                            qc.invalidateQueries({
                              queryKey: getListNotificationTemplatesQueryKey(),
                            }),
                        },
                      )
                    }
                    label={t.enabled ? "On" : "Off"}
                  />
                  <button
                    type="button"
                    className="btn-ghost !px-3.5 !py-2 text-xs"
                    onClick={() => {
                      setEditing(t);
                      setTplForm({
                        enabled: t.enabled,
                        subject: t.subject,
                        body: t.body,
                      });
                    }}
                  >
                    <Pencil size={12} /> Customise
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Template Editor Dialog */}
      <Dialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-2xl border-gold/30 bg-ivory sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              {editing?.label}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={saveTemplate} className="space-y-4">
            <Toggle
              checked={tplForm.enabled}
              onChange={(v) => setTplForm({ ...tplForm, enabled: v })}
              label="Enable this notification"
            />
            <div>
              <label className="field-label">Email subject</label>
              <input
                required
                className="field"
                value={tplForm.subject}
                onChange={(e) =>
                  setTplForm({ ...tplForm, subject: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Message body</label>
              <textarea
                required
                rows={10}
                className="field font-sans text-sm leading-relaxed"
                value={tplForm.body}
                onChange={(e) =>
                  setTplForm({ ...tplForm, body: e.target.value })
                }
              />
              <p className="mt-2 text-[0.72rem] text-espresso/60">
                Available placeholders:{" "}
                <code className="text-espresso">{"{{first_name}}"}</code>,{" "}
                <code className="text-espresso">{"{{client_name}}"}</code>,{" "}
                <code className="text-espresso">{"{{service_name}}"}</code>,{" "}
                <code className="text-espresso">{"{{date}}"}</code>,{" "}
                <code className="text-espresso">{"{{time}}"}</code>,{" "}
                <code className="text-espresso">{"{{reference}}"}</code>,{" "}
                <code className="text-espresso">
                  {"{{appointment_details}}"}
                </code>
                , <code className="text-espresso">{"{{studio_name}}"}</code>
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={updateTpl.isPending}
                className="btn-primary"
              >
                Save template
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DeliveryLogPanel() {
  const [filter, setFilter] = useState("all");
  const { data: jobs, isLoading } = useListNotificationJobs(
    filter === "all" ? undefined : { status: filter },
  );
  const retry = useRetryNotificationJob();
  const processDue = useProcessDueNotifications();
  const qc = useQueryClient();
  const { toast } = useToast();

  const inv = () => {
    qc.invalidateQueries({ queryKey: getListNotificationJobsQueryKey() });
    qc.invalidateQueries({
      queryKey: getGetNotificationProviderStatusQueryKey(),
    });
  };

  return (
    <Panel
      eyebrow="Idempotent Queue & Tracking"
      title="Email delivery log & scheduled reminders"
      action={
        <button
          type="button"
          className="btn-ghost !py-2 text-xs"
          disabled={processDue.isPending}
          onClick={() =>
            processDue.mutate(undefined, {
              onSuccess: (r) => {
                inv();
                toast({
                  title: `Processed ${r.processed} due reminder(s): ${r.sent} sent, ${r.failed} failed`,
                });
              },
            })
          }
        >
          <Play size={12} /> Process due now
        </button>
      }
    >
      <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto">
        {["all", "failed", "scheduled", "sent", "cancelled"].map((st) => (
          <button
            key={st}
            type="button"
            className="chip capitalize"
            data-active={filter === st}
            onClick={() => setFilter(st)}
          >
            {st}
          </button>
        ))}
      </div>

      {isLoading ? (
        <Skeletons />
      ) : !jobs?.length ? (
        <Empty
          title="No notification jobs here"
          text="Automated client emails, scheduled reminders, and admin alerts will appear here with delivery status."
        />
      ) : (
        <div className="space-y-3">
          {jobs.map((j) => (
            <div
              key={j.id}
              className="rounded-2xl border border-border p-4 text-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-espresso">{j.subject}</p>
                    <StatusPill status={j.status} />
                  </div>
                  <p className="mt-1 text-xs text-espresso/65">
                    To: {j.recipientName ? `${j.recipientName} <` : ""}
                    {j.recipientEmail}
                    {j.recipientName ? ">" : ""} &middot; Template:{" "}
                    {j.templateKey} &middot; Attempts: {j.attempts}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-taupe">
                    <Clock size={11} />
                    {j.sentAt
                      ? `Sent ${fmtDateTime(j.sentAt)}`
                      : `Scheduled for ${fmtDateTime(j.scheduledFor)}`}
                  </p>
                </div>

                {j.status === "failed" && (
                  <button
                    type="button"
                    disabled={retry.isPending}
                    onClick={() =>
                      retry.mutate(
                        { id: j.id },
                        {
                          onSuccess: (res) => {
                            inv();
                            toast({
                              title:
                                res.status === "sent"
                                  ? "Email sent on retry"
                                  : "Retry failed — see error message",
                              variant:
                                res.status === "sent"
                                  ? "default"
                                  : "destructive",
                            });
                          },
                        },
                      )
                    }
                    className="btn-primary !px-3.5 !py-2 text-xs"
                  >
                    <RefreshCw size={12} /> Retry
                  </button>
                )}
              </div>

              {j.lastError && (
                <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive">
                  Delivery error: {j.lastError}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function PromotionsPanel() {
  const { data: promos, isLoading } = useListPromotions({
    includeUnpublished: true,
  });
  const create = useCreatePromotion();
  const update = useUpdatePromotion();
  const del = useDeletePromotion();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [edit, setEdit] = useState<Promotion | "new" | null>(null);
  const [f, setF] = useState({
    title: "",
    category: "Seasonal Promotion",
    description: "",
    ctaLabel: "Book Now",
    ctaLink: "/book",
    startsAt: "",
    endsAt: "",
    showAsBanner: false,
    isPublished: true,
  });

  const inv = () =>
    qc.invalidateQueries({ queryKey: getListPromotionsQueryKey() });

  const openModal = (p: Promotion | "new") => {
    setEdit(p);
    if (p === "new") {
      setF({
        title: "",
        category: "Seasonal Promotion",
        description: "",
        ctaLabel: "Book Now",
        ctaLink: "/book",
        startsAt: "",
        endsAt: "",
        showAsBanner: false,
        isPublished: true,
      });
    } else {
      setF({
        title: p.title,
        category: p.category,
        description: p.description,
        ctaLabel: p.ctaLabel ?? "",
        ctaLink: p.ctaLink ?? "",
        startsAt: p.startsAt ?? "",
        endsAt: p.endsAt ?? "",
        showAsBanner: p.showAsBanner,
        isPublished: p.isPublished,
      });
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const payload = {
      title: f.title.trim(),
      category: f.category,
      description: f.description.trim(),
      ctaLabel: f.ctaLabel.trim() || null,
      ctaLink: f.ctaLink.trim() || null,
      startsAt: f.startsAt || null,
      endsAt: f.endsAt || null,
      showAsBanner: f.showAsBanner,
      isPublished: f.isPublished,
    };

    const done = {
      onSuccess: () => {
        inv();
        setEdit(null);
        toast({ title: "Promotion saved" });
      },
    };

    if (edit === "new") create.mutate({ data: payload }, done);
    else if (edit) update.mutate({ id: edit.id, data: payload }, done);
  };

  return (
    <Panel
      eyebrow="Retention & Offers"
      title="Promotional announcements"
      action={
        <button
          type="button"
          className="btn-primary !py-2.5 text-xs"
          onClick={() => openModal("new")}
        >
          <Plus size={14} /> Add promotion
        </button>
      }
    >
      {isLoading ? (
        <Skeletons />
      ) : !promos?.length ? (
        <Empty
          title="No promotions yet"
          text="Publish seasonal promotions, special offers, holiday availability, new services, or limited-time packages whenever you are ready."
        />
      ) : (
        <div className="space-y-3">
          {promos.map((p) => (
            <div
              key={p.id}
              className="flex flex-col gap-3 rounded-2xl border border-border p-5 sm:flex-row sm:items-start sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-blush/50 px-2.5 py-0.5 text-[0.65rem] uppercase tracking-wider text-espresso">
                    {p.category}
                  </span>
                  {p.showAsBanner && (
                    <span className="rounded-full border border-gold/40 px-2.5 py-0.5 text-[0.65rem] uppercase tracking-wider text-gold">
                      Top Banner
                    </span>
                  )}
                  <StatusPill status={p.isPublished ? "confirmed" : "pending"} />
                </div>
                <p className="mt-2 font-serif text-xl text-espresso">
                  {p.title}
                </p>
                <p className="mt-1 text-sm text-espresso/75">{p.description}</p>
                {(p.startsAt || p.endsAt) && (
                  <p className="mt-1.5 text-xs text-taupe">
                    Active: {p.startsAt || "Now"} &rarr;{" "}
                    {p.endsAt || "Ongoing"}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Toggle
                  checked={p.isPublished}
                  onChange={(isPublished) =>
                    update.mutate(
                      { id: p.id, data: { isPublished } },
                      { onSuccess: inv },
                    )
                  }
                  label="Live"
                />
                <button
                  type="button"
                  className={iconBtn}
                  onClick={() => openModal(p)}
                  aria-label="Edit promotion"
                >
                  <Pencil size={13} />
                </button>
                <ConfirmDelete
                  label={p.title}
                  onConfirm={() =>
                    del.mutate({ id: p.id }, { onSuccess: inv })
                  }
                >
                  <button
                    type="button"
                    className={iconBtn}
                    aria-label="Delete promotion"
                  >
                    <Trash2 size={13} />
                  </button>
                </ConfirmDelete>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="rounded-2xl border-gold/30 bg-ivory sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              {edit === "new" ? "New promotion" : "Edit promotion"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="field-label">Title *</label>
              <input
                required
                className="field"
                placeholder="e.g. Holiday Nail & Brow Appointments Open"
                value={f.title}
                onChange={(e) => setF({ ...f, title: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Category *</label>
              <select
                className="field"
                value={f.category}
                onChange={(e) => setF({ ...f, category: e.target.value })}
              >
                {PROMO_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Announcement details *</label>
              <textarea
                required
                rows={3}
                className="field resize-none"
                value={f.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Button label (optional)</label>
              <input
                className="field"
                value={f.ctaLabel}
                onChange={(e) => setF({ ...f, ctaLabel: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Button link (optional)</label>
              <input
                className="field"
                placeholder="/book or /services"
                value={f.ctaLink}
                onChange={(e) => setF({ ...f, ctaLink: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Start date (optional)</label>
              <input
                type="date"
                className="field"
                value={f.startsAt}
                onChange={(e) => setF({ ...f, startsAt: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">End date (optional)</label>
              <input
                type="date"
                className="field"
                value={f.endsAt}
                onChange={(e) => setF({ ...f, endsAt: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-6 pt-1">
              <Toggle
                checked={f.isPublished}
                onChange={(v) => setF({ ...f, isPublished: v })}
                label="Publish on website"
              />
              <Toggle
                checked={f.showAsBanner}
                onChange={(v) => setF({ ...f, showAsBanner: v })}
                label="Feature in top announcement bar"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={create.isPending || update.isPending}
                className="btn-primary"
              >
                Save promotion
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function NewsletterPanel() {
  const { data: settings } = useGetStudioSettings();
  const { data: subscribers, isLoading } = useListNewsletterSubscribers();
  const updateSettings = useUpdateStudioSettings();
  const del = useDeleteNewsletterSubscriber();
  const qc = useQueryClient();
  const { toast } = useToast();

  const toggleNewsletter = (newsletterEnabled: boolean) => {
    updateSettings.mutate(
      { data: { newsletterEnabled } },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetStudioSettingsQueryKey() });
          toast({
            title: newsletterEnabled
              ? "Newsletter signup enabled on website"
              : "Newsletter signup hidden from website",
          });
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <Panel
        eyebrow="Optional Feature"
        title="Newsletter subscription form"
      >
        <p className="mb-4 text-sm text-espresso/70">
          Kept disabled by default until you are ready to collect subscribers.
          When enabled, visitors see a subtle signup form in the website footer
          requiring explicit marketing consent and supporting one-click
          unsubscribe.
        </p>
        <Toggle
          checked={Boolean(settings?.newsletterEnabled)}
          onChange={toggleNewsletter}
          label="Show newsletter signup form on public website"
        />
      </Panel>

      <Panel
        eyebrow="Consent-Verified List"
        title={`Subscribers (${subscribers?.length ?? 0})`}
      >
        {isLoading ? (
          <Skeletons n={2} />
        ) : !subscribers?.length ? (
          <Empty
            title="No subscribers yet"
            text="Subscribers who opt in with explicit marketing consent will appear here."
          />
        ) : (
          <div className="divide-y divide-border rounded-2xl border border-border">
            {subscribers.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
              >
                <div>
                  <p className="font-medium text-espresso">
                    {s.firstName ? `${s.firstName} · ` : ""}
                    {s.email}
                  </p>
                  <p className="text-xs text-taupe">
                    Consented {fmtDateTime(s.consentedAt)} &middot; Status:{" "}
                    <span className="capitalize">{s.status}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill
                    status={s.status === "subscribed" ? "confirmed" : "cancelled"}
                  />
                  <ConfirmDelete
                    label={s.email}
                    onConfirm={() =>
                      del.mutate(
                        { id: s.id },
                        {
                          onSuccess: () =>
                            qc.invalidateQueries({
                              queryKey: getListNewsletterSubscribersQueryKey(),
                            }),
                        },
                      )
                    }
                  >
                    <button
                      type="button"
                      className={iconBtn}
                      aria-label="Remove subscriber"
                    >
                      <Trash2 size={13} />
                    </button>
                  </ConfirmDelete>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
