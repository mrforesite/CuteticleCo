import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearch } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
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
  ShieldCheck,
  Users,
} from "lucide-react";
import { Wordmark } from "@/components/site-layout";
import { BASE, img } from "@/lib/site";
import { setCsrfToken } from "@/lib/session-csrf";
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

interface SessionMe {
  isAuthenticated: boolean;
  isAdmin: boolean;
  hasAnyAdmin: boolean;
  email: string | null;
  displayName: string | null;
  totpEnabled: boolean;
  csrfToken: string;
}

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

export default function AdminSessionPage() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const resetToken = params.get("resetToken") || "";

  const [me, setMe] = useState<SessionMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("overview");

  // Login form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Password reset state
  const [resetMode, setResetMode] = useState<"none" | "request" | "confirm">(
    resetToken ? "confirm" : "none",
  );
  const [resetEmail, setResetEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const loadMe = async () => {
    try {
      const res = await fetch(`${BASE}/api/auth/me`, {
        credentials: "same-origin",
      });
      if (res.ok) {
        const json = (await res.json()) as SessionMe;
        setCsrfToken(json.csrfToken || null);
        setMe(json);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMe();
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setAuthError(null);
    try {
      const res = await fetch(`${BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(needsTotp ? { totpCode: totpCode.trim() } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        authenticated?: boolean;
        csrfToken?: string;
        requiresTotp?: boolean;
        error?: string;
      };
      if (!res.ok) {
        if (json.requiresTotp) setNeedsTotp(true);
        setAuthError(json.error || "Sign-in failed.");
        return;
      }
      if (json.csrfToken) setCsrfToken(json.csrfToken);
      await loadMe();
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch(`${BASE}/api/auth/logout`, {
      method: "POST",
      credentials: "same-origin",
    });
    setCsrfToken(null);
    await loadMe();
  };

  const handleRequestReset = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResetNotice(null);
    try {
      const res = await fetch(`${BASE}/api/auth/password-reset/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resetEmail.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string };
      setResetNotice(
        json.message || "If an admin account matches, a reset link was sent.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReset = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setAuthError(null);
    try {
      const res = await fetch(`${BASE}/api/auth/password-reset/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setAuthError(json.error || "Could not reset password.");
        return;
      }
      setResetNotice("Password updated. You may now sign in.");
      setResetMode("none");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-ivory">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
      </div>
    );
  }

  if (!me?.isAdmin) {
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
          className="relative w-full max-w-md rounded-[2rem] border border-gold/30 bg-white/95 p-9 shadow-lg backdrop-blur"
        >
          <div className="flex justify-center">
            <Wordmark />
          </div>
          <div className="gold-rule mx-auto my-6 w-20" />

          {resetMode === "confirm" ? (
            <form onSubmit={handleConfirmReset} className="space-y-4">
              <div className="text-center">
                <KeyRound className="mx-auto text-gold" size={24} />
                <h1 className="mt-3 font-serif text-2xl text-espresso">
                  Set New Password
                </h1>
              </div>
              <div>
                <label className="field-label">New password (min 12 chars)</label>
                <input
                  type="password"
                  required
                  minLength={12}
                  className="field"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              {authError && (
                <p className="text-xs text-destructive">{authError}</p>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary w-full justify-center"
              >
                {submitting ? "Updating..." : "Update Password"}
              </button>
            </form>
          ) : resetMode === "request" ? (
            <form onSubmit={handleRequestReset} className="space-y-4">
              <div className="text-center">
                <KeyRound className="mx-auto text-gold" size={24} />
                <h1 className="mt-3 font-serif text-2xl text-espresso">
                  Reset Password
                </h1>
              </div>
              <div>
                <label className="field-label">Administrator email</label>
                <input
                  type="email"
                  required
                  className="field"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                />
              </div>
              {resetNotice && (
                <p className="text-xs text-espresso/80">{resetNotice}</p>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary w-full justify-center"
              >
                Send Reset Link
              </button>
              <button
                type="button"
                onClick={() => setResetMode("none")}
                className="block w-full text-center text-xs text-taupe hover:text-espresso"
              >
                Back to Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="text-center">
                <Lock className="mx-auto text-gold" size={22} />
                <p className="eyebrow mt-3">Studio Admin</p>
                <h1 className="mt-1 font-serif text-3xl text-espresso">
                  Sign in to manage
                </h1>
              </div>

              {resetNotice && (
                <p className="rounded-xl bg-blush/30 p-3 text-center text-xs text-espresso">
                  {resetNotice}
                </p>
              )}

              <div>
                <label htmlFor="admin-email" className="field-label">
                  Email address
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="email"
                  className="field"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="admin-password" className="field-label">
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  className="field"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              {needsTotp && (
                <div>
                  <label htmlFor="admin-totp" className="field-label">
                    6-digit 2FA code
                  </label>
                  <input
                    id="admin-totp"
                    type="text"
                    inputMode="numeric"
                    required
                    className="field"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                  />
                </div>
              )}

              {authError && (
                <p className="text-xs text-destructive">{authError}</p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="btn-primary w-full justify-center"
              >
                {submitting ? "Signing in..." : "Sign in"}
              </button>

              <div className="flex items-center justify-between pt-2 text-xs text-taupe">
                <button
                  type="button"
                  onClick={() => setResetMode("request")}
                  className="hover:text-espresso"
                >
                  Forgot password?
                </button>
                <Link href="/" className="hover:text-espresso">
                  Back to website
                </Link>
              </div>
            </form>
          )}
        </motion.div>
      </div>
    );
  }

  const name = me.displayName?.split(/\s+/)[0] || "Diana";

  return (
    <div className="min-h-[100dvh] bg-ivory">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-gold/20 bg-linen/60 px-5 py-7 lg:flex">
        <Link href="/">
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
          <p className="truncate text-xs text-espresso/50">
            {me.email}{" "}
            {me.totpEnabled && (
              <ShieldCheck size={12} className="inline text-gold" />
            )}
          </p>
          <Link
            href="/"
            className="flex items-center gap-2 text-sm text-espresso/70 hover:text-espresso"
          >
            <ExternalLink size={14} /> View public site
          </Link>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center gap-2 text-sm text-espresso/70 hover:text-espresso"
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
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
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1 text-xs text-espresso/65"
              >
                <LogOut size={12} /> Sign out
              </button>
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
