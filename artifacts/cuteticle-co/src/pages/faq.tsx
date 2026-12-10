import { useState } from "react";
import { Link } from "wouter";
import { ArrowRight, ChevronDown, Mail } from "lucide-react";
import { useListFaqs } from "@workspace/api-client-react";
import { SiteLayout, PageIntro, Reveal } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";

export default function Faq() {
  const { data: faqs, isLoading } = useListFaqs();
  const [openId, setOpenId] = useState<number | null>(null);

  const published = (faqs ?? []).filter(
    (f) => f.isPublished && f.answer && f.answer.trim().length > 0,
  );

  const faqSchema =
    published.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: published.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: f.answer,
            },
          })),
        }
      : undefined;

  return (
    <SiteLayout>
      <SeoHead
        title="Frequently Asked Questions | The Cuteticle Co. Trinidad & Tobago"
        description="Find answers about booking appointments, preparation, studio policies, nail care, waxing, makeup, lashes, and brows at The Cuteticle Co."
        path="/faq"
        jsonLd={faqSchema}
      />
      <PageIntro
        eyebrow="Frequently Asked Questions"
        title={
          <>
            Answers for a <em className="text-gold">smooth visit.</em>
          </>
        }
      >
        Everything you need to know about booking, preparing for your
        appointment, and studio policies at The Cuteticle Co.
      </PageIntro>

      <section className="mx-auto max-w-3xl px-6 pb-20 md:px-10">
        {isLoading ? (
          <div className="space-y-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 animate-pulse rounded-2xl bg-linen"
              />
            ))}
          </div>
        ) : published.length === 0 ? (
          <Reveal>
            <div className="rounded-[2rem] border border-gold/25 bg-white p-8 text-center sm:p-12">
              <p className="eyebrow">Coming Soon</p>
              <h2 className="mt-3 font-serif text-3xl text-espresso">
                Studio FAQs are currently being finalized.
              </h2>
              <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-espresso/70">
                Diana Singh is finalizing our official studio answers regarding
                deposits, cancellation windows, payment methods, and appointment
                preparation. Have a question right now? We are always happy to
                help.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link
                  href="/contact?subject=Studio%20Question"
                  className="btn-primary"
                  data-testid="link-faq-contact"
                >
                  <Mail size={14} /> Ask a Question
                </Link>
                <Link href="/book" className="btn-ghost">
                  Book Your Appointment <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </Reveal>
        ) : (
          <div className="space-y-3" data-testid="list-published-faqs">
            {published.map((faq) => {
              const isOpen = openId === faq.id;
              return (
                <div
                  key={faq.id}
                  className="overflow-hidden rounded-2xl border border-gold/25 bg-white transition-colors hover:border-gold/50"
                >
                  <button
                    type="button"
                    onClick={() => setOpenId(isOpen ? null : faq.id)}
                    className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left"
                    aria-expanded={isOpen}
                    data-testid={`button-faq-${faq.id}`}
                  >
                    <div>
                      <p className="text-[0.65rem] uppercase tracking-[0.18em] text-taupe">
                        {faq.category}
                      </p>
                      <p className="mt-1 font-serif text-xl text-espresso">
                        {faq.question}
                      </p>
                    </div>
                    <ChevronDown
                      size={18}
                      className={`shrink-0 text-gold transition-transform duration-300 ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-gold/15 bg-ivory/40 px-6 py-5 text-sm leading-relaxed whitespace-pre-line text-espresso/80">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}

            <div className="mt-10 rounded-2xl border border-gold/25 bg-blush/35 p-6 text-center">
              <p className="font-serif text-2xl text-espresso">
                Still have a question?
              </p>
              <p className="mt-2 text-sm text-espresso/70">
                Send us a quick note and Diana will be happy to help.
              </p>
              <Link href="/contact" className="btn-primary mt-5">
                <Mail size={14} /> Contact The Cuteticle Co.
              </Link>
            </div>
          </div>
        )}
      </section>
    </SiteLayout>
  );
}
