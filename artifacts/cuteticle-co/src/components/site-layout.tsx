import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, X, Instagram, ArrowUpRight, MessageCircle } from "lucide-react";
import {
  useGetStudioSettings,
  useListPromotions,
  useSubscribeNewsletter,
} from "@workspace/api-client-react";
import { INSTAGRAM_URL, logoUrl } from "@/lib/site";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/services", label: "Services" },
  { href: "/gallery", label: "Gallery" },
  { href: "/faq", label: "FAQ" },
  { href: "/contact", label: "Contact" },
];

const FOOTER_SERVICE_CATEGORIES = [
  { label: "Nail Care & Enhancements", href: "/services?category=Nail%20Care%20%26%20Enhancements" },
  { label: "Full-Body Waxing", href: "/services?category=Full-Body%20Waxing" },
  { label: "Makeup", href: "/services?category=Makeup" },
  { label: "Lash Services", href: "/services?category=Lash%20Services" },
  { label: "Brow Services", href: "/services?category=Brow%20Services" },
];

export function Wordmark({
  light = false,
  size = "md",
}: {
  light?: boolean;
  size?: "md" | "lg";
}) {
  const { data: settings } = useGetStudioSettings();
  const src = logoUrl(settings?.logoObjectPath);
  if (src) {
    return (
      <img
        src={src}
        alt={settings?.studioName ?? "The Cuteticle Co."}
        className={
          size === "lg"
            ? "h-16 w-auto max-w-[240px] object-contain"
            : "h-10 w-auto max-w-[180px] object-contain"
        }
        data-testid="img-logo"
      />
    );
  }
  return (
    <span
      className={`flex flex-col leading-none ${light ? "text-ivory" : "text-espresso"}`}
      data-testid="text-wordmark"
    >
      <span
        className={`font-serif ${size === "lg" ? "text-3xl" : "text-[1.35rem]"} tracking-tight`}
      >
        The Cuteticle <em className="font-serif italic text-gold">Co.</em>
      </span>
    </span>
  );
}

export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-50px" }}
      transition={{ duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function Header() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [location]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const { data: settings } = useGetStudioSettings();
  const { data: promos } = useListPromotions();
  const bannerPromo = (promos ?? []).find((p) => p.showAsBanner);
  const bannerText =
    bannerPromo?.title ||
    (settings?.announcementEnabled ? settings.announcementText : null);
  const bannerLink =
    bannerPromo?.ctaLink ||
    (settings?.announcementEnabled ? settings.announcementLink : null);

  return (
    <>
      {bannerText && (
        <div
          className="bg-espresso px-4 py-2.5 text-center text-xs tracking-[0.12em] text-ivory"
          data-testid="banner-announcement"
        >
          {bannerLink ? (
            <Link
              href={bannerLink}
              className="underline decoration-gold underline-offset-4 hover:text-gold"
            >
              {bannerText}
            </Link>
          ) : (
            <span>{bannerText}</span>
          )}
        </div>
      )}
      <header
      className={`sticky top-0 z-50 transition-all duration-500 ${
        scrolled
          ? "border-b border-gold/20 bg-ivory/95 backdrop-blur-md"
          : "border-b border-transparent bg-ivory/0"
      }`}
    >
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 md:px-10">
        <Link
          href="/"
          data-testid="link-home-logo"
          aria-label="The Cuteticle Co. home"
        >
          <Wordmark />
        </Link>
        <nav className="hidden items-center gap-9 md:flex" aria-label="Main navigation">
          {NAV.map((n) => {
            const active =
              n.href === "/" ? location === "/" : location.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                data-testid={`link-nav-${n.label.toLowerCase()}`}
                className={`relative text-[0.82rem] tracking-[0.14em] uppercase transition-colors ${
                  active ? "text-espresso" : "text-espresso/60 hover:text-espresso"
                }`}
              >
                {n.label}
                {active && (
                  <motion.span
                    layoutId="nav-dot"
                    className="absolute -bottom-2 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-gold"
                  />
                )}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-3">
          <Link
            href="/book"
            className="btn-primary hidden !px-6 !py-3 sm:inline-flex"
            data-testid="link-book-now-header"
          >
            Book Now
          </Link>
          <button
            type="button"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-gold/40 text-espresso md:hidden"
            onClick={() => setOpen((o) => !o)}
            aria-label="Toggle menu"
            data-testid="button-mobile-menu"
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="border-t border-gold/20 bg-ivory px-6 pb-8 pt-4 md:hidden"
          >
            {NAV.map((n, i) => (
              <motion.div
                key={n.href}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.04 }}
              >
                <Link
                  href={n.href}
                  className="flex items-center justify-between border-b border-border py-4 font-serif text-2xl text-espresso"
                  data-testid={`link-mobile-${n.label.toLowerCase()}`}
                >
                  {n.label}
                  <ArrowUpRight size={16} className="text-gold" />
                </Link>
              </motion.div>
            ))}
            <Link
              href="/book"
              className="btn-primary mt-6 w-full justify-center"
              data-testid="link-book-now-mobile"
            >
              Book Now
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
    </>
  );
}

function FloatingWhatsApp() {
  const { data: settings } = useGetStudioSettings();
  const digits = settings?.whatsappNumber?.replace(/[^\d]/g, "") ?? "";
  if (!digits) return null;
  const msg =
    settings?.whatsappDefaultMessage ||
    "Hi The Cuteticle Co., I would love to enquire about booking an appointment.";

  return (
    <a
      href={`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`}
      target="_blank"
      rel="noreferrer"
      aria-label="Chat with The Cuteticle Co. on WhatsApp"
      data-testid="link-floating-whatsapp"
      className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2.5 rounded-full border border-gold/40 bg-espresso px-4 py-3 text-xs font-medium tracking-[0.14em] uppercase text-ivory shadow-lg transition-all duration-300 hover:-translate-y-0.5 hover:bg-espresso/95"
    >
      <MessageCircle size={17} className="text-gold" />
      <span className="hidden sm:inline">WhatsApp</span>
    </a>
  );
}

function FooterNewsletterForm() {
  const subscribe = useSubscribeNewsletter();
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    if (!consent) {
      setErrMsg("Please check the consent box to subscribe.");
      return;
    }
    subscribe.mutate(
      {
        data: {
          email: email.trim(),
          firstName: firstName.trim() || null,
          marketingConsent: true,
        },
      },
      {
        onSuccess: (res) => {
          setStatusMsg(res.message);
          setFirstName("");
          setEmail("");
          setConsent(false);
        },
        onError: () =>
          setErrMsg("Could not subscribe right now. Please try again."),
      },
    );
  };

  return (
    <div
      className="border-t border-ivory/10 bg-espresso/95"
      data-testid="section-footer-newsletter"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-10 md:flex-row md:items-center md:justify-between md:px-10">
        <div className="max-w-md">
          <p className="eyebrow !text-gold">Stay In Touch</p>
          <p className="mt-1 font-serif text-xl text-ivory">
            Seasonal studio notes &amp; priority openings.
          </p>
        </div>
        {statusMsg ? (
          <p className="text-sm text-gold">{statusMsg}</p>
        ) : (
          <form onSubmit={onSubmit} className="w-full max-w-xl space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                type="text"
                placeholder="First name (optional)"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full rounded-full border border-ivory/20 bg-ivory/10 px-4 py-2.5 text-sm text-ivory placeholder:text-ivory/45 focus:border-gold focus:outline-none sm:w-44"
              />
              <input
                type="email"
                required
                placeholder="Your email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="flex-1 rounded-full border border-ivory/20 bg-ivory/10 px-4 py-2.5 text-sm text-ivory placeholder:text-ivory/45 focus:border-gold focus:outline-none"
              />
              <button
                type="submit"
                disabled={subscribe.isPending}
                className="rounded-full bg-gold px-6 py-2.5 text-xs font-medium uppercase tracking-[0.16em] text-espresso transition-colors hover:bg-ivory"
              >
                {subscribe.isPending ? "Joining..." : "Subscribe"}
              </button>
            </div>
            <label className="flex items-start gap-2.5 text-xs leading-relaxed text-ivory/65 cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 accent-gold"
              />
              <span>
                I explicitly agree to receive occasional studio updates and
                seasonal offers from The Cuteticle Co. I can unsubscribe at any
                time.
              </span>
            </label>
            {errMsg && <p className="text-xs text-blush">{errMsg}</p>}
          </form>
        )}
      </div>
    </div>
  );
}

function Footer() {
  const { data: s } = useGetStudioSettings();
  const ig = s?.instagramUrl || INSTAGRAM_URL;

  return (
    <footer className="mt-24 bg-espresso text-ivory">
      <div className="mx-auto grid max-w-7xl gap-10 px-6 py-16 sm:grid-cols-2 lg:grid-cols-[1.4fr_0.9fr_1fr_1.1fr] md:px-10">
        <div>
          <Wordmark light />
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-ivory/70">
            {s?.tagline ||
              "Designed by a working woman, with working women in mind."}
          </p>
          <a
            href={ig}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex items-center gap-2 text-sm text-gold transition-colors hover:text-ivory"
            data-testid="link-footer-instagram"
          >
            <Instagram size={16} /> @thecuteticleco
          </a>
        </div>

        <div>
          <p className="eyebrow !text-gold">Navigation</p>
          <ul className="mt-5 space-y-3 text-sm text-ivory/75">
            {[...NAV, { href: "/book", label: "Book Now" }].map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  className="transition-colors hover:text-gold"
                  data-testid={`link-footer-${n.label.toLowerCase().replace(" ", "-")}`}
                >
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="eyebrow !text-gold">Services</p>
          <ul className="mt-5 space-y-3 text-sm text-ivory/75">
            {FOOTER_SERVICE_CATEGORIES.map((c) => (
              <li key={c.label}>
                <Link
                  href={c.href}
                  className="transition-colors hover:text-gold"
                >
                  {c.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="eyebrow !text-gold">Studio Contact</p>
          <div className="mt-5 space-y-2.5 text-sm text-ivory/75">
            {s?.address && <p className="whitespace-pre-line">{s.address}</p>}
            {s?.contactEmail && (
              <a
                className="block transition-colors hover:text-gold"
                href={`mailto:${s.contactEmail}`}
              >
                {s.contactEmail}
              </a>
            )}
            {s?.contactPhone && (
              <a
                className="block transition-colors hover:text-gold"
                href={`tel:${s.contactPhone}`}
              >
                {s.contactPhone}
              </a>
            )}
            {!s?.address && !s?.contactEmail && !s?.contactPhone && (
              <p className="leading-relaxed text-ivory/60">
                Studio contact details are being finalized. Reach us anytime
                through our{" "}
                <Link
                  href="/contact"
                  className="text-gold underline-offset-4 hover:underline"
                >
                  contact form
                </Link>{" "}
                or on Instagram.
              </p>
            )}
          </div>
        </div>
      </div>

      {s?.newsletterEnabled && <FooterNewsletterForm />}

      <div className="border-t border-ivory/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-6 py-6 text-xs text-ivory/50 md:flex-row md:px-10">
          <p>
            &copy; {new Date().getFullYear()} The Cuteticle Co. Founded by{" "}
            {s?.founderName || "Diana Singh"}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <Link
              href="/privacy-policy"
              className="transition-colors hover:text-gold"
              data-testid="link-footer-privacy"
            >
              Privacy Policy
            </Link>
            <Link
              href="/booking-policy"
              className="transition-colors hover:text-gold"
              data-testid="link-footer-booking-policy"
            >
              Booking Policy
            </Link>
            <Link
              href="/admin"
              className="tracking-[0.16em] uppercase transition-colors hover:text-gold"
              data-testid="link-studio-admin"
            >
              Studio Admin
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function SiteLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location]);

  return (
    <div className="flex min-h-[100dvh] flex-col bg-ivory">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-espresso focus:px-5 focus:py-2.5 focus:text-xs focus:uppercase focus:tracking-widest focus:text-ivory"
      >
        Skip to main content
      </a>
      <Header />
      <motion.main
        id="main-content"
        tabIndex={-1}
        key={location}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.45 }}
        className="flex-1 outline-none"
      >
        {children}
      </motion.main>
      <Footer />
      <FloatingWhatsApp />
    </div>
  );
}

export function PageIntro({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="mx-auto max-w-7xl px-6 pb-12 pt-14 md:px-10 md:pt-20">
      <Reveal>
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-5 max-w-4xl text-5xl leading-[1.05] text-espresso md:text-7xl">
          {title}
        </h1>
        {children && (
          <div className="mt-6 max-w-2xl text-lg leading-relaxed text-espresso/70">
            {children}
          </div>
        )}
      </Reveal>
    </section>
  );
}
