import { lazy, Suspense, type ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Switch, useLocation, Router as WouterRouter } from "wouter";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { installSessionCsrfFetchInterceptor } from "@/lib/session-csrf";
import Home from "@/pages/home";

const IS_SESSION_AUTH = import.meta.env.VITE_AUTH_MODE === "session";
if (IS_SESSION_AUTH) {
  installSessionCsrfFetchInterceptor();
}

const ClerkProviderWithRoutes = lazy(() => import("@/clerk-app"));
const AdminSession = lazy(() => import("@/pages/admin-session"));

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

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false },
  },
});

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function SessionAppRoutes() {
  return (
    <QueryClientProvider client={queryClient}>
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
                <Route path="/book/payment-result" component={PaymentResultPage} />
                <Route path="/booking/:token" component={ManageBooking} />
                <Route
                  path="/newsletter/unsubscribe/:token"
                  component={NewsletterUnsubscribePage}
                />
                <Route path="/privacy-policy" component={PrivacyPolicy} />
                <Route path="/booking-policy" component={BookingPolicy} />
                <Route path="/admin" component={AdminSession} />
                <Route path="/sign-in/*?" component={AdminSession} />
                <Route component={NotFound} />
              </Switch>
            </Suspense>
          </MotionConfig>
        </RoutedErrorBoundary>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      {IS_SESSION_AUTH ? (
        <SessionAppRoutes />
      ) : (
        <Suspense fallback={<RouteFallback />}>
          <ClerkProviderWithRoutes queryClient={queryClient} />
        </Suspense>
      )}
    </WouterRouter>
  );
}

export default App;
