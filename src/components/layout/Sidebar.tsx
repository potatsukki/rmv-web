import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/stores/auth.store';
import { useNotificationStore } from '@/stores/notification.store';
import { useDashboardSummary } from '@/hooks/useReports';
import { cn } from '@/lib/utils';
import { getSidebarNavGroups } from './navigation';
import {
  LogOut,
  ChevronRight,
  LifeBuoy,
} from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { LogoutConfirmModal } from '@/components/shared/LogoutConfirmModal';
import { Role } from '@/lib/constants';

const PAYMENTS_BADGE_ROLES: Role[] = [Role.CUSTOMER, Role.CASHIER, Role.ADMIN];

function isNavItemActive(pathname: string, search: string, itemPath: string): boolean {
  // Separate path and query from itemPath
  const [baseItemPath, itemSearch] = itemPath.split('?');
  
  if (baseItemPath === '/dashboard') return pathname === '/dashboard';

  if (baseItemPath === '/projects' && pathname === '/projects/create') return false;

  if (baseItemPath === '/appointments') {
    return (
      pathname === '/appointments' ||
      (pathname.startsWith('/appointments/') && pathname !== '/appointments/create-for-customer')
    );
  }

  // If the navigation item specifically has a query param (like ?tab=)
  if (itemSearch) {
    return pathname === baseItemPath && search.includes(itemSearch);
  }

  // Default path matching
  // Payments stays active on every one of its tabs (2026-12-07): no sidebar item points at a single
  // tab any more, and a tab click now writes ?tab= (Cash Collections, which was Cash Flow, is a tab).
  return pathname === baseItemPath || pathname.startsWith(`${baseItemPath}/`);
}

export function Sidebar() {
  const { user, logout } = useAuthStore();
  const { unreadCount } = useNotificationStore();
  const { data: dashboardSummary } = useDashboardSummary();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  // Track "last seen" counts so badges only show for NEW items since last visit
  const seenAppointments = useRef<number>(
    Number(sessionStorage.getItem('seen_pendingAppointments') || '0'),
  );
  const seenPayments = useRef<number>(
    Number(sessionStorage.getItem('seen_pendingPayments') || '0'),
  );

  const onAppointments = location.pathname === '/appointments' || location.pathname.startsWith('/appointments/');
  const onPayments = location.pathname === '/payments' || location.pathname.startsWith('/payments/');
  const onCashierQueue = location.pathname === '/cashier-queue' || 
    location.pathname.startsWith('/cashier-queue/') || 
    (location.pathname === '/payments' && searchParams.get('tab') === 'cashier-queue');
  const isHelpActive = isNavItemActive(location.pathname, location.search, '/help');

  useEffect(() => {
    const pending = dashboardSummary?.pendingAppointments ?? 0;
    if (onAppointments && pending > 0) {
      seenAppointments.current = pending;
      sessionStorage.setItem('seen_pendingAppointments', String(pending));
    }
  }, [onAppointments, dashboardSummary?.pendingAppointments]);

  useEffect(() => {
    const pending = dashboardSummary?.pendingPayments ?? 0;
    if ((onPayments || onCashierQueue) && pending > 0) {
      seenPayments.current = pending;
      sessionStorage.setItem('seen_pendingPayments', String(pending));
    }
  }, [onPayments, onCashierQueue, dashboardSummary?.pendingPayments]);

  const newAppointments = Math.max(0, (dashboardSummary?.pendingAppointments ?? 0) - seenAppointments.current);
  const newPayments = Math.max(0, (dashboardSummary?.pendingPayments ?? 0) - seenPayments.current);

  if (!user) return null;
  // The Payments count is customer payments to make, or proofs waiting for the cashier. Sales Staff
  // see Payments only for Cash Collections (2026-12-07), so it gets no count for them.
  const showPaymentsBadge = user.roles.some((role) => PAYMENTS_BADGE_ROLES.includes(role));

  const [showLogoutModal, setShowLogoutModal] = useState(false);

  const handleLogout = async () => {
    const result = await logout();
    queryClient.clear();
    useNotificationStore.setState({ notifications: [], unreadCount: 0 });
    sessionStorage.removeItem('seen_pendingAppointments');
    sessionStorage.removeItem('seen_pendingPayments');
    navigate('/login', { replace: true, state: { from: location } });

    if (result.success) {
      toast.success('Logged out successfully');
      return;
    }

    toast.error(result.message || 'You were signed out locally, but the server session could not be closed.');
  };

  return (
    <aside className="fixed inset-y-0 left-0 z-50 hidden w-[280px] flex-col md:flex">
      <div className="absolute inset-0 border-r border-white/[0.08] bg-[linear-gradient(180deg,#0d1114_0%,#090b0d_100%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(245,180,0,0.08)_0%,rgba(255,255,255,0)_30%)]" />
      <div className="absolute inset-0 shadow-[inset_-1px_0_0_rgba(255,255,255,0.03),inset_0_1px_0_rgba(255,255,255,0.04)]" />

      <div className="relative flex flex-col h-full">
        <Link to="/" className="flex h-20 items-center gap-3 border-b border-white/[0.08] px-6 transition-colors hover:bg-white/[0.035]">
          <BrandLogo className="h-10 w-10 ring-1 ring-white/10" />
          <div className="flex flex-col">
            <span className="text-[13px] font-bold leading-tight tracking-tight text-[#f5f7fa]">
              RMV Stainless Steel<br/>Fabrication
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[#9aa3ac]">
              Management System
            </span>
          </div>
        </Link>

        <div className="flex-1 overflow-y-auto py-4 px-3 space-y-5">
          {getSidebarNavGroups(user.roles).map((group) => {
            const visibleItems = group.items.filter((item) =>
              item.roles.some((role) => user.roles.includes(role)),
            );

            if (visibleItems.length === 0) return null;

            return (
              <div key={group.title}>
                <h3 className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#89939e]">
                  {group.title}
                </h3>
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const isActive = isNavItemActive(location.pathname, location.search, item.path);

                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        className={cn(
                          'group relative flex items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-200',
                          isActive
                            ? 'bg-[#f5b400]/[0.11] text-[#ffd36b] shadow-[inset_0_1px_0_rgba(245,180,0,0.18)]'
                            : 'text-[#9aa4af] hover:bg-white/[0.05] hover:text-[#eef2f6]',
                        )}
                      >
                        {isActive && (
                          <div className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#f5b400]" />
                        )}

                        <div className="flex items-center gap-3">
                          <item.icon
                            className={cn(
                              'h-[18px] w-[18px] transition-colors',
                              isActive
                                ? 'text-[#f5b400]'
                                : 'text-[#75808c] group-hover:text-[#cfd6dd]',
                            )}
                          />
                          <span>{item.label}</span>
                        </div>

                        <div className="flex items-center gap-2">
                          {item.label === 'Notifications' && !isActive && unreadCount > 0 && (
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                              {unreadCount > 9 ? '9+' : unreadCount}
                            </span>
                          )}
                          {item.label === 'Appointments' && !isActive && newAppointments > 0 && (
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                              {newAppointments > 9 ? '9+' : newAppointments}
                            </span>
                          )}
                          {item.label === 'Payments' && showPaymentsBadge && !isActive && newPayments > 0 && (
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                              {newPayments > 9 ? '9+' : newPayments}
                            </span>
                          )}
                          {item.label === 'Cashier Queue' && !isActive && newPayments > 0 && (
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                              {newPayments > 9 ? '9+' : newPayments}
                            </span>
                          )}
                          {isActive && (
                            <ChevronRight className="h-3 w-3 text-[#9aa4af]" />
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="space-y-2 border-t border-white/[0.08] bg-black/12 p-3">
          <Link
            to="/account/profile"
            className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-white/[0.05]"
          >
            <div className="silver-sheen flex h-9 w-9 items-center justify-center rounded-xl text-[12px] font-bold text-[#2b3138] ring-1 ring-white/[0.12]">
              {user.firstName[0]}
              {user.lastName[0]}
            </div>
            <div className="flex-1 overflow-hidden">
              <p className="truncate text-[13px] font-medium leading-tight text-white">
                {user.firstName} {user.lastName}
              </p>
              <p className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-wide text-[#919ca7]">
                {user.roles[0]?.replace(/_/g, ' ')}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-[#919ca7]" />
          </Link>

          <Link
            to="/help"
            className={cn(
              'flex h-10 items-center justify-between rounded-xl px-3 text-[13px] font-medium transition-colors',
              isHelpActive
                ? 'bg-[linear-gradient(180deg,rgba(247,249,251,0.17)_0%,rgba(198,206,215,0.09)_100%)] text-[#eef2f6]'
                : 'text-[#a3adb8] hover:bg-white/[0.06] hover:text-[#eef2f6]',
            )}
          >
            <span className="flex items-center gap-3">
              <LifeBuoy className="h-4 w-4" />
              Help Center
            </span>
            <ChevronRight className="h-4 w-4 text-[#919ca7]" />
          </Link>

          <Button
            variant="ghost"
            onClick={() => setShowLogoutModal(true)}
            className="h-10 w-full justify-start gap-3 rounded-xl px-3 text-[#a3adb8] hover:bg-white/[0.06] hover:text-[#ef9a92]"
          >
            <LogOut className="h-4 w-4" />
            <span className="text-[13px] font-medium">Sign Out</span>
          </Button>
        </div>
      </div>

      <LogoutConfirmModal
        open={showLogoutModal}
        onOpenChange={setShowLogoutModal}
        onConfirm={handleLogout}
      />
    </aside>
  );
}
