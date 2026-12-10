import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Pencil,
  Plus,
  Scissors,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  getGetAdminSummaryQueryKey,
  getListServiceCategoriesQueryKey,
  getListServicesQueryKey,
  useCreateService,
  useCreateServiceCategory,
  useDeleteService,
  useDeleteServiceCategory,
  useGetStudioSettings,
  useListServiceCategories,
  useListServices,
  useReorderServices,
  useUpdateService,
  useUpdateServiceCategory,
  type ServiceAddon,
  type ServiceCategory,
  type StudioService,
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
  Toggle,
  useObjectUpload,
} from "@/components/admin-kit";
import { formatDuration, formatServicePrice, resolveImage } from "@/lib/site";

const iconBtn =
  "flex h-9 w-9 items-center justify-center rounded-full border border-border text-espresso/70 hover:border-gold hover:text-espresso transition-colors disabled:opacity-35";

interface AddonDraft {
  name: string;
  priceAmount: string;
  durationMinutes: string;
}

interface ServiceFormState {
  categoryId: string;
  category: string;
  name: string;
  shortDescription: string;
  detailedDescription: string;
  featuredImageUrl: string;
  pricingType: "on_request" | "fixed" | "starting";
  priceAmount: string;
  durationMinutes: string;
  preparationInstructions: string;
  aftercareInstructions: string;
  addons: AddonDraft[];
  bookingMode: "informational" | "bookable";
  bookingAvailabilityNote: string;
  isFeatured: boolean;
  isActive: boolean;
  sortOrder: string;
}

const emptyServiceForm = (cat?: ServiceCategory): ServiceFormState => ({
  categoryId: cat ? String(cat.id) : "",
  category: cat?.name ?? "Nail Care & Enhancements",
  name: "",
  shortDescription: "",
  detailedDescription: "",
  featuredImageUrl: "",
  pricingType: "on_request",
  priceAmount: "",
  durationMinutes: "",
  preparationInstructions: "",
  aftercareInstructions: "",
  addons: [],
  bookingMode: "informational",
  bookingAvailabilityNote: "",
  isFeatured: false,
  isActive: true,
  sortOrder: "0",
});

export function AdminServicesCatalogue() {
  const [subTab, setSubTab] = useState<"services" | "categories">("services");
  const { data: settings } = useGetStudioSettings();
  const defaultCurrency = settings?.defaultCurrency || "TTD";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            className="chip inline-flex items-center gap-2"
            data-active={subTab === "services"}
            onClick={() => setSubTab("services")}
            data-testid="button-subtab-services"
          >
            <Scissors size={13} /> Service Listings
          </button>
          <button
            type="button"
            className="chip inline-flex items-center gap-2"
            data-active={subTab === "categories"}
            onClick={() => setSubTab("categories")}
            data-testid="button-subtab-categories"
          >
            <FolderOpen size={13} /> Service Categories
          </button>
        </div>
        <p className="text-xs tracking-[0.14em] uppercase text-taupe">
          Default currency: {defaultCurrency}
        </p>
      </div>

      {subTab === "services" ? (
        <ServicesManager defaultCurrency={defaultCurrency} />
      ) : (
        <CategoriesManager />
      )}
    </div>
  );
}

function ServicesManager({ defaultCurrency }: { defaultCurrency: string }) {
  const { data: categories } = useListServiceCategories({ includeInactive: true });
  const { data: services, isLoading } = useListServices({ includeInactive: true });
  const create = useCreateService();
  const update = useUpdateService();
  const del = useDeleteService();
  const reorder = useReorderServices();
  const { upload, uploading } = useObjectUpload();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [edit, setEdit] = useState<StudioService | "new" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState<ServiceFormState>(() => emptyServiceForm());
  const [formError, setFormError] = useState<string | null>(null);

  const inv = () => {
    qc.invalidateQueries({ queryKey: getListServicesQueryKey() });
    qc.invalidateQueries({
      queryKey: getListServicesQueryKey({ includeInactive: true }),
    });
    qc.invalidateQueries({ queryKey: getGetAdminSummaryQueryKey() });
  };

  const sortedCategories = [...(categories ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );

  const openModal = (s: StudioService | "new") => {
    setFormError(null);
    setFile(null);
    setEdit(s);
    if (s === "new") {
      setForm(emptyServiceForm(sortedCategories[0]));
      return;
    }
    setForm({
      categoryId: s.categoryId ? String(s.categoryId) : "",
      category: s.category,
      name: s.name,
      shortDescription: s.shortDescription || s.description,
      detailedDescription: s.detailedDescription ?? "",
      featuredImageUrl: s.featuredImageUrl ?? "",
      pricingType:
        s.pricingType === "fixed" || s.pricingType === "starting"
          ? s.pricingType
          : "on_request",
      priceAmount: s.priceAmount && s.priceAmount > 0 ? String(s.priceAmount) : "",
      durationMinutes:
        s.durationMinutes && s.durationMinutes > 0
          ? String(s.durationMinutes)
          : "",
      preparationInstructions: s.preparationInstructions ?? "",
      aftercareInstructions: s.aftercareInstructions ?? "",
      addons: (s.addons ?? []).map((a) => ({
        name: a.name,
        priceAmount:
          a.priceAmount != null && a.priceAmount > 0 ? String(a.priceAmount) : "",
        durationMinutes:
          a.durationMinutes != null && a.durationMinutes > 0
            ? String(a.durationMinutes)
            : "",
      })),
      bookingMode: s.bookingMode === "bookable" ? "bookable" : "informational",
      bookingAvailabilityNote: s.bookingAvailabilityNote ?? "",
      isFeatured: s.isFeatured,
      isActive: s.isActive,
      sortOrder: String(s.sortOrder),
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAmount =
      form.pricingType === "on_request"
        ? null
        : form.priceAmount.trim()
          ? Number(form.priceAmount)
          : null;

    if (
      form.pricingType !== "on_request" &&
      (parsedAmount == null || Number.isNaN(parsedAmount) || parsedAmount <= 0)
    ) {
      setFormError(
        `Please enter a valid price greater than 0 ${defaultCurrency}, or choose Price on request.`,
      );
      return;
    }

    const parsedDuration = form.durationMinutes.trim()
      ? Number(form.durationMinutes)
      : null;

    if (
      form.bookingMode === "bookable" &&
      (parsedDuration == null ||
        Number.isNaN(parsedDuration) ||
        parsedDuration <= 0)
    ) {
      setFormError(
        "A valid duration in minutes is required before a service can be published as bookable online.",
      );
      return;
    }

    let featuredImageUrl: string | null = form.featuredImageUrl.trim() || null;
    if (file) {
      try {
        featuredImageUrl = `/api/storage${await upload(file)}`;
      } catch {
        toast({ title: "Image upload failed", variant: "destructive" });
        return;
      }
    }

    const addons: ServiceAddon[] = form.addons
      .filter((a) => a.name.trim().length > 0)
      .map((a) => ({
        name: a.name.trim(),
        priceAmount:
          a.priceAmount.trim() && Number(a.priceAmount) > 0
            ? Number(a.priceAmount)
            : null,
        durationMinutes:
          a.durationMinutes.trim() && Number(a.durationMinutes) > 0
            ? Math.round(Number(a.durationMinutes))
            : null,
      }));

    const selectedCat = sortedCategories.find(
      (c) => String(c.id) === form.categoryId || c.name === form.category,
    );

    const payload = {
      categoryId: selectedCat?.id ?? null,
      category: selectedCat?.name ?? form.category,
      name: form.name.trim(),
      shortDescription: form.shortDescription.trim(),
      description: form.shortDescription.trim(),
      detailedDescription: form.detailedDescription.trim() || null,
      featuredImageUrl,
      pricingType: form.pricingType,
      priceAmount: parsedAmount,
      currency: defaultCurrency,
      durationMinutes:
        parsedDuration && parsedDuration > 0 ? Math.round(parsedDuration) : null,
      preparationInstructions: form.preparationInstructions.trim() || null,
      aftercareInstructions: form.aftercareInstructions.trim() || null,
      addons,
      bookingMode: form.bookingMode,
      bookingAvailabilityNote: form.bookingAvailabilityNote.trim() || null,
      isFeatured: form.isFeatured,
      isActive: form.isActive,
      sortOrder: Number(form.sortOrder) || 0,
    };

    const opts = {
      onSuccess: () => {
        inv();
        setEdit(null);
        toast({ title: "Service saved" });
      },
      onError: () => {
        toast({ title: "Could not save service", variant: "destructive" });
      },
    };

    if (edit === "new") create.mutate({ data: payload }, opts);
    else if (edit) update.mutate({ id: edit.id, data: payload }, opts);
  };

  const moveService = (list: StudioService[], idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const reordered = [...list];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(target, 0, moved);
    const items = reordered.map((s, order) => ({ id: s.id, sortOrder: order + 1 }));
    reorder.mutate(
      { data: { items } },
      {
        onSuccess: () => inv(),
        onError: () => toast({ title: "Could not reorder", variant: "destructive" }),
      },
    );
  };

  const previewUrl = file
    ? URL.createObjectURL(file)
    : form.featuredImageUrl
      ? resolveImage(form.featuredImageUrl)
      : null;

  return (
    <Panel
      eyebrow="Database-Driven Catalogue"
      title="Service listings"
      action={
        <button
          type="button"
          className="btn-primary !py-2.5"
          onClick={() => openModal("new")}
          data-testid="button-add-service"
        >
          <Plus size={14} /> Add service
        </button>
      }
    >
      {isLoading ? (
        <Skeletons />
      ) : !services?.length ? (
        <Empty
          title="No individual services published yet"
          text="Your five studio categories are live with enquiry options. Add your confirmed treatments, pricing (in TTD), duration, and booking settings here whenever you are ready."
        />
      ) : (
        <div className="space-y-8">
          {sortedCategories.map((cat) => {
            const list = services
              .filter((s) => s.categoryId === cat.id || s.category === cat.name)
              .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
            if (!list.length) return null;

            return (
              <div key={cat.id}>
                <p className="eyebrow mb-3">{cat.name}</p>
                <div className="divide-y divide-border rounded-2xl border border-border">
                  {list.map((s, idx) => {
                    const price = formatServicePrice(s, defaultCurrency);
                    const duration = formatDuration(s.durationMinutes);
                    return (
                      <div
                        key={s.id}
                        className={`flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between ${
                          s.isActive ? "" : "opacity-55"
                        }`}
                        data-testid={`row-admin-service-${s.id}`}
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          {s.featuredImageUrl && (
                            <img
                              src={resolveImage(s.featuredImageUrl)}
                              alt={s.name}
                              className="h-12 w-12 shrink-0 rounded-xl object-cover"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-serif text-lg text-espresso">
                                {s.name}
                              </p>
                              <span className="rounded-full border border-gold/30 bg-ivory px-2.5 py-0.5 text-[0.65rem] uppercase tracking-wider text-espresso/75">
                                {s.isBookable ? "Bookable" : "Informational"}
                              </span>
                            </div>
                            <p className="text-sm text-espresso/60">
                              {price.label}
                              {duration ? ` · ${duration}` : ""}
                              {s.addons.length > 0
                                ? ` · ${s.addons.length} add-on${s.addons.length > 1 ? "s" : ""}`
                                : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <Toggle
                            checked={s.isActive}
                            onChange={(v) =>
                              update.mutate(
                                { id: s.id, data: { isActive: v } },
                                { onSuccess: inv },
                              )
                            }
                            label="Active"
                            testId={`toggle-active-${s.id}`}
                          />
                          <Toggle
                            checked={s.isFeatured}
                            onChange={(v) =>
                              update.mutate(
                                { id: s.id, data: { isFeatured: v } },
                                { onSuccess: inv },
                              )
                            }
                            label="Featured"
                            testId={`toggle-featured-${s.id}`}
                          />
                          <button
                            type="button"
                            className={iconBtn}
                            disabled={idx === 0 || reorder.isPending}
                            onClick={() => moveService(list, idx, -1)}
                            aria-label="Move up"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            className={iconBtn}
                            disabled={idx === list.length - 1 || reorder.isPending}
                            onClick={() => moveService(list, idx, 1)}
                            aria-label="Move down"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            className={iconBtn}
                            onClick={() => openModal(s)}
                            aria-label="Edit"
                            data-testid={`button-edit-service-${s.id}`}
                          >
                            <Pencil size={14} />
                          </button>
                          <ConfirmDelete
                            label={s.name}
                            onConfirm={() =>
                              del.mutate({ id: s.id }, { onSuccess: inv })
                            }
                          >
                            <button
                              type="button"
                              className={iconBtn}
                              aria-label="Delete"
                              data-testid={`button-delete-service-${s.id}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </ConfirmDelete>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-2xl border-gold/30 bg-ivory sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              {edit === "new" ? "New service listing" : "Edit service listing"}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
            {/* Featured image upload */}
            <div className="sm:col-span-2">
              <label className="field-label">Featured image (optional)</label>
              <label className="flex aspect-[21/9] cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gold/50 bg-white text-sm text-espresso/60">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Service preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex flex-col items-center gap-1.5">
                    <Upload size={18} className="text-gold" />
                    Upload service image
                  </span>
                )}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
              {(file || form.featuredImageUrl) && (
                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    setForm({ ...form, featuredImageUrl: "" });
                  }}
                  className="mt-1.5 text-xs text-taupe hover:text-espresso"
                >
                  Remove image
                </button>
              )}
            </div>

            <div>
              <label className="field-label">Category</label>
              <select
                className="field"
                value={form.category}
                onChange={(e) => {
                  const cat = sortedCategories.find(
                    (c) => c.name === e.target.value,
                  );
                  setForm({
                    ...form,
                    category: e.target.value,
                    categoryId: cat ? String(cat.id) : "",
                  });
                }}
                data-testid="select-service-category"
              >
                {sortedCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label">Service name</label>
              <input
                required
                className="field"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                data-testid="input-service-name"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="field-label">Short description</label>
              <textarea
                required
                rows={2}
                className="field resize-none"
                value={form.shortDescription}
                onChange={(e) =>
                  setForm({ ...form, shortDescription: e.target.value })
                }
                data-testid="input-service-short-description"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="field-label">
                Detailed description (shown when visitors view service details)
              </label>
              <textarea
                rows={3}
                className="field resize-none"
                value={form.detailedDescription}
                onChange={(e) =>
                  setForm({ ...form, detailedDescription: e.target.value })
                }
                data-testid="input-service-detailed-description"
              />
            </div>

            <div>
              <label className="field-label">Pricing type</label>
              <select
                className="field"
                value={form.pricingType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pricingType: e.target.value as ServiceFormState["pricingType"],
                  })
                }
                data-testid="select-pricing-type"
              >
                <option value="on_request">Price on request</option>
                <option value="fixed">Fixed price ({defaultCurrency})</option>
                <option value="starting">Starting price ({defaultCurrency})</option>
              </select>
            </div>

            <div>
              <label className="field-label">
                Price amount ({defaultCurrency})
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                disabled={form.pricingType === "on_request"}
                className="field disabled:opacity-50"
                placeholder={
                  form.pricingType === "on_request"
                    ? "Price on request"
                    : `e.g. 250`
                }
                value={form.pricingType === "on_request" ? "" : form.priceAmount}
                onChange={(e) =>
                  setForm({ ...form, priceAmount: e.target.value })
                }
                data-testid="input-service-price-amount"
              />
            </div>

            <div>
              <label className="field-label">Booking mode</label>
              <select
                className="field"
                value={form.bookingMode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    bookingMode: e.target.value as ServiceFormState["bookingMode"],
                  })
                }
                data-testid="select-booking-mode"
              >
                <option value="informational">
                  Informational only (Enquire Now)
                </option>
                <option value="bookable">
                  Bookable online (requires duration)
                </option>
              </select>
            </div>

            <div>
              <label className="field-label">
                Duration (minutes){form.bookingMode === "bookable" ? " *" : ""}
              </label>
              <input
                type="number"
                min="5"
                required={form.bookingMode === "bookable"}
                className="field"
                placeholder="e.g. 60"
                value={form.durationMinutes}
                onChange={(e) =>
                  setForm({ ...form, durationMinutes: e.target.value })
                }
                data-testid="input-service-duration"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="field-label">
                Booking availability note (optional)
              </label>
              <input
                className="field"
                placeholder="e.g. Available by appointment Tuesday to Saturday"
                value={form.bookingAvailabilityNote}
                onChange={(e) =>
                  setForm({ ...form, bookingAvailabilityNote: e.target.value })
                }
              />
            </div>

            <div>
              <label className="field-label">
                Preparation instructions (optional)
              </label>
              <textarea
                rows={3}
                className="field resize-none"
                value={form.preparationInstructions}
                onChange={(e) =>
                  setForm({ ...form, preparationInstructions: e.target.value })
                }
              />
            </div>

            <div>
              <label className="field-label">
                Aftercare instructions (optional)
              </label>
              <textarea
                rows={3}
                className="field resize-none"
                value={form.aftercareInstructions}
                onChange={(e) =>
                  setForm({ ...form, aftercareInstructions: e.target.value })
                }
              />
            </div>

            {/* Optional Add-ons */}
            <div className="sm:col-span-2 rounded-2xl border border-gold/20 bg-white p-4">
              <div className="flex items-center justify-between">
                <p className="field-label !mb-0">Optional add-ons</p>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      addons: [
                        ...form.addons,
                        { name: "", priceAmount: "", durationMinutes: "" },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs uppercase tracking-wider text-gold hover:text-espresso"
                >
                  <Plus size={13} /> Add option
                </button>
              </div>
              {form.addons.length > 0 && (
                <div className="mt-3 space-y-2">
                  {form.addons.map((addon, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[1fr_5.5rem_5.5rem_auto] items-center gap-2"
                    >
                      <input
                        className="field !py-2 text-sm"
                        placeholder="Add-on name"
                        value={addon.name}
                        onChange={(e) => {
                          const next = [...form.addons];
                          next[idx] = { ...addon, name: e.target.value };
                          setForm({ ...form, addons: next });
                        }}
                      />
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        className="field !py-2 text-sm"
                        placeholder={defaultCurrency}
                        value={addon.priceAmount}
                        onChange={(e) => {
                          const next = [...form.addons];
                          next[idx] = { ...addon, priceAmount: e.target.value };
                          setForm({ ...form, addons: next });
                        }}
                      />
                      <input
                        type="number"
                        min="5"
                        className="field !py-2 text-sm"
                        placeholder="Min"
                        value={addon.durationMinutes}
                        onChange={(e) => {
                          const next = [...form.addons];
                          next[idx] = {
                            ...addon,
                            durationMinutes: e.target.value,
                          };
                          setForm({ ...form, addons: next });
                        }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            addons: form.addons.filter((_, j) => j !== idx),
                          })
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-espresso/60 hover:text-destructive"
                        aria-label="Remove add-on"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="field-label">Display order</label>
              <input
                type="number"
                className="field"
                value={form.sortOrder}
                onChange={(e) =>
                  setForm({ ...form, sortOrder: e.target.value })
                }
              />
            </div>

            <div className="flex items-end gap-5 pb-3">
              <Toggle
                checked={form.isActive}
                onChange={(v) => setForm({ ...form, isActive: v })}
                label="Active"
              />
              <Toggle
                checked={form.isFeatured}
                onChange={(v) => setForm({ ...form, isFeatured: v })}
                label="Featured"
              />
            </div>

            {formError && (
              <p className="sm:col-span-2 rounded-xl bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
                {formError}
              </p>
            )}

            <div className="sm:col-span-2 flex justify-end pt-2">
              <button
                type="submit"
                className="btn-primary"
                disabled={uploading || create.isPending || update.isPending}
                data-testid="button-save-service"
              >
                {uploading ? "Uploading..." : "Save service"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function CategoriesManager() {
  const { data: categories, isLoading } = useListServiceCategories({
    includeInactive: true,
  });
  const create = useCreateServiceCategory();
  const update = useUpdateServiceCategory();
  const del = useDeleteServiceCategory();
  const { upload, uploading } = useObjectUpload();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [edit, setEdit] = useState<ServiceCategory | "new" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({
    name: "",
    description: "",
    imageUrl: "",
    sortOrder: "0",
    isActive: true,
  });

  const inv = () => {
    qc.invalidateQueries({ queryKey: getListServiceCategoriesQueryKey() });
    qc.invalidateQueries({
      queryKey: getListServiceCategoriesQueryKey({ includeInactive: true }),
    });
  };

  const open = (c: ServiceCategory | "new") => {
    setEdit(c);
    setFile(null);
    setF(
      c === "new"
        ? { name: "", description: "", imageUrl: "", sortOrder: "0", isActive: true }
        : {
            name: c.name,
            description: c.description,
            imageUrl: c.imageUrl ?? "",
            sortOrder: String(c.sortOrder),
            isActive: c.isActive,
          },
    );
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let imageUrl: string | null = f.imageUrl.trim() || null;
    if (file) {
      try {
        imageUrl = `/api/storage${await upload(file)}`;
      } catch {
        toast({ title: "Image upload failed", variant: "destructive" });
        return;
      }
    }

    const payload = {
      name: f.name.trim(),
      description: f.description.trim(),
      imageUrl,
      sortOrder: Number(f.sortOrder) || 0,
      isActive: f.isActive,
    };

    const done = {
      onSuccess: () => {
        inv();
        setEdit(null);
        toast({ title: "Category saved" });
      },
      onError: () =>
        toast({ title: "Could not save category", variant: "destructive" }),
    };

    if (edit === "new") create.mutate({ data: payload }, done);
    else if (edit) update.mutate({ id: edit.id, data: payload }, done);
  };

  const previewUrl = file
    ? URL.createObjectURL(file)
    : f.imageUrl
      ? resolveImage(f.imageUrl)
      : null;

  return (
    <Panel
      eyebrow="Landing Sections"
      title="Service categories"
      action={
        <button
          type="button"
          className="btn-primary !py-2.5"
          onClick={() => open("new")}
          data-testid="button-add-category"
        >
          <Plus size={14} /> Add category
        </button>
      }
    >
      {isLoading ? (
        <Skeletons />
      ) : (
        <div className="divide-y divide-border rounded-2xl border border-border">
          {(categories ?? []).map((c) => (
            <div
              key={c.id}
              className={`flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between ${
                c.isActive ? "" : "opacity-55"
              }`}
              data-testid={`row-admin-category-${c.id}`}
            >
              <div className="flex items-center gap-4 min-w-0">
                <img
                  src={resolveImage(c.imageUrl)}
                  alt={c.name}
                  className="h-14 w-20 shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0">
                  <p className="font-serif text-lg text-espresso">{c.name}</p>
                  <p className="line-clamp-1 text-sm text-espresso/60">
                    {c.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Toggle
                  checked={c.isActive}
                  onChange={(v) =>
                    update.mutate(
                      { id: c.id, data: { isActive: v } },
                      { onSuccess: inv },
                    )
                  }
                  label="Active"
                />
                <button
                  type="button"
                  className={iconBtn}
                  onClick={() => open(c)}
                  aria-label="Edit category"
                >
                  <Pencil size={14} />
                </button>
                <ConfirmDelete
                  label={c.name}
                  onConfirm={() => del.mutate({ id: c.id }, { onSuccess: inv })}
                >
                  <button
                    type="button"
                    className={iconBtn}
                    aria-label="Delete category"
                  >
                    <Trash2 size={14} />
                  </button>
                </ConfirmDelete>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl border-gold/30 bg-ivory sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              {edit === "new" ? "New category" : "Edit category"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2 flex aspect-[16/9] cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gold/50 bg-white text-sm text-espresso/60">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Category preview"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex flex-col items-center gap-2">
                  <Upload size={18} className="text-gold" />
                  Upload category image
                </span>
              )}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <div className="sm:col-span-2">
              <label className="field-label">Category name</label>
              <input
                required
                className="field"
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Description</label>
              <textarea
                required
                rows={3}
                className="field resize-none"
                value={f.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Display order</label>
              <input
                type="number"
                className="field"
                value={f.sortOrder}
                onChange={(e) => setF({ ...f, sortOrder: e.target.value })}
              />
            </div>
            <div className="flex items-end pb-3">
              <Toggle
                checked={f.isActive}
                onChange={(v) => setF({ ...f, isActive: v })}
                label="Active"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                className="btn-primary"
                disabled={uploading || create.isPending || update.isPending}
              >
                {uploading ? "Uploading..." : "Save category"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
