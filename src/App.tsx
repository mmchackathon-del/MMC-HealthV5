/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { AuthProvider } from './context/AuthContext';
import { CallProvider } from './context/CallContext';
import { NotificationProvider } from './context/NotificationContext';
import { PatientGeminiKeyProvider } from './context/PatientGeminiKeyContext';
import { PresenceProvider } from './context/PresenceContext';
import { CallOverlay } from './components/chat/CallOverlay';
import { Layout } from './components/layout/Layout';
import { ProfileCompletionMonitor } from './components/profile/ProfileCompletionCard';
import { SwasthyaSetuMark } from './components/brand/SwasthyaSetuLogo';
import { AppErrorBoundary } from './components/shared/AppErrorBoundary';
import {
  getAppointmentIdFromPath,
  getDoctorSlugFromPath,
  getHospitalSlugFromPath,
  matchRoute,
} from './utils/router';
import { HomePage } from './pages/HomePage';
import { FaqPage } from './pages/FaqPage';
import { HelpPage } from './pages/HelpPage';
import { ContactPage } from './pages/ContactPage';
import { EmergencyPage } from './pages/EmergencyPage';
import {
  ForgotPasswordPage,
  RegisterPage,
  ResetPasswordPage,
  SignInPage,
} from './pages/AuthPages';
import { AuthCallbackPage } from './pages/AuthCallbackPage';
import { ProfilePage } from './pages/ProfilePage';
import { ProfileEditPage } from './pages/ProfileEditPage';
import { SettingsPage } from './pages/SettingsPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { EasyModePage } from './pages/EasyModePage';
import {
  AboutPage,
  AppPreviewPage,
  HowItWorksPage,
  LegalPage,
  NotFoundPage,
} from './pages/InfoPages';
import { ServicesPage } from './pages/ServicesPage';

const HospitalsPage = lazy(() =>
  import('./pages/HospitalsPage').then((m) => ({ default: m.HospitalsPage }))
);
const HospitalDetailPage = lazy(() =>
  import('./pages/HospitalDetailPage').then((m) => ({ default: m.HospitalDetailPage }))
);
const DoctorsPage = lazy(() =>
  import('./pages/DoctorsPage').then((m) => ({ default: m.DoctorsPage }))
);
const DoctorDetailPage = lazy(() =>
  import('./pages/DoctorDetailPage').then((m) => ({ default: m.DoctorDetailPage }))
);
const AppointmentsPage = lazy(() =>
  import('./pages/AppointmentsPage').then((m) => ({ default: m.AppointmentsPage }))
);
const AppointmentDetailPage = lazy(() =>
  import('./pages/AppointmentDetailPage').then((m) => ({ default: m.AppointmentDetailPage }))
);
const RecordsPage = lazy(() =>
  import('./pages/RecordsPage').then((m) => ({ default: m.RecordsPage }))
);
const MedicinesPage = lazy(() =>
  import('./pages/MedicinesPage').then((m) => ({ default: m.MedicinesPage }))
);
const MaternalCarePage = lazy(() =>
  import('./pages/MaternalCarePage').then((m) => ({ default: m.MaternalCarePage }))
);
const MessagesPage = lazy(() =>
  import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage }))
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const AiAssistantPage = lazy(() =>
  import('./pages/AiAssistantPage').then((m) => ({ default: m.AiAssistantPage }))
);
const PatientDashboardPage = lazy(() =>
  import('./pages/DashboardsPage').then((m) => ({ default: m.PatientDashboardPage }))
);
const DoctorDashboardPage = lazy(() =>
  import('./pages/DashboardsPage').then((m) => ({ default: m.DoctorDashboardPage }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/DashboardsPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const ApplyDoctorPage = lazy(() =>
  import('./pages/ApplyDoctorPage').then((m) => ({ default: m.ApplyDoctorPage }))
);

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto flex max-w-4xl flex-col items-center justify-center gap-3 px-4 py-16 text-center text-sm font-medium text-ink-muted"
    >
      <SwasthyaSetuMark size={56} />
      <span>Loading SwasthyaSetu module...</span>
    </div>
  );
}

function RouteRenderer() {
  const { currentPath } = useApp();
  const hospitalSlug = getHospitalSlugFromPath(currentPath);
  if (hospitalSlug) {
    return <HospitalDetailPage slug={hospitalSlug} />;
  }
  const doctorSlug = getDoctorSlugFromPath(currentPath);
  if (doctorSlug) {
    return <DoctorDetailPage slug={doctorSlug} />;
  }
  const appointmentId = getAppointmentIdFromPath(currentPath);
  if (appointmentId) {
    return <AppointmentDetailPage appointmentId={appointmentId} />;
  }
  const route = matchRoute(currentPath);

  switch (route) {
    case '/':
      return <HomePage />;
    case '/about':
      return <AboutPage />;
    case '/services':
      return <ServicesPage />;
    case '/how-it-works':
      return <HowItWorksPage />;
    case '/faq':
      return <FaqPage />;
    case '/help':
      return <HelpPage />;
    case '/contact':
      return <ContactPage />;
    case '/emergency':
      return <EmergencyPage />;
    case '/app-preview':
      return <AppPreviewPage />;
    case '/privacy':
      return <LegalPage type="privacy" />;
    case '/terms':
      return <LegalPage type="terms" />;
    case '/signin':
      return <SignInPage />;
    case '/register':
      return <RegisterPage />;
    case '/forgot-password':
      return <ForgotPasswordPage />;
    case '/reset-password':
      return <ResetPasswordPage />;
    case '/auth/callback':
      return <AuthCallbackPage />;
    case '/dashboard':
    case '/patient/dashboard':
      return <PatientDashboardPage />;
    case '/dashboard/doctor':
    case '/doctor/dashboard':
      return <DoctorDashboardPage />;
    case '/dashboard/admin':
    case '/admin/dashboard':
      return <AdminDashboardPage />;
    case '/apply-doctor':
      return <ApplyDoctorPage />;
    case '/profile':
      return <ProfilePage />;
    case '/profile/edit':
      return <ProfileEditPage />;
    case '/settings':
      return <SettingsPage />;
    case '/onboarding':
      return <OnboardingPage />;
    case '/easy-mode':
      return <EasyModePage />;
    case '/hospitals':
      return <HospitalsPage />;
    case '/doctors':
      return <DoctorsPage />;
    case '/appointments':
      return <AppointmentsPage />;
    case '/medicines':
      return <MedicinesPage />;
    case '/maternal-care':
      return <MaternalCarePage />;
    case '/messages':
      return <MessagesPage />;
    case '/notifications':
      return <NotificationsPage />;
    case '/ai-assistant':
      return <AiAssistantPage />;
    case '/records':
      return <RecordsPage />;
    default:
      return <NotFoundPage />;
  }
}

function AppShell() {
  const { currentPath, navigate, language } = useApp();

  const title =
    language === 'ne' ? 'यो पृष्ठ लोड गर्न समस्या भयो' : 'Unable to load this page';
  const body =
    language === 'ne'
      ? 'पृष्ठ खाली हुनबाट जोगाइएको छ। कृपया पुनः प्रयास गर्नुहोस् वा गृह पृष्ठमा फर्कनुहोस्।'
      : 'SwasthyaSetu prevented a blank screen. Please try again or return to the home page.';
  const retryLabel = language === 'ne' ? 'पुनः प्रयास गर्नुहोस्' : 'Try Again';
  const homeLabel = language === 'ne' ? 'गृह पृष्ठमा जानुहोस्' : 'Go to Home';

  return (
    <AppErrorBoundary
      resetKey={currentPath}
      title={title}
      body={body}
      retryLabel={retryLabel}
      homeLabel={homeLabel}
      onGoHome={() => navigate('/')}
    >
      <Layout>
        <AppErrorBoundary
          resetKey={currentPath}
          title={title}
          body={body}
          retryLabel={retryLabel}
          homeLabel={homeLabel}
          onGoHome={() => navigate('/')}
        >
          <Suspense fallback={<RouteLoadingFallback />}>
            <RouteRenderer />
          </Suspense>
        </AppErrorBoundary>
      </Layout>
      <ProfileCompletionMonitor />
      <CallOverlay />
    </AppErrorBoundary>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AppProvider>
        <AuthProvider>
          <PresenceProvider>
            <PatientGeminiKeyProvider>
              <CallProvider>
                <NotificationProvider>
                  <AppShell />
                </NotificationProvider>
              </CallProvider>
            </PatientGeminiKeyProvider>
          </PresenceProvider>
        </AuthProvider>
      </AppProvider>
    </AppErrorBoundary>
  );
}
