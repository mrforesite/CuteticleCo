import { useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import { Mail, RefreshCw } from "lucide-react";
import {
  useGetStudioSettings,
  useListServiceCategories,
  useListServices,
  type StudioService,
} from "@workspace/api-client-react";
import { SiteLayout, PageIntro, Reveal } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";
import {
  ServiceCard,
  ServiceDetailModal,
} from "@/components/service-catalogue";
import { categoryImage, resolveImage } from "@/lib/site";

export default function Services() {
  const search = useSearch();
  const initialParam = new URLSearchParams(search).get("category") ?? "All";
  const [activeCategory, setActiveCategory] = useState<string>(initialParam);
  const [selectedService, setSelectedService] = useState<StudioService | null>(
    null,
  );

  const { data: settings } = useGetStudioSettings();
  const {
    data: categories,
    isLoading: catsLoading,
    isError: catsError,
    refetch: refetchCats,
  } = useListServiceCategories();
  const {
    data: services,
    isLoading: servicesLoading,
    isError: servicesError,
    refetch: refetchServices,
  } = useListServices();

  const defaultCurrency = settings?.defaultCurrency || "TTD";
  const isLoading = catsLoading || servicesLoading;
  const isError = catsError || servicesError;

  const activeCategories = useMemo(
    () =>
      (categories ?? [])
        .filter((c) => c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories],
  );

  const normalizedFilter = useMemo(() => {
    if (activeCategory === "All") return "All";
    const exact = activeCategories.find(
      (c) =>
        c.name.toLowerCase() === activeCategory.toLowerCase() ||
        c.slug.toLowerCase() === activeCategory.toLowerCase(),
    );
    return exact ? exact.name : "All";
  }, [activeCategory, activeCategories]);

  const sections = useMemo(() => {
    const activeServices = (services ?? []).filter((s) => s.isActive);
    const visibleCategories =
      normalizedFilter === "All"
        ? activeCategories
        : activeCategories.filter((c) => c.name === normalizedFilter);

    return visibleCategories.map((cat) => ({
      category: cat,
      items: activeServices
        .filter((s) => s.categoryId === cat.id || s.category === cat.name)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    }));
  }, [activeCategories, services, normalizedFilter]);

  const serviceCatalogSchema = useMemo(() => {
    const published = (services ?? []).filter((s) => s.isActive);
    return {
      "@context": "https://schema.org",
      "@type": "OfferCatalog",
      name: "The Cuteticle Co. Beauty Services",
      itemListElement: published.map((s) => ({
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: s.name,
          category: s.category,
          description: s.description,
          provider: {
            "@type": "BeautySalon",
            name: settings?.studioName || "The Cuteticle Co.",
          },
          areaServed: { "@type": "Country", name: "Trinidad and Tobago" },
        },
        ...(s.pricingType !== "on_request" && s.priceAmount && s.priceAmount > 0
          ? {
              price: s.priceAmount,
              priceCurrency: s.currency || settings?.defaultCurrency || "TTD",
            }
          : {}),
      })),
    };
  }, [services, settings]);

  return (
    <SiteLayout>
      <SeoHead
        title="Beauty Services & Pricing | Nail Care, Waxing, Makeup, Lashes & Brows Trinidad"
        description="Explore nail care, nail enhancements, full-body waxing, makeup, lash, and brow services at The Cuteticle Co. in Trinidad and Tobago."
        path="/services"
        jsonLd={serviceCatalogSchema}
      />
      <PageIntro
        eyebrow="The Service Catalogue"
        title={
          <>
            Personalised beauty,{" "}
            <em className="text-gold">thoughtfully curated.</em>
          </>
        }
      >
        Explore our studio categories below. Every appointment is performed
        one-on-one with care, and our offerings continue to grow to meet your
        needs.
      </PageIntro>

      {/* Mobile-first sticky category filter */}
      <div className="sticky top-20 z-30 border-y border-gold/20 bg-ivory/95 backdrop-blur-md">
        <div className="no-scrollbar mx-auto flex max-w-7xl gap-2 overflow-x-auto px-5 py-3.5 md:px-10">
          <button
            type="button"
            className="chip shrink-0"
            data-active={normalizedFilter === "All"}
            onClick={() => setActiveCategory("All")}
            data-testid="button-filter-All"
          >
            All Categories
          </button>
          {activeCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className="chip shrink-0"
              data-active={normalizedFilter === cat.name}
              onClick={() => setActiveCategory(cat.name)}
              data-testid={`button-filter-${cat.slug}`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      <section className="mx-auto max-w-7xl px-6 py-14 md:px-10 md:py-20">
        {isLoading && (
          <div className="space-y-8">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-56 animate-pulse rounded-[2rem] bg-linen"
              />
            ))}
          </div>
        )}

        {isError && (
          <div className="rounded-[2rem] border border-border bg-white p-10 text-center">
            <p className="font-serif text-2xl text-espresso">
              We could not load the service catalogue right now.
            </p>
            <button
              type="button"
              onClick={() => {
                refetchCats();
                refetchServices();
              }}
              className="btn-ghost mt-6"
              data-testid="button-retry-services"
            >
              <RefreshCw size={14} /> Try again
            </button>
          </div>
        )}

        {!isLoading && !isError && (
          <AnimatePresence mode="wait">
            <motion.div
              key={normalizedFilter}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35 }}
              className="space-y-20 md:space-y-28"
            >
              {sections.map(({ category, items }, sectionIdx) => {
                const heroImg = category.imageUrl
                  ? resolveImage(category.imageUrl)
                  : categoryImage(category.name);
                const categoryEnquiryHref = `/contact?subject=${encodeURIComponent(`${category.name} Enquiry`)}`;

                return (
                  <div
                    key={category.id}
                    id={category.slug}
                    className="scroll-mt-36"
                    data-testid={`section-category-${category.slug}`}
                  >
                    {/* Category Landing Section */}
                    <Reveal>
                      <div className="grid items-center gap-8 overflow-hidden rounded-[2rem] border border-gold/25 bg-white p-5 sm:p-7 md:grid-cols-12 md:gap-10 md:p-8">
                        <div className="overflow-hidden rounded-[1.5rem] md:col-span-5">
                          <img
                            src={heroImg}
                            alt={category.name}
                            className="aspect-[16/10] w-full object-cover md:aspect-[4/3]"
                            loading="lazy"
                          />
                        </div>
                        <div className="md:col-span-7">
                          <p className="eyebrow">
                            0{sectionIdx + 1} &middot; Studio Category
                          </p>
                          <h2 className="mt-3 font-serif text-3xl text-espresso sm:text-4xl">
                            {category.name}
                          </h2>
                          <p className="mt-4 max-w-xl text-base leading-relaxed text-espresso/75">
                            {category.description}
                          </p>

                          {items.length === 0 ? (
                            <div className="mt-6 rounded-2xl border border-gold/20 bg-ivory/80 p-5">
                              <p className="text-sm leading-relaxed text-espresso/75">
                                Individual {category.name.toLowerCase()} listings
                                and pricing are currently being finalized by
                                Diana Singh. Send an enquiry and we will gladly
                                share availability and tailored options with you.
                              </p>
                              <div className="mt-4 flex flex-wrap gap-3">
                                <Link
                                  href={categoryEnquiryHref}
                                  className="btn-primary !py-2.5 text-xs"
                                  data-testid={`link-enquire-category-${category.slug}`}
                                >
                                  <Mail size={14} /> Enquire Now
                                </Link>
                              </div>
                            </div>
                          ) : (
                            <p className="mt-5 text-xs tracking-[0.16em] uppercase text-taupe">
                              {items.length}{" "}
                              {items.length === 1 ? "service" : "services"}{" "}
                              available &middot; Currency: {defaultCurrency}
                            </p>
                          )}
                        </div>
                      </div>
                    </Reveal>

                    {/* Associated Services Grid */}
                    {items.length > 0 && (
                      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                        {items.map((service, i) => (
                          <Reveal key={service.id} delay={i * 0.04}>
                            <ServiceCard
                              service={service}
                              defaultCurrency={defaultCurrency}
                              onSelect={setSelectedService}
                            />
                          </Reveal>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </motion.div>
          </AnimatePresence>
        )}
      </section>

      <ServiceDetailModal
        service={selectedService}
        defaultCurrency={defaultCurrency}
        onClose={() => setSelectedService(null)}
      />
    </SiteLayout>
  );
}
