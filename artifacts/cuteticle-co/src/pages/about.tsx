import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { useGetStudioSettings } from "@workspace/api-client-react";
import { SiteLayout, Reveal, PageIntro } from "@/components/site-layout";
import { img } from "@/lib/site";

const PRINCIPLES = [
  { t: "One-on-one, always", d: "Every appointment is just you and your artist. No shared stations, no rushing between clients." },
  { t: "Time that respects yours", d: "Designed around the schedules of working women — clear communication, punctual starts, no surprises." },
  { t: "Craft that keeps evolving", d: "Techniques, products and finishes are continually refined, so your results only get better." },
];

export default function About() {
  const { data: s } = useGetStudioSettings();
  return (
    <SiteLayout>
      <PageIntro eyebrow="Our story" title={<>Founded by a working woman, <em className="text-gold">with working women in mind.</em></>} />

      <section className="mx-auto grid max-w-7xl gap-14 px-6 md:grid-cols-12 md:px-10">
        <Reveal className="md:col-span-5">
          <img src={img("studio.jpg")} alt="Inside The Cuteticle Co." className="aspect-[3/4] w-full rounded-t-[999px] rounded-b-[2rem] object-cover" />
        </Reveal>
        <Reveal delay={0.1} className="md:col-span-6 md:col-start-7 md:pt-12">
          <p className="eyebrow">Meet {s?.founderName || "Diana Singh"}</p>
          <div className="mt-6 space-y-6 text-lg leading-relaxed text-espresso/75">
            <p className="font-serif text-2xl leading-snug text-espresso">
              Diana knows the calendar of a working woman: early meetings, late evenings, and very little time that belongs only to her.
            </p>
            <p>
              {s?.aboutSummary ||
                "The Cuteticle Co. began as an answer to that. A studio where a beauty appointment is not one more task squeezed into the week, but a genuine pause — a calm, welcoming space where you are seen, valued and cared for."}
            </p>
            <p>
              Here, there is no assembly line. Each visit is one-on-one, unhurried, and shaped around you — from nail care and enhancements to full-body waxing, makeup, lash and brow.
            </p>
          </div>
        </Reveal>
      </section>

      <section className="mx-auto mt-28 max-w-7xl px-6 md:px-10">
        <div className="gold-rule" />
        <div className="grid gap-12 py-16 md:grid-cols-3">
          {PRINCIPLES.map((p, i) => (
            <Reveal key={p.t} delay={i * 0.08}>
              <span className="font-serif text-5xl italic text-gold/70">0{i + 1}</span>
              <h3 className="mt-4 text-2xl text-espresso">{p.t}</h3>
              <p className="mt-3 leading-relaxed text-espresso/65">{p.d}</p>
            </Reveal>
          ))}
        </div>
        <div className="gold-rule" />
      </section>

      <section className="mx-auto mt-24 max-w-4xl px-6 text-center md:px-10">
        <Reveal>
          <p className="font-serif text-3xl leading-snug text-espresso md:text-4xl">
            "Every woman deserves a moment that is entirely her own. That is what this studio is for."
          </p>
          <p className="mt-6 text-xs tracking-[0.24em] uppercase text-taupe">{s?.founderName || "Diana Singh"}, Founder</p>
          <Link href="/book" className="btn-primary mt-10" data-testid="link-about-book">
            Book your visit <ArrowRight size={15} />
          </Link>
        </Reveal>
      </section>
    </SiteLayout>
  );
}
