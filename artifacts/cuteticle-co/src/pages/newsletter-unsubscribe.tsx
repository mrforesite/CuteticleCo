import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { CheckCircle2, MailX } from "lucide-react";
import { useUnsubscribeNewsletter } from "@workspace/api-client-react";
import { SiteLayout } from "@/components/site-layout";

export default function NewsletterUnsubscribePage() {
  const { token } = useParams<{ token: string }>();
  const unsubscribe = useUnsubscribeNewsletter();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    unsubscribe.mutate(
      { token },
      {
        onSuccess: () => setDone(true),
        onError: () =>
          setError(
            "We could not find an active subscription for this link. You may already be unsubscribed.",
          ),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <SiteLayout>
      <section className="mx-auto max-w-xl px-6 py-24 text-center">
        <div className="rounded-[2rem] border border-gold/30 bg-white p-10 shadow-sm">
          {done ? (
            <>
              <CheckCircle2 className="mx-auto text-gold" size={36} />
              <p className="eyebrow mt-5">Preferences Updated</p>
              <h1 className="mt-2 font-serif text-3xl text-espresso">
                You have been unsubscribed.
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-espresso/70">
                You will no longer receive promotional emails or studio updates
                from The Cuteticle Co. Transactional emails for any active
                appointments are unaffected.
              </p>
            </>
          ) : error ? (
            <>
              <MailX className="mx-auto text-taupe" size={36} />
              <h1 className="mt-4 font-serif text-3xl text-espresso">
                Subscription not found
              </h1>
              <p className="mt-3 text-sm text-espresso/70">{error}</p>
            </>
          ) : (
            <p className="text-sm text-espresso/65">
              Updating your email preferences...
            </p>
          )}
          <div className="mt-8">
            <Link href="/" className="btn-primary">
              Return to The Cuteticle Co.
            </Link>
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}
