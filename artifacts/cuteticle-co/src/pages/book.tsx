import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearch } from "wouter";
import { motion } from "framer-motion";
import { Check, Sun, Sunset, Moon, Sparkles } from "lucide-react";
import { useCreateBooking, useListServices, useGetStudioSettings, type BookingRequest } from "@workspace/api-client-react";
import { SiteLayout, Reveal } from "@/components/site-layout";
import { CATEGORIES, TIME_WINDOWS, img } from "@/lib/site";

const ICONS = { Morning: Sun, Afternoon: Sunset, Evening: Moon, Flexible: Sparkles } as const;

export default function Book() {
  const search = useSearch();
  const preId = Number(new URLSearchParams(search).get("service")) || null;
  const { data: services } = useListServices();
  const { data: settings } = useGetStudioSettings();
  const create = useCreateBooking();
  const active = useMemo(() => (services ?? []).filter((s) => s.isActive), [services]);

  const [category, setCategory] = useState<string>(CATEGORIES[0].name);
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [date, setDate] = useState("");
  const [windowPref, setWindowPref] = useState<string>("Flexible");
  const [c, setC] = useState({ name: "", email: "", phone: "", notes: "" });
  const [done, setDone] = useState<BookingRequest | null>(null);
  const applied = useRef(false);

  useEffect(() => {
    if (applied.current || !preId || !services) return;
    const s = services.find((x) => x.id === preId);
    if (s) { setCategory(s.category); setServiceId(s.id); }
    applied.current = true;
  }, [preId, services]);

  const inCat = active.filter((s) => s.category === category);
  const selected = active.find((s) => s.id === serviceId) ?? null;
  const today = new Date().toISOString().slice(0, 10);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        data: {
          clientName: c.name, clientEmail: c.email, clientPhone: c.phone || null,
          serviceId: selected?.id ?? null, serviceCategory: category,
          serviceName: selected?.name ?? `${category} (to be discussed)`,
          preferredDate: date, preferredTimeWindow: windowPref, notes: c.notes || null,
        },
      },
      { onSuccess: (b) => { setDone(b); window.scrollTo({ top: 0, behavior: "smooth" }); } },
    );
  };

  if (done) {
    return (
      <SiteLayout>
        <section className="mx-auto max-w-2xl px-6 py-24 text-center">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }} data-testid="status-booking-confirmed">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-gold bg-white text-gold"><Check size={26} /></span>
            <p className="eyebrow mt-8">Request received</p>
            <h1 className="mt-4 text-5xl text-espresso">Thank you, {done.clientName.split(" ")[0]}.</h1>
            <p className="mt-5 text-lg text-espresso/70">Your request has been sent to the studio. It is not yet confirmed — we will reach out at <span className="text-espresso">{done.clientEmail}</span> to finalize your time.</p>
            <div className="mx-auto mt-10 max-w-md rounded-2xl border border-gold/25 bg-white p-6 text-left text-sm">
              {[["Service", done.serviceName], ["Category", done.serviceCategory], ["Preferred date", done.preferredDate], ["Time window", done.preferredTimeWindow]].map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-border py-3 last:border-0"><span className="text-taupe">{k}</span><span className="text-espresso">{v}</span></div>
              ))}
            </div>
            <Link href="/" className="btn-ghost mt-10" data-testid="link-back-home">Back to home</Link>
          </motion.div>
        </section>
      </SiteLayout>
    );
  }

  return (
    <SiteLayout>
      <section className="mx-auto grid max-w-7xl gap-12 px-6 pb-10 pt-14 md:grid-cols-12 md:px-10">
        <div className="md:col-span-4">
          <Reveal className="md:sticky md:top-28">
            <p className="eyebrow">Book now</p>
            <h1 className="mt-5 text-5xl leading-[1.05] text-espresso md:text-6xl">Request your <em className="text-gold">appointment</em></h1>
            <p className="mt-5 text-espresso/70">Share what you would like and when suits you. We will confirm personally.</p>
            <img src={img("hero.jpg")} alt="" className="mt-8 hidden aspect-[4/5] w-full rounded-t-[999px] rounded-b-[1.5rem] object-cover md:block" />
            {settings?.bookingPolicyNote && <p className="mt-6 rounded-2xl bg-blush/40 p-5 text-sm leading-relaxed text-espresso/80">{settings.bookingPolicyNote}</p>}
          </Reveal>
        </div>

        <form onSubmit={submit} className="space-y-12 md:col-span-8 md:col-start-6">
          <Step n="01" title="Choose a category">
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((k) => (
                <button key={k.name} type="button" className="chip" data-active={category === k.name} onClick={() => { setCategory(k.name); setServiceId(null); }} data-testid={`button-category-${k.name}`}>{k.name}</button>
              ))}
            </div>
          </Step>

          <Step n="02" title="Select a service">
            {inCat.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-gold/40 bg-white p-5 text-sm text-espresso/65">Specific {category.toLowerCase()} services are being added. Send your request and describe what you would like in the notes.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {inCat.map((s) => (
                  <button key={s.id} type="button" onClick={() => setServiceId(serviceId === s.id ? null : s.id)} className={`rounded-2xl border p-5 text-left transition-all ${serviceId === s.id ? "border-espresso bg-espresso text-ivory" : "border-border bg-white hover:border-gold/60"}`} data-testid={`button-service-${s.id}`}>
                    <p className="font-serif text-xl">{s.name}</p>
                    <p className={`mt-1 text-sm ${serviceId === s.id ? "text-ivory/70" : "text-espresso/55"}`}>{s.priceLabel ?? "Pricing upon inquiry"}{s.durationMinutes ? ` · ${s.durationMinutes} min` : ""}</p>
                  </button>
                ))}
              </div>
            )}
          </Step>

          <Step n="03" title="When suits you">
            <div className="grid gap-5 sm:grid-cols-[1fr_2fr]">
              <div><label className="field-label">Preferred date</label><input required type="date" min={today} className="field" value={date} onChange={(e) => setDate(e.target.value)} data-testid="input-date" /></div>
              <div>
                <label className="field-label">Time window</label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TIME_WINDOWS.map((w) => {
                    const Icon = ICONS[w];
                    return (
                      <button key={w} type="button" onClick={() => setWindowPref(w)} className={`flex flex-col items-center gap-1.5 rounded-xl border py-3 text-xs transition-all ${windowPref === w ? "border-gold bg-gold/10 text-espresso" : "border-border bg-white text-espresso/60"}`} data-testid={`button-window-${w}`}>
                        <Icon size={16} className="text-gold" />{w}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </Step>

          <Step n="04" title="Your details">
            <div className="grid gap-5 sm:grid-cols-2">
              <div><label className="field-label">Full name</label><input required className="field" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} data-testid="input-client-name" /></div>
              <div><label className="field-label">Email</label><input required type="email" className="field" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} data-testid="input-client-email" /></div>
              <div className="sm:col-span-2"><label className="field-label">Phone (optional)</label><input className="field" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} data-testid="input-client-phone" /></div>
              <div className="sm:col-span-2"><label className="field-label">Notes (optional)</label><textarea rows={4} className="field resize-none" placeholder="Inspiration, sensitivities, or anything we should know" value={c.notes} onChange={(e) => setC({ ...c, notes: e.target.value })} data-testid="input-notes" /></div>
            </div>
          </Step>

          {create.isError && <p className="text-sm text-destructive">We could not send your request. Please try again.</p>}
          <button type="submit" disabled={create.isPending} className="btn-primary w-full !py-4" data-testid="button-submit-booking">
            {create.isPending ? "Sending request..." : "Send appointment request"}
          </button>
        </form>
      </section>
    </SiteLayout>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <Reveal>
      <div className="mb-5 flex items-baseline gap-4 border-b border-gold/20 pb-3">
        <span className="font-serif text-sm italic text-gold">{n}</span>
        <h2 className="text-2xl text-espresso">{title}</h2>
      </div>
      {children}
    </Reveal>
  );
}
