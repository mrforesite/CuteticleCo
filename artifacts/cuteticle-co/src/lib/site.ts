import type { StudioService } from "@workspace/api-client-react";

export const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
export const INSTAGRAM_URL = "https://www.instagram.com/thecuteticleco/";

export const img = (name: string) =>
  `${BASE}/images/${name.endsWith(".jpg") ? name.replace(/\.jpg$/, ".webp") : name}`;

export const CATEGORIES = [
  {
    name: "Nail Care & Enhancements",
    image: "gallery-inspiration-1.jpg",
    blurb:
      "Patient natural nail care, detailed cuticle work, and bespoke enhancements crafted for lasting elegance.",
  },
  {
    name: "Full-Body Waxing",
    image: "waxing.jpg",
    blurb: "Gentle, thorough waxing in a calm, private, unhurried setting.",
  },
  {
    name: "Makeup",
    image: "service-makeup-editorial.jpg",
    blurb: "Soft, luminous looks tailored to your features and occasion.",
  },
  {
    name: "Lash Services",
    image: "service-lashes.jpg",
    blurb: "Thoughtful lash services designed to softly lift and define your eyes.",
  },
  {
    name: "Brow Services",
    image: "service-brows.jpg",
    blurb: "Balanced brow shaping and enhancement that frames your face naturally.",
  },
] as const;

export const categoryImage = (cat: string) =>
  img(CATEGORIES.find((c) => c.name === cat)?.image ?? "studio.jpg");

export const TIME_WINDOWS = ["Morning", "Afternoon", "Evening", "Flexible"] as const;
export const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** Resolve stored image references: object paths, API paths, absolute or public URLs */
export function resolveImage(url: string | null | undefined): string {
  if (!url) return img("studio.jpg");
  if (url.startsWith("/objects/")) return `${BASE}/api/storage${url}`;
  if (url.startsWith("http") || url.startsWith("data:")) return url;
  if (url.startsWith("/api/")) return `${BASE}${url}`;
  if (url.startsWith("/")) return `${BASE}${url}`;
  return url;
}

export const logoUrl = (path: string | null | undefined) =>
  path ? `${BASE}/api/storage${path}` : null;

export function formatDuration(mins: number | null | undefined) {
  if (!mins || mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h} hr ${m} min`;
  if (h) return `${h} hr`;
  return `${m} min`;
}

export function formatMoney(
  amount: number | null | undefined,
  currency = "TTD",
): string | null {
  if (amount == null || amount <= 0) return null;
  const formatted = Number.isInteger(amount)
    ? amount.toLocaleString()
    : amount.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
  return `${currency} ${formatted}`;
}

export function formatServicePrice(
  service: Pick<
    StudioService,
    "pricingType" | "priceAmount" | "currency" | "priceLabel"
  >,
  defaultCurrency = "TTD",
): { label: string; isOnRequest: boolean } {
  const curr = service.currency || defaultCurrency || "TTD";
  if (
    service.pricingType === "on_request" ||
    service.priceAmount == null ||
    service.priceAmount <= 0
  ) {
    return { label: "Price on request", isOnRequest: true };
  }
  const formatted = formatMoney(service.priceAmount, curr);
  if (!formatted) {
    return { label: "Price on request", isOnRequest: true };
  }
  if (service.pricingType === "starting") {
    return { label: `From ${formatted}`, isOnRequest: false };
  }
  return { label: formatted, isOnRequest: false };
}
