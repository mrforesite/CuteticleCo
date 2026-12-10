import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, X, Instagram, ArrowUpRight } from "lucide-react";
import { useGetStudioSettings } from "@workspace/api-client-react";
import { INSTAGRAM_URL, logoUrl } from "@/lib/site";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/services", label: "Services" },
  { href: "/gallery", label: "Gallery" },
  { href: "/contact", label: "Contact" },
];

export function Wordmark({ light = false, size = "md" }: { light?: boolean; size?: "md" | "lg" }) {
  const { data: settings } = useGetStudioSettings();
  const src = logoUrl(settings?.logoObjectPath);
  if (src) {
    return (
      <img
        src={src}
        alt={settings?.studioName ?? "The Cuteticle Co."}
        className={size === "lg" ? "h-16 w-auto max-w-[240px] object-contain" : "h-10 w-auto max-w-[180px] object-contain"}
        data-testid="img-logo"
      />
    );
  }
  return (
    <span className={`flex flex-col leading-none ${light ? "text-ivory" : "text-espresso"}`} data-testid="text-wordmark">
      <span className={`font-serif ${size === "lg" ? "text-3xl" : "text-[1.35rem]"} tracking-tight`}>
        The Cuteticle <em className="text-gold not-italic font-serif italic">Co.</em>
      </span>
    </span>
  );
}

export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.9, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function Header() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => setOpen(false), [location]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 transition-all duration-500 ${
        scrolled ? "bg-ivory/90 backdrop-blur-md border-b border-gold/20" : "bg-ivory/0 border-b border-transparent"
      }`}
    >
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 md:px-10">
        <Link href="/" data-testid="link-home-logo" aria-label="The Cuteticle Co. home">
          <Wordmark />
        </Link>
        <nav className="hidden items-center gap-9 md:flex">
          {NAV.map((n) => {
            const active = n.href === "/" ? location === "/" : location.startsWith(n.href);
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
                  <motion.span layoutId="nav-dot" className="absolute -bottom-2 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-gold" />
                )}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-3">
          <Link href="/book" className="btn-primary hidden !py-3 !px-6 sm:inline-flex" data-testid="link-book-now-header">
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
            transition={{ duration: 0.3 }}
            className="border-t border-gold/20 bg-ivory px-6 pb-8 pt-4 md:hidden"
          >
            {NAV.map((n, i) => (
              <motion.div key={n.href} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}>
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
            <Link href="/book" className="btn-primary mt-6 w-full" data-testid="link-book-now-mobile">
              Book Now
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

function Footer() {
  const { data: s } = useGetStudioSettings();
  const ig = s?.instagramUrl || INSTAGRAM_URL;
  return (
    <footer className="mt-24 bg-espresso text-ivory">
      <div className="mx-auto grid max-w-7xl gap-12 px-6 py-16 md:grid-cols-[1.4fr_1fr_1fr] md:px-10">
        <div>
          <Wordmark light />
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-ivory/65">
            {s?.tagline || "A boutique beauty studio by Diana Singh. One client, one chair, your full attention."}
          </p>
          <a
            href={ig}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex items-center gap-2 text-sm text-gold hover:text-ivory transition-colors"
            data-testid="link-footer-instagram"
          >
            <Instagram size={16} /> @thecuteticleco
          </a>
        </div>
        <div>
          <p className="eyebrow !text-gold">Explore</p>
          <ul className="mt-5 space-y-3 text-sm text-ivory/75">
            {[...NAV, { href: "/book", label: "Book Now" }].map((n) => (
              <li key={n.href}>
                <Link href={n.href} className="hover:text-gold transition-colors" data-testid={`link-footer-${n.label.toLowerCase().replace(" ", "-")}`}>
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="eyebrow !text-gold">Visit</p>
          <div className="mt-5 space-y-2 text-sm text-ivory/75">
            {s?.address && <p className="whitespace-pre-line">{s.address}</p>}
            {s?.contactEmail && <a className="block hover:text-gold" href={`mailto:${s.contactEmail}`}>{s.contactEmail}</a>}
            {s?.contactPhone && <a className="block hover:text-gold" href={`tel:${s.contactPhone}`}>{s.contactPhone}</a>}
            {!s?.address && !s?.contactEmail && !s?.contactPhone && (
              <p className="leading-relaxed text-ivory/60">
                Studio details are being finalized. Reach us through the{" "}
                <Link href="/contact" className="text-gold underline-offset-4 hover:underline">inquiry form</Link> or on Instagram.
              </p>
            )}
          </div>
        </div>
      </div>
      <div className="border-t border-ivory/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-6 py-6 text-xs text-ivory/45 md:flex-row md:px-10">
          <p>&copy; {new Date().getFullYear()} The Cuteticle Co. Founded by Diana Singh.</p>
          <Link href="/admin" className="tracking-[0.18em] uppercase hover:text-gold transition-colors" data-testid="link-studio-admin">
            Studio Admin
          </Link>
        </div>
      </div>
    </footer>
  );
}

export function SiteLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  useEffect(() => window.scrollTo({ top: 0 }), [location]);
  return (
    <div className="flex min-h-[100dvh] flex-col bg-ivory">
      <Header />
      <motion.main
        key={location}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="flex-1"
      >
        {children}
      </motion.main>
      <Footer />
    </div>
  );
}

export function PageIntro({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  return (
    <section className="mx-auto max-w-7xl px-6 pb-12 pt-14 md:px-10 md:pt-20">
      <Reveal>
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-5 max-w-4xl text-5xl leading-[1.05] text-espresso md:text-7xl">{title}</h1>
        {children && <div className="mt-6 max-w-2xl text-lg leading-relaxed text-espresso/70">{children}</div>}
      </Reveal>
    </section>
  );
}
