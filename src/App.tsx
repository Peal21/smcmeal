import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { lazy, Suspense } from "react";
import { ThemeProvider } from "next-themes";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import ViewAs from "./pages/ViewAs";
import NotFound from "./pages/NotFound";
import ScrollProgress from "./components/ScrollProgress";
import ScrollFX from "./components/ScrollFX";
import VictoryDayBanner from "./components/VictoryDayBanner";
import SmcAiChat from "./components/SmcAiChat";
import PwaInstallPrompt from "./components/PwaInstallPrompt";
import CongratsDialog from "./components/CongratsDialog";

const ResetPassword = lazy(() => import("./pages/ResetPassword"));

const queryClient = new QueryClient();

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-canvas" role="status" aria-label="লোড হচ্ছে">
      {/* Skeleton of the dashboard shell: header bar + 3 grey blocks */}
      <div className="h-14 border-b border-hairline bg-canvas/80">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <div className="skeleton h-9 w-9 shrink-0" aria-hidden="true" />
          <div className="skeleton h-4 w-44" aria-hidden="true" />
          <div className="skeleton ml-auto h-8 w-8" aria-hidden="true" />
        </div>
      </div>
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
        <div className="skeleton h-40 w-full" aria-hidden="true" />
        <div className="grid grid-cols-2 gap-4">
          <div className="skeleton h-24 w-full" aria-hidden="true" />
          <div className="skeleton h-24 w-full" aria-hidden="true" />
        </div>
      </div>
      <span className="sr-only">লোড হচ্ছে...</span>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
}

function AuthRoute() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  // Allow recovery hash to be processed by Supabase on the Auth page
  const hash = window.location.hash;
  if (hash && hash.includes('type=recovery')) {
    return <Auth />;
  }
  if (user) return <Navigate to="/" replace />;
  return <Auth />;
}

function AiChatGate() {
  const { pathname } = useLocation();
  if (pathname === "/view") return null;
  return <SmcAiChat />;
}

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <CongratsDialog />
          <PwaInstallPrompt />
          <BrowserRouter>
            {/* Scroll progress bar (dynamic v3) — pinned to the very top on every page */}
            <ScrollProgress />
            {/* Global scroll spectacle: auto-reveal cards/sections + scroll-linked vars */}
            <ScrollFX />
            {/* মহান বিজয় দিবস banner — date-gated 15–16 Dec 2026 (Asia/Dhaka) */}
            <VictoryDayBanner />
            {/* SMC AI free assistant (logged-in; /view renders its own view-only copy) */}
            <AiChatGate />
            {/* Recovery links are handled in AuthRoute */}
            <Suspense fallback={<LoadingScreen />}>
              <Routes>
                <Route path="/auth" element={<AuthRoute />} />
                {/* Guest "View as" read-only preview — no login, demo data, no writes */}
                <Route path="/view" element={<ViewAs />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  </ThemeProvider>
);

export default App;
