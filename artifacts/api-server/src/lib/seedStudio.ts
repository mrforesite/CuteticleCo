import {
  db,
  serviceCategoriesTable,
  staffMembersTable,
  studioFaqsTable,
  studioSettingsTable,
} from "@workspace/db";
import { logger } from "./logger";

const INITIAL_CATEGORIES = [
  {
    slug: "nail-care-enhancements",
    name: "Nail Care & Enhancements",
    description:
      "Thoughtful natural nail care, gentle cuticle work, and bespoke enhancements crafted for lasting comfort and effortless everyday polish.",
    imageUrl: "/images/gallery-inspiration-1.jpg",
    sortOrder: 1,
    isActive: true,
  },
  {
    slug: "full-body-waxing",
    name: "Full-Body Waxing",
    description:
      "Hygienic, gentle waxing in a calm and private studio space, performed with care and attention to your comfort.",
    imageUrl: "/images/waxing.jpg",
    sortOrder: 2,
    isActive: true,
  },
  {
    slug: "makeup",
    name: "Makeup",
    description:
      "Soft, luminous makeup artistry tailored to your features and occasion, helping you feel polished, confident, and unmistakably yourself.",
    imageUrl: "/images/service-makeup-editorial.jpg",
    sortOrder: 3,
    isActive: true,
  },
  {
    slug: "lash-services",
    name: "Lash Services",
    description:
      "Refined lash services tailored to enhance your eyes softly and simplify your morning routine.",
    imageUrl: "/images/service-lashes.jpg",
    sortOrder: 4,
    isActive: true,
  },
  {
    slug: "brow-services",
    name: "Brow Services",
    description:
      "Balanced, personalised brow shaping and enhancement designed to frame your face naturally.",
    imageUrl: "/images/service-brows.jpg",
    sortOrder: 5,
    isActive: true,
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
        whatsappNumber: null,
        address: null,
        bookingPolicyNote: null,
        privacyPolicyNote: null,
        defaultCurrency: "TTD",
        businessHours: [],
      });
      logger.info("Seeded default studio_settings row");
    }

    const existingCategories = await db
      .select()
      .from(serviceCategoriesTable)
      .limit(1);
    if (existingCategories.length === 0) {
      await db.insert(serviceCategoriesTable).values(INITIAL_CATEGORIES);
      logger.info("Seeded 5 initial service categories (no unconfirmed individual services)");
    }

    const existingStaff = await db.select().from(staffMembersTable).limit(1);
    if (existingStaff.length === 0) {
      await db.insert(staffMembersTable).values({
        name: "Diana Singh",
        title: "Founder & Lead Beauty Professional",
        isDefault: true,
        isActive: true,
      });
      logger.info("Seeded default staff member: Diana Singh");
    }

    const existingFaqs = await db.select().from(studioFaqsTable).limit(1);
    if (existingFaqs.length === 0) {
      await db.insert(studioFaqsTable).values([
        {
          question: "How do I book an appointment?",
          answer: null,
          category: "Booking",
          isPublished: false,
          sortOrder: 1,
        },
        {
          question: "How do I reschedule?",
          answer: null,
          category: "Booking",
          isPublished: false,
          sortOrder: 2,
        },
        {
          question: "Are deposits required?",
          answer: null,
          category: "Policies",
          isPublished: false,
          sortOrder: 3,
        },
        {
          question: "What is the cancellation policy?",
          answer: null,
          category: "Policies",
          isPublished: false,
          sortOrder: 4,
        },
        {
          question: "What payment methods are accepted?",
          answer: null,
          category: "Payments",
          isPublished: false,
          sortOrder: 5,
        },
        {
          question: "How should I prepare for my appointment?",
          answer: null,
          category: "Preparation",
          isPublished: false,
          sortOrder: 6,
        },
        {
          question: "How can I contact The Cuteticle Co.?",
          answer: null,
          category: "General",
          isPublished: false,
          sortOrder: 7,
        },
      ]);
      logger.info("Seeded 7 unpublished FAQ topics (no invented policy answers)");
    }

    seeded = true;
  } catch (err) {
    logger.error({ err }, "Failed to ensure default studio data");
  }
}
