import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  Instagram,
  RefreshCw,
  X,
} from "lucide-react";
import {
  useGetStudioSettings,
  useListGalleryItems,
  type GalleryItem,
} from "@workspace/api-client-react";
import { SiteLayout, PageIntro } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";
import { INSTAGRAM_URL, resolveImage } from "@/lib/site";

export const GALLERY_CATEGORIES = [
  "All",
  "Nails",
  "Makeup",
  "Lashes",
  "Brows",
  "Beauty Studio",
] as const;

export default function Gallery() {
  const { data: settings } = useGetStudioSettings();
  const { data, isLoading, isError, refetch } = useListGalleryItems();
  const [cat, setCat] = useState<string>("All");
  const [index, setIndex] = useState<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  const items = useMemo(
    () =>
      [...(data ?? [])].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id - b.id,
      ),
    [data],
  );

  const shown = useMemo(
    () =>
      cat === "All"
        ? items
        : items.filter((i) => i.category.toLowerCase() === cat.toLowerCase()),
    [items, cat],
  );

  const current: GalleryItem | null =
    index != null ? shown[index] ?? null : null;

  const goPrev = () => {
    if (index == null || shown.length === 0) return;
    setIndex((index - 1 + shown.length) % shown.length);
  };

  const goNext = () => {
    if (index == null || shown.length === 0) return;
    setIndex((index + 1) % shown.length);
  };

  useEffect(() => {
    if (index == null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIndex(null);
      if (e.key === "ArrowLeft") goPrev();
      if (e.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, shown.length]);

  const igUrl = settings?.instagramUrl || INSTAGRAM_URL;

  return (
    <SiteLayout>
      <SeoHead
        title="Portfolio Gallery | Nail Artistry, Makeup, Lashes & Brows | The Cuteticle Co."
        description="Browse real studio photography of nail care, nail enhancements, makeup, lash lifts, and brow artistry at The Cuteticle Co. in Trinidad and Tobago."
        path="/gallery"
      />
      <PageIntro
        eyebrow="Portfolio"
        title={
          <>
            The <em className="text-gold">gallery</em>
          </>
        }
      >
        A curated look at recent nails, makeup, lashes, brows, and moments from
        The Cuteticle Co. studio.
      </PageIntro>

      {/* Filter Bar */}
      <div className="no-scrollbar mx-auto flex max-w-7xl gap-2 overflow-x-auto px-6 pb-10 md:px-10">
        {GALLERY_CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            className="chip shrink-0"
            data-active={cat === c}
            onClick={() => {
              setCat(c);
              setIndex(null);
            }}
            data-testid={`button-gallery-filter-${c}`}
          >
            {c}
          </button>
        ))}
      </div>

      <section className="mx-auto max-w-7xl px-6 md:px-10">
        {isLoading && (
          <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
            {[260, 340, 220, 300, 280, 360].map((h, i) => (
              <div
                key={i}
                style={{ height: h }}
                className="mb-4 animate-pulse rounded-2xl bg-linen"
              />
            ))}
          </div>
        )}

        {isError && (
          <div className="rounded-2xl border bg-white p-10 text-center">
            <p className="font-serif text-2xl">
              The gallery could not be loaded.
            </p>
            <button
              type="button"
              className="btn-ghost mt-6"
              onClick={() => refetch()}
              data-testid="button-retry-gallery"
            >
              <RefreshCw size={14} /> Try again
            </button>
          </div>
        )}

        {!isLoading && !isError && shown.length === 0 && (
          <div className="rounded-[2rem] border border-gold/25 bg-white p-8 text-center sm:p-12">
            <p className="eyebrow">
              {cat === "All" ? "Being Curated" : cat}
            </p>
            <h2 className="mt-3 font-serif text-3xl text-espresso">
              {cat === "All"
                ? "New studio photography is on its way."
                : `No ${cat.toLowerCase()} images have been published yet.`}
            </h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-espresso/65">
              Follow our official Instagram profile for the latest sets, looks,
              and studio updates from Diana Singh.
            </p>
            <a
              href={igUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-primary mt-7"
              data-testid="link-gallery-instagram"
            >
              <Instagram size={15} /> Follow @thecuteticleco
            </a>
          </div>
        )}

        {!isLoading && !isError && shown.length > 0 && (
          <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
            {shown.map((g, i) => (
              <motion.button
                type="button"
                key={g.id}
                layout
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: (i % 6) * 0.04 }}
                onClick={() => setIndex(i)}
                className="group relative mb-4 block w-full break-inside-avoid overflow-hidden rounded-2xl border border-gold/15 bg-white text-left"
                data-testid={`button-gallery-item-${g.id}`}
              >
                <img
                  src={resolveImage(g.imageUrl)}
                  alt={g.altText || g.title}
                  className="w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                  loading="lazy"
                />
                <div className="absolute inset-x-0 bottom-0 translate-y-2 bg-gradient-to-t from-espresso/80 via-espresso/30 to-transparent p-4 opacity-0 transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100">
                  <p className="font-serif text-lg text-ivory">{g.title}</p>
                  <p className="text-[0.65rem] uppercase tracking-[0.2em] text-gold">
                    {g.category}
                  </p>
                </div>
              </motion.button>
            ))}
          </div>
        )}

        {/* Official Instagram Callout */}
        <div className="mt-16 flex flex-col items-center justify-between gap-5 rounded-[2rem] border border-gold/25 bg-white p-7 text-center sm:flex-row sm:text-left">
          <div>
            <p className="eyebrow">Instagram</p>
            <p className="mt-1.5 font-serif text-2xl text-espresso">
              See our latest studio work on @thecuteticleco
            </p>
          </div>
          <a
            href={igUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-primary shrink-0"
            data-testid="link-gallery-instagram-banner"
          >
            <Instagram size={15} /> Visit Instagram
          </a>
        </div>
      </section>

      {/* Accessible Lightbox with Mobile Swipe Navigation */}
      <AnimatePresence>
        {current && index != null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label={current.title}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-espresso/85 p-4 backdrop-blur-sm"
            onClick={() => setIndex(null)}
            onTouchStart={(e) => {
              touchStartX.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartX.current == null) return;
              const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
              const delta = endX - touchStartX.current;
              touchStartX.current = null;
              if (Math.abs(delta) > 45) {
                if (delta > 0) goPrev();
                else goNext();
              }
            }}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ duration: 0.3 }}
              onClick={(e) => e.stopPropagation()}
              className="relative grid max-h-[90dvh] w-full max-w-5xl overflow-hidden rounded-[1.5rem] bg-ivory md:grid-cols-[1.6fr_1fr]"
            >
              <img
                src={resolveImage(current.imageUrl)}
                alt={current.altText || current.title}
                className="max-h-[60dvh] w-full bg-linen object-contain md:max-h-[90dvh]"
              />
              <div className="flex flex-col p-6 sm:p-7">
                <p className="eyebrow">{current.category}</p>
                <h3 className="mt-3 font-serif text-3xl text-espresso">
                  {current.title}
                </h3>
                {current.caption && (
                  <p className="mt-4 text-sm leading-relaxed text-espresso/75">
                    {current.caption}
                  </p>
                )}
                <p className="mt-4 text-xs text-taupe md:hidden">
                  Swipe left or right to browse
                </p>
                <div className="mt-auto flex items-center justify-between pt-8">
                  <span className="text-xs text-taupe">
                    {index + 1} / {shown.length}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      aria-label="Previous image"
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/40 hover:bg-espresso hover:text-ivory"
                      onClick={goPrev}
                      data-testid="button-lightbox-prev"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label="Next image"
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/40 hover:bg-espresso hover:text-ivory"
                      onClick={goNext}
                      data-testid="button-lightbox-next"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close lightbox"
                onClick={() => setIndex(null)}
                className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-ivory/90 text-espresso"
                data-testid="button-lightbox-close"
              >
                <X size={16} />
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </SiteLayout>
  );
}
