import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router';
import { Suspense, lazy, useEffect } from 'react';
import { useAuthStore } from '@/stores/auth.store';
import { api, fetchCsrfToken } from '@/lib/api';
import { getStoredRefreshToken } from '@/lib/auth-session';

import { AppLayout } from '@/components/layout/AppLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { PageLoader } from '@/components/shared/PageLoader';
import { LandingPageLoader } from '@/components/shared/LandingPageLoader';
import { AuthPageLoader } from '@/components/shared/AuthPageLoader';
import { Role } from '@/lib/constants';
import { cashCollectionsPath } from '@/lib/onsite-cash';

const LoginPage = lazy(() =>
  import('@/pages/auth/LoginPage').then((module) => ({ default: module.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('@/pages/auth/RegisterPage').then((module) => ({ default: module.RegisterPage })),
);
const VerifyOTPPage = lazy(() =>
  import('@/pages/auth/VerifyOTPPage').then((module) => ({ default: module.VerifyOTPPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('@/pages/auth/ForgotPasswordPage').then((module) => ({
    default: module.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = lazy(() =>
  import('@/pages/auth/ResetPasswordPage').then((module) => ({
    default: module.ResetPasswordPage,
  })),
);
const ChangePasswordPage = lazy(() =>
  import('@/pages/auth/ChangePasswordPage').then((module) => ({
    default: module.ChangePasswordPage,
  })),
);
const VerifyTwoFactorPage = lazy(() =>
  import('@/pages/auth/VerifyTwoFactorPage').then((module) => ({
    default: module.VerifyTwoFactorPage,
  })),
);
const CompleteProfilePage = lazy(() =>
  import('@/pages/auth/CompleteProfilePage').then((module) => ({
    default: module.CompleteProfilePage,
  })),
);
const PrivacyPolicyPage = lazy(() =>
  import('@/pages/PrivacyPolicyPage').then((module) => ({
    default: module.PrivacyPolicyPage,
  })),
);
const TermsOfServicePage = lazy(() =>
  import('@/pages/TermsOfServicePage').then((module) => ({
    default: module.TermsOfServicePage,
  })),
);

const AccountLayout = lazy(() =>
  import('@/pages/account/AccountLayout').then((module) => ({
    default: module.AccountLayout,
  })),
);
const AccountProfilePage = lazy(() =>
  import('@/pages/account/AccountProfilePage').then((module) => ({
    default: module.AccountProfilePage,
  })),
);
const AccountSecurityPage = lazy(() =>
  import('@/pages/account/AccountSecurityPage').then((module) => ({
    default: module.AccountSecurityPage,
  })),
);
const AccountNotificationsPage = lazy(() =>
  import('@/pages/account/AccountNotificationsPage').then((module) => ({
    default: module.AccountNotificationsPage,
  })),
);
const AccountInfoPage = lazy(() =>
  import('@/pages/account/AccountInfoPage').then((module) => ({
    default: module.AccountInfoPage,
  })),
);

const LandingPage = lazy(() =>
  import('@/pages/LandingPage').then((module) => ({ default: module.LandingPage })),
);
const AboutPage = lazy(() =>
  import('@/pages/AboutPage').then((module) => ({ default: module.AboutPage })),
);
const ServiceDetailsPage = lazy(() =>
  import('@/pages/ServiceDetailsPage').then((module) => ({ default: module.ServiceDetailsPage })),
);
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((module) => ({ default: module.DashboardPage })),
);
const NotificationsPage = lazy(() =>
  import('@/pages/NotificationsPage').then((module) => ({
    default: module.NotificationsPage,
  })),
);

const AppointmentsPage = lazy(() =>
  import('@/pages/appointments/AppointmentsPage').then((module) => ({
    default: module.AppointmentsPage,
  })),
);
const TodaySchedulePage = lazy(() =>
  import('@/pages/appointments/TodaySchedulePage').then((module) => ({
    default: module.TodaySchedulePage,
  })),
);
const AppointmentDetailPage = lazy(() =>
  import('@/pages/appointments/AppointmentDetailPage').then((module) => ({
    default: module.AppointmentDetailPage,
  })),
);

/** "Projects › <project> › Ocular" breadcrumb link: back to the project itself. */
function ProjectOcularIndexRedirect() {
  const { projectId } = useParams<{ projectId: string }>();
  return <Navigate to={`/projects/${projectId}`} replace />;
}

/** The Cash Flow page (/cash) became Payments → Cash Collections (2026-12-07); old links keep their filters. */
function LegacyCashRedirect() {
  const { search } = useLocation();
  return <Navigate to={cashCollectionsPath(search)} replace />;
}
const BookAppointmentPage = lazy(() =>
  import('@/pages/appointments/BookAppointmentPage').then((module) => ({
    default: module.BookAppointmentPage,
  })),
);
const CustomerSiteDetailsPage = lazy(() =>
  import('@/pages/appointments/CustomerSiteDetailsPage').then((module) => ({
    default: module.CustomerSiteDetailsPage,
  })),
);
const AgentBookAppointmentPage = lazy(() =>
  import('@/pages/appointments/AgentBookAppointmentPage').then((module) => ({
    default: module.AgentBookAppointmentPage,
  })),
);
const PayOcularFeePage = lazy(() =>
  import('@/pages/appointments/PayOcularFeePage').then((module) => ({
    default: module.PayOcularFeePage,
  })),
);
const ProjectsPage = lazy(() =>
  import('@/pages/projects/ProjectsPage').then((module) => ({ default: module.ProjectsPage })),
);
const CreateProjectPage = lazy(() =>
  import('@/pages/projects/CreateProjectPage').then((module) => ({ default: module.CreateProjectPage })),
);
const ProjectDetailPage = lazy(() =>
  import('@/pages/projects/ProjectDetailPage').then((module) => ({
    default: module.ProjectDetailPage,
  })),
);
const ProjectContractUploadPage = lazy(() =>
  import('@/pages/projects/ProjectContractUploadPage').then((module) => ({
    default: module.ProjectContractUploadPage,
  })),
);
const VisitReportsListPage = lazy(() =>
  import('@/pages/visit-reports/VisitReportsListPage').then((module) => ({
    default: module.VisitReportsListPage,
  })),
);
const VisitReportPage = lazy(() =>
  import('@/pages/visit-reports/VisitReportPage').then((module) => ({
    default: module.VisitReportPage,
  })),
);
const PaymentsPage = lazy(() =>
  import('@/pages/payments/PaymentsPage').then((module) => ({ default: module.PaymentsPage })),
);

const TransactionHistoryPage = lazy(() =>
  import('@/pages/payments/TransactionHistoryPage').then((module) => ({ default: module.TransactionHistoryPage })),
);

const ReportsPage = lazy(() =>
  import('@/pages/reports/ReportsPage').then((module) => ({ default: module.ReportsPage })),
);
const UsersPage = lazy(() =>
  import('@/pages/admin/UsersPage').then((module) => ({ default: module.UsersPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/admin/SettingsPage').then((module) => ({ default: module.SettingsPage })),
);
const ReviewsPage = lazy(() =>
  import('@/pages/admin/ReviewsPage').then((module) => ({ default: module.ReviewsPage })),
);
const ActivityLogPage = lazy(() =>
  import('@/pages/admin/ActivityLogPage').then((module) => ({ default: module.ActivityLogPage })),
);
const SlotManagementPage = lazy(() =>
  import('@/pages/admin/SlotManagementPage').then((module) => ({
    default: module.SlotManagementPage,
  })),
);

const HelpCenterPage = lazy(() =>
  import('@/pages/HelpCenterPage').then((module) => ({
    default: module.HelpCenterPage,
  })),
);

const NotFoundPage = lazy(() =>
  import('@/pages/errors/NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
);
const UnauthorizedPage = lazy(() =>
  import('@/pages/errors/UnauthorizedPage').then((module) => ({
    default: module.UnauthorizedPage,
  })),
);

const REPORT_ROLES = [Role.CASHIER, Role.ENGINEER, Role.ADMIN];
const ADMIN_ROLES = [Role.ADMIN];
const SLOT_MGMT_ROLES = [Role.ADMIN, Role.APPOINTMENT_AGENT];
const AGENT_ROLES = [Role.APPOINTMENT_AGENT, Role.SALES_STAFF];
const CUSTOMER_BOOKING_ROLES = [Role.CUSTOMER];

export default function App() {
  const { fetchMe, setCsrfToken, setAccessToken } = useAuthStore();

  useEffect(() => {
    const init = async () => {
      const publicPaths = [
        '/',
        '/about',
        '/login',
        '/register',
        '/verify-otp',
        '/verify-2fa',
        '/forgot-password',
        '/reset-password',
        '/complete-profile',
      ];
      const isPublicPath = publicPaths.includes(window.location.pathname);
      const storedRefreshToken = getStoredRefreshToken();
      const storedAccessToken = useAuthStore.getState().accessToken;

      if (isPublicPath && !storedAccessToken && !storedRefreshToken) {
        useAuthStore.setState({ isLoading: false });
        return;
      }

      try {
        const token = await fetchCsrfToken();
        setCsrfToken(token);
      } catch {
        // CSRF fetch may fail if server is down
      }

      // If no access token in sessionStorage, try to restore from the per-tab refresh token.
      if (!storedAccessToken && !storedRefreshToken) {
        useAuthStore.setState({ isLoading: false });
        return;
      }

      if (!storedAccessToken && storedRefreshToken) {
        try {
          const { data } = await api.post('/auth/refresh-token', {
            refreshToken: storedRefreshToken,
          });
          const newToken = data?.data?.accessToken;
          if (newToken) {
            setAccessToken(newToken);
          }
        } catch {
          // Invalid refresh token — the interceptor will clear auth on the next protected request.
          useAuthStore.setState({ isLoading: false });
          return;
        }
      }

      await fetchMe();
    };
    init();
  }, [fetchMe, setCsrfToken, setAccessToken]);

  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Suspense fallback={<LandingPageLoader />}><LandingPage /></Suspense>} />
          <Route path="/about" element={<Suspense fallback={<LandingPageLoader />}><AboutPage /></Suspense>} />
          <Route path="/login" element={<Suspense fallback={<AuthPageLoader />}><LoginPage /></Suspense>} />
          <Route path="/register" element={<Suspense fallback={<AuthPageLoader />}><RegisterPage /></Suspense>} />
          <Route path="/verify-otp" element={<Suspense fallback={<AuthPageLoader />}><VerifyOTPPage /></Suspense>} />
          <Route path="/verify-2fa" element={<Suspense fallback={<AuthPageLoader />}><VerifyTwoFactorPage /></Suspense>} />
          <Route path="/forgot-password" element={<Suspense fallback={<AuthPageLoader />}><ForgotPasswordPage /></Suspense>} />
          <Route path="/reset-password" element={<Suspense fallback={<AuthPageLoader />}><ResetPasswordPage /></Suspense>} />
          <Route path="/complete-profile" element={<Suspense fallback={<AuthPageLoader />}><CompleteProfilePage /></Suspense>} />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsOfServicePage />} />
          <Route path="/services/:serviceId" element={<ServiceDetailsPage />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/help/*" element={<HelpCenterPage />} />

              {/* Account settings (nested tabs) */}
              <Route path="/account" element={<AccountLayout />}>
                <Route index element={<Navigate to="/account/profile" replace />} />
                <Route path="profile" element={<AccountProfilePage />} />
                <Route path="appearance" element={<Navigate to="/account/profile" replace />} />
                <Route path="security" element={<AccountSecurityPage />} />
                <Route path="notifications" element={<AccountNotificationsPage />} />
                <Route path="info" element={<AccountInfoPage />} />
              </Route>

              {/* Legacy redirects */}
              <Route path="/profile" element={<Navigate to="/account/profile" replace />} />
              <Route path="/cashier-queue" element={<Navigate to="/payments?tab=cashier-queue" replace />} />
              <Route path="/ocular-fee-queue" element={<Navigate to="/payments?tab=ocular-fees" replace />} />
              <Route path="/change-password" element={<ChangePasswordPage />} />

              <Route
                element={
                  <ProtectedRoute
                    allowedRoles={[Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.CASHIER, Role.ADMIN]}
                  />
                }
              >
                <Route path="/appointments" element={<AppointmentsPage />} />
              </Route>
              {/* Dashboard "Today's Schedule" card: Sales Staff (2026-11-28) and Admin, all staff (2026-11-29). */}
              <Route element={<ProtectedRoute allowedRoles={[Role.SALES_STAFF, Role.ADMIN]} />}>
                <Route path="/appointments/today" element={<TodaySchedulePage />} />
              </Route>
              <Route
                element={
                  <ProtectedRoute allowedRoles={CUSTOMER_BOOKING_ROLES} />
                }
              >
                <Route path="/appointments/book" element={<BookAppointmentPage />} />
                <Route path="/appointments/:id/site-details" element={<CustomerSiteDetailsPage />} />
              </Route>
              <Route
                element={
                  <ProtectedRoute allowedRoles={AGENT_ROLES} />
                }
              >
                <Route path="/appointments/create-for-customer" element={<AgentBookAppointmentPage />} />
              </Route>
              <Route
                element={
                  <ProtectedRoute allowedRoles={CUSTOMER_BOOKING_ROLES} />
                }
              >
                <Route path="/appointments/:id/pay-ocular-fee" element={<PayOcularFeePage />} />
              </Route>
              <Route
                element={
                  <ProtectedRoute
                    allowedRoles={[Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.CASHIER, Role.ADMIN]}
                  />
                }
              >
                <Route path="/appointments/:id" element={<AppointmentDetailPage />} />
              </Route>



              <Route
                element={
                  <ProtectedRoute
                    allowedRoles={[Role.CUSTOMER, Role.SALES_STAFF, Role.ENGINEER, Role.FABRICATION_STAFF, Role.CASHIER, Role.ADMIN]}
                  />
                }
              >
                <Route element={<ProtectedRoute allowedRoles={[Role.SALES_STAFF, Role.ADMIN]} />}>
                  <Route path="/projects/create" element={<CreateProjectPage />} />
                </Route>
                <Route path="/projects" element={<ProjectsPage />} />
                <Route path="/projects/:id" element={<ProjectDetailPage />} />
                <Route path="/projects/:id/design-review" element={<ProjectDetailPage />} />
                <Route path="/projects/:id/contract" element={<ProjectContractUploadPage />} />
                <Route path="/projects/:id/blueprint" element={<ProjectDetailPage />} />
                <Route path="/projects/:id/costing" element={<ProjectDetailPage />} />
                <Route path="/projects/:id/payments" element={<ProjectDetailPage />} />
                <Route path="/projects/:id/fabrication" element={<ProjectDetailPage />} />
                {/* A project's ocular visit: the appointment page, shown under Projects. */}
                <Route path="/projects/:projectId/ocular/:id" element={<AppointmentDetailPage />} />
                <Route path="/projects/:projectId/ocular" element={<ProjectOcularIndexRedirect />} />
              </Route>

              <Route
                element={
                  <ProtectedRoute
                    allowedRoles={[Role.SALES_STAFF, Role.ENGINEER, Role.ADMIN, Role.FABRICATION_STAFF]}
                  />
                }
              >
                <Route path="/visit-reports" element={<Navigate to="/appointments?tab=visit-reports" replace />} />
                <Route path="/visit-reports/:id" element={<VisitReportPage />} />
              </Route>

              {/* My Pending Reports: the visits behind the Sales Staff dashboard's Pending Reports (2026-11-30). */}
              <Route element={<ProtectedRoute allowedRoles={[Role.SALES_STAFF]} />}>
                <Route path="/visit-reports/pending" element={<VisitReportsListPage mode="pending" />} />
              </Route>

              <Route
                element={
                  <ProtectedRoute
                    allowedRoles={[Role.CUSTOMER, Role.CASHIER, Role.SALES_STAFF, Role.ADMIN]}
                  />
                }
              >
                <Route path="/payments" element={<PaymentsPage />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={[Role.CASHIER, Role.ADMIN]} />}>
                <Route path="/transactions" element={<TransactionHistoryPage />} />
              </Route>


              <Route
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      Role.SALES_STAFF,
                      Role.CASHIER,
                      Role.ADMIN,
                    ]}
                  />
                }
              >
                {/* Cash Flow was removed (2026-12-07): its collections are Payments → Cash Collections. */}
                <Route path="/cash" element={<LegacyCashRedirect />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={REPORT_ROLES} />}>
                <Route path="/reports" element={<ReportsPage />} />
              </Route>

              {/* Revenue Report (2026-12-04): Admin and Cashier only. A tab of Reports since 2026-12-04, with its own URL. */}
              <Route element={<ProtectedRoute allowedRoles={[Role.CASHIER, Role.ADMIN]} />}>
                <Route path="/reports/revenue" element={<ReportsPage />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={ADMIN_ROLES} />}>
                <Route path="/users" element={<UsersPage />} />
                <Route path="/employees" element={<Navigate to="/users" replace />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/admin/reviews" element={<ReviewsPage />} />
                <Route path="/admin/activity-logs" element={<ActivityLogPage />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={SLOT_MGMT_ROLES} />}>
                <Route path="/slot-management" element={<SlotManagementPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="/unauthorized" element={<UnauthorizedPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
