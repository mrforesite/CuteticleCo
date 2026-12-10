import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { useGetStudioSettings } from "@workspace/api-client-react";
import { SiteLayout, Reveal, PageIntro } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";
import { img, resolveImage } from "@/lib/site";

const PRINCIPLES = [
  {
    t: "One-on-one, always",
    d: "Every appointment is just you and your artist — a calm, private setting where you never feel rushed.",
  },
  {
    t: "Designed around real schedules",
    d: "Created by a working woman with working women in mind, so caring for yourself fits gracefully into your week.",
  },
  {
    t: "Thoughtful, personal craft",
    d: "Every detail is tailored to your comfort, your features, and how you want to feel when you walk out the door.",
  },
];

export default function About() {
  const { data: s } = useGetStudioSettings();
  const founderName = s?.founderName || "Diana Singh";
  const founderPhoto = s?.founderPhotoPath
    ? resolveImage(s.founderPhotoPath)
    : null;

  return (
    <SiteLayout>
      <SeoHead
        title="About Diana Singh & The Cuteticle Co. | Beauty Studio Trinidad & Tobago"
        description="Meet Diana Singh, founder of The Cuteticle Co. — a warm boutique beauty studio in Trinidad and Tobago designed by a working woman, with working women in mind."
        path="/about"
      />
      <PageIntro
        eyebrow="Our Story"
        title={
          <>
            Designed by a working woman,{" "}
            <em className="text-gold">with working women in mind.</em>
          </>
        }
      />

      {/* Editorial Brand Story */}
      <section className="mx-auto grid max-w-7xl items-center gap-12 px-6 md:grid-cols-12 md:gap-14 md:px-10">
        <Reveal className="md:col-span-5">
          <div className="overflow-hidden rounded-t-[999px] rounded-b-[2rem] border border-gold/25 bg-white p-2.5 shadow-sm">
            <img
              src={img("studio.jpg")}
              alt="The Cuteticle Co. studio atmosphere"
              className="aspect-[3/4] w-full rounded-t-[999px] rounded-b-[1.5rem] object-cover"
              loading="lazy"
            />
          </div>
        </Reveal>

        <Reveal delay={0.1} className="md:col-span-7">
          <p className="eyebrow">The Cuteticle Co.</p>
          <div className="mt-6 space-y-6 text-base leading-relaxed text-espresso/80 sm:text-lg">
            <p className="font-serif text-2xl leading-snug text-espresso sm:text-3xl">
              The Cuteticle Co. was founded by {founderName} and designed by a
              working woman, with working women in mind.
            </p>
            <p>
              We understand that life can get busy and that making time for
              yourself is not always easy. That is why The Cuteticle Co. is
              committed to creating a welcoming and personalised beauty
              experience where every woman feels seen, valued and cared for.
            </p>
            <p>
              From nail care and enhancements to waxing, makeup, lashes and
              brows, our services are designed to help women feel confident,
              comfortable and beautiful.
            </p>
            <p className="font-serif text-xl italic text-espresso/90">
              Our goal is simple: to help you look and feel your best while
              creating a space where you can take a moment for yourself.
            </p>
          </div>
        </Reveal>
      </section>

      {/* Studio Principles */}
      <section className="mx-auto mt-24 max-w-7xl px-6 md:mt-28 md:px-10">
        <div className="gold-rule" />
        <div className="grid gap-12 py-16 md:grid-cols-3">
          {PRINCIPLES.map((p, i) => (
            <Reveal key={p.t} delay={i * 0.08}>
              <span className="font-serif text-5xl italic text-gold/70">
                0{i + 1}
              </span>
              <h2 className="mt-4 text-2xl text-espresso">{p.t}</h2>
              <p className="mt-3 leading-relaxed text-espresso/65">{p.d}</p>
            </Reveal>
          ))}
        </div>
        <div className="gold-rule" />
      </section>

      {/* Dedicated Meet the Founder Section (no stock photo impersonating Diana) */}
      <section
        className="mx-auto mt-24 max-w-7xl px-6 md:px-10"
        data-testid="section-meet-founder"
      >
        <div className="grid items-center gap-10 overflow-hidden rounded-[2rem] border border-gold/25 bg-white p-7 sm:p-10 md:grid-cols-12 md:p-14">
          <Reveal className="md:col-span-5">
            {founderPhoto ? (
              <div className="overflow-hidden rounded-[1.5rem] border border-gold/25">
                <img
                  src={founderPhoto}
                  alt={`${founderName}, Founder of The Cuteticle Co.`}
                  className="aspect-[4/5] w-full object-cover"
                  loading="lazy"
                  data-testid="img-founder-portrait"
                />
              </div>
            ) : (
              <div
                className="flex aspect-[4/5] flex-col items-center justify-center rounded-[1.5rem] border border-gold/30 bg-ivory p-8 text-center"
                data-testid="placeholder-founder-portrait"
              >
                <span className="flex h-24 w-24 items-center justify-center rounded-full border border-gold/45 bg-white font-serif text-3xl italic text-gold">
                  DS
                </span>
                <p className="mt-6 font-serif text-2xl text-espresso">
                  {founderName}
                </p>
                <p className="mt-1.5 text-xs uppercase tracking-[0.2em] text-taupe">
                  Founder &middot; The Cuteticle Co.
                </p>
                <p className="mt-4 max-w-xs text-xs leading-relaxed text-espresso/55">
                  Founder portrait will appear here once uploaded in Studio
                  Admin.
                </p>
              </div>
            )}
          </Reveal>

          <Reveal delay={0.1} className="md:col-span-7">
            <p className="eyebrow">Meet the Founder</p>
            <h2 className="mt-3 font-serif text-4xl text-espresso sm:text-5xl">
              {founderName}
            </h2>
            <p className="mt-2 text-xs uppercase tracking-[0.2em] text-taupe">
              Founder &amp; Beauty Professional
            </p>
            <div className="mt-6 space-y-5 text-base leading-relaxed text-espresso/80">
              {s?.founderBio ? (
                <p className="whitespace-pre-line">{s.founderBio}</p>
              ) : (
                <>
                  <p>
                    {founderName} created The Cuteticle Co. to offer women a
                    warm, refined beauty studio where quality care and genuine
                    hospitality come together.
                  </p>
                  <p>
                    Every appointment is thoughtfully paced so you can pause,
                    unwind, and leave feeling polished, comfortable, and
                    confident.
                  </p>
                </>
              )}
            </div>

            <div className="mt-9 flex flex-wrap gap-3">
              <Link
                href="/book"
                className="btn-primary"
                data-testid="link-about-book"
              >
                Book Your Appointment <ArrowRight size={15} />
              </Link>
              <Link href="/services" className="btn-ghost">
                Explore Services
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
    </SiteLayout>
  );
}
