import { lazy, Suspense } from 'react';
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, Navigate, Outlet } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { ThemeProvider } from '@/lib/theme';
import { FederationLocaleProvider } from '@pr-federation/react';
import { HUB_DEFAULT_LOCALE, HUB_REPO, messages } from '@/i18n';
import { appParams } from '@/lib/app-params';
import ProtectedRoute from '@/components/ProtectedRoute';
import ScrollToTop from './components/ScrollToTop';
import AppLayout from '@/components/layout/AppLayout';
import RouteFallback from '@/components/shared/RouteFallback';
import ErrorBoundary from '@/components/ErrorBoundary';

// Routes are code-split so heavy per-page deps (Leaflet, Recharts, jsPDF) load
// only when their page is visited, not in the initial bundle. The app shell
// (layout, nav, auth guard) stays eager.
const Login = lazy(() => import('@/pages/Login'));
const Register = lazy(() => import('@/pages/Register'));
const ForgotPassword = lazy(() => import('@/pages/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/ResetPassword'));
const Programs = lazy(() => import('@/pages/Programs'));
const Cases = lazy(() => import('@/pages/Cases'));
const Sources = lazy(() => import('@/pages/Sources'));
const SourceMonitor = lazy(() => import('@/pages/SourceMonitor'));
const SourceMonitorDetail = lazy(() => import('@/pages/SourceMonitorDetail'));
const Tasks = lazy(() => import('@/pages/Tasks'));
const Gates = lazy(() => import('@/pages/Gates'));
const Integrations = lazy(() => import('@/pages/Integrations'));
const ExportsPage = lazy(() => import('@/pages/Exports'));
const Manifest = lazy(() => import('@/pages/Manifest'));
const Spiderweb = lazy(() => import('@/pages/Spiderweb'));
const Ovnis = lazy(() => import('@/pages/Ovnis'));
const AguaYLuz = lazy(() => import('@/pages/AguaYLuz'));
const MoneySweep = lazy(() => import('@/pages/MoneySweep'));
const Skywatcher = lazy(() => import('@/pages/Skywatcher'));
const Centinelas = lazy(() => import('@/pages/Centinelas'));
const ModuleReadiness = lazy(() => import('@/pages/ModuleReadiness'));
const TransitionAudit = lazy(() => import('@/pages/TransitionAudit'));
const FederationCrossoverWorkspace = lazy(() => import('@/pages/FederationCrossoverWorkspace'));
const AnomalyOverlap = lazy(() => import('@/pages/AnomalyOverlap'));
const ControlLedgers = lazy(() => import('@/pages/ControlLedgers'));
const Hub = lazy(() => import('@/pages/Hub'));
const ProjectSigns = lazy(() => import('@/pages/ProjectSigns'));
const RecentActivity = lazy(() => import('@/pages/RecentActivity'));
const ResearchHub = lazy(() => import('@/pages/ResearchHub'));
const CaseReconstruction = lazy(() => import('@/pages/CaseReconstruction'));
const Dictionary = lazy(() => import('@/pages/Dictionary'));
const AppCenter = lazy(() => import('@/pages/AppCenter'));
const FederationConstellation = lazy(() => import('@/pages/FederationConstellation'));
const Operations = lazy(() => import('@/pages/Operations'));
const GISWorkspace = lazy(() => import('@/pages/GISWorkspace'));
const OperatorSettings = lazy(() => import('@/pages/OperatorSettings'));
const EvidenceInspector = lazy(() => import('@/pages/EvidenceInspector'));
const SearchPage = lazy(() => import('@/pages/Search'));
const EntityPage = lazy(() => import('@/pages/EntityPage'));
const TimelinePage = lazy(() => import('@/pages/Timeline'));
const BuildObservatory = lazy(() => import('@/pages/BuildObservatory'));

const AppRoutes = () => {
  const { isLoadingPublicSettings, appPublicSettings } = useAuth();

  if (isLoadingPublicSettings) {
    return <RouteFallback />;
  }

  const authRequired = Boolean(
    appPublicSettings?.public_settings?.requires_auth || appParams.requireAuth
  );

  const guard = authRequired
    ? <ProtectedRoute fallback={<RouteFallback />} unauthenticatedElement={<Navigate to="/login" replace />} />
    : <Outlet />;

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        {authRequired ? (
          <>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
          </>
        ) : (
          <>
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="/register" element={<Navigate to="/" replace />} />
            <Route path="/forgot-password" element={<Navigate to="/" replace />} />
            <Route path="/reset-password" element={<Navigate to="/" replace />} />
          </>
        )}

        <Route element={guard}>
          <Route element={<AppLayout />}>
            <Route path="/" element={<RecentActivity />} />
            <Route path="/activity" element={<RecentActivity />} />
            <Route path="/programs" element={<Programs />} />
            <Route path="/apps" element={<AppCenter />} />
            <Route path="/operations" element={<Operations />} />
            <Route path="/cases" element={<Cases />} />
            <Route path="/sources" element={<Sources />} />
            <Route path="/source-monitor" element={<SourceMonitor />} />
            <Route path="/source-monitor/:monitorId" element={<SourceMonitorDetail />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/gates" element={<Gates />} />
            <Route path="/integrations" element={<Integrations />} />
            <Route path="/operator-settings" element={<OperatorSettings />} />
            <Route path="/exports" element={<ExportsPage />} />
            <Route path="/readiness" element={<ModuleReadiness />} />
            <Route path="/transition" element={<TransitionAudit />} />
            <Route path="/crossover" element={<FederationCrossoverWorkspace />} />
            <Route path="/constellation" element={<FederationConstellation />} />
            <Route path="/anomaly-overlap" element={<AnomalyOverlap />} />
            <Route path="/control" element={<ControlLedgers />} />
            <Route path="/hub" element={<Hub />} />
            <Route path="/project-signs" element={<ProjectSigns />} />
            <Route path="/research" element={<ResearchHub />} />
            <Route path="/research/case/:caseId" element={<CaseReconstruction />} />
            <Route path="/dictionary" element={<Dictionary />} />
            <Route path="/manifest" element={<Manifest />} />
            <Route path="/gis" element={<GISWorkspace />} />
            <Route path="/evidence/:collection/:id" element={<EvidenceInspector />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/entity/:id" element={<EntityPage />} />
            <Route path="/timeline" element={<TimelinePage />} />
            <Route path="/build-observatory" element={<BuildObservatory />} />
            <Route path="/spiderweb" element={<Spiderweb />} />
            <Route path="/ovnis" element={<Ovnis />} />
            <Route path="/aguayluz" element={<AguaYLuz />} />
            <Route path="/moneysweep" element={<MoneySweep />} />
            <Route path="/skywatcher" element={<Skywatcher />} />
            <Route path="/centinelas" element={<Centinelas />} />
          </Route>
        </Route>

        <Route path="*" element={<PageNotFound />} />
      </Routes>
    </Suspense>
  );
};

function App() {
  return (
    <ThemeProvider>
      <FederationLocaleProvider repo={HUB_REPO} defaultLocale={HUB_DEFAULT_LOCALE} messages={messages}>
      <AuthProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router>
            <ScrollToTop />
            <ErrorBoundary>
              <AppRoutes />
            </ErrorBoundary>
          </Router>
          <Toaster />
        </QueryClientProvider>
      </AuthProvider>
      </FederationLocaleProvider>
    </ThemeProvider>
  )
}

export default App
