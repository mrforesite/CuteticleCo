import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearch } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Mail,
  Plus,
  ShieldCheck,
} from "lucide-react";
import {
  useCreateBooking,
  useGetBookingAvailability,
  useGetStudioSettings,
  useListServiceCategories,
  useListServices,
  type AvailableSlot,
  type BookingRequest,
  type ServiceAddon,
} from "@workspace/api-client-react";
import { SiteLayout } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";
import {
  BASE,
  formatDuration,
  formatMoney,
  formatServicePrice,
} from "@/lib/site";

const STAGES = [
  { id: 1, label: "Service" },
  { id: 2, label: "Date & Time" },
  { id: 3, label: "Your Details" },
  { id: 4, label: "Review" },
] as const;

const WEEKDAY_HEADERS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatReadableDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

function buildGoogleCalendarUrl(booking: BookingRequest, studioName: string): string {
  const fmt = (iso: string) =>
    iso.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const start = booking.startAt ? fmt(booking.startAt) : "";
  const end = booking.endAt ? fmt(booking.endAt) : "";
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${booking.serviceName} — ${studioName}`,
    details: `Booking Reference: ${booking.bookingReference ?? booking.id}\nStatus: ${booking.status}\n${booking.priceLabel ?? ""}`,
    ...(start && end ? { dates: `${start}/${end}` } : {}),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export default function Book() {
  const search = useSearch();
  const preServiceId = Number(new URLSearchParams(search).get("service")) || null;

  const { data: settings } = useGetStudioSettings();
  const { data: categories } = useListServiceCategories();
  const { data: services, isLoading: servicesLoading } = useListServices({
    bookableOnly: true,
  });
  const createBooking = useCreateBooking();

  const defaultCurrency = settings?.defaultCurrency || "TTD";
  const timezone = settings?.timezone || "America/Port_of_Spain";
  const onlineEnabled = settings?.onlineBookingsEnabled ?? true;
  const maxAdvanceDays = settings?.maxAdvanceBookingDays ?? 60;

  const activeCategories = useMemo(
    () =>
      (categories ?? [])
        .filter((c) => c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories],
  );

  const bookableServices = useMemo(
    () =>
      (services ?? [])
        .filter((s) => s.isActive && s.isBookable && (s.durationMinutes ?? 0) > 0)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [services],
  );

  const [stage, setStage] = useState<1 | 2 | 3 | 4>(1);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [selectedAddonNames, setSelectedAddonNames] = useState<string[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);
  const [customer, setCustomer] = useState({
    name: "",
    email: "",
    phone: "",
    notes: "",
    policyAccepted: false,
  });
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<BookingRequest | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const prefilledRef = useRef(false);

  useEffect(() => {
    if (prefilledRef.current || !bookableServices.length) return;
    if (preServiceId) {
      const found = bookableServices.find((s) => s.id === preServiceId);
      if (found) {
        setSelectedCategory(found.category);
        setSelectedServiceId(found.id);
        prefilledRef.current = true;
        return;
      }
    }
    if (!selectedCategory && activeCategories.length > 0) {
      const firstWithBookable = activeCategories.find((c) =>
        bookableServices.some((s) => s.category === c.name),
      );
      setSelectedCategory(
        firstWithBookable?.name ?? activeCategories[0].name,
      );
      prefilledRef.current = true;
    }
  }, [preServiceId, bookableServices, activeCategories, selectedCategory]);

  const selectedService = useMemo(
    () => bookableServices.find((s) => s.id === selectedServiceId) ?? null,
    [bookableServices, selectedServiceId],
  );

  const selectedAddons: ServiceAddon[] = useMemo(() => {
    if (!selectedService) return [];
    return (selectedService.addons ?? []).filter((a) =>
      selectedAddonNames.includes(a.name),
    );
  }, [selectedService, selectedAddonNames]);

  const totalDuration = useMemo(() => {
    const base = selectedService?.durationMinutes ?? 0;
    const extra = selectedAddons.reduce(
      (sum, a) => sum + (a.durationMinutes ?? 0),
      0,
    );
    return base + extra;
  }, [selectedService, selectedAddons]);

  const pricingSummary = useMemo(() => {
    if (!selectedService) return { label: "Price on request", amount: null as number | null };
    const curr = selectedService.currency || defaultCurrency;
    const basePrice = formatServicePrice(selectedService, curr);
    if (basePrice.isOnRequest || !selectedService.priceAmount) {
      return { label: "Price on request", amount: null as number | null };
    }
    const addonsSum = selectedAddons.reduce(
      (sum, a) => sum + (a.priceAmount ?? 0),
      0,
    );
    const total = selectedService.priceAmount + addonsSum;
    const formatted = formatMoney(total, curr) ?? "Price on request";
    return {
      label:
        selectedService.pricingType === "starting"
          ? `From ${formatted}`
          : formatted,
      amount: total,
    };
  }, [selectedService, selectedAddons, defaultCurrency]);

  const depositSummary = useMemo(() => {
    if (!settings?.depositRequired) return null;
    if (settings.depositFixedAmount && settings.depositFixedAmount > 0) {
      return {
        amount: settings.depositFixedAmount,
        label: formatMoney(settings.depositFixedAmount, defaultCurrency),
      };
    }
    if (
      settings.depositPercentage &&
      settings.depositPercentage > 0 &&
      pricingSummary.amount != null
    ) {
      const calc =
        Math.round(
          ((pricingSummary.amount * settings.depositPercentage) / 100) * 100,
        ) / 100;
      return {
        amount: calc,
        label: `${formatMoney(calc, defaultCurrency)} (${settings.depositPercentage}%)`,
      };
    }
    return {
      amount: null,
      label: settings.depositPercentage
        ? `${settings.depositPercentage}% deposit required`
        : "Deposit required",
    };
  }, [settings, pricingSummary.amount, defaultCurrency]);

  const {
    data: availability,
    isLoading: slotsLoading,
    isError: slotsError,
  } = useGetBookingAvailability(
    {
      date: selectedDate,
      serviceId: selectedService?.id,
      durationMinutes: totalDuration || undefined,
    },
    {
      query: {
        enabled: Boolean(selectedDate && selectedService && totalDuration > 0),
      },
    },
  );

  const toggleAddon = (name: string) => {
    setSelectedAddonNames((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
    );
    setSelectedSlot(null);
  };

  const handleConfirmSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedService || !selectedDate || !selectedSlot) return;
    setSubmitError(null);

    createBooking.mutate(
      {
        data: {
          clientName: customer.name.trim(),
          clientEmail: customer.email.trim(),
          clientPhone: customer.phone.trim() || null,
          serviceId: selectedService.id,
          serviceCategory: selectedService.category,
          serviceName: selectedService.name,
          selectedAddons,
          preferredDate: selectedDate,
          preferredTimeWindow: selectedSlot.label,
          startTime: selectedSlot.startTime,
          policyAccepted: customer.policyAccepted,
          notes: customer.notes.trim() || null,
        },
      },
      {
        onSuccess: (created) => {
          setConfirmed(created);
          window.scrollTo({ top: 0, behavior: "smooth" });
        },
        onError: (err: unknown) => {
          const msg =
            (err as { data?: { error?: string }; message?: string })?.data
              ?.error ||
            "That appointment time could not be booked. Please check availability and try again.";
          setSubmitError(msg);
        },
      },
    );
  };

  /* ==================== STEP 5: CONFIRMATION ==================== */
  if (confirmed) {
    const managePath = `/booking/${confirmed.managementToken}`;
    const fullManageUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${BASE}${managePath}`
        : managePath;
    const icsUrl = `${BASE}/api/bookings/manage/${confirmed.managementToken}/calendar.ics`;
    const gcalUrl = buildGoogleCalendarUrl(
      confirmed,
      settings?.studioName || "The Cuteticle Co.",
    );

    return (
      <SiteLayout>
        <section className="mx-auto max-w-2xl px-6 py-16 md:py-24">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-[2rem] border border-gold/30 bg-white p-7 sm:p-10"
            data-testid="status-booking-confirmed"
          >
            <div className="text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blush/70 text-espresso">
                <Check size={24} />
              </span>
              <p className="eyebrow mt-6">
                Reference: {confirmed.bookingReference}
              </p>
              <h1 className="mt-3 font-serif text-4xl text-espresso">
                {confirmed.status === "confirmed"
                  ? "Your appointment is confirmed."
                  : "Your request has been received."}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-espresso/70">
                {confirmed.status === "confirmed"
                  ? "We look forward to welcoming you to The Cuteticle Co."
                  : "Diana Singh reviews appointment requests personally and will confirm your booking shortly."}
              </p>
              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-gold/30 bg-ivory px-4 py-1.5 text-xs font-medium uppercase tracking-[0.14em] text-espresso">
                Status:{" "}
                {confirmed.status === "confirmed"
                  ? "Confirmed"
                  : "Pending Approval"}
              </div>
            </div>

            <div className="mt-8 divide-y divide-border rounded-2xl border border-gold/20 bg-ivory/60 px-5 text-sm">
              <SummaryRow label="Service" value={confirmed.serviceName} />
              {confirmed.selectedAddons.length > 0 && (
                <SummaryRow
                  label="Add-ons"
                  value={confirmed.selectedAddons.map((a) => a.name).join(", ")}
                />
              )}
              <SummaryRow
                label="Date"
                value={formatReadableDate(confirmed.preferredDate)}
              />
              <SummaryRow
                label="Time"
                value={`${confirmed.preferredTimeWindow} (${timezone})`}
              />
              {confirmed.durationMinutes && (
                <SummaryRow
                  label="Estimated Duration"
                  value={formatDuration(confirmed.durationMinutes) ?? ""}
                />
              )}
              <SummaryRow
                label="Total Price"
                value={confirmed.priceLabel ?? "Price on request"}
              />
              {confirmed.depositRequired && (
                <SummaryRow
                  label="Deposit"
                  value={
                    confirmed.depositAmount
                      ? formatMoney(confirmed.depositAmount, confirmed.currency) ??
                        "Required"
                      : "Required per studio policy"
                  }
                />
              )}
            </div>

            {confirmed.emailSent ? (
              <p className="mt-5 text-center text-xs text-espresso/65">
                A confirmation email has been sent to {confirmed.clientEmail}.
              </p>
            ) : (
              <p className="mt-5 text-center text-xs text-espresso/65">
                Please save your booking reference and management link below to
                view, cancel, or reschedule your appointment anytime.
              </p>
            )}

            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              <a
                href={icsUrl}
                download
                className="btn-ghost justify-center !py-3 text-xs"
                data-testid="link-download-ics"
              >
                <Download size={14} /> Add to Apple / Outlook (.ics)
              </a>
              <a
                href={gcalUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost justify-center !py-3 text-xs"
                data-testid="link-google-calendar"
              >
                <ExternalLink size={14} /> Add to Google Calendar
              </a>
            </div>

            {confirmed.managementToken && (
              <div className="mt-6 rounded-2xl border border-gold/25 bg-ivory p-4">
                <p className="text-[0.68rem] uppercase tracking-[0.16em] text-taupe">
                  Secure Appointment Management Link
                </p>
                <div className="mt-3 flex flex-wrap gap-2.5">
                  <Link
                    href={managePath}
                    className="btn-primary flex-1 justify-center !py-2.5 text-xs"
                    data-testid="link-manage-booking"
                  >
                    Manage Appointment
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(fullManageUrl);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2000);
                    }}
                    className="btn-ghost !py-2.5 text-xs"
                  >
                    <Copy size={13} /> {copiedLink ? "Copied" : "Copy link"}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </section>
      </SiteLayout>
    );
  }

  const servicesInSelectedCategory = bookableServices.filter(
    (s) => !selectedCategory || s.category === selectedCategory,
  );

  return (
    <SiteLayout>
      <SeoHead
        title="Book an Appointment Online | The Cuteticle Co. Trinidad & Tobago"
        description="Reserve your one-on-one nail care, nail enhancement, full-body waxing, makeup, lash, or brow appointment online at The Cuteticle Co."
        path="/book"
      />
      <section className="mx-auto max-w-4xl px-5 pb-20 pt-10 md:px-10 md:pt-14">
        <div className="text-center">
          <p className="eyebrow">Online Booking</p>
          <h1 className="mt-3 font-serif text-4xl text-espresso sm:text-5xl">
            Book your <em className="text-gold">appointment</em>
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-sm text-espresso/70">
            Book directly as a guest — no account required. All appointment
            times are shown in {timezone.replace(/_/g, " ")}.
          </p>
        </div>

        {/* 4-Stage Visual Progress Indicator */}
        <nav
          aria-label="Booking progress"
          className="mx-auto mt-8 max-w-2xl"
          data-testid="booking-progress"
        >
          <ol className="grid grid-cols-4 gap-2">
            {STAGES.map((s) => {
              const active = stage === s.id;
              const done = stage > s.id;
              return (
                <li key={s.id} className="flex flex-col items-center">
                  <button
                    type="button"
                    disabled={s.id > stage}
                    onClick={() => s.id < stage && setStage(s.id)}
                    className={`flex h-9 w-9 items-center justify-center rounded-full border text-xs font-medium transition-all ${
                      active
                        ? "border-espresso bg-espresso text-ivory"
                        : done
                          ? "border-gold bg-gold/15 text-espresso"
                          : "border-border bg-white text-espresso/40"
                    }`}
                  >
                    {done ? <Check size={14} /> : s.id}
                  </button>
                  <span
                    className={`mt-2 text-center text-[0.68rem] uppercase tracking-[0.14em] ${
                      active ? "font-medium text-espresso" : "text-taupe"
                    }`}
                  >
                    {s.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Disabled or Empty Bookable Services Graceful State */}
        {!onlineEnabled ? (
          <div className="mt-10 rounded-[2rem] border border-gold/25 bg-white p-8 text-center sm:p-12">
            <p className="font-serif text-3xl text-espresso">
              Online booking is currently paused.
            </p>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-espresso/70">
              Please reach out directly and Diana Singh will gladly assist with
              scheduling your visit.
            </p>
            <Link href="/contact" className="btn-primary mt-6">
              <Mail size={14} /> Enquire Now
            </Link>
          </div>
        ) : !servicesLoading && bookableServices.length === 0 ? (
          <div className="mt-10 rounded-[2rem] border border-gold/25 bg-white p-8 text-center sm:p-12">
            <p className="eyebrow">Coming Soon</p>
            <h2 className="mt-3 font-serif text-3xl text-espresso">
              Online bookable services are being finalized.
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-espresso/70">
              Diana Singh is currently finalizing individual service durations
              and online booking availability. In the meantime, send a quick
              enquiry and we will arrange your appointment personally.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link
                href="/contact?subject=Appointment%20Enquiry"
                className="btn-primary"
                data-testid="link-book-empty-enquire"
              >
                <Mail size={14} /> Enquire Now
              </Link>
              <Link href="/services" className="btn-ghost">
                Explore Service Categories
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-8 rounded-[2rem] border border-gold/25 bg-white p-6 sm:p-10">
            <AnimatePresence mode="wait">
              {/* ==================== STAGE 1: SERVICE ==================== */}
              {stage === 1 && (
                <motion.div
                  key="stage-1"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="space-y-8"
                >
                  <div>
                    <p className="eyebrow">Step 1 of 4</p>
                    <h2 className="mt-2 font-serif text-3xl text-espresso">
                      Select a service
                    </h2>
                  </div>

                  {/* Category filter pills */}
                  <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                    {activeCategories.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        className="chip shrink-0"
                        data-active={selectedCategory === cat.name}
                        onClick={() => {
                          setSelectedCategory(cat.name);
                          if (
                            selectedService &&
                            selectedService.category !== cat.name
                          ) {
                            setSelectedServiceId(null);
                            setSelectedAddonNames([]);
                            setSelectedSlot(null);
                          }
                        }}
                      >
                        {cat.name}
                      </button>
                    ))}
                  </div>

                  {/* Services list */}
                  {servicesInSelectedCategory.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-gold/40 bg-ivory/60 p-6 text-center text-sm text-espresso/70">
                      No online-bookable services are published in{" "}
                      {selectedCategory} yet. Choose another category or{" "}
                      <Link
                        href={`/contact?subject=${encodeURIComponent(`${selectedCategory} Enquiry`)}`}
                        className="underline decoration-gold underline-offset-4 hover:text-gold"
                      >
                        enquire directly
                      </Link>
                      .
                    </div>
                  ) : (
                    <div className="grid gap-3.5 sm:grid-cols-2">
                      {servicesInSelectedCategory.map((s) => {
                        const chosen = s.id === selectedServiceId;
                        const price = formatServicePrice(s, defaultCurrency);
                        const dur = formatDuration(s.durationMinutes);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              setSelectedServiceId(s.id);
                              setSelectedAddonNames([]);
                              setSelectedSlot(null);
                            }}
                            className={`rounded-2xl border p-5 text-left transition-all ${
                              chosen
                                ? "border-espresso bg-espresso text-ivory shadow-sm"
                                : "border-border bg-ivory/40 hover:border-gold/60"
                            }`}
                            data-testid={`button-select-service-${s.id}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-serif text-xl">{s.name}</p>
                              {chosen && (
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gold text-espresso">
                                  <Check size={13} />
                                </span>
                              )}
                            </div>
                            <p
                              className={`mt-1.5 line-clamp-2 text-xs leading-relaxed ${
                                chosen ? "text-ivory/80" : "text-espresso/65"
                              }`}
                            >
                              {s.shortDescription || s.description}
                            </p>
                            <div
                              className={`mt-4 flex items-center justify-between text-xs ${
                                chosen ? "text-ivory/90" : "text-espresso/80"
                              }`}
                            >
                              <span className="font-medium">{price.label}</span>
                              {dur && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock size={12} /> {dur}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Optional Add-ons */}
                  {selectedService && selectedService.addons.length > 0 && (
                    <div className="rounded-2xl border border-gold/25 bg-ivory/60 p-5">
                      <p className="eyebrow">Optional Add-Ons</p>
                      <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                        {selectedService.addons.map((addon) => {
                          const checked = selectedAddonNames.includes(addon.name);
                          const addonPrice = formatMoney(
                            addon.priceAmount,
                            selectedService.currency || defaultCurrency,
                          );
                          const addonDur = formatDuration(addon.durationMinutes);
                          return (
                            <button
                              key={addon.name}
                              type="button"
                              onClick={() => toggleAddon(addon.name)}
                              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-all ${
                                checked
                                  ? "border-gold bg-white text-espresso shadow-xs"
                                  : "border-border bg-white/60 text-espresso/75 hover:border-gold/40"
                              }`}
                            >
                              <span className="inline-flex items-center gap-2">
                                <span
                                  className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                                    checked
                                      ? "border-gold bg-gold text-espresso"
                                      : "border-taupe/40"
                                  }`}
                                >
                                  {checked ? (
                                    <Check size={11} />
                                  ) : (
                                    <Plus size={11} />
                                  )}
                                </span>
                                {addon.name}
                              </span>
                              <span className="text-xs text-taupe">
                                {addonPrice ?? "On request"}
                                {addonDur ? ` · +${addonDur}` : ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Summary footer & Next */}
                  <div className="flex flex-col gap-4 border-t border-gold/20 pt-6 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs uppercase tracking-[0.14em] text-taupe">
                        Estimated Total
                      </p>
                      <p className="mt-0.5 font-serif text-2xl text-espresso">
                        {selectedService ? pricingSummary.label : "Select a service"}
                        {selectedService && totalDuration > 0 && (
                          <span className="ml-2 font-sans text-xs text-taupe">
                            &middot; {formatDuration(totalDuration)}
                          </span>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!selectedService}
                      onClick={() => setStage(2)}
                      className="btn-primary justify-center disabled:opacity-45"
                      data-testid="button-next-stage-2"
                    >
                      Choose Date &amp; Time <ArrowRight size={15} />
                    </button>
                  </div>
                </motion.div>
              )}

              {/* ==================== STAGE 2: DATE & TIME ==================== */}
              {stage === 2 && (
                <motion.div
                  key="stage-2"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="space-y-8"
                >
                  <div>
                    <p className="eyebrow">Step 2 of 4</p>
                    <h2 className="mt-2 font-serif text-3xl text-espresso">
                      Select date &amp; time
                    </h2>
                    <p className="mt-1.5 text-sm text-espresso/65">
                      {selectedService?.name} &middot;{" "}
                      {formatDuration(totalDuration)} &middot;{" "}
                      {timezone.replace(/_/g, " ")}
                    </p>
                  </div>

                  <div className="grid gap-8 md:grid-cols-12">
                    <div className="md:col-span-6">
                      <BookingCalendar
                        selectedDate={selectedDate}
                        maxAdvanceDays={maxAdvanceDays}
                        onSelect={(d) => {
                          setSelectedDate(d);
                          setSelectedSlot(null);
                        }}
                      />
                    </div>

                    <div className="md:col-span-6">
                      <p className="eyebrow mb-3">
                        {selectedDate
                          ? formatReadableDate(selectedDate)
                          : "Available Times"}
                      </p>
                      {!selectedDate ? (
                        <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-gold/35 bg-ivory/50 p-6 text-center text-sm text-espresso/60">
                          <CalendarIcon size={22} className="mb-2 text-gold" />
                          Choose a date on the calendar to view available times.
                        </div>
                      ) : slotsLoading ? (
                        <div className="grid grid-cols-2 gap-2.5">
                          {[0, 1, 2, 3, 4, 5].map((i) => (
                            <div
                              key={i}
                              className="h-12 animate-pulse rounded-xl bg-linen"
                            />
                          ))}
                        </div>
                      ) : slotsError ? (
                        <p className="rounded-2xl bg-destructive/10 p-4 text-sm text-destructive">
                          Could not check availability right now. Please try
                          again.
                        </p>
                      ) : !availability?.available ||
                        availability.slots.length === 0 ? (
                        <div className="rounded-2xl border border-gold/25 bg-ivory/70 p-5 text-sm leading-relaxed text-espresso/75">
                          {availability?.reason ||
                            "No available appointment times on this date."}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-2">
                          {availability.slots.map((slot) => {
                            const active =
                              selectedSlot?.startTime === slot.startTime;
                            return (
                              <button
                                key={slot.startTime}
                                type="button"
                                onClick={() => setSelectedSlot(slot)}
                                className={`min-h-[48px] rounded-xl border px-4 py-3 text-sm font-medium transition-all ${
                                  active
                                    ? "border-espresso bg-espresso text-ivory"
                                    : "border-border bg-ivory/40 text-espresso hover:border-gold"
                                }`}
                                data-testid={`button-slot-${slot.startTime}`}
                              >
                                {slot.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-gold/20 pt-6">
                    <button
                      type="button"
                      onClick={() => setStage(1)}
                      className="btn-ghost"
                    >
                      <ArrowLeft size={14} /> Back
                    </button>
                    <button
                      type="button"
                      disabled={!selectedDate || !selectedSlot}
                      onClick={() => setStage(3)}
                      className="btn-primary disabled:opacity-45"
                      data-testid="button-next-stage-3"
                    >
                      Your Details <ArrowRight size={15} />
                    </button>
                  </div>
                </motion.div>
              )}

              {/* ==================== STAGE 3: CUSTOMER DETAILS ==================== */}
              {stage === 3 && (
                <motion.div
                  key="stage-3"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="space-y-7"
                >
                  <div>
                    <p className="eyebrow">Step 3 of 4</p>
                    <h2 className="mt-2 font-serif text-3xl text-espresso">
                      Your details
                    </h2>
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="field-label">Full name *</label>
                      <input
                        required
                        className="field"
                        value={customer.name}
                        onChange={(e) =>
                          setCustomer({ ...customer, name: e.target.value })
                        }
                        data-testid="input-client-name"
                      />
                    </div>
                    <div>
                      <label className="field-label">Email address *</label>
                      <input
                        required
                        type="email"
                        className="field"
                        value={customer.email}
                        onChange={(e) =>
                          setCustomer({ ...customer, email: e.target.value })
                        }
                        data-testid="input-client-email"
                      />
                    </div>
                    <div>
                      <label className="field-label">Phone number *</label>
                      <input
                        required
                        type="tel"
                        className="field"
                        value={customer.phone}
                        onChange={(e) =>
                          setCustomer({ ...customer, phone: e.target.value })
                        }
                        data-testid="input-client-phone"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="field-label">
                        Appointment notes (optional)
                      </label>
                      <textarea
                        rows={3}
                        className="field resize-none"
                        placeholder="Sensitivities, preferences, or inspiration notes"
                        value={customer.notes}
                        onChange={(e) =>
                          setCustomer({ ...customer, notes: e.target.value })
                        }
                        data-testid="input-notes"
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-gold/25 bg-ivory/70 p-4 text-sm leading-relaxed text-espresso/80">
                    <input
                      type="checkbox"
                      checked={customer.policyAccepted}
                      onChange={(e) =>
                        setCustomer({
                          ...customer,
                          policyAccepted: e.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 accent-espresso"
                      data-testid="checkbox-policy"
                    />
                    <span>
                      I have read and accept The Cuteticle Co.{" "}
                      <Link
                        href="/booking-policy"
                        className="underline decoration-gold underline-offset-4 hover:text-gold"
                      >
                        Booking &amp; Cancellation Policy
                      </Link>
                      {settings?.cancellationWindowHours
                        ? ` (minimum ${settings.cancellationWindowHours} hours notice for cancellations or rescheduling)`
                        : ""}
                      .
                    </span>
                  </label>

                  <div className="flex items-center justify-between border-t border-gold/20 pt-6">
                    <button
                      type="button"
                      onClick={() => setStage(2)}
                      className="btn-ghost"
                    >
                      <ArrowLeft size={14} /> Back
                    </button>
                    <button
                      type="button"
                      disabled={
                        !customer.name.trim() ||
                        !customer.email.trim() ||
                        !customer.phone.trim() ||
                        !customer.policyAccepted
                      }
                      onClick={() => setStage(4)}
                      className="btn-primary disabled:opacity-45"
                      data-testid="button-next-stage-4"
                    >
                      Review Appointment <ArrowRight size={15} />
                    </button>
                  </div>
                </motion.div>
              )}

              {/* ==================== STAGE 4: REVIEW ==================== */}
              {stage === 4 && (
                <motion.form
                  key="stage-4"
                  onSubmit={handleConfirmSubmit}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="space-y-7"
                >
                  <div>
                    <p className="eyebrow">Step 4 of 4</p>
                    <h2 className="mt-2 font-serif text-3xl text-espresso">
                      Review your appointment
                    </h2>
                  </div>

                  <div className="divide-y divide-border rounded-2xl border border-gold/25 bg-ivory/60 px-5 text-sm">
                    <SummaryRow
                      label="Service"
                      value={selectedService?.name ?? ""}
                    />
                    {selectedAddons.length > 0 && (
                      <SummaryRow
                        label="Selected Add-Ons"
                        value={selectedAddons.map((a) => a.name).join(", ")}
                      />
                    )}
                    <SummaryRow
                      label="Date"
                      value={formatReadableDate(selectedDate)}
                    />
                    <SummaryRow
                      label="Time"
                      value={`${selectedSlot?.label ?? ""} (${timezone.replace(/_/g, " ")})`}
                    />
                    <SummaryRow
                      label="Estimated Duration"
                      value={formatDuration(totalDuration) ?? ""}
                    />
                    <SummaryRow
                      label="Total Price"
                      value={pricingSummary.label}
                    />
                    {depositSummary && (
                      <SummaryRow
                        label="Deposit Requirement"
                        value={depositSummary.label ?? "Required"}
                      />
                    )}
                    <SummaryRow label="Guest" value={customer.name} />
                    <SummaryRow label="Email" value={customer.email} />
                    <SummaryRow label="Phone" value={customer.phone} />
                  </div>

                  {settings?.depositRequired && settings.depositInstructions && (
                    <div className="rounded-2xl border border-gold/25 bg-blush/30 p-4 text-sm leading-relaxed text-espresso/80">
                      <p className="eyebrow mb-1">Deposit Information</p>
                      {settings.depositInstructions}
                    </div>
                  )}

                  <div className="flex items-start gap-3 rounded-2xl border border-gold/20 bg-white p-4 text-xs leading-relaxed text-espresso/70">
                    <ShieldCheck size={16} className="mt-0.5 shrink-0 text-gold" />
                    <p>
                      {settings?.autoConfirmBookings
                        ? "Your appointment will be confirmed immediately upon submission."
                        : "Your appointment will be submitted as Pending and reviewed personally by Diana Singh before confirmation."}{" "}
                      No online card payment is collected at this step.
                    </p>
                  </div>

                  {submitError && (
                    <p className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
                      {submitError}
                    </p>
                  )}

                  <div className="flex items-center justify-between border-t border-gold/20 pt-6">
                    <button
                      type="button"
                      onClick={() => setStage(3)}
                      className="btn-ghost"
                    >
                      <ArrowLeft size={14} /> Back
                    </button>
                    <button
                      type="submit"
                      disabled={createBooking.isPending}
                      className="btn-primary !px-8 !py-3.5"
                      data-testid="button-submit-booking"
                    >
                      {createBooking.isPending
                        ? "Reserving..."
                        : settings?.autoConfirmBookings
                          ? "Confirm Appointment"
                          : "Submit Booking Request"}
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        )}
      </section>
    </SiteLayout>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col justify-between gap-1 py-3.5 sm:flex-row sm:items-center">
      <span className="text-taupe">{label}</span>
      <span className="font-medium text-espresso sm:text-right">{value}</span>
    </div>
  );
}

export function BookingCalendar({
  selectedDate,
  maxAdvanceDays = 60,
  onSelect,
}: {
  selectedDate: string;
  maxAdvanceDays?: number;
  onSelect: (ymd: string) => void;
}) {
  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const maxDate = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + maxAdvanceDays);
    return d;
  }, [today, maxAdvanceDays]);

  const [viewMonth, setViewMonth] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: Array<Date | null> = [];
  for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(viewMonth);

  const canPrev =
    year > today.getFullYear() ||
    (year === today.getFullYear() && month > today.getMonth());
  const canNext =
    year < maxDate.getFullYear() ||
    (year === maxDate.getFullYear() && month < maxDate.getMonth());

  return (
    <div className="rounded-2xl border border-gold/25 bg-ivory/50 p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          disabled={!canPrev}
          onClick={() => setViewMonth(new Date(year, month - 1, 1))}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-white text-espresso disabled:opacity-35"
          aria-label="Previous month"
        >
          <ChevronLeft size={16} />
        </button>
        <p className="font-serif text-lg text-espresso">{monthLabel}</p>
        <button
          type="button"
          disabled={!canNext}
          onClick={() => setViewMonth(new Date(year, month + 1, 1))}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-white text-espresso disabled:opacity-35"
          aria-label="Next month"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[0.68rem] font-medium uppercase tracking-wider text-taupe">
        {WEEKDAY_HEADERS.map((h) => (
          <div key={h} className="py-1.5">
            {h}
          </div>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((dt, idx) => {
          if (!dt) return <div key={`empty-${idx}`} />;
          const ymd = toYmd(dt);
          const disabled = dt < today || dt > maxDate;
          const active = selectedDate === ymd;
          return (
            <button
              key={ymd}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(ymd)}
              className={`flex h-10 w-full items-center justify-center rounded-xl text-sm transition-all ${
                active
                  ? "bg-espresso font-medium text-ivory"
                  : disabled
                    ? "cursor-not-allowed text-espresso/25"
                    : "bg-white/70 text-espresso hover:border hover:border-gold hover:bg-white"
              }`}
              data-testid={`calendar-day-${ymd}`}
            >
              {dt.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}
