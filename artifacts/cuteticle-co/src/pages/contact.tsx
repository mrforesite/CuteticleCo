import { useEffect, useState, type FormEvent } from "react";
import { useSearch } from "wouter";
import { motion } from "framer-motion";
import { Check, Instagram, Mail, MapPin, Phone, Clock } from "lucide-react";
import { useCreateInquiry, useGetStudioSettings } from "@workspace/api-client-react";
import { SiteLayout, PageIntro, Reveal } from "@/components/site-layout";
import { INSTAGRAM_URL } from "@/lib/site";

const empty = { name: "", email: "", phone: "", subject: "", message: "" };

export default function Contact() {
  const search = useSearch();
  const initialSubject = new URLSearchParams(search).get("subject") ?? "";
  const { data: s } = useGetStudioSettings();
  const create = useCreateInquiry();
  const [form, setForm] = useState({ ...empty, subject: initialSubject });
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (initialSubject) {
      setForm((prev) => ({ ...prev, subject: prev.subject || initialSubject }));
    }
  }, [initialSubject]);
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const hours = (s?.businessHours ?? []).filter((h) => h.isClosed || h.openTime);
  const ig = s?.instagramUrl || INSTAGRAM_URL;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      { data: { name: form.name, email: form.email, phone: form.phone || null, subject: form.subject, message: form.message } },
      { onSuccess: () => { setSent(true); setForm(empty); } },
    );
  };

  return (
    <SiteLayout>
      <PageIntro eyebrow="Contact" title={<>Let's <em className="text-gold">talk.</em></>}>
        Questions about a service, a special occasion, or something else entirely — send a note and we will be in touch.
      </PageIntro>
      <section className="mx-auto grid max-w-7xl gap-14 px-6 md:grid-cols-12 md:px-10">
        <Reveal className="md:col-span-7">
          <div className="rounded-[2rem] border border-gold/25 bg-white p-7 md:p-10">
            {sent ? (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="py-10 text-center" data-testid="status-inquiry-sent">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blush text-espresso"><Check size={22} /></span>
                <p className="mt-6 font-serif text-3xl text-espresso">Thank you — your note is with us.</p>
                <p className="mt-3 text-espresso/65">We will reply as soon as we can.</p>
                <button type="button" className="btn-ghost mt-8" onClick={() => setSent(false)} data-testid="button-send-another">Send another</button>
              </motion.div>
            ) : (
              <form onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
                <div><label className="field-label">Name</label><input required className="field" value={form.name} onChange={set("name")} data-testid="input-name" /></div>
                <div><label className="field-label">Email</label><input required type="email" className="field" value={form.email} onChange={set("email")} data-testid="input-email" /></div>
                <div><label className="field-label">Phone (optional)</label><input className="field" value={form.phone} onChange={set("phone")} data-testid="input-phone" /></div>
                <div><label className="field-label">Subject</label><input required className="field" value={form.subject} onChange={set("subject")} data-testid="input-subject" /></div>
                <div className="sm:col-span-2"><label className="field-label">Message</label><textarea required rows={6} className="field resize-none" value={form.message} onChange={set("message")} data-testid="input-message" /></div>
                {create.isError && <p className="text-sm text-destructive sm:col-span-2">Something went wrong. Please try again.</p>}
                <div className="sm:col-span-2"><button type="submit" className="btn-primary w-full sm:w-auto" disabled={create.isPending} data-testid="button-submit-inquiry">{create.isPending ? "Sending..." : "Send inquiry"}</button></div>
              </form>
            )}
          </div>
        </Reveal>
        <Reveal delay={0.1} className="space-y-10 md:col-span-5">
          <div>
            <p className="eyebrow">Find us</p>
            <div className="mt-5 space-y-4 text-espresso/80">
              {s?.address && <p className="flex gap-3"><MapPin size={18} className="mt-0.5 shrink-0 text-gold" /><span className="whitespace-pre-line">{s.address}</span></p>}
              {s?.contactEmail && <a href={`mailto:${s.contactEmail}`} className="flex gap-3 hover:text-gold"><Mail size={18} className="text-gold" />{s.contactEmail}</a>}
              {s?.contactPhone && <a href={`tel:${s.contactPhone}`} className="flex gap-3 hover:text-gold"><Phone size={18} className="text-gold" />{s.contactPhone}</a>}
              {!s?.address && !s?.contactEmail && !s?.contactPhone && (
                <p className="leading-relaxed text-espresso/65">Studio contact details are being finalized. The inquiry form and Instagram are the best ways to reach us for now.</p>
              )}
              <a href={ig} target="_blank" rel="noreferrer" className="flex gap-3 hover:text-gold" data-testid="link-contact-instagram"><Instagram size={18} className="text-gold" />@thecuteticleco</a>
            </div>
          </div>
          <div>
            <p className="eyebrow">Studio hours</p>
            {hours.length > 0 ? (
              <ul className="mt-5 divide-y divide-gold/15 border-y border-gold/15 text-sm">
                {hours.map((h) => (
                  <li key={h.day} className="flex justify-between py-3">
                    <span className="text-espresso">{h.day}</span>
                    <span className="text-espresso/65">{h.isClosed ? "Closed" : `${h.openTime}${h.closeTime ? ` – ${h.closeTime}` : ""}`}{h.note ? ` · ${h.note}` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-5 flex gap-3 text-espresso/65"><Clock size={18} className="shrink-0 text-gold" />Studio hours are being finalized. Appointments are arranged by request.</p>
            )}
          </div>
          {s?.bookingPolicyNote && (
            <div className="rounded-2xl bg-blush/40 p-6 text-sm leading-relaxed text-espresso/80">
              <p className="eyebrow mb-2">Booking policy</p>{s.bookingPolicyNote}
            </div>
          )}
        </Reveal>
      </section>
    </SiteLayout>
  );
}
