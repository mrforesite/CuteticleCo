import { Link } from "wouter";
import { motion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  Clock,
  HeartHandshake,
  Instagram,
  Sparkles,
  Star,
  Sun,
} from "lucide-react";
import {
  useGetStudioSettings,
  useListGalleryItems,
  useListInstagramPosts,
  useListPromotions,
  useListReviews,
} from "@workspace/api-client-react";
import { SiteLayout, Reveal } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";
import { INSTAGRAM_URL, img, resolveImage } from "@/lib/site";

const SERVICE_CARDS = [
  {
    title: "Nail Care & Enhancements",
    description:
      "Patient cuticle care, natural nail treatments, and bespoke enhancements crafted for lasting, effortless polish.",
    image: "gallery-inspiration-1.jpg",
    href: "/services?category=Nail%20Care%20%26%20Enhancements",
  },
  {
    title: "Full-Body Waxing",
    description:
      "Gentle, hygienic full-body waxing in a calm, private setting focused entirely on your comfort.",
    image: "waxing.jpg",
    href: "/services?category=Full-Body%20Waxing",
  },
  {
    title: "Makeup",
    description:
      "Soft, luminous makeup artistry tailored to your natural features for everyday polish or special occasions.",
    image: "service-makeup-editorial.jpg",
    href: "/services?category=Makeup",
  },
  {
    title: "Lash Services",
    description:
      "Thoughtfully tailored lash services designed to softly lift, define, and brighten your eyes.",
    image: "service-lashes.jpg",
    href: "/services?category=Lash%20Services",
  },
  {
    title: "Brow Services",
    description:
      "Refined brow shaping and enhancement to frame your face cleanly and simplify your daily routine.",
    image: "service-brows.jpg",
    href: "/services?category=Brow%20Services",
  },
] as const;

const EXPERIENCE_VALUES = [
  {
    icon: HeartHandshake,
    title: "Personalised one-on-one attention",
    description:
      "Every appointment is unhurried and dedicated solely to you — never rushed, never treated like an assembly line.",
  },
  {
    icon: Sparkles,
    title: "A welcoming and comfortable environment",
    description:
      "A soft, calm space where you can exhale, unwind, and feel genuinely at ease from the moment you arrive.",
  },
  {
    icon: Award,
    title: "Professional beauty care",
    description:
      "Thoughtful technique, clean standards, and continually evolving services delivered with genuine care for your results.",
  },
  {
    icon: Clock,
    title: "Services designed with busy women in mind",
    description:
      "Created by a working woman who understands full schedules and the value of reliable, restorative beauty care.",
  },
  {
    icon: Sun,
    title: "Confidence through self-care",
    description:
      "More than a treatment — a quiet ritual that helps you step back into your week feeling seen, valued, and radiant.",
  },
] as const;

const INSPIRATION_FRAMES = [
  {
    key: "insp-1",
    src: img("gallery-inspiration-1.jpg"),
    alt: "Editorial nail care inspiration in warm natural light",
    label: "Nail Artistry",
  },
  {
    key: "insp-2",
    src: img("service-makeup-editorial.jpg"),
    alt: "Editorial luminous makeup inspiration",
    label: "Makeup",
  },
  {
    key: "insp-3",
    src: img("service-lashes.jpg"),
    alt: "Editorial lash lift inspiration",
    label: "Lash Services",
  },
  {
    key: "insp-4",
    src: img("enhancements.jpg"),
    alt: "Editorial nail enhancements inspiration",
    label: "Nail Enhancements",
  },
  {
    key: "insp-5",
    src: img("service-brows.jpg"),
    alt: "Editorial brow shaping inspiration",
    label: "Brow Services",
  },
  {
    key: "insp-6",
    src: img("studio.jpg"),
    alt: "Editorial beauty studio atmosphere inspiration",
    label: "Studio Atmosphere",
  },
];

export default function Home() {
  const { data: settings } = useGetStudioSettings();
  const { data: gallery } = useListGalleryItems();
  const { data: reviews } = useListReviews();
  const { data: instagramPosts } = useListInstagramPosts();
  const { data: promotions } = useListPromotions();

  const publishedReviews = (reviews ?? []).filter((r) => r.isPublished);
  const uploadedGallery = (gallery ?? []).slice(0, 6);
  const hasRealGallery = uploadedGallery.length > 0;
  const igUrl = settings?.instagramUrl || INSTAGRAM_URL;
  const curatedInstagram = (instagramPosts ?? []).filter((p) => p.isPublished).slice(0, 6);

  const gallerySlots = Array.from({ length: 6 }, (_, index) => {
    const uploaded = uploadedGallery[index];
    if (uploaded) {
      return {
        key: `gallery-${uploaded.id}`,
        src: resolveImage(uploaded.imageUrl),
        alt: uploaded.title,
        label: uploaded.category,
        isInspiration: false,
      };
    }
    const fallback = INSPIRATION_FRAMES[index];
    return {
      key: fallback.key,
      src: fallback.src,
      alt: fallback.alt,
      label: fallback.label,
      isInspiration: true,
    };
  });

  const beautySalonSchema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BeautySalon",
    name: settings?.studioName || "The Cuteticle Co.",
    description:
      "Boutique beauty studio in Trinidad and Tobago founded by Diana Singh offering nail care, nail enhancements, full-body waxing, makeup, lash, and brow services.",
    founder: {
      "@type": "Person",
      name: settings?.founderName || "Diana Singh",
    },
    areaServed: {
      "@type": "Country",
      name: "Trinidad and Tobago",
    },
    sameAs: [igUrl],
    ...(settings?.contactEmail ? { email: settings.contactEmail } : {}),
    ...(settings?.contactPhone ? { telephone: settings.contactPhone } : {}),
    ...(settings?.address ? { address: settings.address } : {}),
  };

  return (
    <SiteLayout>
      <SeoHead
        title="The Cuteticle Co. | Boutique Beauty Studio in Trinidad & Tobago"
        description="Personalised one-on-one nail care, nail enhancements, full-body waxing, makeup, lash, and brow services in Trinidad and Tobago. Founded by Diana Singh."
        path="/"
        jsonLd={beautySalonSchema}
      />
      {/* 1. HERO SECTION */}
      <section className="relative mx-auto max-w-7xl px-6 pb-20 pt-8 md:px-10 md:pb-28 md:pt-12">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-6">
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7 }}
              className="eyebrow"
              data-testid="text-hero-eyebrow"
            >
              BEAUTY. CONFIDENCE. SELF-CARE.
            </motion.p>
            <motion.h1
              initial={{ opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 font-serif text-[3rem] leading-[1.04] tracking-tight text-espresso sm:text-6xl lg:text-[4.8rem]"
              data-testid="text-hero-headline"
            >
              {settings?.heroHeadline ? (
                settings.heroHeadline
              ) : (
                <>
                  A little time <em className="text-gold">for you.</em>
                </>
              )}
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, delay: 0.2 }}
              className="mt-6 max-w-lg text-base leading-relaxed text-espresso/75 sm:text-lg"
              data-testid="text-hero-subtitle"
            >
              {settings?.heroSubheadline ||
                "Life gets busy. At The Cuteticle Co., we create a moment just for you. Discover personalised beauty services designed to help you look and feel your best."}
            </motion.p>
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.35 }}
              className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap"
            >
              <Link
                href="/book"
                className="btn-primary justify-center"
                data-testid="link-hero-book"
              >
                Book Your Appointment <ArrowRight size={15} />
              </Link>
              <Link
                href="/services"
                className="btn-ghost justify-center"
                data-testid="link-hero-services"
              >
                Explore Our Services
              </Link>
            </motion.div>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 0.5 }}
              className="mt-10 flex items-center gap-4 border-t border-gold/25 pt-6 text-xs tracking-[0.18em] uppercase text-taupe"
            >
              <span>Founded by {settings?.founderName || "Diana Singh"}</span>
              <span className="h-1 w-1 rounded-full bg-gold" />
              <span>One-on-One Boutique Care</span>
            </motion.div>
          </div>

          <div className="relative lg:col-span-6">
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
              className="relative mx-auto max-w-lg overflow-hidden rounded-t-[999px] rounded-b-[2rem] border border-gold/30 bg-white/60 p-2.5 shadow-sm lg:ml-auto lg:max-w-none"
            >
              <img
                src={
                  settings?.heroImageUrl
                    ? resolveImage(settings.heroImageUrl)
                    : img("hero-editorial.jpg")
                }
                alt="Editorial beauty portrait with a refined nude manicure in warm natural sunlight"
                fetchPriority="high"
                decoding="async"
                className="aspect-[4/5] w-full rounded-t-[999px] rounded-b-[1.5rem] object-cover"
              />
            </motion.div>
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.65, duration: 0.85 }}
              className="mt-4 rounded-2xl border border-gold/25 bg-white/95 p-5 shadow-md backdrop-blur sm:absolute sm:-bottom-6 sm:-left-6 sm:mt-0 sm:max-w-[16rem]"
            >
              <p className="font-serif text-base italic leading-snug text-espresso">
                "Every woman deserves to feel seen, valued, and cared for."
              </p>
              <p className="mt-2 text-[0.68rem] tracking-[0.2em] uppercase text-taupe">
                {settings?.founderName || "Diana Singh"}, Founder
              </p>
            </motion.div>
          </div>
        </div>
      </section>

      {/* OPTIONAL ACTIVE PROMOTIONS & STUDIO ANNOUNCEMENTS */}
      {promotions && promotions.length > 0 && (
        <section className="mx-auto max-w-7xl px-6 pb-16 md:px-10">
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {promotions.map((promo) => (
              <div
                key={promo.id}
                className="flex flex-col justify-between rounded-[1.75rem] border border-gold/30 bg-blush/25 p-7"
                data-testid={`card-promotion-${promo.id}`}
              >
                <div>
                  <p className="eyebrow">{promo.category}</p>
                  <h2 className="mt-2 font-serif text-2xl text-espresso">
                    {promo.title}
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-espresso/75">
                    {promo.description}
                  </p>
                </div>
                {promo.ctaLabel && promo.ctaLink && (
                  <div className="mt-6">
                    <Link href={promo.ctaLink} className="btn-primary !py-2.5 text-xs">
                      {promo.ctaLabel}
                    </Link>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2. BRAND INTRODUCTION */}
      <section className="bg-linen/70 py-20 md:py-28" data-testid="section-brand-intro">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-6 md:grid-cols-12 md:px-10">
          <Reveal className="md:col-span-5">
            <div className="overflow-hidden rounded-[2rem] border border-gold/25 bg-white p-2">
              <img
                src={img("gallery-inspiration-2.jpg")}
                alt="Warm sunlit boutique beauty studio moment"
                loading="lazy"
                decoding="async"
                className="aspect-[4/5] w-full rounded-[1.5rem] object-cover"
              />
            </div>
          </Reveal>
          <Reveal delay={0.1} className="md:col-span-7 md:pl-6">
            <p className="eyebrow">Our Story</p>
            <h2 className="mt-4 font-serif text-3xl leading-tight text-espresso sm:text-4xl md:text-5xl">
              Designed by a working woman,{" "}
              <em className="text-gold">for working women.</em>
            </h2>
            <div className="gold-rule my-7 w-24" />
            <p className="text-base leading-relaxed text-espresso/80 sm:text-lg">
              Founded by {settings?.founderName || "Diana Singh"}, The Cuteticle
              Co. is a growing boutique beauty studio built around a simple
              belief: every woman deserves to feel seen, valued, and genuinely
              cared for.
            </p>
            <p className="mt-4 text-base leading-relaxed text-espresso/75">
              {settings?.aboutSummary ||
                "Here, your appointment is never rushed. You receive dedicated one-on-one attention from a beauty professional who cares deeply about your comfort, your confidence, and results that move effortlessly through your busy week."}
            </p>
            <div className="mt-8">
              <Link
                href="/about"
                className="btn-ghost"
                data-testid="link-brand-learn-more"
              >
                Learn More <ArrowRight size={15} />
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* 3. EXPLORE OUR SERVICES */}
      <section className="mx-auto max-w-7xl px-6 py-20 md:px-10 md:py-28" data-testid="section-services">
        <Reveal className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">Explore Our Services</p>
            <h2 className="mt-4 font-serif text-3xl text-espresso sm:text-4xl md:text-5xl">
              Personalised care, <em className="text-gold">from head to hand.</em>
            </h2>
          </div>
          <Link
            href="/services"
            className="btn-ghost self-start"
            data-testid="link-all-services"
          >
            View Full Menu <ArrowRight size={14} />
          </Link>
        </Reveal>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {SERVICE_CARDS.map((service, index) => (
            <Reveal key={service.title} delay={index * 0.06}>
              <article
                className="group flex h-full flex-col overflow-hidden rounded-[1.75rem] border border-gold/20 bg-white transition-all duration-500 hover:-translate-y-1 hover:border-gold/50 hover:shadow-md"
                data-testid={`card-service-${index}`}
              >
                <div className="overflow-hidden">
                  <img
                    src={img(service.image)}
                    alt={service.title}
                    className="aspect-[4/3] w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    loading="lazy"
                  />
                </div>
                <div className="flex flex-1 flex-col p-7">
                  <h3 className="font-serif text-2xl text-espresso">
                    {service.title}
                  </h3>
                  <p className="mt-3 flex-1 text-sm leading-relaxed text-espresso/70">
                    {service.description}
                  </p>
                  <div className="mt-6 pt-4 border-t border-gold/15">
                    <Link
                      href={service.href}
                      className="inline-flex items-center gap-2 text-xs font-medium tracking-[0.16em] uppercase text-espresso transition-colors group-hover:text-gold"
                      data-testid={`link-explore-service-${index}`}
                    >
                      Explore Services <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      {/* 4. THE CUTETICLE EXPERIENCE */}
      <section className="bg-blush/25 py-20 md:py-28" data-testid="section-experience">
        <div className="mx-auto max-w-7xl px-6 md:px-10">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="eyebrow">The Cuteticle Experience</p>
            <h2 className="mt-4 font-serif text-3xl text-espresso sm:text-4xl md:text-5xl">
              Thoughtful details that set{" "}
              <em className="text-gold">your time apart.</em>
            </h2>
          </Reveal>

          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
            {EXPERIENCE_VALUES.map((item, index) => {
              const Icon = item.icon;
              return (
                <Reveal key={item.title} delay={index * 0.05}>
                  <div
                    className="flex h-full flex-col rounded-[1.5rem] border border-gold/20 bg-white/95 p-6 transition-colors hover:border-gold/50"
                    data-testid={`card-value-${index}`}
                  >
                    <div className="flex h-11 w-11 items-center justify-center rounded-full border border-gold/30 bg-ivory text-gold">
                      <Icon size={19} strokeWidth={1.6} />
                    </div>
                    <h3 className="mt-5 font-serif text-xl leading-snug text-espresso">
                      {item.title}
                    </h3>
                    <p className="mt-3 text-sm leading-relaxed text-espresso/65">
                      {item.description}
                    </p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. GALLERY PREVIEW */}
      <section className="mx-auto max-w-7xl px-6 py-20 md:px-10 md:py-28" data-testid="section-gallery-preview">
        <Reveal className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">Gallery Preview</p>
            <h2 className="mt-4 font-serif text-3xl text-espresso sm:text-4xl md:text-5xl">
              A glimpse of <em className="text-gold">studio beauty.</em>
            </h2>
            {!hasRealGallery && (
              <p className="mt-3 max-w-xl text-sm text-espresso/60">
                Curated editorial inspiration reflecting our studio aesthetic.
                Client portfolio photographs are added and managed directly by
                the studio.
              </p>
            )}
          </div>
          <Link
            href="/gallery"
            className="btn-ghost self-start"
            data-testid="link-view-gallery"
          >
            View Gallery <ArrowRight size={14} />
          </Link>
        </Reveal>

        <div className="mt-12 grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5">
          {gallerySlots.map((slot, index) => (
            <Reveal key={slot.key} delay={index * 0.05}>
              <Link
                href="/gallery"
                className="group relative block overflow-hidden rounded-[1.5rem] border border-gold/20 bg-linen/40"
                data-testid={`card-gallery-preview-${index}`}
              >
                <img
                  src={slot.src}
                  alt={slot.alt}
                  className="aspect-[4/5] w-full object-cover transition-transform duration-700 group-hover:scale-105"
                  loading="lazy"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-espresso/65 via-espresso/20 to-transparent p-4 pt-12">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium tracking-[0.14em] uppercase text-ivory">
                      {slot.label}
                    </span>
                    {slot.isInspiration && (
                      <span className="rounded-full bg-ivory/85 px-2.5 py-0.5 text-[0.62rem] tracking-[0.12em] uppercase text-espresso">
                        Inspiration
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* 6. CLIENT TESTIMONIALS — strictly hidden until genuine published reviews exist */}
      {publishedReviews.length > 0 && (
        <section
          className="bg-linen/60 py-20 md:py-28"
          data-testid="section-reviews"
        >
          <div className="mx-auto max-w-7xl px-6 md:px-10">
            <Reveal className="text-center">
              <p className="eyebrow">Kind Words</p>
              <h2 className="mt-4 font-serif text-3xl text-espresso sm:text-4xl md:text-5xl">
                Loved by <em className="text-gold">our clients.</em>
              </h2>
            </Reveal>
            <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {publishedReviews.slice(0, 6).map((r, i) => (
                <Reveal key={r.id} delay={i * 0.06}>
                  <figure
                    className="flex h-full flex-col rounded-[1.5rem] border border-gold/25 bg-white p-8"
                    data-testid={`card-review-${r.id}`}
                  >
                    <div className="flex gap-1 text-gold">
                      {Array.from({ length: r.rating }).map((_, k) => (
                        <Star key={k} size={14} fill="currentColor" />
                      ))}
                    </div>
                    <blockquote className="mt-5 flex-1 font-serif text-xl leading-relaxed text-espresso">
                      "{r.quote}"
                    </blockquote>
                    <figcaption className="mt-6 text-sm text-espresso/65">
                      {r.clientName}
                      {r.serviceCategory && (
                        <span className="text-taupe">
                          {" "}
                          &middot; {r.serviceCategory}
                        </span>
                      )}
                    </figcaption>
                  </figure>
                </Reveal>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 7. INSTAGRAM SECTION */}
      <section className="mx-auto max-w-7xl px-6 py-20 md:px-10 md:py-28" data-testid="section-instagram">
        <Reveal className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">@thecuteticleco</p>
            <h2 className="mt-4 font-serif text-3xl text-espresso sm:text-4xl md:text-5xl">
              A little beauty <em className="text-gold">for your feed.</em>
            </h2>
          </div>
          <a
            href={igUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-ghost self-start"
            data-testid="link-follow-instagram"
          >
            <Instagram size={15} /> Follow Us on Instagram
          </a>
        </Reveal>

        {curatedInstagram.length > 0 ? (
          <div className="mt-12 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {curatedInstagram.map((post, i) => (
              <Reveal key={post.id} delay={i * 0.05}>
                <a
                  href={post.postUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="group relative block overflow-hidden rounded-2xl border border-gold/20 bg-white"
                  data-testid={`card-instagram-${post.id}`}
                >
                  <img
                    src={resolveImage(post.imageUrl)}
                    alt={post.caption || "The Cuteticle Co. on Instagram"}
                    className="aspect-square w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    loading="lazy"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-espresso/0 transition-colors duration-300 group-hover:bg-espresso/35">
                    <span className="flex h-10 w-10 scale-90 items-center justify-center rounded-full bg-ivory/95 text-espresso opacity-0 transition-all duration-300 group-hover:scale-100 group-hover:opacity-100">
                      <ArrowUpRight size={16} />
                    </span>
                  </div>
                </a>
              </Reveal>
            ))}
          </div>
        ) : (
          <Reveal delay={0.08}>
            <div className="mt-10 flex flex-col items-center justify-between gap-6 rounded-[2rem] border border-gold/25 bg-white p-8 text-center md:flex-row md:p-10 md:text-left">
              <div className="flex flex-col items-center gap-4 md:flex-row">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-ivory text-gold">
                  <Instagram size={22} strokeWidth={1.6} />
                </div>
                <div>
                  <p className="font-serif text-2xl text-espresso">
                    Connect with @thecuteticleco
                  </p>
                  <p className="mt-1 max-w-lg text-sm leading-relaxed text-espresso/65">
                    Follow along for studio updates, beauty inspiration, and
                    announcements as The Cuteticle Co. continues to grow.
                  </p>
                </div>
              </div>
              <a
                href={igUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-primary shrink-0"
                data-testid="link-follow-instagram-card"
              >
                <Instagram size={15} /> Follow Us on Instagram
              </a>
            </div>
          </Reveal>
        )}
      </section>

      {/* 8. FINAL CALL TO ACTION */}
      <section className="mx-auto max-w-7xl px-6 pb-8 md:px-10" data-testid="section-final-cta">
        <Reveal>
          <div className="relative overflow-hidden rounded-[2.25rem] border border-gold/25 bg-espresso px-8 py-16 text-center text-ivory md:px-16 md:py-24">
            <img
              src={img("nails.jpg")}
              alt=""
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-15"
            />
            <div className="relative mx-auto max-w-2xl">
              <p className="eyebrow !text-gold">Your Moment Awaits</p>
              <h2 className="mt-5 font-serif text-3xl leading-tight sm:text-5xl">
                You deserve a moment{" "}
                <em className="text-gold">for yourself.</em>
              </h2>
              <p className="mx-auto mt-5 max-w-md text-base leading-relaxed text-ivory/80 sm:text-lg">
                Make time for a little beauty, confidence and self-care.
              </p>
              <div className="mt-9 flex justify-center">
                <Link
                  href="/book"
                  className="btn-primary !bg-ivory !text-espresso hover:!bg-blush"
                  data-testid="link-cta-book"
                >
                  Book Your Appointment <ArrowRight size={15} />
                </Link>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </SiteLayout>
  );
}
