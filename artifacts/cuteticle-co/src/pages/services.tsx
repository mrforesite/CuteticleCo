import { useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Clock, RefreshCw } from "lucide-react";
import { useListServices } from "@workspace/api-client-react";
import { SiteLayout, PageIntro, Reveal } from "@/components/site-layout";
import { CATEGORIES, categoryImage, formatDuration } from "@/lib/site";

export default function Services() {
  const search = useSearch();
  const initial = new URLSearchParams(search).get("category") ?? "All";
  const [active, setActive] = useState<string>(initial);
  const { data: services, isLoading, isError, refetch } = useListServices();

  const grouped = useMemo(() => {
    const list = (services ?? []).filter((s) => s.isActive);
    const cats = active === "All" ? CATEGORIES.map((c) => c.name) : [active];
    const extra = Array.from(new Set(list.map((s) => s.category))).filter((c) => !CATEGORIES.some((k) => k.name === c));
    return [...cats, ...(active === "All" ? extra : [])]
      .map((c) => ({ category: c, items: list.filter((s) => s.category === c).sort((a, b) => a.sortOrder - b.sortOrder) }))
      .filter((g) => g.items.length > 0);
  }, [services, active]);

  return (
    <SiteLayout>
      <PageIntro eyebrow="The menu" title={<>Services, <em className="text-gold">unhurried.</em></>}>
        Every service is performed one-on-one. Select any treatment to request it directly.
      </PageIntro>

      <div className="sticky top-20 z-30 border-y border-gold/15 bg-ivory/90 backdrop-blur">
        <div className="no-scrollbar mx-auto flex max-w-7xl gap-2 overflow-x-auto px-6 py-4 md:px-10">
          {["All", ...CATEGORIES.map((c) => c.name)].map((c) => (
            <button key={c} type="button" className="chip" data-active={active === c} onClick={() => setActive(c)} data-testid={`button-filter-${c}`}>
              {c}
            </button>
          ))}
        </div>
      </div>

      <section className="mx-auto max-w-7xl px-6 py-16 md:px-10">
        {isLoading && (
          <div className="space-y-4">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-linen" />)}
          </div>
        )}
        {isError && (
          <div className="rounded-2xl border border-border bg-white p-10 text-center">
            <p className="font-serif text-2xl text-espresso">The menu could not be loaded.</p>
            <button type="button" onClick={() => refetch()} className="btn-ghost mt-6" data-testid="button-retry-services"><RefreshCw size={14} /> Try again</button>
          </div>
        )}
        {!isLoading && !isError && grouped.length === 0 && (
          <div className="rounded-[2rem] border border-gold/25 bg-white p-12 text-center">
            <p className="eyebrow">Coming soon</p>
            <p className="mt-4 font-serif text-3xl text-espresso">The service menu is being finalized.</p>
            <p className="mx-auto mt-3 max-w-md text-espresso/65">You are welcome to send a booking request now and we will tailor the details with you.</p>
            <Link href="/book" className="btn-primary mt-8" data-testid="link-empty-book">Request an appointment</Link>
          </div>
        )}
        <AnimatePresence mode="wait">
          <motion.div key={active} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }} className="space-y-24">
            {grouped.map((g) => (
              <div key={g.category} className="grid gap-10 md:grid-cols-12">
                <div className="md:col-span-4">
                  <div className="md:sticky md:top-44">
                    <img src={categoryImage(g.category)} alt={g.category} className="aspect-[4/3] w-full rounded-[1.5rem] object-cover md:aspect-[4/5]" />
                    <h2 className="mt-6 text-3xl text-espresso md:text-4xl">{g.category}</h2>
                    <p className="mt-2 text-espresso/60">{CATEGORIES.find((c) => c.name === g.category)?.blurb}</p>
                  </div>
                </div>
                <div className="divide-y divide-gold/20 border-y border-gold/20 md:col-span-8">
                  {g.items.map((s, i) => (
                    <Reveal key={s.id} delay={i * 0.04}>
                      <div className="group flex flex-col gap-4 py-8 sm:flex-row sm:items-start sm:justify-between" data-testid={`row-service-${s.id}`}>
                        <div className="max-w-lg">
                          <h3 className="text-2xl text-espresso">{s.name}</h3>
                          <p className="mt-2 leading-relaxed text-espresso/65">{s.description}</p>
                          {s.durationMinutes != null && (
                            <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-taupe"><Clock size={13} /> {formatDuration(s.durationMinutes)}</p>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-row items-center justify-between gap-4 sm:flex-col sm:items-end">
                          <p className="font-serif text-xl text-espresso" data-testid={`text-price-${s.id}`}>
                            {s.priceLabel ?? <span className="text-base italic text-espresso/50">Pricing upon inquiry</span>}
                          </p>
                          <Link href={`/book?service=${s.id}`} className="inline-flex items-center gap-2 rounded-full border border-gold/50 px-4 py-2 text-xs tracking-[0.14em] uppercase text-espresso transition-colors hover:bg-espresso hover:text-ivory" data-testid={`link-book-service-${s.id}`}>
                            Book <ArrowRight size={12} />
                          </Link>
                        </div>
                      </div>
                    </Reveal>
                  ))}
                </div>
              </div>
            ))}
          </motion.div>
        </AnimatePresence>
      </section>
    </SiteLayout>
  );
}
