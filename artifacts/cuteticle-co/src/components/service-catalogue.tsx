import { Link } from "wouter";
import {
  ArrowRight,
  CalendarCheck,
  Clock,
  Info,
  Mail,
  Plus,
  Sparkles,
} from "lucide-react";
import type { StudioService } from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatDuration,
  formatMoney,
  formatServicePrice,
  resolveImage,
} from "@/lib/site";

export function ServiceCard({
  service,
  defaultCurrency = "TTD",
  onSelect,
}: {
  service: StudioService;
  defaultCurrency?: string;
  onSelect: (service: StudioService) => void;
}) {
  const price = formatServicePrice(service, defaultCurrency);
  const duration = formatDuration(service.durationMinutes);
  const enquiryHref = `/contact?subject=${encodeURIComponent(`${service.name} Enquiry`)}`;

  return (
    <article
      className="group flex h-full flex-col overflow-hidden rounded-[1.5rem] border border-gold/25 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:border-gold/55 hover:shadow-md"
      data-testid={`card-service-${service.id}`}
    >
      {service.featuredImageUrl && (
        <button
          type="button"
          onClick={() => onSelect(service)}
          className="block overflow-hidden text-left"
          aria-label={`View details for ${service.name}`}
        >
          <img
            src={resolveImage(service.featuredImageUrl)}
            alt={service.name}
            className="aspect-[16/10] w-full object-cover transition-transform duration-700 group-hover:scale-105"
            loading="lazy"
          />
        </button>
      )}

      <div className="flex flex-1 flex-col p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[0.68rem] font-medium tracking-[0.18em] uppercase text-taupe">
            {service.category}
          </span>
          <div className="flex items-center gap-1.5">
            {service.isFeatured && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blush/60 px-2.5 py-0.5 text-[0.65rem] font-medium tracking-[0.12em] uppercase text-espresso">
                <Sparkles size={10} className="text-gold" /> Featured
              </span>
            )}
            {!service.isBookable && (
              <span className="rounded-full border border-gold/30 bg-ivory px-2.5 py-0.5 text-[0.65rem] tracking-[0.12em] uppercase text-espresso/70">
                By Consultation
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onSelect(service)}
          className="mt-3 text-left"
          data-testid={`button-open-service-${service.id}`}
        >
          <h3 className="font-serif text-2xl leading-snug text-espresso transition-colors group-hover:text-gold">
            {service.name}
          </h3>
        </button>

        <p className="mt-2.5 flex-1 text-sm leading-relaxed text-espresso/70">
          {service.shortDescription || service.description}
        </p>

        <div className="mt-5 flex flex-wrap items-baseline justify-between gap-2 border-t border-gold/15 pt-4">
          <p
            className={
              price.isOnRequest
                ? "font-serif text-base italic text-espresso/70"
                : "font-serif text-xl text-espresso"
            }
            data-testid={`text-price-${service.id}`}
          >
            {price.label}
          </p>
          {duration && (
            <span className="inline-flex items-center gap-1.5 text-xs tracking-[0.1em] uppercase text-taupe">
              <Clock size={13} className="text-gold" />
              {duration}
            </span>
          )}
        </div>

        {service.bookingAvailabilityNote && (
          <p className="mt-2 text-xs text-espresso/55">
            {service.bookingAvailabilityNote}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {service.isBookable ? (
            <Link
              href={`/book?service=${service.id}`}
              className="btn-primary flex-1 justify-center !px-4 !py-2.5 text-xs"
              data-testid={`link-book-service-${service.id}`}
            >
              Book Now <ArrowRight size={13} />
            </Link>
          ) : (
            <Link
              href={enquiryHref}
              className="btn-primary flex-1 justify-center !px-4 !py-2.5 text-xs"
              data-testid={`link-enquire-service-${service.id}`}
            >
              Enquire Now <Mail size={13} />
            </Link>
          )}

          <button
            type="button"
            onClick={() => onSelect(service)}
            className="btn-ghost !px-4 !py-2.5 text-xs"
            data-testid={`button-details-service-${service.id}`}
          >
            Details
          </button>
        </div>
      </div>
    </article>
  );
}

export function ServiceDetailModal({
  service,
  defaultCurrency = "TTD",
  onClose,
}: {
  service: StudioService | null;
  defaultCurrency?: string;
  onClose: () => void;
}) {
  if (!service) return null;

  const price = formatServicePrice(service, defaultCurrency);
  const duration = formatDuration(service.durationMinutes);
  const curr = service.currency || defaultCurrency || "TTD";
  const enquiryHref = `/contact?subject=${encodeURIComponent(`${service.name} Enquiry`)}`;

  return (
    <Dialog open={Boolean(service)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto rounded-[1.75rem] border-gold/30 bg-ivory p-0 sm:max-w-2xl"
        data-testid="modal-service-detail"
      >
        {service.featuredImageUrl && (
          <div className="overflow-hidden border-b border-gold/20">
            <img
              src={resolveImage(service.featuredImageUrl)}
              alt={service.name}
              className="aspect-[16/9] w-full object-cover"
            />
          </div>
        )}

        <div className="p-6 sm:p-8">
          <DialogHeader className="text-left">
            <p className="eyebrow">{service.category}</p>
            <DialogTitle className="mt-2 font-serif text-3xl font-normal leading-tight text-espresso">
              {service.name}
            </DialogTitle>
          </DialogHeader>

          <div className="mt-5 flex flex-wrap items-center gap-4 rounded-2xl border border-gold/20 bg-white px-5 py-4">
            <div>
              <p className="text-[0.65rem] tracking-[0.16em] uppercase text-taupe">
                Investment
              </p>
              <p
                className={
                  price.isOnRequest
                    ? "mt-0.5 font-serif text-lg italic text-espresso/75"
                    : "mt-0.5 font-serif text-2xl text-espresso"
                }
              >
                {price.label}
              </p>
            </div>
            {duration && (
              <div className="border-l border-gold/20 pl-4">
                <p className="text-[0.65rem] tracking-[0.16em] uppercase text-taupe">
                  Duration
                </p>
                <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-medium text-espresso">
                  <Clock size={14} className="text-gold" /> {duration}
                </p>
              </div>
            )}
            <div className="border-l border-gold/20 pl-4">
              <p className="text-[0.65rem] tracking-[0.16em] uppercase text-taupe">
                Availability
              </p>
              <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm text-espresso">
                {service.isBookable ? (
                  <>
                    <CalendarCheck size={14} className="text-gold" /> Online booking
                  </>
                ) : (
                  <>
                    <Info size={14} className="text-gold" /> Enquiry / Consultation
                  </>
                )}
              </p>
            </div>
          </div>

          {service.bookingAvailabilityNote && (
            <p className="mt-3 text-xs text-espresso/65">
              {service.bookingAvailabilityNote}
            </p>
          )}

          <div className="mt-6 space-y-4 text-sm leading-relaxed text-espresso/80">
            <p>{service.shortDescription || service.description}</p>
            {service.detailedDescription && (
              <p className="whitespace-pre-line">{service.detailedDescription}</p>
            )}
          </div>

          {service.addons && service.addons.length > 0 && (
            <div className="mt-7 rounded-2xl border border-gold/20 bg-white p-5">
              <p className="eyebrow">Optional Add-Ons</p>
              <ul className="mt-3 divide-y divide-border text-sm">
                {service.addons.map((addon, idx) => {
                  const addonPrice = formatMoney(addon.priceAmount, curr);
                  const addonDur = formatDuration(addon.durationMinutes);
                  return (
                    <li
                      key={`${addon.name}-${idx}`}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <span className="inline-flex items-center gap-2 text-espresso">
                        <Plus size={13} className="text-gold" />
                        {addon.name}
                      </span>
                      <span className="text-xs text-taupe">
                        {addonPrice ?? "Price on request"}
                        {addonDur ? ` · +${addonDur}` : ""}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {(service.preparationInstructions || service.aftercareInstructions) && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {service.preparationInstructions && (
                <div className="rounded-2xl border border-gold/20 bg-white p-5">
                  <p className="eyebrow">Preparation</p>
                  <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-espresso/75">
                    {service.preparationInstructions}
                  </p>
                </div>
              )}
              {service.aftercareInstructions && (
                <div className="rounded-2xl border border-gold/20 bg-white p-5">
                  <p className="eyebrow">Aftercare</p>
                  <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-espresso/75">
                    {service.aftercareInstructions}
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="mt-8 flex flex-col gap-3 border-t border-gold/20 pt-6 sm:flex-row">
            {service.isBookable ? (
              <Link
                href={`/book?service=${service.id}`}
                onClick={onClose}
                className="btn-primary flex-1 justify-center"
                data-testid="modal-link-book-now"
              >
                Book Now <ArrowRight size={15} />
              </Link>
            ) : (
              <Link
                href={enquiryHref}
                onClick={onClose}
                className="btn-primary flex-1 justify-center"
                data-testid="modal-link-enquire-now"
              >
                Enquire Now <Mail size={15} />
              </Link>
            )}
            {service.isBookable && price.isOnRequest && (
              <Link
                href={enquiryHref}
                onClick={onClose}
                className="btn-ghost justify-center"
              >
                Ask About Pricing
              </Link>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
