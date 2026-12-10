import { db, studioServicesTable, studioSettingsTable } from "@workspace/db";
import { logger } from "./logger";

const INITIAL_SERVICES = [
  {
    category: "Nail Care",
    name: "Signature Natural Nail Care",
    description:
      "Detailed cuticle refinement, nail shaping, gentle exfoliation, and nourishing conditioning designed for healthy, polished natural nails.",
    priceLabel: null,
    durationMinutes: null,
    isFeatured: true,
    isActive: true,
    sortOrder: 1,
  },
  {
    category: "Nail Enhancements",
    name: "Bespoke Nail Enhancements",
    description:
      "Tailored length, structure, and refined finishes crafted with precision for lasting wear and effortless everyday elegance.",
    priceLabel: null,
    durationMinutes: null,
    isFeatured: true,
    isActive: true,
    sortOrder: 2,
  },
  {
    category: "Full-Body Waxing",
    name: "Gentle Full-Body Waxing",
    description:
      "Thoughtful, hygienic waxing performed with care and attention to comfort, leaving skin smooth, calm, and refreshed.",
    priceLabel: null,
    durationMinutes: null,
    isFeatured: true,
    isActive: true,
    sortOrder: 3,
  },
  {
    category: "Makeup",
    name: "Personalised Makeup Artistry",
    description:
      "Soft, luminous makeup tailored to your features and occasion, enhancing your natural beauty with confidence and ease.",
    priceLabel: null,
    durationMinutes: null,
    isFeatured: true,
    isActive: true,
    sortOrder: 4,
  },
  {
    category: "Lash & Brow",
    name: "Lash & Brow Refinement",
    description:
      "Balanced brow shaping and lash services designed to frame your eyes softly and simplify your daily routine.",
    priceLabel: null,
    durationMinutes: null,
    isFeatured: true,
    isActive: true,
    sortOrder: 5,
  },
];

let seeded = false;

export async function ensureDefaultStudioData(): Promise<void> {
  if (seeded) return;

  try {
    const existingSettings = await db.select().from(studioSettingsTable).limit(1);
    if (existingSettings.length === 0) {
      await db.insert(studioSettingsTable).values({
        studioName: "The Cuteticle Co.",
        founderName: "Diana Singh",
        tagline: "Designed by a working woman, with working women in mind.",
        aboutSummary:
          "At the heart of The Cuteticle Co. is the belief that every woman deserves to feel seen, valued and cared for. We provide a welcoming, personalised experience where clients receive dedicated one-on-one attention from a beauty professional who genuinely cares about their comfort, confidence and results.",
        logoObjectPath: null,
        instagramUrl: "https://www.instagram.com/thecuteticleco/",
        contactEmail: null,
        contactPhone: null,
        address: null,
        bookingPolicyNote: null,
        businessHours: [],
      });
      logger.info("Seeded default studio_settings row (without fabricated contact details or hours)");
    }

    const existingServices = await db.select().from(studioServicesTable).limit(1);
    if (existingServices.length === 0) {
      await db.insert(studioServicesTable).values(INITIAL_SERVICES);
      logger.info("Seeded initial studio service categories (without fabricated pricing)");
    }

    seeded = true;
  } catch (err) {
    logger.error({ err }, "Failed to ensure default studio data");
  }
}
