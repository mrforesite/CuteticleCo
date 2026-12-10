export const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
export const INSTAGRAM_URL = "https://www.instagram.com/thecuteticleco/";

export const img = (name: string) => `${BASE}/images/${name}`;

export const CATEGORIES = [
  { name: "Nail Care", image: "nails.jpg", blurb: "Manicures and pedicures with patient, detailed cuticle work." },
  { name: "Nail Enhancements", image: "enhancements.jpg", blurb: "Gel, extensions and shapes that last through your busiest weeks." },
  { name: "Full-Body Waxing", image: "waxing.jpg", blurb: "Gentle, thorough waxing in a private, unhurried setting." },
  { name: "Makeup", image: "makeup.jpg", blurb: "Soft, polished looks for the moments that matter to you." },
  { name: "Lash & Brow", image: "lash-brow.jpg", blurb: "Shaping, tinting and lifts that frame you, quietly." },
] as const;

export const categoryImage = (cat: string) =>
  img(CATEGORIES.find((c) => c.name === cat)?.image ?? "studio.jpg");

export const TIME_WINDOWS = ["Morning", "Afternoon", "Evening", "Flexible"] as const;
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Resolve stored image references: object paths, API paths, absolute or public URLs */
export function resolveImage(url: string | null | undefined): string {
  if (!url) return img("studio.jpg");
  if (url.startsWith("/objects/")) return `${BASE}/api/storage${url}`;
  if (url.startsWith("http") || url.startsWith("data:")) return url;
  if (url.startsWith("/api/")) return `${BASE}${url}`;
  if (url.startsWith("/")) return `${BASE}${url}`;
  return url;
}

export const logoUrl = (path: string | null | undefined) => (path ? `${BASE}/api/storage${path}` : null);

export function formatDuration(mins: number | null | undefined) {
  if (!mins) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h} hr ${m} min`;
  if (h) return `${h} hr`;
  return `${m} min`;
}
