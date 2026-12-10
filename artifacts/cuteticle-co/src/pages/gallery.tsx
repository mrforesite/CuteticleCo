import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, X, RefreshCw, Instagram } from "lucide-react";
import { useListGalleryItems, type GalleryItem } from "@workspace/api-client-react";
import { SiteLayout, PageIntro } from "@/components/site-layout";
import { INSTAGRAM_URL, resolveImage, img } from "@/lib/site";

export default function Gallery() {
  const { data, isLoading, isError, refetch } = useListGalleryItems();
  const [cat, setCat] = useState("All");
  const [index, setIndex] = useState<number | null>(null);
  const items = useMemo(() => [...(data ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [data]);
  const cats = useMemo(() => ["All", ...Array.from(new Set(items.map((i) => i.category)))], [items]);
  const shown = cat === "All" ? items : items.filter((i) => i.category === cat);
  const current: GalleryItem | null = index != null ? shown[index] ?? null : null;

  return (
    <SiteLayout>
      <PageIntro eyebrow="Portfolio" title={<>The <em className="text-gold">gallery</em></>}>
        A quiet record of recent work from the studio chair.
      </PageIntro>

      {cats.length > 1 && (
        <div className="no-scrollbar mx-auto flex max-w-7xl gap-2 overflow-x-auto px-6 pb-10 md:px-10">
          {cats.map((c) => (
            <button key={c} type="button" className="chip" data-active={cat === c} onClick={() => setCat(c)} data-testid={`button-gallery-filter-${c}`}>{c}</button>
          ))}
        </div>
      )}

      <section className="mx-auto max-w-7xl px-6 md:px-10">
        {isLoading && (
          <div className="columns-2 gap-4 md:columns-3">
            {[260, 340, 220, 300, 280, 360].map((h, i) => <div key={i} style={{ height: h }} className="mb-4 animate-pulse rounded-2xl bg-linen" />)}
          </div>
        )}
        {isError && (
          <div className="rounded-2xl border bg-white p-10 text-center">
            <p className="font-serif text-2xl">The gallery could not be loaded.</p>
            <button type="button" className="btn-ghost mt-6" onClick={() => refetch()} data-testid="button-retry-gallery"><RefreshCw size={14} /> Try again</button>
          </div>
        )}
        {!isLoading && !isError && items.length === 0 && (
          <div className="grid items-center gap-10 rounded-[2rem] border border-gold/25 bg-white p-8 md:grid-cols-2 md:p-12">
            <img src={img("enhancements.jpg")} alt="" className="aspect-square w-full rounded-[1.5rem] object-cover" />
            <div>
              <p className="eyebrow">Being curated</p>
              <p className="mt-4 font-serif text-3xl text-espresso">The portfolio is on its way.</p>
              <p className="mt-3 text-espresso/65">In the meantime, the latest sets and looks are shared on Instagram.</p>
              <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" className="btn-primary mt-8" data-testid="link-gallery-instagram"><Instagram size={15} /> @thecuteticleco</a>
            </div>
          </div>
        )}
        <div className="columns-2 gap-4 md:columns-3">
          {shown.map((g, i) => (
            <motion.button
              type="button"
              key={g.id}
              layout
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: (i % 6) * 0.05 }}
              onClick={() => setIndex(i)}
              className="group relative mb-4 block w-full overflow-hidden rounded-2xl text-left"
              data-testid={`button-gallery-item-${g.id}`}
            >
              <img src={resolveImage(g.imageUrl)} alt={g.title} className="w-full object-cover transition-transform duration-[1.2s] group-hover:scale-[1.04]" loading="lazy" />
              <div className="absolute inset-x-0 bottom-0 translate-y-2 bg-gradient-to-t from-espresso/70 to-transparent p-4 opacity-0 transition-all duration-500 group-hover:translate-y-0 group-hover:opacity-100">
                <p className="font-serif text-lg text-ivory">{g.title}</p>
                <p className="text-[0.65rem] tracking-[0.2em] uppercase text-gold">{g.category}</p>
              </div>
            </motion.button>
          ))}
        </div>
      </section>

      <AnimatePresence>
        {current && index != null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-espresso/85 p-4 backdrop-blur-sm"
            onClick={() => setIndex(null)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ duration: 0.35 }}
              onClick={(e) => e.stopPropagation()}
              className="relative grid max-h-[90dvh] w-full max-w-5xl overflow-hidden rounded-[1.5rem] bg-ivory md:grid-cols-[1.6fr_1fr]"
            >
              <img src={resolveImage(current.imageUrl)} alt={current.title} className="max-h-[60dvh] w-full bg-linen object-contain md:max-h-[90dvh]" />
              <div className="flex flex-col p-7">
                <p className="eyebrow">{current.category}</p>
                <h3 className="mt-3 text-3xl text-espresso">{current.title}</h3>
                {current.caption && <p className="mt-4 leading-relaxed text-espresso/70">{current.caption}</p>}
                <div className="mt-auto flex items-center justify-between pt-8">
                  <span className="text-xs text-taupe">{index + 1} / {shown.length}</span>
                  <div className="flex gap-2">
                    <button type="button" aria-label="Previous" className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/40 hover:bg-espresso hover:text-ivory" onClick={() => setIndex((index - 1 + shown.length) % shown.length)} data-testid="button-lightbox-prev"><ChevronLeft size={16} /></button>
                    <button type="button" aria-label="Next" className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/40 hover:bg-espresso hover:text-ivory" onClick={() => setIndex((index + 1) % shown.length)} data-testid="button-lightbox-next"><ChevronRight size={16} /></button>
                  </div>
                </div>
              </div>
              <button type="button" aria-label="Close" onClick={() => setIndex(null)} className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-ivory/90 text-espresso" data-testid="button-lightbox-close"><X size={16} /></button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </SiteLayout>
  );
}
