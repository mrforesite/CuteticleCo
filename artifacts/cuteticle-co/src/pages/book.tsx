import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearch } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  CreditCard,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import {
  useGetBookingAvailability,
  useGetStudioSettings,
  useListServiceCategories,
  useListServices,
  type AvailableSlot,
  type ServiceAddon,
  type StudioService,
} from "@workspace/api-client-react";
import { SiteLayout } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";
import {
  BASE,
  formatDuration,
  formatMoney,
  resolveImage,
} from "@/lib/site";

interface PaymentPublicConfig {
  provider: string;
  configured: boolean;
  environment: "sandbox" | "production";
  reservationHoldMinutes: number;
  depositRequired: boolean;
  depositPercentage: number | null;
  depositFixedAmount: number | null;
  currency: string;
}

const STEPS = [
  { id: 1, label: "Service" },
  { id: 2, label: "Date & Time" },
  { id: 3, label: "Your Details" },
  { id: 4, label: "Summary & Pay" },
] as const;

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function BookingCalendar({
  selectedDate,
  onSelect,
}: {
  selectedDate: string;
  onSelect: (date: string) => void;
}) {
  const now = new Date();
  const [y, setY] = useState(now.getFullYear());
  const [m, setM] = useState(now.getMonth());
  const todayYmd = toYmd(now);
  const firstDow = new Date(y, m, 1).getDay();
  const totalDays = new Date(y, m + 1, 0).getDate();
  const cells: Array<{ ymd: string; day: number; disabled: boolean } | null> = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= totalDays; d++) {
    const ymd = toYmd(new Date(y, m, d));
    cells.push({ ymd, day: d, disabled: ymd < todayYmd });
  }
  return (
    <div className="rounded-2xl border border-gold/25 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => (m === 0 ? (setY(y - 1), setM(11)) : setM(m - 1))}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-espresso"
          aria-label="Previous month"
        >
          <ChevronLeft size={14} />
        </button>
        <p className="font-serif text-base text-espresso">
          {new Date(y, m, 1).toLocaleDateString("en-US", {
            month: "long",
            year: "numeric",
          })}
        </p>
        <button
          type="button"
          onClick={() => (m === 11 ? (setY(y + 1), setM(0)) : setM(m + 1))}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-espresso"
          aria-label="Next month"
        >
          <ChevronRight size={14} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[0.65rem] uppercase text-taupe">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((c, idx) =>
          !c ? (
            <div key={`e-${idx}`} />
          ) : (
            <button
              key={c.ymd}
              type="button"
              disabled={c.disabled}
              onClick={() => onSelect(c.ymd)}
              className={`h-9 rounded-lg text-xs font-medium ${
                selectedDate === c.ymd
                  ? "bg-espresso text-ivory"
                  : c.disabled
                    ? "text-espresso/25"
                    : "hover:bg-linen text-espresso"
              }`}
            >
              {c.day}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

function isServiceOnlineBookable(s: StudioService): boolean {
  return Boolean(
    s.isActive &&
      s.isBookable &&
      s.pricingType !== "on_request" &&
      s.priceAmount &&
      s.priceAmount > 0 &&
      s.durationMinutes &&
      s.durationMinutes > 0,
  );
}

export default function Book() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const preServiceId = params.get("serviceId");
  const preCategory = params.get("category");

  const { data: settings } = useGetStudioSettings();
  const { data: categories, isLoading: catsLoading } =
    useListServiceCategories();
  const { data: allServices, isLoading: servicesLoading } = useListServices();

  const [payConfig, setPayConfig] = useState<PaymentPublicConfig | null>(null);
  const [step, setStep] = useState<number>(1);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);

  // Step 1: Service & add-ons
  const [selectedCategory, setSelectedCategory] = useState<string>(
    preCategory || "",
  );
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(
    preServiceId ? Number(preServiceId) || null : null,
  );
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);

  // Step 2: Date & Time
  const today = useMemo(() => new Date(), []);
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return toYmd(tomorrow);
  });
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);

  // Step 3: Customer details (preserved when navigating backwards)
  const [customer, setCustomer] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    notes: "",
    policyAccepted: false,
  });

  // Step 4: Payment initiation & 15-minute countdown
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    fetch(`${BASE}/api/payments/config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setPayConfig(j as PaymentPublicConfig))
      .catch(() => {});
  }, []);

  // Auto-select preselected service from URL
  useEffect(() => {
    if (!allServices || !preServiceId) return;
    const found = allServices.find((s) => s.id === Number(preServiceId));
    if (found) {
      setSelectedCategory(found.category);
      if (isServiceOnlineBookable(found)) {
        setSelectedServiceId(found.id);
      }
    }
  }, [allServices, preServiceId]);

  // Countdown tick if a reservation hold is active on screen
  useEffect(() => {
    if (!holdExpiresAt) return;
    const tick = () => {
      const diff = Math.max(0, Math.floor((holdExpiresAt - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [holdExpiresAt]);

  const activeCategories = useMemo(
    () => (categories ?? []).filter((c) => c.isActive),
    [categories],
  );

  const selectedService = useMemo(
    () => (allServices ?? []).find((s) => s.id === selectedServiceId) ?? null,
    [allServices, selectedServiceId],
  );

  const categoryServices = useMemo(() => {
    const list = (allServices ?? []).filter((s) => s.isActive);
    if (!selectedCategory) return list;
    return list.filter((s) => s.category === selectedCategory);
  }, [allServices, selectedCategory]);

  const selectedAddons: ServiceAddon[] = useMemo(() => {
    if (!selectedService?.addons) return [];
    return selectedService.addons.filter((a) => selectedAddonIds.includes(a.name));
  }, [selectedService, selectedAddonIds]);

  const totalDuration = useMemo(() => {
    const base = selectedService?.durationMinutes ?? 60;
    return (
      base +
      selectedAddons.reduce((sum, a) => sum + (a.durationMinutes || 0), 0)
    );
  }, [selectedService, selectedAddons]);

  const totalPriceCents = useMemo(() => {
    const base = Math.round((selectedService?.priceAmount ?? 0) * 100);
    const addons = selectedAddons.reduce(
      (sum, a) => sum + Math.round((a.priceAmount || 0) * 100),
      0,
    );
    return base + addons;
  }, [selectedService, selectedAddons]);

  const payableNowCents = useMemo(() => {
    if (!payConfig?.depositRequired) return totalPriceCents;
    if (payConfig.depositFixedAmount && payConfig.depositFixedAmount > 0) {
      return Math.min(
        totalPriceCents,
        Math.round(payConfig.depositFixedAmount * 100),
      );
    }
    if (payConfig.depositPercentage && payConfig.depositPercentage > 0) {
      return Math.min(
        totalPriceCents,
        Math.round((totalPriceCents * payConfig.depositPercentage) / 100),
      );
    }
    return totalPriceCents;
  }, [totalPriceCents, payConfig]);

  const remainingBalanceCents = Math.max(0, totalPriceCents - payableNowCents);
  const currency = payConfig?.currency || settings?.defaultCurrency || "TTD";

  const { data: availability, isLoading: slotsLoading } =
    useGetBookingAvailability(
      {
        date: selectedDate,
        serviceId: selectedService?.id,
        durationMinutes: totalDuration,
      },
      { query: { enabled: step >= 2 && Boolean(selectedDate) } },
    );

  // Calendar grid for viewYear / viewMonth
  const calendarDays = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const todayYmd = toYmd(new Date());
    const maxDays = settings?.maxAdvanceBookingDays ?? 60;
    const maxDate = new Date();
    maxDate.setDate(maxDate.getDate() + maxDays);
    const maxYmd = toYmd(maxDate);

    const closedDayNames = new Set(
      (settings?.businessHours ?? [])
        .filter((h) => h.isClosed || !h.openTime || !h.closeTime)
        .map((h) => h.day),
    );
    const dayNames = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];

    const cells: Array<{
      ymd: string;
      day: number;
      disabled: boolean;
    } | null> = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) {
      const dt = new Date(viewYear, viewMonth, d);
      const ymd = toYmd(dt);
      const dayName = dayNames[dt.getDay()];
      const isClosedDay =
        (settings?.businessHours?.length ?? 0) > 0 &&
        closedDayNames.has(dayName);
      cells.push({
        ymd,
        day: d,
        disabled: ymd < todayYmd || ymd > maxYmd || isClosedDay,
      });
    }
    return cells;
  }, [viewYear, viewMonth, settings]);

  const toggleAddon = (id: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
    setSelectedSlot(null);
  };

  const canProceedStep1 = Boolean(selectedService);
  const canProceedStep2 = Boolean(selectedDate && selectedSlot);
  const canProceedStep3 = Boolean(
    customer.firstName.trim() &&
      customer.lastName.trim() &&
      customer.email.trim().includes("@") &&
      customer.phone.trim().length >= 7 &&
      customer.policyAccepted,
  );

  const handlePayAndConfirm = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedService || !selectedSlot) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch(`${BASE}/api/bookings/reserve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: selectedService.id,
          selectedAddonIds,
          preferredDate: selectedDate,
          startTime: selectedSlot.startTime,
          firstName: customer.firstName.trim(),
          lastName: customer.lastName.trim(),
          clientEmail: customer.email.trim(),
          clientPhone: customer.phone.trim(),
          notes: customer.notes.trim() || null,
          policyAccepted: true,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        reservationExpiresAt?: string;
        error?: string;
      };

      if (!res.ok || !json.checkoutUrl) {
        setSubmitError(
          json.error ||
            "Could not initiate PayWise checkout. Please try again.",
        );
        setSubmitting(false);
        return;
      }

      if (json.reservationExpiresAt) {
        setHoldExpiresAt(new Date(json.reservationExpiresAt).getTime());
      }
      window.location.href = json.checkoutUrl;
    } catch {
      setSubmitError("Network error while connecting to PayWise. Please try again.");
      setSubmitting(false);
    }
  };

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  const SummaryContent = (
    <div className="space-y-3 text-sm">
      {selectedService ? (
        <>
          <div className="flex justify-between gap-2">
            <span className="text-espresso/65">Service</span>
            <strong className="text-right text-espresso">
              {selectedService.name}
            </strong>
          </div>
          {selectedAddons.length > 0 && (
            <div className="flex justify-between gap-2">
              <span className="text-espresso/65">Add-ons</span>
              <span className="text-right text-espresso">
                {selectedAddons.map((a) => a.name).join(", ")}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-espresso/65">Duration</span>
            <span className="text-espresso">
              {formatDuration(totalDuration)}
            </span>
          </div>
          {selectedSlot && (
            <div className="flex justify-between gap-2">
              <span className="text-espresso/65">Date &amp; Time</span>
              <span className="text-right text-espresso">
                {selectedDate} &middot; {selectedSlot.label}
              </span>
            </div>
          )}
          <div className="border-t border-gold/25 pt-3 flex justify-between gap-2">
            <span className="text-espresso/75 font-medium">
              {payConfig?.depositRequired ? "Deposit due now" : "Total payable"}
            </span>
            <strong className="font-serif text-lg text-espresso">
              {formatMoney(payableNowCents / 100, currency)}
            </strong>
          </div>
          {remainingBalanceCents > 0 && (
            <div className="flex justify-between gap-2 text-xs text-taupe">
              <span>Remaining balance at studio</span>
              <span>{formatMoney(remainingBalanceCents / 100, currency)}</span>
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-espresso/55">
          Select a service to see live duration and TTD pricing.
        </p>
      )}
    </div>
  );

  return (
    <SiteLayout>
      <SeoHead
        title="Book an Appointment Online | The Cuteticle Co. Trinidad & Tobago"
        description="Reserve your one-on-one nail care, nail enhancement, full-body waxing, makeup, lash, or brow appointment online at The Cuteticle Co. with secure PayWise card checkout."
        path="/book"
      />

      <section className="mx-auto max-w-6xl px-5 pb-24 pt-10 md:px-10 md:pt-14">
        <div className="text-center">
          <p className="eyebrow">Online Appointment Booking</p>
          <h1 className="mt-3 font-serif text-4xl text-espresso sm:text-5xl">
            Reserve a little time <em className="text-gold">for you.</em>
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-espresso/70">
            Select your treatment, choose an open time with Diana Singh, and
            complete secure card checkout powered by PayWise.
          </p>
        </div>

        {/* Visual Step-by-Step Progress Indicator */}
        <nav
          aria-label="Booking steps"
          className="mx-auto mt-9 max-w-2xl"
        >
          <ol className="grid grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const completed = step > s.id;
              const current = step === s.id;
              return (
                <li key={s.id} className="text-center">
                  <button
                    type="button"
                    disabled={s.id > step}
                    onClick={() => s.id < step && setStep(s.id)}
                    className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full border text-xs font-medium transition-colors ${
                      completed
                        ? "border-gold bg-gold text-ivory"
                        : current
                          ? "border-espresso bg-espresso text-ivory"
                          : "border-gold/30 bg-white text-taupe"
                    }`}
                  >
                    {completed ? <Check size={14} /> : s.id}
                  </button>
                  <p
                    className={`mt-1.5 text-[0.68rem] uppercase tracking-[0.14em] ${
                      current ? "font-medium text-espresso" : "text-taupe"
                    }`}
                  >
                    {s.label}
                  </p>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Collapsible Mobile Appointment Summary */}
        <div className="mt-6 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileSummaryOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-2xl border border-gold/30 bg-white px-5 py-3.5 text-sm font-medium text-espresso"
          >
            <span>
              Appointment Summary
              {selectedService
                ? ` · ${formatMoney(payableNowCents / 100, currency)}`
                : ""}
            </span>
            {mobileSummaryOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          {mobileSummaryOpen && (
            <div className="mt-2 rounded-2xl border border-gold/25 bg-white p-5">
              {SummaryContent}
            </div>
          )}
        </div>

        {/* Main 2-Column Amelia-Inspired Layout */}
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 rounded-[2rem] border border-gold/25 bg-white p-6 shadow-sm sm:p-8">
            <AnimatePresence mode="wait">
              {/* STEP 1: SERVICE & ADD-ONS */}
              {step === 1 && (
                <motion.div
                  key="step-1"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-6"
                >
                  <div>
                    <p className="eyebrow">Step 1 of 4</p>
                    <h2 className="mt-1 font-serif text-3xl text-espresso">
                      Choose your service
                    </h2>
                  </div>

                  {/* Category Pills */}
                  <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                    <button
                      type="button"
                      className="chip"
                      data-active={selectedCategory === ""}
                      onClick={() => setSelectedCategory("")}
                    >
                      All Categories
                    </button>
                    {activeCategories.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="chip"
                        data-active={selectedCategory === c.name}
                        onClick={() => setSelectedCategory(c.name)}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>

                  {catsLoading || servicesLoading ? (
                    <div className="space-y-3">
                      {[1, 2, 3].map((i) => (
                        <div
                          key={i}
                          className="h-24 animate-pulse rounded-2xl bg-linen"
                        />
                      ))}
                    </div>
                  ) : categoryServices.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-gold/40 bg-ivory/60 p-8 text-center">
                      <p className="font-serif text-xl text-espresso">
                        Services for this category are being finalized.
                      </p>
                      <p className="mt-2 text-sm text-espresso/65">
                        Send Diana an enquiry and we will gladly confirm
                        availability and pricing for you.
                      </p>
                      <Link
                        href="/contact"
                        className="btn-primary mt-5 text-xs"
                      >
                        <Mail size={14} /> Send an Enquiry
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {categoryServices.map((s) => {
                        const bookable = isServiceOnlineBookable(s);
                        const isSelected = selectedServiceId === s.id;
                        return (
                          <div
                            key={s.id}
                            className={`rounded-2xl border p-4 transition-all ${
                              isSelected
                                ? "border-gold bg-blush/20 shadow-xs"
                                : "border-border bg-white hover:border-gold/50"
                            }`}
                          >
                            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                              <div className="flex items-start gap-4">
                                {s.featuredImageUrl && (
                                  <img
                                    src={resolveImage(s.featuredImageUrl)}
                                    alt={s.name}
                                    loading="lazy"
                                    className="h-16 w-16 shrink-0 rounded-xl object-cover"
                                  />
                                )}
                                <div>
                                  <p className="text-[0.65rem] uppercase tracking-[0.16em] text-taupe">
                                    {s.category}
                                  </p>
                                  <p className="font-serif text-xl text-espresso">
                                    {s.name}
                                  </p>
                                  <p className="mt-1 text-xs leading-relaxed text-espresso/70">
                                    {s.shortDescription || s.description}
                                  </p>
                                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-espresso/80">
                                    <span className="font-medium">
                                      {bookable
                                        ? formatMoney(
                                            s.priceAmount!,
                                            s.currency || currency,
                                          )
                                        : "Enquiry only"}
                                    </span>
                                    {s.durationMinutes && (
                                      <span className="inline-flex items-center gap-1 text-taupe">
                                        <Clock size={12} />{" "}
                                        {formatDuration(s.durationMinutes)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="shrink-0">
                                {bookable ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedServiceId(s.id);
                                      setSelectedAddonIds([]);
                                      setSelectedSlot(null);
                                    }}
                                    className={
                                      isSelected
                                        ? "btn-primary !px-5 !py-2.5 text-xs"
                                        : "btn-ghost !px-5 !py-2.5 text-xs"
                                    }
                                  >
                                    {isSelected ? "Selected" : "Select"}
                                  </button>
                                ) : (
                                  <Link
                                    href={`/contact?service=${encodeURIComponent(s.name)}`}
                                    className="btn-ghost !px-4 !py-2 text-xs"
                                  >
                                    Enquire
                                  </Link>
                                )}
                              </div>
                            </div>

                            {/* Optional Add-ons when service is selected */}
                            {isSelected && s.addons && s.addons.length > 0 && (
                              <div className="mt-4 border-t border-gold/25 pt-4">
                                <p className="text-xs font-medium uppercase tracking-wider text-taupe">
                                  Optional Add-ons
                                </p>
                                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                                  {s.addons.map((addon) => {
                                    const checked = selectedAddonIds.includes(
                                      addon.name,
                                    );
                                    return (
                                      <label
                                        key={addon.name}
                                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
                                          checked
                                            ? "border-gold bg-white"
                                            : "border-border bg-ivory/50"
                                        }`}
                                      >
                                        <span className="flex items-center gap-2">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              toggleAddon(addon.name)
                                            }
                                            className="accent-espresso"
                                          />
                                          <span className="text-espresso">
                                            {addon.name}
                                          </span>
                                        </span>
                                        <span className="text-taupe">
                                          {addon.priceAmount
                                            ? `+${formatMoney(addon.priceAmount, currency)}`
                                            : ""}
                                          {addon.durationMinutes
                                            ? ` · +${addon.durationMinutes}m`
                                            : ""}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={!canProceedStep1}
                      onClick={() => setStep(2)}
                      className="btn-primary"
                    >
                      Continue to Date &amp; Time <ArrowRight size={15} />
                    </button>
                  </div>
                </motion.div>
              )}

              {/* STEP 2: AMELIA-STYLE CALENDAR & TIME SLOTS */}
              {step === 2 && (
                <motion.div
                  key="step-2"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-6"
                >
                  <div>
                    <p className="eyebrow">Step 2 of 4</p>
                    <h2 className="mt-1 font-serif text-3xl text-espresso">
                      Select date &amp; time
                    </h2>
                    <p className="mt-1 text-xs text-taupe">
                      All times shown in Trinidad &amp; Tobago time
                      (America/Port_of_Spain).
                    </p>
                  </div>

                  {/* Month Navigation */}
                  <div className="rounded-2xl border border-gold/25 bg-ivory/50 p-4">
                    <div className="mb-4 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          if (viewMonth === 0) {
                            setViewYear((y) => y - 1);
                            setViewMonth(11);
                          } else setViewMonth((m) => m - 1);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-white text-espresso hover:border-gold"
                        aria-label="Previous month"
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <p className="font-serif text-lg text-espresso">
                        {new Date(viewYear, viewMonth, 1).toLocaleDateString(
                          "en-US",
                          { month: "long", year: "numeric" },
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (viewMonth === 11) {
                            setViewYear((y) => y + 1);
                            setViewMonth(0);
                          } else setViewMonth((m) => m + 1);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-white text-espresso hover:border-gold"
                        aria-label="Next month"
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1 text-center text-[0.65rem] uppercase tracking-wider text-taupe">
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                        (d) => (
                          <div key={d} className="py-1">
                            {d}
                          </div>
                        ),
                      )}
                    </div>

                    <div className="mt-1 grid grid-cols-7 gap-1.5">
                      {calendarDays.map((cell, i) => {
                        if (!cell) return <div key={`empty-${i}`} />;
                        const active = cell.ymd === selectedDate;
                        return (
                          <button
                            key={cell.ymd}
                            type="button"
                            disabled={cell.disabled}
                            onClick={() => {
                              setSelectedDate(cell.ymd);
                              setSelectedSlot(null);
                            }}
                            className={`h-11 rounded-xl text-sm font-medium transition-colors ${
                              active
                                ? "bg-espresso text-ivory"
                                : cell.disabled
                                  ? "cursor-not-allowed bg-transparent text-espresso/25"
                                  : "bg-white text-espresso hover:border hover:border-gold"
                            }`}
                          >
                            {cell.day}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Available Time Slots */}
                  <div>
                    <p className="mb-3 flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-taupe">
                      <CalendarIcon size={13} className="text-gold" /> Available
                      times for {selectedDate}
                    </p>
                    {slotsLoading ? (
                      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                        {[1, 2, 3, 4].map((i) => (
                          <div
                            key={i}
                            className="h-11 animate-pulse rounded-xl bg-linen"
                          />
                        ))}
                      </div>
                    ) : !availability?.slots?.length ? (
                      <p className="rounded-xl border border-border bg-ivory/60 p-4 text-sm text-espresso/65">
                        {availability?.reason ||
                          "No open time slots on this date. Please select another day."}
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                        {availability.slots.map((slot) => {
                          const active =
                            selectedSlot?.startTime === slot.startTime;
                          return (
                            <button
                              key={slot.startTime}
                              type="button"
                              onClick={() => setSelectedSlot(slot)}
                              className={`rounded-xl border py-3 text-sm font-medium transition-colors ${
                                active
                                  ? "border-espresso bg-espresso text-ivory"
                                  : "border-gold/30 bg-white text-espresso hover:border-gold"
                              }`}
                            >
                              {slot.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="btn-ghost"
                    >
                      <ArrowLeft size={15} /> Back
                    </button>
                    <button
                      type="button"
                      disabled={!canProceedStep2}
                      onClick={() => setStep(3)}
                      className="btn-primary"
                    >
                      Continue to Details <ArrowRight size={15} />
                    </button>
                  </div>
                </motion.div>
              )}

              {/* STEP 3: CUSTOMER INFORMATION */}
              {step === 3 && (
                <motion.div
                  key="step-3"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-6"
                >
                  <div>
                    <p className="eyebrow">Step 3 of 4</p>
                    <h2 className="mt-1 font-serif text-3xl text-espresso">
                      Your details
                    </h2>
                    <p className="mt-1 text-xs text-taupe">
                      No account required. Your details are used only for your
                      appointment and receipt.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="bk-first" className="field-label">
                        First name *
                      </label>
                      <input
                        id="bk-first"
                        required
                        autoComplete="given-name"
                        className="field"
                        value={customer.firstName}
                        onChange={(e) =>
                          setCustomer({ ...customer, firstName: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label htmlFor="bk-last" className="field-label">
                        Last name *
                      </label>
                      <input
                        id="bk-last"
                        required
                        autoComplete="family-name"
                        className="field"
                        value={customer.lastName}
                        onChange={(e) =>
                          setCustomer({ ...customer, lastName: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label htmlFor="bk-email" className="field-label">
                        Email address *
                      </label>
                      <input
                        id="bk-email"
                        required
                        type="email"
                        autoComplete="email"
                        className="field"
                        value={customer.email}
                        onChange={(e) =>
                          setCustomer({ ...customer, email: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label htmlFor="bk-phone" className="field-label">
                        Telephone number (Trinidad &amp; Tobago) *
                      </label>
                      <input
                        id="bk-phone"
                        required
                        type="tel"
                        autoComplete="tel"
                        placeholder="e.g. 868-555-0199"
                        className="field"
                        value={customer.phone}
                        onChange={(e) =>
                          setCustomer({ ...customer, phone: e.target.value })
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="bk-notes" className="field-label">
                        Appointment notes (optional)
                      </label>
                      <textarea
                        id="bk-notes"
                        rows={3}
                        className="field resize-none"
                        placeholder="Any nail preferences, inspiration notes, or sensitivities..."
                        value={customer.notes}
                        onChange={(e) =>
                          setCustomer({ ...customer, notes: e.target.value })
                        }
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-gold/25 bg-ivory/60 p-4 text-xs leading-relaxed text-espresso/80">
                    <input
                      type="checkbox"
                      checked={customer.policyAccepted}
                      onChange={(e) =>
                        setCustomer({
                          ...customer,
                          policyAccepted: e.target.checked,
                        })
                      }
                      className="mt-0.5 accent-espresso"
                    />
                    <span>
                      I have read and accept The Cuteticle Co.{" "}
                      <Link
                        href="/booking-policy"
                        className="font-medium text-espresso underline decoration-gold"
                      >
                        Booking &amp; Cancellation Policy
                      </Link>{" "}
                      and{" "}
                      <Link
                        href="/privacy-policy"
                        className="font-medium text-espresso underline decoration-gold"
                      >
                        Privacy Policy
                      </Link>
                      .
                    </span>
                  </label>

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="btn-ghost"
                    >
                      <ArrowLeft size={15} /> Back
                    </button>
                    <button
                      type="button"
                      disabled={!canProceedStep3}
                      onClick={() => setStep(4)}
                      className="btn-primary"
                    >
                      Review &amp; Pay <ArrowRight size={15} />
                    </button>
                  </div>
                </motion.div>
              )}

              {/* STEP 4: BOOKING SUMMARY & PAYWISE CARD PAYMENT */}
              {step === 4 && selectedService && selectedSlot && (
                <motion.form
                  key="step-4"
                  onSubmit={handlePayAndConfirm}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-6"
                >
                  <div>
                    <p className="eyebrow">Step 4 of 4</p>
                    <h2 className="mt-1 font-serif text-3xl text-espresso">
                      Booking summary &amp; payment
                    </h2>
                  </div>

                  {holdExpiresAt && secondsLeft > 0 && (
                    <div className="flex items-center gap-3 rounded-2xl border border-gold/40 bg-blush/30 px-4 py-3 text-xs text-espresso">
                      <Clock size={16} className="shrink-0 text-gold" />
                      <span>
                        We're holding your appointment while you complete your
                        payment. Time remaining:{" "}
                        <strong>{formatCountdown(secondsLeft)}</strong>
                      </span>
                    </div>
                  )}

                  <div className="divide-y divide-border rounded-2xl border border-gold/25 bg-ivory/60 p-5 text-sm">
                    <div className="flex justify-between py-2">
                      <span className="text-espresso/60">Service</span>
                      <strong className="text-espresso">
                        {selectedService.name}
                      </strong>
                    </div>
                    {selectedAddons.length > 0 && (
                      <div className="flex justify-between py-2">
                        <span className="text-espresso/60">Add-ons</span>
                        <span className="text-espresso">
                          {selectedAddons.map((a) => a.name).join(", ")}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between py-2">
                      <span className="text-espresso/60">Date</span>
                      <span className="text-espresso">{selectedDate}</span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-espresso/60">Time</span>
                      <span className="text-espresso">
                        {selectedSlot.label} ({formatDuration(totalDuration)})
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-espresso/60">Customer</span>
                      <span className="text-right text-espresso">
                        {customer.firstName} {customer.lastName}
                        <br />
                        <span className="text-xs text-taupe">
                          {customer.email} &middot; {customer.phone}
                        </span>
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-espresso/60">Service subtotal</span>
                      <span className="text-espresso">
                        {formatMoney(totalPriceCents / 100, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2.5 text-base font-medium">
                      <span className="text-espresso">
                        {payConfig?.depositRequired
                          ? "Required deposit payable now"
                          : "Total amount payable"}
                      </span>
                      <strong className="font-serif text-xl text-espresso">
                        {formatMoney(payableNowCents / 100, currency)}
                      </strong>
                    </div>
                    {remainingBalanceCents > 0 && (
                      <div className="flex justify-between py-2 text-xs text-taupe">
                        <span>Remaining balance due at studio</span>
                        <span>
                          {formatMoney(remainingBalanceCents / 100, currency)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* PayWise Card-Only Payment Method */}
                  <div className="rounded-2xl border border-gold/35 bg-white p-5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blush/50 text-espresso">
                          <CreditCard size={18} />
                        </span>
                        <div>
                          <p className="font-medium text-espresso">
                            Credit or Debit Card — Powered by PayWise
                          </p>
                          <p className="text-xs text-espresso/60">
                            Secure hosted card checkout in {currency}. Card
                            details are never stored on this website.
                          </p>
                        </div>
                      </div>
                      <Lock size={16} className="shrink-0 text-gold" />
                    </div>
                    <p className="mt-4 rounded-xl bg-ivory p-3 text-xs leading-relaxed text-espresso/80">
                      <ShieldCheck
                        size={13}
                        className="mr-1.5 inline text-gold"
                      />
                      Your appointment will only be confirmed once your payment
                      has been successfully processed.
                    </p>
                  </div>

                  {payConfig && !payConfig.configured && (
                    <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                      <AlertTriangle
                        size={16}
                        className="mt-0.5 shrink-0 text-amber-700"
                      />
                      <div>
                        <p className="font-medium">
                          Online card checkout is temporarily unavailable
                        </p>
                        <p className="mt-1">
                          PayWise merchant credentials have not been activated
                          yet. Please{" "}
                          <Link
                            href="/contact"
                            className="underline font-medium"
                          >
                            contact The Cuteticle Co.
                          </Link>{" "}
                          to arrange your appointment.
                        </p>
                      </div>
                    </div>
                  )}

                  {submitError && (
                    <p className="rounded-xl border border-destructive/25 bg-destructive/5 p-3.5 text-xs text-destructive">
                      {submitError}
                    </p>
                  )}

                  <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="btn-ghost justify-center"
                    >
                      <ArrowLeft size={15} /> Back
                    </button>
                    <button
                      type="submit"
                      disabled={
                        submitting || Boolean(payConfig && !payConfig.configured)
                      }
                      className="btn-primary justify-center"
                      data-testid="button-pay-and-confirm"
                    >
                      {submitting ? (
                        <>
                          <Loader2 size={15} className="animate-spin" />{" "}
                          Holding appointment &amp; opening PayWise...
                        </>
                      ) : (
                        <>
                          <Lock size={14} /> Pay &amp; Confirm Appointment
                        </>
                      )}
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>

          {/* Persistent Desktop Summary Sidebar */}
          <aside className="sticky top-28 hidden rounded-[2rem] border border-gold/25 bg-white p-6 shadow-sm lg:block">
            <p className="eyebrow">Your Appointment</p>
            <h3 className="mt-1 font-serif text-2xl text-espresso">Summary</h3>
            <div className="gold-rule my-4" />
            {SummaryContent}
            <p className="mt-5 text-[0.7rem] leading-relaxed text-espresso/55">
              Appointments are held for{" "}
              {payConfig?.reservationHoldMinutes ?? 15} minutes during PayWise
              card checkout and confirmed automatically once verified.
            </p>
          </aside>
        </div>
      </section>
    </SiteLayout>
  );
}
