import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { Show, useClerk, useUser } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Bell,
  CalendarClock,
  CalendarDays,
  CreditCard,
  ExternalLink,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Mail,
  Palette,
  Scissors,
  Settings,
  Users,
} from "lucide-react";
import {
  useGetAuthStatus,
  getGetAuthStatusQueryKey,
  useClaimStudioAdmin,
} from "@workspace/api-client-react";
import { Wordmark } from "@/components/site-layout";
import { BASE, img } from "@/lib/site";
import { AdminOverview } from "@/components/admin-overview";
import { AdminAppointmentsSection } from "@/components/admin-appointments";
import { AdminServicesCatalogue } from "@/components/admin-services";
import { AdminAvailabilitySection } from "@/components/admin-availability";
import { AdminClientsSection } from "@/components/admin-clients";
import { AdminPaymentsSection } from "@/components/admin-payments";
import { AdminWebsiteContentSection } from "@/components/admin-content";
import { AdminCommunicationsSection } from "@/components/admin-communications";
import { AdminReportsSection } from "@/components/admin-reports";
import { InquiriesSection, SettingsSection } from "./admin-sections";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "appointments", label: "Appointments", icon: CalendarDays },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "services", label: "Services & Pricing", icon: Scissors },
  { id: "availability", label: "Availability", icon: CalendarClock },
  { id: "clients", label: "Clients", icon: Users },
  { id: "communications", label: "Communications", icon: Bell },
  { id: "content", label: "Website Content", icon: Palette },
  { id: "enquiries", label: "Enquiries", icon: Mail },
  { id: "settings", label: "Business Settings", icon: Settings },
  { id: "reports", label: "Reports", icon: BarChart3 },
];

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-ivory px-5 py-16">
      <img
        src={img("studio.jpg")}
        alt=""
        className="absolute inset-0 h-full w-full object-cover opacity-[0.12]"
      />
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7 }}
        className="relative w-full max-w-md rounded-[2rem] border border-gold/30 bg-white/95 p-9 text-center shadow-lg backdrop-blur"
      >
        <div className="flex justify-center">
          <Wordmark />
        </div>
        <div className="gold-rule mx-auto my-7 w-20" />
        {children}
      </motion.div>
    </div>
  );
}

function SignOutButton({ className = "btn-ghost" }: { className?: string }) {
  const { signOut } = useClerk();
  return (
    <button
      type="button"
      className={className}
      onClick={() => signOut({ redirectUrl: BASE || "/" })}
      data-testid="button-sign-out"
    >
      <LogOut size={14} /> Sign out
    </button>
  );
}

function Gate() {
  const { data: auth, isLoading, isError, refetch } = useGetAuthStatus();
  const claim = useClaimStudioAdmin();
  const qc = useQueryClient();
  if (isLoading)
    return (
      <Shell>
        <div className="mx-auto h-6 w-40 animate-pulse rounded bg-linen" />
      </Shell>
    );
  if (isError || !auth)
    return (
      <Shell>
        <p className="text-espresso/70">We could not verify your access.</p>
        <button
          type="button"
          className="btn-ghost mt-6"
          onClick={() => refetch()}
        >
          Try again
        </button>
      </Shell>
    );
  if (auth.isAdmin) return <Dashboard email={auth.email ?? null} />;
  if (!auth.hasAnyAdmin) {
    return (
      <Shell>
        <KeyRound className="mx-auto text-gold" size={26} />
        <h1 className="mt-4 text-3xl text-espresso">Welcome, Diana.</h1>
        <p className="mt-3 text-sm leading-relaxed text-espresso/65">
          Your studio has no administrator yet. Complete this one-time setup to
          claim secure administrator access to The Cuteticle Co.
        </p>
        <button
          type="button"
          className="btn-primary mt-8 w-full"
          disabled={claim.isPending}
          onClick={() =>
            claim.mutate(undefined, {
              onSuccess: (s) => qc.setQueryData(getGetAuthStatusQueryKey(), s),
            })
          }
          data-testid="button-claim-admin"
        >
          {claim.isPending ? "Claiming..." : "Claim Studio Admin Access"}
        </button>
        {claim.isError && (
          <p className="mt-3 text-sm text-destructive">
            Could not claim access. Please try again.
          </p>
        )}
      </Shell>
    );
  }
  return (
    <Shell>
      <Lock className="mx-auto text-gold" size={24} />
      <h1 className="mt-4 text-3xl text-espresso">Access restricted</h1>
      <p className="mt-3 text-sm text-espresso/65">
        This studio workspace is reserved for its authorised administrator.{" "}
        {auth.email && <>You are signed in as {auth.email}.</>}
      </p>
      <div className="mt-8 flex flex-col gap-3">
        <SignOutButton />
        <Link href="/" className="text-sm text-taupe hover:text-espresso">
          Return to the studio site
        </Link>
      </div>
    </Shell>
  );
}

function Dashboard({ email }: { email: string | null }) {
  const [tab, setTab] = useState("overview");
  const { user } = useUser();
  const name = user?.firstName ?? "Diana";

  return (
    <div className="min-h-[100dvh] bg-ivory">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-gold/20 bg-linen/60 px-5 py-7 lg:flex">
        <Link href="/" data-testid="link-admin-home">
          <Wordmark />
        </Link>
        <p className="eyebrow mt-2 !text-[0.6rem]">Studio workspace</p>
        <nav className="mt-8 space-y-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                tab === t.id
                  ? "font-medium text-espresso"
                  : "text-espresso/60 hover:text-espresso"
              }`}
              data-testid={`tab-${t.id}`}
            >
              {tab === t.id && (
                <motion.span
                  layoutId="admin-tab"
                  className="absolute inset-0 rounded-xl border border-gold/30 bg-white"
                />
              )}
              <t.icon size={16} className="relative text-gold" />
              <span className="relative">{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="mt-auto space-y-3 border-t border-gold/20 pt-5">
          <p className="truncate text-xs text-espresso/50">{email}</p>
          <Link
            href="/"
            className="flex items-center gap-2 text-sm text-espresso/70 hover:text-espresso"
            data-testid="link-view-site"
          >
            <ExternalLink size={14} /> View public site
          </Link>
          <SignOutButton className="flex items-center gap-2 text-sm text-espresso/70 hover:text-espresso" />
        </div>
      </aside>

      <div className="lg:pl-64">
        {/* Mobile-friendly sticky top navigation */}
        <header className="sticky top-0 z-30 border-b border-gold/20 bg-ivory/95 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between px-5 py-3.5">
            <Wordmark />
            <div className="flex items-center gap-3">
              <Link
                href="/"
                className="text-xs uppercase tracking-wider text-taupe hover:text-espresso"
              >
                Site
              </Link>
              <SignOutButton className="inline-flex items-center gap-1 text-xs text-espresso/65" />
            </div>
          </div>
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-5 pb-3">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className="chip shrink-0 inline-flex items-center gap-1.5"
                data-active={tab === t.id}
                onClick={() => setTab(t.id)}
              >
                <t.icon size={12} /> {t.label}
              </button>
            ))}
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-5 py-8 md:px-10 md:py-10">
          <p className="eyebrow">Studio Administration</p>
          <h1 className="mt-2 font-serif text-4xl text-espresso md:text-5xl">
            Hello, <em className="text-gold">{name}.</em>
          </h1>
          <div className="mt-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={tab}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
              >
                {tab === "overview" && <AdminOverview go={setTab} />}
                {tab === "appointments" && <AdminAppointmentsSection />}
                {tab === "payments" && <AdminPaymentsSection />}
                {tab === "services" && <AdminServicesCatalogue />}
                {tab === "availability" && <AdminAvailabilitySection />}
                {tab === "clients" && <AdminClientsSection />}
                {tab === "communications" && <AdminCommunicationsSection />}
                {tab === "content" && <AdminWebsiteContentSection />}
                {tab === "enquiries" && <InquiriesSection />}
                {tab === "settings" && <SettingsSection />}
                {tab === "reports" && <AdminReportsSection />}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function Admin() {
  return (
    <>
      <Show when="signed-out">
        <Shell>
          <p className="eyebrow">Studio admin</p>
          <h1 className="mt-3 text-3xl text-espresso">Sign in to manage</h1>
          <p className="mt-3 text-sm leading-relaxed text-espresso/65">
            Sign in with your authorised administrator account to manage
            appointments, services, clients, website content, and reports.
          </p>
          <Link
            href="/sign-in"
            className="btn-primary mt-8 w-full justify-center"
            data-testid="button-admin-sign-in"
          >
            Sign in
          </Link>
          <Link
            href="/"
            className="mt-5 inline-block text-xs tracking-[0.2em] uppercase text-taupe hover:text-espresso"
          >
            Back to website
          </Link>
        </Shell>
      </Show>
      <Show when="signed-in">
        <Gate />
      </Show>
    </>
  );
}
