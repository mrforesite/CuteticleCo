import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { useGetStudioSettings } from "@workspace/api-client-react";
import { PageIntro, Reveal, SiteLayout } from "@/components/site-layout";
import { SeoHead } from "@/components/seo-head";

export function PrivacyPolicy() {
  const { data: settings } = useGetStudioSettings();

  return (
    <SiteLayout>
      <SeoHead
        title="Privacy Policy | The Cuteticle Co."
        description="Learn how The Cuteticle Co. protects and respects your personal information when booking appointments or submitting enquiries."
        path="/privacy-policy"
      />
      <PageIntro eyebrow="Studio Policies" title={<>Privacy <em className="text-gold">Policy.</em></>}>
        How The Cuteticle Co. respects and protects the personal information you share when submitting an inquiry or appointment request.
      </PageIntro>

      <section className="mx-auto max-w-4xl px-6 pb-20 md:px-10">
        <Reveal>
          <div className="space-y-8 rounded-[2rem] border border-gold/25 bg-white p-8 text-base leading-relaxed text-espresso/80 md:p-12">
            {settings?.privacyPolicyNote ? (
              <div className="whitespace-pre-line">{settings.privacyPolicyNote}</div>
            ) : (
              <>
                <div>
                  <h2 className="font-serif text-2xl text-espresso">Information We Collect</h2>
                  <p className="mt-3">
                    When you submit an appointment request or contact message through The Cuteticle Co., we collect only the details you voluntarily provide — such as your name, email address, optional phone number, preferred service, and appointment notes.
                  </p>
                </div>
                <div>
                  <h2 className="font-serif text-2xl text-espresso">How Your Information Is Used</h2>
                  <p className="mt-3">
                    Your details are used solely to respond to your inquiry, coordinate your appointment, and provide personalised one-on-one beauty care. We never sell or share your personal details with third-party marketers.
                  </p>
                </div>
                <div>
                  <h2 className="font-serif text-2xl text-espresso">Questions or Updates</h2>
                  <p className="mt-3">
                    If you would like to update or remove your contact details, please reach out through our{" "}
                    <Link href="/contact" className="text-gold underline-offset-4 hover:underline">
                      Contact page
                    </Link>
                    .
                  </p>
                </div>
              </>
            )}
          </div>
        </Reveal>
      </section>
    </SiteLayout>
  );
}

export function BookingPolicy() {
  const { data: settings } = useGetStudioSettings();

  return (
    <SiteLayout>
      <SeoHead
        title="Booking Policy | The Cuteticle Co."
        description="Review appointment booking, cancellation, and rescheduling guidelines for The Cuteticle Co. beauty studio."
        path="/booking-policy"
      />
      <PageIntro eyebrow="Studio Policies" title={<>Booking <em className="text-gold">Policy.</em></>}>
        Thoughtful guidelines so every client enjoys an unhurried, one-on-one appointment at The Cuteticle Co.
      </PageIntro>

      <section className="mx-auto max-w-4xl px-6 pb-20 md:px-10">
        <Reveal>
          <div className="space-y-8 rounded-[2rem] border border-gold/25 bg-white p-8 text-base leading-relaxed text-espresso/80 md:p-12">
            {settings?.bookingPolicyNote ? (
              <div className="whitespace-pre-line">{settings.bookingPolicyNote}</div>
            ) : (
              <>
                <div>
                  <h2 className="font-serif text-2xl text-espresso">Appointment Requests</h2>
                  <p className="mt-3">
                    Submitting a request through our Book Now page shares your preferred service, date, and time window with Diana Singh. Appointments are confirmed directly once availability is verified.
                  </p>
                </div>
                <div>
                  <h2 className="font-serif text-2xl text-espresso">Rescheduling &amp; Changes</h2>
                  <p className="mt-3">
                    Because each appointment is reserved exclusively for one client at a time, please reach out as early as possible if your plans change so we can gladly find another time that works for you.
                  </p>
                </div>
                <div>
                  <h2 className="font-serif text-2xl text-espresso">Studio Specifics</h2>
                  <p className="mt-3">
                    Detailed studio booking terms, hours, and arrival notes are published here as they are configured by The Cuteticle Co.
                  </p>
                </div>
              </>
            )}

            <div className="border-t border-gold/20 pt-6">
              <Link href="/book" className="btn-primary">
                Book Your Appointment <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </Reveal>
      </section>
    </SiteLayout>
  );
}
