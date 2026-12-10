import { useEffect, useState, type FormEvent } from "react";
import { useSearch } from "wouter";
import { motion } from "framer-motion";
import {
  Check,
  Clock,
  Instagram,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
} from "lucide-react";
import {
  useCreateInquiry,
  useGetStudioSettings,
} from "@workspace/api-client-react";
import { SiteLayout, PageIntro, Reveal } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";
import { INSTAGRAM_URL } from "@/lib/site";

const ENQUIRY_CATEGORIES = [
  "General Enquiry",
  "Nail Care & Enhancements",
  "Full-Body Waxing",
  "Makeup",
  "Lash Services",
  "Brow Services",
  "Bridal & Special Occasions",
  "Existing Appointment",
] as const;

const empty = {
  name: "",
  email: "",
  phone: "",
  category: "General Enquiry",
  subject: "",
  message: "",
  website: "", // honeypot spam field
};

export default function Contact() {
  const search = useSearch();
  const initialSubject = new URLSearchParams(search).get("subject") ?? "";
  const { data: s } = useGetStudioSettings();
  const create = useCreateInquiry();
  const [form, setForm] = useState({ ...empty, subject: initialSubject });
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialSubject) {
      setForm((prev) => ({ ...prev, subject: prev.subject || initialSubject }));
    }
  }, [initialSubject]);

  const set =
    (k: keyof typeof empty) =>
    (e: { target: { value: string } }) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  const hours = (s?.businessHours ?? []).filter((h) => h.isClosed || h.openTime);
  const ig = s?.instagramUrl || INSTAGRAM_URL;
  const whatsappDigits = s?.whatsappNumber?.replace(/[^\d]/g, "") || "";
  const hasVerifiedMap = Boolean(
    s?.googleMapsEmbedUrl &&
      s.googleMapsEmbedUrl.trim().startsWith("https://www.google.com/maps/embed"),
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    create.mutate(
      {
        data: {
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim() || null,
          category: form.category,
          subject: form.subject.trim() || form.category,
          message: form.message.trim(),
          website: form.website || null,
        },
      },
      {
        onSuccess: () => {
          setSent(true);
          setForm(empty);
        },
        onError: (err: unknown) => {
          const msg =
            (err as { data?: { error?: string } })?.data?.error ||
            "Something went wrong while sending your enquiry. Please try again.";
          setErrorMsg(msg);
        },
      },
    );
  };

  return (
    <SiteLayout>
      <SeoHead
        title="Contact The Cuteticle Co. | Beauty Studio Enquiries Trinidad & Tobago"
        description="Send a message, enquire about nail, waxing, makeup, lash, or brow appointments, or connect on Instagram and WhatsApp with The Cuteticle Co."
        path="/contact"
      />
      <PageIntro
        eyebrow="Contact"
        title={
          <>
            Let's <em className="text-gold">talk.</em>
          </>
        }
      >
        Questions about a service, a special occasion, or an upcoming
        appointment? Send us a note and we will be in touch.
      </PageIntro>

      <section className="mx-auto grid max-w-7xl gap-14 px-6 md:grid-cols-12 md:px-10">
        {/* Enquiry Form */}
        <Reveal className="md:col-span-7">
          <div className="rounded-[2rem] border border-gold/25 bg-white p-7 md:p-10">
            {sent ? (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="py-10 text-center"
                data-testid="status-inquiry-sent"
              >
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blush text-espresso">
                  <Check size={22} />
                </span>
                <p className="mt-6 font-serif text-3xl text-espresso">
                  Thank you — your enquiry is with us.
                </p>
                <p className="mt-3 text-espresso/65">
                  We have received your message and will reply as soon as we
                  can.
                </p>
                <button
                  type="button"
                  className="btn-ghost mt-8"
                  onClick={() => setSent(false)}
                  data-testid="button-send-another"
                >
                  Send another enquiry
                </button>
              </motion.div>
            ) : (
              <form onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
                {/* Hidden honeypot spam protection */}
                <div className="hidden" aria-hidden="true">
                  <label>
                    Website
                    <input
                      tabIndex={-1}
                      autoComplete="off"
                      value={form.website}
                      onChange={set("website")}
                    />
                  </label>
                </div>

                <div>
                  <label className="field-label">Full name *</label>
                  <input
                    required
                    className="field"
                    value={form.name}
                    onChange={set("name")}
                    data-testid="input-name"
                  />
                </div>
                <div>
                  <label className="field-label">Email address *</label>
                  <input
                    required
                    type="email"
                    className="field"
                    value={form.email}
                    onChange={set("email")}
                    data-testid="input-email"
                  />
                </div>
                <div>
                  <label className="field-label">Telephone number</label>
                  <input
                    type="tel"
                    className="field"
                    placeholder="e.g. (868) ..."
                    value={form.phone}
                    onChange={set("phone")}
                    data-testid="input-phone"
                  />
                </div>
                <div>
                  <label className="field-label">Enquiry category *</label>
                  <select
                    className="field"
                    value={form.category}
                    onChange={set("category")}
                    data-testid="select-enquiry-category"
                  >
                    {ENQUIRY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="field-label">Subject *</label>
                  <input
                    required
                    className="field"
                    placeholder="How can we help?"
                    value={form.subject}
                    onChange={set("subject")}
                    data-testid="input-subject"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="field-label">Message *</label>
                  <textarea
                    required
                    rows={5}
                    className="field resize-none"
                    value={form.message}
                    onChange={set("message")}
                    data-testid="input-message"
                  />
                </div>
                {errorMsg && (
                  <p className="rounded-xl bg-destructive/10 px-4 py-2.5 text-sm text-destructive sm:col-span-2">
                    {errorMsg}
                  </p>
                )}
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="btn-primary w-full sm:w-auto"
                    disabled={create.isPending}
                    data-testid="button-submit-inquiry"
                  >
                    {create.isPending ? "Sending..." : "Send enquiry"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </Reveal>

        {/* Configurable Studio Contact Details */}
        <Reveal delay={0.1} className="space-y-10 md:col-span-5">
          <div>
            <p className="eyebrow">Studio Details</p>
            <div className="mt-5 space-y-4 text-espresso/80">
              {s?.address && (
                <p className="flex gap-3">
                  <MapPin size={18} className="mt-0.5 shrink-0 text-gold" />
                  <span className="whitespace-pre-line">{s.address}</span>
                </p>
              )}
              {s?.contactPhone && (
                <a
                  href={`tel:${s.contactPhone}`}
                  className="flex gap-3 hover:text-gold"
                >
                  <Phone size={18} className="text-gold" />
                  {s.contactPhone}
                </a>
              )}
              {whatsappDigits && (
                <a
                  href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
                    s?.whatsappDefaultMessage ||
                      "Hi The Cuteticle Co., I would love to enquire about booking an appointment.",
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex gap-3 hover:text-gold"
                  data-testid="link-contact-whatsapp"
                >
                  <MessageCircle size={18} className="text-gold" />
                  WhatsApp: {s?.whatsappNumber}
                </a>
              )}
              {s?.contactEmail && (
                <a
                  href={`mailto:${s.contactEmail}`}
                  className="flex gap-3 hover:text-gold"
                >
                  <Mail size={18} className="text-gold" />
                  {s.contactEmail}
                </a>
              )}
              {!s?.address &&
                !s?.contactEmail &&
                !s?.contactPhone &&
                !whatsappDigits && (
                  <p className="text-sm leading-relaxed text-espresso/65">
                    Studio location and direct contact numbers are being
                    finalized. Our enquiry form and Instagram are the best ways
                    to reach us in the meantime.
                  </p>
                )}
              <a
                href={ig}
                target="_blank"
                rel="noreferrer"
                className="flex gap-3 hover:text-gold"
                data-testid="link-contact-instagram"
              >
                <Instagram size={18} className="text-gold" />
                @thecuteticleco
              </a>
            </div>
          </div>

          <div>
            <p className="eyebrow">Opening Hours</p>
            {hours.length > 0 ? (
              <ul className="mt-5 divide-y divide-gold/15 border-y border-gold/15 text-sm">
                {hours.map((h) => (
                  <li key={h.day} className="flex justify-between py-3">
                    <span className="text-espresso">{h.day}</span>
                    <span className="text-espresso/65">
                      {h.isClosed
                        ? "Closed"
                        : `${h.openTime}${h.closeTime ? ` – ${h.closeTime}` : ""}`}
                      {h.note ? ` · ${h.note}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-5 flex gap-3 text-sm text-espresso/65">
                <Clock size={18} className="shrink-0 text-gold" />
                Opening hours are being finalized. Appointments are currently
                arranged by request.
              </p>
            )}
          </div>

          {hasVerifiedMap && s?.googleMapsEmbedUrl && (
            <div>
              <p className="eyebrow mb-3">Location Map</p>
              <div className="overflow-hidden rounded-2xl border border-gold/25 bg-white">
                <iframe
                  title="The Cuteticle Co. studio location map"
                  src={s.googleMapsEmbedUrl}
                  className="h-64 w-full border-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </div>
          )}

          {s?.bookingPolicyNote && (
            <div className="rounded-2xl bg-blush/40 p-6 text-sm leading-relaxed text-espresso/80">
              <p className="eyebrow mb-2">Booking Policy</p>
              {s.bookingPolicyNote}
            </div>
          )}
        </Reveal>
      </section>
    </SiteLayout>
  );
}
