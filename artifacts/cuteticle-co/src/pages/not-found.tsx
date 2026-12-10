import { Link } from "wouter";
import { SiteLayout } from "@/components/site-layout";

export default function NotFound() {
  return (
    <SiteLayout>
      <section className="mx-auto max-w-xl px-6 py-32 text-center">
        <p className="eyebrow">Page not found</p>
        <h1 className="mt-5 text-5xl text-espresso">This page has <em className="text-gold">wandered off.</em></h1>
        <p className="mt-4 text-espresso/65">Let us take you somewhere lovelier.</p>
        <Link href="/" className="btn-primary mt-10" data-testid="link-404-home">Back to home</Link>
      </section>
    </SiteLayout>
  );
}
