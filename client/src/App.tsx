import { Switch, Route, Redirect, useLocation } from "wouter";
import { lazy, Suspense } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/ThemeProvider";
import { VoiceCallProvider, useVoiceCall } from "@/contexts/VoiceCallContext";
import VoiceOrb from "@/components/VoiceOrb";
import EmailVerificationGate from "@/components/EmailVerificationGate";
import UpdateAvailableBanner from "@/components/UpdateAvailableBanner";
import OfflineStatusBanner from "@/components/OfflineStatusBanner";
import { useAuth } from "@/hooks/useAuth";
import HeyLenoryButton from "@/components/HeyLenoryButton";
const Landing = lazy(() => import("@/pages/Landing"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const AdvancedDashboard = lazy(() => import("@/pages/AdvancedDashboard"));
const AdvancedChat = lazy(() => import("@/pages/AdvancedChat"));
const Chat = lazy(() => import("@/pages/Chat"));
const Artifacts = lazy(() => import("@/pages/Artifacts"));
const ProjectWorkspace = lazy(() => import("@/pages/ProjectWorkspace"));
const MemoryPanel = lazy(() => import("@/pages/MemoryPanel"));
const StudyPlans = lazy(() => import("@/pages/StudyPlans"));
const Pricing = lazy(() => import("@/pages/Pricing"));
const SettingsPanel = lazy(() => import("@/pages/SettingsPanel"));
const AppUpdate = lazy(() => import("@/pages/AppUpdate"));
const Capabilities = lazy(() => import("@/pages/Capabilities"));
const ActionsConfig = lazy(() => import("@/pages/ActionsConfig"));
const AudioSystem = lazy(() => import("@/pages/AudioSystem"));
const AgentsPanel = lazy(() => import("@/pages/AgentsPanel"));
const LiveSession = lazy(() => import("@/pages/LiveSession"));
const Courses = lazy(() => import("@/pages/Courses"));
const Marketplace = lazy(() => import("@/pages/Marketplace"));
const Exams = lazy(() => import("@/pages/Exams"));
const WebsiteGenerator = lazy(() => import("@/pages/WebsiteGenerator"));
const WebsiteBuilder = lazy(() => import("@/pages/WebsiteBuilder"));
const WebsiteEditor = lazy(() => import("@/pages/WebsiteEditor"));
const WebsiteDeploy = lazy(() => import("@/pages/WebsiteDeploy"));
const WebsiteTemplates = lazy(() => import("@/pages/WebsiteTemplates"));
const ViewWebsite = lazy(() => import("@/pages/ViewWebsite"));
const WebsiteMenu = lazy(() => import("@/pages/WebsiteMenu"));
const WebsiteLearn = lazy(() => import("@/pages/WebsiteLearn"));
const WebsiteDebug = lazy(() => import("@/pages/WebsiteDebug"));
const Notifications = lazy(() => import("@/pages/Notifications"));
const LiveAI = lazy(() => import("@/pages/LiveAI"));
import LaneNoticeCard from "@/components/LaneNoticeCard";
const CBTMode = lazy(() => import("@/pages/CBTMode"));
const GeneratedLessons = lazy(() => import("@/pages/GeneratedLessons"));
const AdminDashboard = lazy(() => import("@/pages/AdminDashboard"));
const AuthCallback = lazy(() => import("@/pages/AuthCallback"));
const Notes = lazy(() => import("@/pages/Notes"));
const SharedFolder = lazy(() => import("@/pages/SharedFolder"));
const Languages = lazy(() => import("@/pages/Languages"));
const Login = lazy(() => import("@/pages/Login"));
const Signup = lazy(() => import("@/pages/Signup"));
const VoiceGallery = lazy(() => import("@/pages/VoiceGallery"));
const OfflineLibrary = lazy(() => import("@/pages/OfflineLibrary"));

// ─── NEW IMPORTS FOR LEARN TO CODE ──────────────────────────────
const LearnDashboard = lazy(() => import("./pages/LearnDashboard"));
const LearnEditor = lazy(() => import("./pages/LearnEditor"));
const EngineeringAgent = lazy(() => import("@/pages/admin/EngineeringAgent"));
const ComplaintsPage = lazy(() => import("@/pages/admin/ComplaintsPage"));
const HistoryPage = lazy(() => import("@/pages/admin/HistoryPage"));

function RouteLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <p className="text-sm text-muted-foreground">Loading LENORY...</p>
    </div>
  );
}

function Router() {
  const { isAuthenticated, isEmailVerified, isLoading } = useAuth();
  const [location] = useLocation();

  // Show loading state while checking auth
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <img src="/favicon.png" alt="LENORY" className="h-16 w-16 object-contain animate-pulse" />
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  // Signed-in users must verify their email before accessing protected routes.
  if (isAuthenticated && !isEmailVerified && location.split('?')[0] !== "/auth/callback") {
    return <EmailVerificationGate />;
  }

  // Not authenticated - show public routes (including shared notebook previews)
  if (!isAuthenticated) {
    return (
      <Suspense fallback={<RouteLoading />}>
      <Switch>
        <Route path="/auth/callback" component={AuthCallback} />
        <Route path="/login" component={Login} />
        <Route path="/signup" component={Signup} />
        <Route path="/pricing" component={Pricing} />
        <Route path="/shared/:code" component={SharedFolder} />
        <Route path="/notes/shared/:code" component={SharedFolder} />
        <Route path="/" component={Landing} />
        <Route>
          <Redirect to="/" />
        </Route>
      </Switch>
      </Suspense>
    );
  }

  // Authenticated - show all app routes
  return (
    <Suspense fallback={<RouteLoading />}>
    <Switch>
      <Route path="/auth/callback" component={AuthCallback} />
      <Route path="/login">
        <Redirect to="/dashboard" />
      </Route>
      <Route path="/signup">
        <Redirect to="/dashboard" />
      </Route>
      <Route path="/" component={AdvancedDashboard} />
      <Route path="/dashboard" component={AdvancedDashboard} />
      <Route path="/admin" component={AdminDashboard} />
      <Route path="/old-dashboard" component={Dashboard} />
      <Route path="/chat" component={Chat} />
      <Route path="/artifacts" component={Artifacts} />
      <Route path="/advanced-chat" component={AdvancedChat} />
      <Route path="/workspace" component={ProjectWorkspace} />
      <Route path="/project-workspace" component={ProjectWorkspace} />
      <Route path="/memory" component={MemoryPanel} />
      <Route path="/study-plans" component={StudyPlans} />
      <Route path="/notes" component={Notes} />
      {/* Alias — AdvancedDashboard's Knowledge Base tile used to link here
          before that route existed, which is why the button didn't open
          anything. Keeping this alias too in case anything else (bookmarks,
          old links) still points at /knowledge-base. */}
      <Route path="/knowledge-base" component={Notes} />
      <Route path="/shared/:code" component={SharedFolder} />
      <Route path="/notes/shared/:code" component={SharedFolder} />
      <Route path="/languages" component={Languages} />
      <Route path="/pricing" component={Pricing} />
      <Route path="/settings" component={SettingsPanel} />
      <Route path="/settings/app-update" component={AppUpdate} />
      <Route path="/capabilities" component={Capabilities} />
      <Route path="/capabilities/actions" component={ActionsConfig} />
      <Route path="/audio" component={AudioSystem} />
      <Route path="/agents" component={AgentsPanel} />
      <Route path="/website-generator" component={WebsiteGenerator} />
      <Route path="/website-builder" component={WebsiteBuilder} />
      <Route path="/website-builder/search" component={WebsiteBuilder} />
      <Route path="/website-builder/apps" component={WebsiteBuilder} />
      <Route path="/website-builder/launchpad" component={WebsiteBuilder} />
      <Route path="/website-builder/partners" component={WebsiteBuilder} />
      <Route path="/website-templates" component={WebsiteTemplates} />
      <Route path="/website-editor/:id" component={WebsiteEditor} />
      <Route path="/website-deploy" component={WebsiteDeploy} />
      <Route path="/website-menu" component={WebsiteMenu} />
      <Route path="/website-learn/:id" component={WebsiteLearn} />
      <Route path="/website-debug/:id" component={WebsiteDebug} />
      <Route path="/view/:id" component={ViewWebsite} />
      <Route path="/live-session" component={LiveSession} />
      <Route path="/live-session/:id" component={LiveSession} />
      <Route path="/generated-lessons" component={GeneratedLessons} />
      <Route path="/courses" component={Courses} />
      <Route path="/marketplace" component={Marketplace} />
      <Route path="/exams" component={Exams} />
      <Route path="/cbt-mode" component={CBTMode} />
      <Route path="/notifications" component={Notifications} />
      <Route path="/live-ai" component={LiveAI} />
      <Route path="/voice-gallery" component={VoiceGallery} />
      <Route path="/offline-library" component={OfflineLibrary} />

      {/* ─── NEW LEARN TO CODE ROUTES ────────────────────────────── */}
      <Route path="/learn" component={LearnDashboard} />
      <Route path="/learn/path/:pathId" component={LearnEditor} />

{/* ─── ADMIN ENGINEERING ROUTES ────────────────────────────── */}
<Route path="/admin/engineering" component={EngineeringAgent} />
<Route path="/admin/complaints" component={ComplaintsPage} />
<Route path="/admin/history" component={HistoryPage} />

      {/* Catch-all redirect */}
      <Route>
        <Redirect to="/dashboard" />
      </Route>
    </Switch>
    </Suspense>
  );
}

function GlobalVoiceButton() {
  const { isAuthenticated, isEmailVerified } = useAuth();
  const [, navigate] = useLocation();
  const voice = useVoiceCall();
  if (!isAuthenticated || !isEmailVerified) return null;
  return (
    <HeyLenoryButton
      wakeSuspended={voice.status === "connecting" || voice.status === "active"}
      onWakeWord={() => {
        if (voice.status !== "idle" && voice.status !== "error") return;
        navigate("/live-ai");
        void voice.startVoiceCall({});
      }}
      onTranscript={(text) => {
        navigate(`/chat?voice=${encodeURIComponent(text)}`);
      }}
    />
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider>
          {/* VoiceCallProvider sits ABOVE the router — mounted once, never
              torn down by route changes, so a live voice call now genuinely
              survives navigating to a different chat session or page,
              instead of dying when the page that started it unmounts. */}
          <VoiceCallProvider>
            <Toaster />
            <LaneNoticeCard />
            <Router />
            <GlobalVoiceButton />
            <VoiceOrb />
            <UpdateAvailableBanner />
            <OfflineStatusBanner />
          </VoiceCallProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
