import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Circle, Plus, Pencil, Trash2, Upload, ImageOff, Star, Mail, Phone, CalendarDays, RefreshCw } from "lucide-react";
import {
  useGetAdminSummary, getGetAdminSummaryQueryKey,
  useGetStudioSettings, getGetStudioSettingsQueryKey, useUpdateStudioSettings,
  useListServices, getListServicesQueryKey, useCreateService, useUpdateService, useDeleteService,
  useListGalleryItems, getListGalleryItemsQueryKey, useCreateGalleryItem, useUpdateGalleryItem, useDeleteGalleryItem,
  useListReviews, getListReviewsQueryKey, useCreateReview, useUpdateReview, useDeleteReview,
  useListBookings, getListBookingsQueryKey, useUpdateBooking, useDeleteBooking,
  useListInquiries, getListInquiriesQueryKey, useUpdateInquiry, useDeleteInquiry,
  useListInstagramPosts, getListInstagramPostsQueryKey, useCreateInstagramPost, useUpdateInstagramPost, useDeleteInstagramPost,
  type StudioService, type GalleryItem, type ClientReview, type BusinessHourEntry, type BookingRequest, type InstagramPost,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Panel, ConfirmDelete, Empty, Skeletons, StatusPill, Toggle, useObjectUpload } from "@/components/admin-kit";
import { CATEGORIES, DAYS, logoUrl, resolveImage } from "@/lib/site";
import { format } from "date-fns";

function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: readonly unknown[][]) => {
    keys.forEach((k) => qc.invalidateQueries({ queryKey: k }));
    qc.invalidateQueries({ queryKey: getGetAdminSummaryQueryKey() });
  };
}
const fmt = (d: string) => { try { return format(new Date(d), "MMM d, yyyy"); } catch { return d; } };
const iconBtn = "flex h-9 w-9 items-center justify-center rounded-full border border-border text-espresso/70 hover:border-gold hover:text-espresso transition-colors";

/* ---------------- OVERVIEW ---------------- */
export function Overview({ go }: { go: (tab: string) => void }) {
  const { data, isLoading, isError, refetch } = useGetAdminSummary();
  if (isLoading) return <Skeletons n={4} />;
  if (isError || !data) return <Panel title="Overview"><button type="button" className="btn-ghost" onClick={() => refetch()}><RefreshCw size={14} /> Retry</button></Panel>;
  const cl = data.setupChecklist;
  const items: [string, boolean, string][] = [
    ["Upload your logo", cl.hasLogo, "settings"],
    ["Add contact details", cl.hasContactDetails, "settings"],
    ["Set business hours", cl.hasBusinessHours, "settings"],
    ["Add service pricing", cl.hasPricing, "services"],
    ["Publish client reviews", cl.hasReviews, "reviews"],
  ];
  const doneCount = items.filter((i) => i[1]).length;
  const stats = [
    ["Pending bookings", data.pendingBookingsCount, "bookings"],
    ["Confirmed bookings", data.confirmedBookingsCount, "bookings"],
    ["Unread inquiries", data.unreadInquiriesCount, "inquiries"],
    ["Active services", data.activeServicesCount, "services"],
    ["Gallery photos", data.galleryCount, "gallery"],
    ["Published reviews", data.publishedReviewsCount, "reviews"],
  ] as const;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {stats.map(([l, v, t]) => (
          <button key={l} type="button" onClick={() => go(t)} className="rounded-2xl border border-border bg-white p-5 text-left transition-colors hover:border-gold/60" data-testid={`stat-${t}-${l}`}>
            <p className="font-serif text-4xl text-espresso">{v}</p>
            <p className="mt-1 text-xs uppercase tracking-[0.12em] text-taupe">{l}</p>
          </button>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Panel eyebrow={`${doneCount} of 5 complete`} title="Studio setup">
          <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-linen"><div className="h-full rounded-full bg-gold transition-all" style={{ width: `${(doneCount / 5) * 100}%` }} /></div>
          <ul className="space-y-2">
            {items.map(([l, ok, t]) => (
              <li key={l}>
                <button type="button" onClick={() => go(t)} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-ivory" data-testid={`checklist-${t}`}>
                  {ok ? <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-white"><Check size={13} /></span> : <Circle size={24} className="text-border" />}
                  <span className={ok ? "text-espresso/50 line-through" : "text-espresso"}>{l}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Recent activity">
          {data.recentBookings.length === 0 && data.recentInquiries.length === 0 ? (
            <Empty title="All quiet for now" text="New booking requests and inquiries will appear here." />
          ) : (
            <ul className="divide-y divide-border">
              {data.recentBookings.map((b) => (
                <li key={`b${b.id}`} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <span className="flex items-center gap-3"><CalendarDays size={16} className="text-gold" /><span><span className="text-espresso">{b.clientName}</span> <span className="text-espresso/55">requested {b.serviceName}</span></span></span>
                  <StatusPill status={b.status} />
                </li>
              ))}
              {data.recentInquiries.map((q) => (
                <li key={`q${q.id}`} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <span className="flex items-center gap-3"><Mail size={16} className="text-gold" /><span><span className="text-espresso">{q.name}</span> <span className="text-espresso/55">— {q.subject}</span></span></span>
                  <StatusPill status={q.status} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

/* ---------------- SETTINGS ---------------- */
export function SettingsSection() {
  const { data: s, isLoading } = useGetStudioSettings();
  const update = useUpdateStudioSettings();
  const { upload, uploading } = useObjectUpload();
  const inv = useInvalidate();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const init = useRef(false);
  const [f, setF] = useState({ studioName: "", founderName: "", tagline: "", aboutSummary: "", instagramUrl: "", contactEmail: "", contactPhone: "", whatsappNumber: "", address: "", bookingPolicyNote: "", privacyPolicyNote: "" });
  const [hours, setHours] = useState<BusinessHourEntry[]>([]);

  useEffect(() => {
    if (!s || init.current) return;
    init.current = true;
    setF({ studioName: s.studioName, founderName: s.founderName, tagline: s.tagline ?? "", aboutSummary: s.aboutSummary ?? "", instagramUrl: s.instagramUrl, contactEmail: s.contactEmail ?? "", contactPhone: s.contactPhone ?? "", whatsappNumber: s.whatsappNumber ?? "", address: s.address ?? "", bookingPolicyNote: s.bookingPolicyNote ?? "", privacyPolicyNote: s.privacyPolicyNote ?? "" });
    setHours(DAYS.map((d) => s.businessHours.find((h) => h.day === d) ?? { day: d, openTime: null, closeTime: null, isClosed: false, note: null }));
  }, [s]);

  const save = (data: Parameters<typeof update.mutate>[0]["data"], msg = "Settings saved") =>
    update.mutate({ data }, {
      onSuccess: () => { inv(getGetStudioSettingsQueryKey() as unknown as unknown[]); toast({ title: msg }); },
      onError: () => toast({ title: "Could not save", variant: "destructive" }),
    });

  const onLogo = async (file?: File) => {
    if (!file) return;
    try { const path = await upload(file); save({ logoObjectPath: path }, "Logo updated"); }
    catch { toast({ title: "Upload failed", variant: "destructive" }); }
  };

  const n = (v: string) => (v.trim() ? v.trim() : null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save({
      studioName: f.studioName, founderName: f.founderName, instagramUrl: f.instagramUrl,
      tagline: n(f.tagline), aboutSummary: n(f.aboutSummary), contactEmail: n(f.contactEmail), contactPhone: n(f.contactPhone), whatsappNumber: n(f.whatsappNumber), address: n(f.address), bookingPolicyNote: n(f.bookingPolicyNote), privacyPolicyNote: n(f.privacyPolicyNote),
      businessHours: hours.filter((h) => h.isClosed || h.openTime),
    });
  };
  if (isLoading || !s) return <Skeletons n={4} />;
  const logo = logoUrl(s.logoObjectPath);
  const inp = (k: keyof typeof f, label: string, opts: { area?: boolean; type?: string; full?: boolean } = {}) => (
    <div className={opts.full ? "sm:col-span-2" : ""}>
      <label className="field-label">{label}</label>
      {opts.area ? <textarea rows={3} className="field resize-none" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`input-settings-${k}`} />
        : <input type={opts.type ?? "text"} className="field" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`input-settings-${k}`} />}
    </div>
  );

  return (
    <div className="space-y-6">
      <Panel eyebrow="Branding" title="Studio logo">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="flex h-32 w-full items-center justify-center rounded-2xl border border-dashed border-gold/40 bg-[repeating-conic-gradient(#f3ede4_0%_25%,#faf7f2_0%_50%)] bg-[length:16px_16px] p-4 sm:w-72">
            {logo ? <img src={logo} alt="Studio logo" className="max-h-full max-w-full object-contain" /> : <span className="font-serif text-xl text-espresso">The Cuteticle <em className="text-gold">Co.</em></span>}
          </div>
          <div className="space-y-3">
            <p className="text-sm text-espresso/65">Upload a high-resolution transparent PNG or SVG. Until then, the text wordmark is shown.</p>
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/png,image/svg+xml,image/webp" hidden onChange={(e) => { onLogo(e.target.files?.[0]); e.target.value = ""; }} />
              <button type="button" className="btn-primary !py-2.5" disabled={uploading} onClick={() => fileRef.current?.click()} data-testid="button-upload-logo"><Upload size={14} />{uploading ? "Uploading..." : logo ? "Replace logo" : "Upload logo"}</button>
              {logo && <button type="button" className="btn-ghost !py-2.5" onClick={() => save({ logoObjectPath: null }, "Reset to wordmark")} data-testid="button-reset-logo"><ImageOff size={14} /> Use wordmark</button>}
            </div>
          </div>
        </div>
      </Panel>
      <form onSubmit={submit} className="space-y-6">
        <Panel eyebrow="Identity & contact" title="Studio details">
          <div className="grid gap-5 sm:grid-cols-2">
            {inp("studioName", "Studio name")}{inp("founderName", "Founder name")}
            {inp("tagline", "Tagline", { full: true })}
            {inp("aboutSummary", "About summary", { area: true, full: true })}
            {inp("instagramUrl", "Instagram URL", { full: true })}
            {inp("contactEmail", "Contact email", { type: "email" })}{inp("contactPhone", "Contact phone")}
            {inp("whatsappNumber", "Verified WhatsApp business number (enables floating WhatsApp button)", { full: true })}
            {inp("address", "Address", { area: true, full: true })}
            {inp("bookingPolicyNote", "Booking policy note", { area: true, full: true })}
            {inp("privacyPolicyNote", "Privacy policy note", { area: true, full: true })}
          </div>
        </Panel>
        <Panel eyebrow="Leave a day blank to hide it" title="Business hours">
          <div className="space-y-2">
            {hours.map((h, i) => {
              const setH = (patch: Partial<BusinessHourEntry>) => setHours(hours.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={h.day} className="grid grid-cols-[6rem_1fr] items-center gap-3 rounded-xl border border-border p-3 md:grid-cols-[7rem_auto_1fr_1fr_1.4fr]">
                  <span className="font-serif text-espresso">{h.day}</span>
                  <Toggle checked={h.isClosed} onChange={(v) => setH({ isClosed: v })} label="Closed" testId={`toggle-closed-${h.day}`} />
                  <input type="time" disabled={h.isClosed} className="field !py-2" value={h.openTime ?? ""} onChange={(e) => setH({ openTime: e.target.value || null })} data-testid={`input-open-${h.day}`} />
                  <input type="time" disabled={h.isClosed} className="field !py-2" value={h.closeTime ?? ""} onChange={(e) => setH({ closeTime: e.target.value || null })} data-testid={`input-close-${h.day}`} />
                  <input placeholder="Note (e.g. by appointment)" className="field !py-2 col-span-2 md:col-span-1" value={h.note ?? ""} onChange={(e) => setH({ note: e.target.value || null })} />
                </div>
              );
            })}
          </div>
        </Panel>
        <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={update.isPending} data-testid="button-save-settings">{update.isPending ? "Saving..." : "Save settings"}</button></div>
      </form>
    </div>
  );
}

/* ---------------- SERVICES ---------------- */
const blankService = { category: CATEGORIES[0].name as string, name: "", description: "", priceLabel: "", durationMinutes: "", isFeatured: false, isActive: true, sortOrder: "0" };

export function ServicesSection() {
  const { data, isLoading } = useListServices({ includeInactive: true });
  const create = useCreateService();
  const update = useUpdateService();
  const del = useDeleteService();
  const inv = useInvalidate();
  const { toast } = useToast();
  const [edit, setEdit] = useState<StudioService | "new" | null>(null);
  const [f, setF] = useState(blankService);
  const key = getListServicesQueryKey() as unknown as unknown[];

  const open = (s: StudioService | "new") => {
    setEdit(s);
    setF(s === "new" ? blankService : { category: s.category, name: s.name, description: s.description, priceLabel: s.priceLabel ?? "", durationMinutes: s.durationMinutes?.toString() ?? "", isFeatured: s.isFeatured, isActive: s.isActive, sortOrder: String(s.sortOrder) });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const data = { category: f.category, name: f.name, description: f.description, priceLabel: f.priceLabel.trim() || null, durationMinutes: f.durationMinutes ? Number(f.durationMinutes) : null, isFeatured: f.isFeatured, isActive: f.isActive, sortOrder: Number(f.sortOrder) || 0 };
    const done = { onSuccess: () => { inv(key); setEdit(null); toast({ title: "Service saved" }); }, onError: () => toast({ title: "Could not save", variant: "destructive" }) };
    if (edit === "new") create.mutate({ data }, done);
    else if (edit) update.mutate({ id: edit.id, data }, done);
  };
  const patch = (s: StudioService, data: { isActive?: boolean; isFeatured?: boolean }) => update.mutate({ id: s.id, data }, { onSuccess: () => inv(key) });

  return (
    <Panel eyebrow="Menu" title="Services & pricing" action={<button type="button" className="btn-primary !py-2.5" onClick={() => open("new")} data-testid="button-add-service"><Plus size={14} /> Add service</button>}>
      {isLoading ? <Skeletons /> : !data?.length ? <Empty title="No services yet" text="Add your first service to build the public menu." /> : (
        <div className="space-y-8">
          {CATEGORIES.map((c) => {
            const list = data.filter((s) => s.category === c.name);
            if (!list.length) return null;
            return (
              <div key={c.name}>
                <p className="eyebrow mb-3">{c.name}</p>
                <div className="divide-y divide-border rounded-2xl border border-border">
                  {list.map((s) => (
                    <div key={s.id} className={`flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between ${s.isActive ? "" : "opacity-55"}`} data-testid={`row-admin-service-${s.id}`}>
                      <div className="min-w-0">
                        <p className="font-serif text-lg text-espresso">{s.name}</p>
                        <p className="text-sm text-espresso/55">{s.priceLabel ?? "Pricing upon inquiry"}{s.durationMinutes ? ` · ${s.durationMinutes} min` : ""}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-4">
                        <Toggle checked={s.isActive} onChange={(v) => patch(s, { isActive: v })} label="Active" testId={`toggle-active-${s.id}`} />
                        <Toggle checked={s.isFeatured} onChange={(v) => patch(s, { isFeatured: v })} label="Featured" testId={`toggle-featured-${s.id}`} />
                        <button type="button" className={iconBtn} onClick={() => open(s)} aria-label="Edit" data-testid={`button-edit-service-${s.id}`}><Pencil size={14} /></button>
                        <ConfirmDelete label={s.name} onConfirm={() => del.mutate({ id: s.id }, { onSuccess: () => inv(key) })}>
                          <button type="button" className={iconBtn} aria-label="Delete" data-testid={`button-delete-service-${s.id}`}><Trash2 size={14} /></button>
                        </ConfirmDelete>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl border-gold/30 bg-ivory sm:max-w-xl">
          <DialogHeader><DialogTitle className="font-serif text-2xl font-normal">{edit === "new" ? "New service" : "Edit service"}</DialogTitle></DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className="field-label">Category</label>
              <select className="field" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} data-testid="select-service-category">{CATEGORIES.map((c) => <option key={c.name}>{c.name}</option>)}</select></div>
            <div className="sm:col-span-2"><label className="field-label">Name</label><input required className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="input-service-name" /></div>
            <div className="sm:col-span-2"><label className="field-label">Description</label><textarea required rows={3} className="field resize-none" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} data-testid="input-service-description" /></div>
            <div><label className="field-label">Price label</label><input className="field" placeholder="Leave blank for inquiry" value={f.priceLabel} onChange={(e) => setF({ ...f, priceLabel: e.target.value })} data-testid="input-service-price" /></div>
            <div><label className="field-label">Duration (min)</label><input type="number" min={0} className="field" value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: e.target.value })} data-testid="input-service-duration" /></div>
            <div><label className="field-label">Sort order</label><input type="number" className="field" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value })} /></div>
            <div className="flex items-end gap-5 pb-3"><Toggle checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} label="Active" /><Toggle checked={f.isFeatured} onChange={(v) => setF({ ...f, isFeatured: v })} label="Featured" /></div>
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="btn-primary" disabled={create.isPending || update.isPending} data-testid="button-save-service">Save service</button></div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

/* ---------------- GALLERY ---------------- */
export function GallerySection() {
  const { data, isLoading } = useListGalleryItems();
  const create = useCreateGalleryItem();
  const update = useUpdateGalleryItem();
  const del = useDeleteGalleryItem();
  const { upload, uploading } = useObjectUpload();
  const inv = useInvalidate();
  const { toast } = useToast();
  const key = getListGalleryItemsQueryKey() as unknown as unknown[];
  const [edit, setEdit] = useState<GalleryItem | "new" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ title: "", category: CATEGORIES[0].name as string, caption: "", imageUrl: "", isFeatured: false, sortOrder: "0" });

  const open = (g: GalleryItem | "new") => {
    setEdit(g); setFile(null);
    setF(g === "new" ? { title: "", category: CATEGORIES[0].name, caption: "", imageUrl: "", isFeatured: false, sortOrder: "0" } : { title: g.title, category: g.category, caption: g.caption ?? "", imageUrl: g.imageUrl, isFeatured: g.isFeatured, sortOrder: String(g.sortOrder) });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let imageUrl = f.imageUrl;
    try { if (file) imageUrl = `/api/storage${await upload(file)}`; } catch { toast({ title: "Upload failed", variant: "destructive" }); return; }
    if (!imageUrl) { toast({ title: "Please choose a photo", variant: "destructive" }); return; }
    const data = { title: f.title, category: f.category, caption: f.caption.trim() || null, imageUrl, isFeatured: f.isFeatured, sortOrder: Number(f.sortOrder) || 0 };
    const done = { onSuccess: () => { inv(key); setEdit(null); toast({ title: "Gallery updated" }); } };
    if (edit === "new") create.mutate({ data }, done); else if (edit) update.mutate({ id: edit.id, data }, done);
  };
  const preview = file ? URL.createObjectURL(file) : f.imageUrl ? resolveImage(f.imageUrl) : null;

  return (
    <Panel eyebrow="Portfolio" title="Gallery manager" action={<button type="button" className="btn-primary !py-2.5" onClick={() => open("new")} data-testid="button-add-gallery"><Plus size={14} /> Add photo</button>}>
      {isLoading ? <Skeletons /> : !data?.length ? <Empty title="No photos yet" text="Upload your first portfolio image to bring the gallery to life." /> : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {data.map((g) => (
            <div key={g.id} className="group overflow-hidden rounded-2xl border border-border bg-ivory" data-testid={`card-admin-gallery-${g.id}`}>
              <div className="relative aspect-square">
                <img src={resolveImage(g.imageUrl)} alt={g.title} className="h-full w-full object-cover" />
                {g.isFeatured && <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[0.65rem] uppercase tracking-wider text-gold">Featured</span>}
              </div>
              <div className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0"><p className="truncate text-sm text-espresso">{g.title}</p><p className="truncate text-xs text-taupe">{g.category}</p></div>
                <div className="flex gap-1">
                  <button type="button" className={iconBtn} onClick={() => open(g)} aria-label="Edit" data-testid={`button-edit-gallery-${g.id}`}><Pencil size={13} /></button>
                  <ConfirmDelete label={g.title} onConfirm={() => del.mutate({ id: g.id }, { onSuccess: () => inv(key) })}>
                    <button type="button" className={iconBtn} aria-label="Delete" data-testid={`button-delete-gallery-${g.id}`}><Trash2 size={13} /></button>
                  </ConfirmDelete>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl border-gold/30 bg-ivory sm:max-w-xl">
          <DialogHeader><DialogTitle className="font-serif text-2xl font-normal">{edit === "new" ? "Add photo" : "Edit photo"}</DialogTitle></DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2 flex aspect-[16/10] cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gold/50 bg-white text-sm text-espresso/60" data-testid="input-gallery-file">
              {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : <span className="flex flex-col items-center gap-2"><Upload size={18} className="text-gold" />Choose a photo</span>}
              <input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <div><label className="field-label">Title</label><input required className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} data-testid="input-gallery-title" /></div>
            <div><label className="field-label">Category</label><select className="field" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c.name}>{c.name}</option>)}</select></div>
            <div className="sm:col-span-2"><label className="field-label">Caption</label><textarea rows={2} className="field resize-none" value={f.caption} onChange={(e) => setF({ ...f, caption: e.target.value })} /></div>
            <div><label className="field-label">Sort order</label><input type="number" className="field" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value })} /></div>
            <div className="flex items-end pb-3"><Toggle checked={f.isFeatured} onChange={(v) => setF({ ...f, isFeatured: v })} label="Featured" /></div>
            <div className="sm:col-span-2 flex justify-end"><button type="submit" className="btn-primary" disabled={uploading || create.isPending || update.isPending} data-testid="button-save-gallery">{uploading ? "Uploading..." : "Save photo"}</button></div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

/* ---------------- REVIEWS ---------------- */
export function ReviewsSection() {
  const { data, isLoading } = useListReviews({ includeUnpublished: true });
  const create = useCreateReview();
  const update = useUpdateReview();
  const del = useDeleteReview();
  const inv = useInvalidate();
  const key = getListReviewsQueryKey() as unknown as unknown[];
  const [edit, setEdit] = useState<ClientReview | "new" | null>(null);
  const [f, setF] = useState({ clientName: "", serviceCategory: "", rating: 5, quote: "", isPublished: true });
  const open = (r: ClientReview | "new") => {
    setEdit(r);
    setF(r === "new" ? { clientName: "", serviceCategory: "", rating: 5, quote: "", isPublished: true } : { clientName: r.clientName, serviceCategory: r.serviceCategory ?? "", rating: r.rating, quote: r.quote, isPublished: r.isPublished });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const data = { ...f, serviceCategory: f.serviceCategory || null };
    const done = { onSuccess: () => { inv(key); setEdit(null); } };
    if (edit === "new") create.mutate({ data }, done); else if (edit) update.mutate({ id: edit.id, data }, done);
  };
  return (
    <Panel eyebrow="Only add genuine, verified feedback" title="Client reviews" action={<button type="button" className="btn-primary !py-2.5" onClick={() => open("new")} data-testid="button-add-review"><Plus size={14} /> Add review</button>}>
      {isLoading ? <Skeletons /> : !data?.length ? <Empty title="No reviews yet" text="The reviews section stays hidden on your site until you publish one." /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((r) => (
            <div key={r.id} className={`rounded-2xl border border-border p-5 ${r.isPublished ? "bg-white" : "bg-ivory opacity-70"}`} data-testid={`card-admin-review-${r.id}`}>
              <div className="flex items-center justify-between">
                <div className="flex gap-0.5 text-gold">{Array.from({ length: r.rating }).map((_, i) => <Star key={i} size={13} fill="currentColor" />)}</div>
                <Toggle checked={r.isPublished} onChange={(v) => update.mutate({ id: r.id, data: { isPublished: v } }, { onSuccess: () => inv(key) })} label="Published" testId={`toggle-publish-${r.id}`} />
              </div>
              <p className="mt-3 font-serif text-lg leading-snug text-espresso">"{r.quote}"</p>
              <div className="mt-4 flex items-center justify-between">
                <p className="text-sm text-espresso/60">{r.clientName}{r.serviceCategory ? ` · ${r.serviceCategory}` : ""}</p>
                <div className="flex gap-1">
                  <button type="button" className={iconBtn} onClick={() => open(r)} aria-label="Edit" data-testid={`button-edit-review-${r.id}`}><Pencil size={13} /></button>
                  <ConfirmDelete label="this review" onConfirm={() => del.mutate({ id: r.id }, { onSuccess: () => inv(key) })}>
                    <button type="button" className={iconBtn} aria-label="Delete" data-testid={`button-delete-review-${r.id}`}><Trash2 size={13} /></button>
                  </ConfirmDelete>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="rounded-2xl border-gold/30 bg-ivory sm:max-w-lg">
          <DialogHeader><DialogTitle className="font-serif text-2xl font-normal">{edit === "new" ? "Add review" : "Edit review"}</DialogTitle></DialogHeader>
          <form onSubmit={submit} className="grid gap-4">
            <div><label className="field-label">Client name</label><input required className="field" value={f.clientName} onChange={(e) => setF({ ...f, clientName: e.target.value })} data-testid="input-review-name" /></div>
            <div><label className="field-label">Service category</label><select className="field" value={f.serviceCategory} onChange={(e) => setF({ ...f, serviceCategory: e.target.value })}><option value="">None</option>{CATEGORIES.map((c) => <option key={c.name}>{c.name}</option>)}</select></div>
            <div><label className="field-label">Rating</label>
              <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" onClick={() => setF({ ...f, rating: n })} className="text-gold" aria-label={`${n} stars`} data-testid={`button-rating-${n}`}><Star size={22} fill={n <= f.rating ? "currentColor" : "none"} /></button>)}</div></div>
            <div><label className="field-label">Quote</label><textarea required rows={4} className="field resize-none" value={f.quote} onChange={(e) => setF({ ...f, quote: e.target.value })} data-testid="input-review-quote" /></div>
            <Toggle checked={f.isPublished} onChange={(v) => setF({ ...f, isPublished: v })} label="Publish on website" />
            <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={create.isPending || update.isPending} data-testid="button-save-review">Save review</button></div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

/* ---------------- BOOKINGS ---------------- */
const BOOKING_STATUSES = ["pending", "confirmed", "completed", "cancelled"];
export function BookingsSection() {
  const [status, setStatus] = useState("all");
  const { data, isLoading } = useListBookings(status === "all" ? undefined : { status });
  return (
    <Panel eyebrow="Appointment requests" title="Bookings">
      <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto">
        {["all", ...BOOKING_STATUSES].map((s) => <button key={s} type="button" className="chip capitalize" data-active={status === s} onClick={() => setStatus(s)} data-testid={`button-booking-filter-${s}`}>{s}</button>)}
      </div>
      {isLoading ? <Skeletons /> : !data?.length ? <Empty title="No bookings here" text="Requests from the Book Now page will appear in this list." /> : (
        <div className="space-y-3">{data.map((b) => <BookingRow key={b.id} b={b} />)}</div>
      )}
    </Panel>
  );
}

function BookingRow({ b }: { b: BookingRequest }) {
  const update = useUpdateBooking();
  const del = useDeleteBooking();
  const inv = useInvalidate();
  const key = getListBookingsQueryKey() as unknown as unknown[];
  const [notes, setNotes] = useState(b.adminNotes ?? "");
  const [open, setOpen] = useState(false);
  const set = (data: { status?: string; adminNotes?: string | null }) => update.mutate({ id: b.id, data }, { onSuccess: () => inv(key) });
  return (
    <div className="rounded-2xl border border-border p-5" data-testid={`row-booking-${b.id}`}>
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex items-center gap-3"><p className="font-serif text-xl text-espresso">{b.clientName}</p><StatusPill status={b.status} /></div>
          <p className="mt-1 text-sm text-espresso/70">{b.serviceName} <span className="text-taupe">· {b.serviceCategory}</span></p>
          <p className="mt-1 text-sm text-espresso/60">{b.preferredDate} · {b.preferredTimeWindow}</p>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            <a href={`mailto:${b.clientEmail}`} className="inline-flex items-center gap-1.5 text-espresso/70 hover:text-gold"><Mail size={13} />{b.clientEmail}</a>
            {b.clientPhone && <a href={`tel:${b.clientPhone}`} className="inline-flex items-center gap-1.5 text-espresso/70 hover:text-gold"><Phone size={13} />{b.clientPhone}</a>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {b.status !== "confirmed" && b.status !== "completed" && <button type="button" className="rounded-full bg-espresso px-4 py-2 text-xs uppercase tracking-wider text-ivory" onClick={() => set({ status: "confirmed" })} data-testid={`button-confirm-booking-${b.id}`}>Confirm</button>}
          {b.status === "confirmed" && <button type="button" className="rounded-full bg-gold px-4 py-2 text-xs uppercase tracking-wider text-white" onClick={() => set({ status: "completed" })} data-testid={`button-complete-booking-${b.id}`}>Complete</button>}
          {b.status !== "cancelled" && <button type="button" className="rounded-full border border-border px-4 py-2 text-xs uppercase tracking-wider text-espresso/70" onClick={() => set({ status: "cancelled" })} data-testid={`button-cancel-booking-${b.id}`}>Cancel</button>}
          <button type="button" className={iconBtn} onClick={() => setOpen(!open)} aria-label="Notes" data-testid={`button-notes-booking-${b.id}`}><Pencil size={13} /></button>
          <ConfirmDelete label="this booking" onConfirm={() => del.mutate({ id: b.id }, { onSuccess: () => inv(key) })}>
            <button type="button" className={iconBtn} aria-label="Delete" data-testid={`button-delete-booking-${b.id}`}><Trash2 size={13} /></button>
          </ConfirmDelete>
        </div>
      </div>
      {b.notes && <p className="mt-3 rounded-xl bg-ivory p-3 text-sm text-espresso/70"><span className="text-taupe">Client note: </span>{b.notes}</p>}
      {b.adminNotes && !open && <p className="mt-2 rounded-xl bg-blush/30 p-3 text-sm text-espresso/70"><span className="text-taupe">Private: </span>{b.adminNotes}</p>}
      {open && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input className="field" placeholder="Private admin notes" value={notes} onChange={(e) => setNotes(e.target.value)} data-testid={`input-admin-notes-${b.id}`} />
          <button type="button" className="btn-primary !py-2.5" onClick={() => { set({ adminNotes: notes.trim() || null }); setOpen(false); }} data-testid={`button-save-notes-${b.id}`}>Save</button>
        </div>
      )}
      <p className="mt-3 text-xs text-espresso/40">Received {fmt(b.createdAt)}</p>
    </div>
  );
}

/* ---------------- INQUIRIES ---------------- */
const INQ = ["new", "read", "replied", "archived"];
export function InquiriesSection() {
  const [status, setStatus] = useState("all");
  const { data, isLoading } = useListInquiries(status === "all" ? undefined : { status });
  const update = useUpdateInquiry();
  const del = useDeleteInquiry();
  const inv = useInvalidate();
  const key = getListInquiriesQueryKey() as unknown as unknown[];
  const set = (id: number, s: string) => update.mutate({ id, data: { status: s } }, { onSuccess: () => inv(key) });
  return (
    <Panel eyebrow="Messages" title="Inquiries">
      <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto">
        {["all", ...INQ].map((s) => <button key={s} type="button" className="chip capitalize" data-active={status === s} onClick={() => setStatus(s)} data-testid={`button-inquiry-filter-${s}`}>{s}</button>)}
      </div>
      {isLoading ? <Skeletons /> : !data?.length ? <Empty title="Inbox is clear" text="Messages from the contact form will arrive here." /> : (
        <div className="space-y-3">
          {data.map((q) => (
            <div key={q.id} className="rounded-2xl border border-border p-5" data-testid={`row-inquiry-${q.id}`}>
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-3"><p className="font-serif text-xl text-espresso">{q.subject}</p><StatusPill status={q.status} /></div>
                <p className="text-xs text-espresso/45">{fmt(q.createdAt)}</p>
              </div>
              <p className="mt-1 text-sm text-espresso/65">{q.name} · <a href={`mailto:${q.email}`} className="hover:text-gold">{q.email}</a>{q.phone ? ` · ${q.phone}` : ""}</p>
              <p className="mt-3 whitespace-pre-line leading-relaxed text-espresso/80">{q.message}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {["read", "replied", "archived"].filter((s) => s !== q.status).map((s) => (
                  <button key={s} type="button" className="rounded-full border border-border px-4 py-2 text-xs uppercase tracking-wider text-espresso/70 hover:border-gold" onClick={() => set(q.id, s)} data-testid={`button-inquiry-${s}-${q.id}`}>Mark {s}</button>
                ))}
                <a href={`mailto:${q.email}?subject=${encodeURIComponent("Re: " + q.subject)}`} className="rounded-full bg-espresso px-4 py-2 text-xs uppercase tracking-wider text-ivory" onClick={() => set(q.id, "replied")} data-testid={`link-reply-${q.id}`}>Reply</a>
                <ConfirmDelete label="this inquiry" onConfirm={() => del.mutate({ id: q.id }, { onSuccess: () => inv(key) })}>
                  <button type="button" className={iconBtn} aria-label="Delete" data-testid={`button-delete-inquiry-${q.id}`}><Trash2 size={13} /></button>
                </ConfirmDelete>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

/* ---------------- INSTAGRAM FEED ---------------- */
export function InstagramSection() {
  const { data, isLoading } = useListInstagramPosts({ includeUnpublished: true });
  const create = useCreateInstagramPost();
  const update = useUpdateInstagramPost();
  const del = useDeleteInstagramPost();
  const { upload, uploading } = useObjectUpload();
  const inv = useInvalidate();
  const { toast } = useToast();
  const key = getListInstagramPostsQueryKey() as unknown as unknown[];
  const [edit, setEdit] = useState<InstagramPost | "new" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ imageUrl: "", postUrl: "https://www.instagram.com/thecuteticleco/", caption: "", isPublished: true, sortOrder: "0" });

  const open = (p: InstagramPost | "new") => {
    setEdit(p);
    setFile(null);
    setF(
      p === "new"
        ? { imageUrl: "", postUrl: "https://www.instagram.com/thecuteticleco/", caption: "", isPublished: true, sortOrder: "0" }
        : { imageUrl: p.imageUrl, postUrl: p.postUrl, caption: p.caption ?? "", isPublished: p.isPublished, sortOrder: String(p.sortOrder) },
    );
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let imageUrl = f.imageUrl;
    try {
      if (file) imageUrl = `/api/storage${await upload(file)}`;
    } catch {
      toast({ title: "Upload failed", variant: "destructive" });
      return;
    }
    if (!imageUrl) {
      toast({ title: "Please choose a photo", variant: "destructive" });
      return;
    }
    const payload = {
      imageUrl,
      postUrl: f.postUrl.trim() || "https://www.instagram.com/thecuteticleco/",
      caption: f.caption.trim() || null,
      isPublished: f.isPublished,
      sortOrder: Number(f.sortOrder) || 0,
    };
    const done = { onSuccess: () => { inv(key); setEdit(null); toast({ title: "Instagram feed updated" }); } };
    if (edit === "new") create.mutate({ data: payload }, done);
    else if (edit) update.mutate({ id: edit.id, data: payload }, done);
  };

  const preview = file ? URL.createObjectURL(file) : f.imageUrl ? resolveImage(f.imageUrl) : null;

  return (
    <Panel
      eyebrow="Curated Instagram grid"
      title="Instagram feed"
      action={
        <button type="button" className="btn-primary !py-2.5" onClick={() => open("new")} data-testid="button-add-instagram">
          <Plus size={14} /> Add post
        </button>
      }
    >
      {isLoading ? (
        <Skeletons />
      ) : !data?.length ? (
        <Empty
          title="No Instagram posts added yet"
          text="Upload studio images and link them to your @thecuteticleco posts to populate the homepage Instagram grid."
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {data.map((p) => (
            <div key={p.id} className={`overflow-hidden rounded-2xl border border-border bg-ivory ${p.isPublished ? "" : "opacity-60"}`} data-testid={`card-admin-instagram-${p.id}`}>
              <div className="aspect-square overflow-hidden">
                <img src={resolveImage(p.imageUrl)} alt={p.caption ?? "Instagram post"} className="h-full w-full object-cover" />
              </div>
              <div className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-espresso">{p.caption || "Instagram post"}</p>
                  <a href={p.postUrl} target="_blank" rel="noreferrer" className="block truncate text-xs text-gold hover:underline">
                    View link
                  </a>
                </div>
                <div className="flex gap-1">
                  <button type="button" className={iconBtn} onClick={() => open(p)} aria-label="Edit" data-testid={`button-edit-instagram-${p.id}`}>
                    <Pencil size={13} />
                  </button>
                  <ConfirmDelete label="this Instagram post" onConfirm={() => del.mutate({ id: p.id }, { onSuccess: () => inv(key) })}>
                    <button type="button" className={iconBtn} aria-label="Delete" data-testid={`button-delete-instagram-${p.id}`}>
                      <Trash2 size={13} />
                    </button>
                  </ConfirmDelete>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl border-gold/30 bg-ivory sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              {edit === "new" ? "Add Instagram post" : "Edit Instagram post"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2 flex aspect-[16/10] cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gold/50 bg-white text-sm text-espresso/60">
              {preview ? (
                <img src={preview} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="flex flex-col items-center gap-2">
                  <Upload size={18} className="text-gold" />
                  Choose an image
                </span>
              )}
              <input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <div className="sm:col-span-2">
              <label className="field-label">Instagram post link</label>
              <input required type="url" className="field" value={f.postUrl} onChange={(e) => setF({ ...f, postUrl: e.target.value })} placeholder="https://www.instagram.com/p/..." />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Caption (optional)</label>
              <input className="field" value={f.caption} onChange={(e) => setF({ ...f, caption: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Sort order</label>
              <input type="number" className="field" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value })} />
            </div>
            <div className="flex items-end pb-3">
              <Toggle checked={f.isPublished} onChange={(v) => setF({ ...f, isPublished: v })} label="Published" />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button type="submit" className="btn-primary" disabled={uploading || create.isPending || update.isPending}>
                {uploading ? "Uploading..." : "Save post"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

