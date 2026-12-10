import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { ClerkProvider, SignIn, SignUp, useClerk } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Route, Switch, useLocation, Router as WouterRouter, Link } from "wouter";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Home from "@/pages/home";

const About = lazy(() => import("@/pages/about"));
const Services = lazy(() => import("@/pages/services"));
const Gallery = lazy(() => import("@/pages/gallery"));
const Contact = lazy(() => import("@/pages/contact"));
const Faq = lazy(() => import("@/pages/faq"));
const Book = lazy(() => import("@/pages/book"));
const PaymentResultPage = lazy(() => import("@/pages/payment-result"));
const ManageBooking = lazy(() => import("@/pages/manage-booking"));
const NewsletterUnsubscribePage = lazy(
  () => import("@/pages/newsletter-unsubscribe"),
);
const Admin = lazy(() => import("@/pages/admin"));
const NotFound = lazy(() => import("@/pages/not-found"));
const BookingPolicy = lazy(() =>
  import("@/pages/policies").then((m) => ({ default: m.BookingPolicy })),
);
const PrivacyPolicy = lazy(() =>
  import("@/pages/policies").then((m) => ({ default: m.PrivacyPolicy })),
);

function RouteFallback() {
  return (
    <div
      className="flex min-h-[60dvh] items-center justify-center bg-ivory"
      aria-busy="true"
      aria-label="Loading page"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
    </div>
  );
}

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } } });

const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

if (!clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env file");
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#342B29",
    colorForeground: "#342B29",
    colorMutedForeground: "#6b5d58",
    colorDanger: "#b0413e",
    colorBackground: "#FFFFFF",
    colorInput: "#FFFFFF",
    colorInputForeground: "#342B29",
    colorNeutral: "#342B29",
    fontFamily: "'DM Sans', sans-serif",
    borderRadius: "0.75rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-white rounded-[1.75rem] w-[440px] max-w-full overflow-hidden border border-[#C5A059]/30 shadow-[0_30px_60px_-30px_rgba(52,43,41,0.25)]",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "font-['Playfair_Display'] !text-[1.75rem] !font-normal text-[#342B29]",
    headerSubtitle: "text-[#6b5d58]",
    socialButtonsBlockButtonText: "text-[#342B29] font-medium",
    formFieldLabel: "text-[#342B29] text-xs uppercase tracking-[0.08em]",
    footerActionLink: "text-[#9a7a3c] font-medium",
    footerActionText: "text-[#6b5d58]",
    dividerText: "text-[#6b5d58]",
    identityPreviewEditButton: "text-[#9a7a3c]",
    formFieldSuccessText: "text-[#3f5a3a]",
    alertText: "text-[#342B29]",
    logoBox: "flex justify-center h-14",
    logoImage: "h-14 w-14",
    socialButtonsBlockButton: "border border-[#e6ddd3] bg-white rounded-full",
    formButtonPrimary: "bg-[#342B29] text-[#FAF7F2] rounded-full uppercase tracking-[0.1em] text-xs py-3",
    formFieldInput: "border border-[#e2d8cd] bg-white text-[#342B29] rounded-xl",
    footerAction: "bg-[#FAF7F2] py-4",
    dividerLine: "bg-[#e6ddd3]",
    alert: "bg-[#EAD4D5]/40 border border-[#EAD4D5]",
    otpCodeFieldInput: "border border-[#e2d8cd] text-[#342B29]",
    formFieldRow: "mb-1",
    main: "gap-5",
  },
};

function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-ivory px-4 py-12">
      <img src={`${basePath}/images/hero.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-[0.14]" />
      <div className="relative w-full">{children}</div>
      <Link href="/" className="relative mt-8 text-xs uppercase tracking-[0.2em] text-espresso/60 hover:text-espresso">Return to The Cuteticle Co.</Link>
    </div>
  );
}

function SignInPage() {
  return (
    <AuthFrame>
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} forceRedirectUrl={`${basePath}/admin`} />
    </AuthFrame>
  );
}

function SignUpPage() {
  return (
    <AuthFrame>
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} forceRedirectUrl={`${basePath}/admin`} />
    </AuthFrame>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return () => {
      if (typeof unsubscribe === "function") {
        unsubscribe();
      }
    };
  }, [addListener, qc]);

  return null;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: "Studio sign in", subtitle: "Welcome back to The Cuteticle Co." } },
        signUp: { start: { title: "Create your studio account", subtitle: "For The Cuteticle Co. studio team" } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <RoutedErrorBoundary>
            <MotionConfig reducedMotion="user">
              <Suspense fallback={<RouteFallback />}>
                <Switch>
                  <Route path="/" component={Home} />
                  <Route path="/about" component={About} />
                  <Route path="/services" component={Services} />
                  <Route path="/gallery" component={Gallery} />
                  <Route path="/faq" component={Faq} />
                  <Route path="/contact" component={Contact} />
                  <Route path="/book" component={Book} />
                  <Route
                    path="/book/payment-result"
                    component={PaymentResultPage}
                  />
                  <Route path="/booking/:token" component={ManageBooking} />
                  <Route
                    path="/newsletter/unsubscribe/:token"
                    component={NewsletterUnsubscribePage}
                  />
                  <Route path="/privacy-policy" component={PrivacyPolicy} />
                  <Route path="/booking-policy" component={BookingPolicy} />
                  <Route path="/admin" component={Admin} />
                  <Route path="/sign-in/*?" component={SignInPage} />
                  <Route path="/sign-up/*?" component={SignUpPage} />
                  <Route component={NotFound} />
                </Switch>
              </Suspense>
            </MotionConfig>
          </RoutedErrorBoundary>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
