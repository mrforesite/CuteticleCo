import { Link } from "wouter";
import { motion } from "framer-motion";
import { ArrowRight, Instagram, Star } from "lucide-react";
import { useListServices, useListGalleryItems, useListReviews, useGetStudioSettings } from "@workspace/api-client-react";
import { SiteLayout, Reveal } from "@/components/site-layout";
import { CATEGORIES, INSTAGRAM_URL, img, resolveImage } from "@/lib/site";

export default function Home() {
  const { data: settings } = useGetStudioSettings();
  const { data: services } = useListServices();
  const { data: gallery } = useListGalleryItems();
  const { data: reviews } = useListReviews();
  const published = (reviews ?? []).filter((r) => r.isPublished);
  const featured = (services ?? []).filter((s) => s.isFeatured).slice(0, 4);
  const galleryPreview = (gallery ?? []).slice(0, 5);
  const ig = settings?.instagramUrl || INSTAGRAM_URL;

  return (
    <SiteLayout>
      {/* HERO */}
      <section className="relative mx-auto grid max-w-7xl gap-10 px-6 pb-20 pt-8 md:grid-cols-12 md:px-10 md:pt-14">
        <div className="md:col-span-6 md:pt-16">
          <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }} className="eyebrow">
            A boutique beauty studio by Diana Singh
          </motion.p>
          <motion.h1
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="mt-6 text-[3.2rem] leading-[1.02] text-espresso sm:text-7xl lg:text-[5.6rem]"
          >
            An hour that is <em className="text-gold">entirely</em> yours.
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.25 }}
            className="mt-7 max-w-md text-lg leading-relaxed text-espresso/70"
          >
            {settings?.tagline ||
              "Nails, waxing, makeup, lash and brow — offered one-on-one, in a calm studio designed by a working woman, for working women."}
          </motion.p>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.45, duration: 0.8 }} className="mt-10 flex flex-wrap gap-3">
            <Link href="/book" className="btn-primary" data-testid="link-hero-book">
              Request an appointment <ArrowRight size={15} />
            </Link>
            <Link href="/services" className="btn-ghost" data-testid="link-hero-services">
              View the menu
            </Link>
          </motion.div>
        </div>
        <div className="relative md:col-span-6">
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}
            className="relative overflow-hidden rounded-t-[999px] rounded-b-[2rem] border border-gold/30 p-2"
          >
            <img src={img("hero.jpg")} alt="A soft nude manicure resting on ivory linen" className="aspect-[4/5] w-full rounded-t-[999px] rounded-b-[1.6rem] object-cover" />
          </motion.div>
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.8, duration: 0.9 }}
            className="absolute -bottom-6 left-0 max-w-[15rem] rounded-2xl border border-gold/25 bg-white/95 p-5 shadow-lg backdrop-blur md:-left-10"
          >
            <p className="font-serif text-lg italic leading-snug text-espresso">"One client at a time. Always."</p>
            <p className="mt-2 text-xs tracking-[0.2em] uppercase text-taupe">Diana Singh, Founder</p>
          </motion.div>
        </div>
      </section>

      {/* PHILOSOPHY */}
      <section className="bg-linen/70 py-24 md:py-32">
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-6 md:grid-cols-2 md:px-10">
          <Reveal>
            <img src={img("studio.jpg")} alt="The studio's single manicure table" className="aspect-[5/6] w-full rounded-[2rem] object-cover" />
          </Reveal>
          <Reveal delay={0.1}>
            <p className="eyebrow">The philosophy</p>
            <h2 className="mt-5 text-4xl leading-tight text-espresso md:text-5xl">
              Seen. Valued. <em className="text-gold">Cared for.</em>
            </h2>
            <div className="gold-rule my-8 w-24" />
            <p className="text-lg leading-relaxed text-espresso/75">
              {settings?.aboutSummary ||
                "Diana built The Cuteticle Co. around something she rarely found as a working woman herself: a beauty appointment that felt like a pause, not another errand. There is no assembly line here — just one chair, your full attention, and work done with care."}
            </p>
            <Link href="/about" className="mt-8 inline-flex items-center gap-2 text-sm tracking-[0.14em] uppercase text-espresso hover:text-gold" data-testid="link-read-story">
              Read Diana's story <ArrowRight size={14} />
            </Link>
          </Reveal>
        </div>
      </section>

      {/* SERVICES */}
      <section className="mx-auto max-w-7xl px-6 py-24 md:px-10 md:py-32">
        <Reveal className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">The menu</p>
            <h2 className="mt-4 text-4xl text-espresso md:text-6xl">Five quiet rituals</h2>
          </div>
          <Link href="/services" className="btn-ghost self-start" data-testid="link-all-services">All services</Link>
        </Reveal>
        <div className="mt-14 divide-y divide-gold/20 border-y border-gold/20">
          {CATEGORIES.map((c, i) => (
            <Reveal key={c.name} delay={i * 0.05}>
              <Link
                href={`/services?category=${encodeURIComponent(c.name)}`}
                className="group grid grid-cols-[auto_1fr_auto] items-center gap-5 py-7 md:grid-cols-[4rem_1fr_1.2fr_auto] md:gap-10"
                data-testid={`link-category-${i}`}
              >
                <span className="font-serif text-sm italic text-gold">0{i + 1}</span>
                <span className="font-serif text-2xl text-espresso transition-transform duration-500 group-hover:translate-x-2 md:text-4xl">{c.name}</span>
                <span className="hidden text-espresso/60 md:block">{c.blurb}</span>
                <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-gold/40 transition-colors group-hover:bg-espresso group-hover:text-ivory">
                  <ArrowRight size={16} />
                </span>
              </Link>
            </Reveal>
          ))}
        </div>

        {featured.length > 0 && (
          <div className="mt-20">
            <Reveal><p className="eyebrow">Client favourites</p></Reveal>
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {featured.map((s, i) => (
                <Reveal key={s.id} delay={i * 0.06}>
                  <Link href={`/book?service=${s.id}`} className="group block h-full rounded-2xl border border-border bg-white p-6 transition-all hover:-translate-y-1 hover:border-gold/50 hover:shadow-md" data-testid={`card-featured-${s.id}`}>
                    <p className="text-[0.7rem] tracking-[0.2em] uppercase text-taupe">{s.category}</p>
                    <h3 className="mt-3 text-2xl text-espresso">{s.name}</h3>
                    <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-espresso/65">{s.description}</p>
                    <p className="mt-6 text-sm text-espresso">{s.priceLabel ?? <span className="italic text-espresso/55">Pricing upon inquiry</span>}</p>
                  </Link>
                </Reveal>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* GALLERY PREVIEW */}
      <section className="bg-blush/35 py-24 md:py-32">
        <div className="mx-auto max-w-7xl px-6 md:px-10">
          <Reveal className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <p className="eyebrow">From the studio</p>
              <h2 className="mt-4 text-4xl text-espresso md:text-6xl">Recent work</h2>
            </div>
            <Link href="/gallery" className="btn-ghost self-start" data-testid="link-gallery">Full gallery</Link>
          </Reveal>
          <div className="mt-12 grid auto-rows-[180px] grid-cols-2 gap-4 md:auto-rows-[220px] md:grid-cols-4">
            {(galleryPreview.length
              ? galleryPreview.map((g) => ({ key: `g${g.id}`, src: resolveImage(g.imageUrl), alt: g.title }))
              : ["enhancements.jpg", "nails.jpg", "lash-brow.jpg", "makeup.jpg", "waxing.jpg"].map((n) => ({ key: n, src: img(n), alt: "Studio detail" }))
            ).map((g, i) => (
              <Reveal
                key={g.key}
                delay={i * 0.06}
                className={`overflow-hidden rounded-2xl ${i === 0 ? "col-span-2 row-span-2" : ""}`}
              >
                <img src={g.src} alt={g.alt} className="h-full w-full object-cover transition-transform duration-[1.2s] hover:scale-105" />
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* REVIEWS — only when published reviews exist */}
      {published.length > 0 && (
        <section className="mx-auto max-w-7xl px-6 py-24 md:px-10 md:py-32" data-testid="section-reviews">
          <Reveal className="text-center">
            <p className="eyebrow">Kind words</p>
            <h2 className="mt-4 text-4xl text-espresso md:text-5xl">From the chair</h2>
          </Reveal>
          <div className="mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {published.slice(0, 6).map((r, i) => (
              <Reveal key={r.id} delay={i * 0.06}>
                <figure className="h-full rounded-[1.5rem] border border-gold/25 bg-white p-8" data-testid={`card-review-${r.id}`}>
                  <div className="flex gap-1 text-gold">
                    {Array.from({ length: r.rating }).map((_, k) => <Star key={k} size={14} fill="currentColor" />)}
                  </div>
                  <blockquote className="mt-5 font-serif text-xl leading-relaxed text-espresso">"{r.quote}"</blockquote>
                  <figcaption className="mt-6 text-sm text-espresso/60">
                    {r.clientName}
                    {r.serviceCategory && <span className="text-taupe"> &middot; {r.serviceCategory}</span>}
                  </figcaption>
                </figure>
              </Reveal>
            ))}
          </div>
        </section>
      )}

      {/* INSTAGRAM + CTA */}
      <section className="mx-auto max-w-7xl px-6 pt-10 md:px-10">
        <Reveal>
          <div className="relative overflow-hidden rounded-[2.5rem] bg-espresso px-8 py-16 text-ivory md:px-16 md:py-24">
            <img src={img("nails.jpg")} alt="" className="absolute inset-0 h-full w-full object-cover opacity-20" />
            <div className="relative grid gap-10 md:grid-cols-[1.5fr_1fr] md:items-end">
              <div>
                <p className="eyebrow !text-gold">Your moment</p>
                <h2 className="mt-5 text-4xl leading-tight md:text-6xl">Take an hour back <em className="text-gold">for yourself.</em></h2>
              </div>
              <div className="flex flex-col gap-3">
                <Link href="/book" className="btn-primary !bg-ivory !text-espresso hover:!bg-blush" data-testid="link-cta-book">Book Now</Link>
                <a href={ig} target="_blank" rel="noreferrer" className="btn-ghost !text-ivory" data-testid="link-cta-instagram">
                  <Instagram size={15} /> Follow on Instagram
                </a>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </SiteLayout>
  );
}
