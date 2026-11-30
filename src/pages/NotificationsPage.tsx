import {
  Bell,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  CheckCircle2,
  ExternalLink,
  Search,
  LayoutGrid,
  CalendarDays,
  CalendarClock,
  FolderOpen,
  CreditCard,
  FileText,
  Wrench,
  Settings,
  Filter,
  UserCheck,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import toast from 'react-hot-toast';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageError } from '@/components/shared/PageError';
import {
  useNotificationHistory,
  useMarkAsRead,
  useMarkAllAsRead,
} from '@/hooks/useNotifications';
import { useNow } from '@/hooks/useNow';
import { useNotificationStore } from '@/stores/notification.store';
import { useAuthStore } from '@/stores/auth.store';
import type { Notification } from '@/lib/types';
import { extractErrorMessage, formatApiTimeAgo, formatManilaDateTime } from '@/lib/utils';
import {
  notificationFiltersFor,
  notificationQueryFor,
  type NotificationFilter,
} from '@/lib/notification-filters';
import { notificationLinkTarget } from '@/lib/notification-links';
import { WorkspacePageHeader } from '@/components/workspace/WorkspacePageHeader';

const CATEGORY_TABS: ReadonlyArray<{ label: string; value: NotificationFilter; icon: typeof LayoutGrid }> = [
  { label: 'All', value: 'all', icon: LayoutGrid },
  { label: 'Assigned', value: 'assigned', icon: UserCheck },
  { label: 'Appointments', value: 'appointment', icon: CalendarDays },
  { label: 'Reschedule', value: 'reschedule', icon: CalendarClock },
  { label: 'Projects', value: 'project', icon: FolderOpen },
  { label: 'Payments', value: 'payment', icon: CreditCard },
  { label: 'Blueprints', value: 'blueprint', icon: FileText },
  { label: 'Fabrication', value: 'fabrication', icon: Wrench },
  { label: 'System', value: 'system', icon: Settings },
];

// History (2026-11-30): search, chip and page go to the server, which filters the WHOLE history
// before paging (the page used to filter only the newest 100 in the browser).
export const NOTIFICATIONS_PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 300;

/** The empty-state copy for the current chip and search. */
export function notificationEmptyState(filterLabel: string | null, search: string) {
  if (search) {
    return {
      title: `No notifications match “${search}”`,
      description: filterLabel
        ? `Nothing in ${filterLabel} matches. Try All or a shorter search.`
        : 'Check the spelling or try a shorter search.',
    };
  }
  if (filterLabel) {
    return { title: `No ${filterLabel} notifications`, description: `${filterLabel} updates will appear here.` };
  }
  return { title: 'No notifications yet', description: 'Updates about your work will appear here as they happen.' };
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  // The one count the bell and the sidebar show too (all unread, not just this page).
  const unreadCount = useNotificationStore((state) => state.unreadCount);
  const markAsRead = useMarkAsRead();
  const markAllAsRead = useMarkAllAsRead();
  const [searchParams, setSearchParams] = useSearchParams();
  // Re-renders every 30 s so "x minutes ago" keeps counting while the tab stays open.
  const now = useNow();

  // Each role sees only its own chips; a notice without a chip for this viewer shows under System.
  const offeredFilters = useMemo(() => notificationFiltersFor(user?.roles), [user?.roles]);
  const categoryTabs = CATEGORY_TABS.filter((tab) => offeredFilters.includes(tab.value));
  const requestedFilter = searchParams.get('filter') as NotificationFilter | null;
  const activeFilter: NotificationFilter = requestedFilter && offeredFilters.includes(requestedFilter) ? requestedFilter : 'all';
  const activeLabel = activeFilter === 'all' ? null : CATEGORY_TABS.find((tab) => tab.value === activeFilter)?.label ?? null;
  const rawSearch = searchParams.get('q') ?? '';
  const search = rawSearch.trim();
  const page = Math.max(1, Math.floor(Number(searchParams.get('page'))) || 1);

  // Filter, search and page live in the URL, so Back from a notification returns to the same view.
  const updateView = (changes: { filter?: NotificationFilter; q?: string; page?: number }) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (changes.filter !== undefined) {
        if (changes.filter === 'all') next.delete('filter');
        else next.set('filter', changes.filter);
      }
      if (changes.q !== undefined) {
        if (changes.q) next.set('q', changes.q);
        else next.delete('q');
      }
      if (changes.page === undefined || changes.page <= 1) next.delete('page');
      else next.set('page', String(changes.page));
      return next;
    }, { replace: true });
  };

  // The box updates the search shortly after typing stops, and follows Back/Forward. Its own
  // update is not copied back into the box, so a letter typed meanwhile is never lost.
  const [searchInput, setSearchInput] = useState(rawSearch);
  const ownSearchUpdate = useRef<string | null>(null);
  useEffect(() => {
    if (ownSearchUpdate.current === rawSearch) {
      ownSearchUpdate.current = null;
      return;
    }
    setSearchInput(rawSearch);
  }, [rawSearch]);
  useEffect(() => {
    if (searchInput === rawSearch) return undefined;
    const timer = window.setTimeout(() => {
      ownSearchUpdate.current = searchInput;
      updateView({ q: searchInput, page: 1 });
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput, rawSearch]);

  const queryParams = useMemo(() => ({
    ...notificationQueryFor(activeFilter, offeredFilters),
    ...(search ? { q: search } : {}),
    page: String(page),
    limit: String(NOTIFICATIONS_PAGE_SIZE),
  }), [activeFilter, offeredFilters, search, page]);
  const { data, isLoading, isError, isFetching, isPlaceholderData, refetch } = useNotificationHistory(queryParams);
  const notifications = data?.items ?? [];
  const total = data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / NOTIFICATIONS_PAGE_SIZE));

  // A page past the end (e.g. after notices were read elsewhere and the chip shrank) steps back.
  useEffect(() => {
    if (data && !isPlaceholderData && page > lastPage) updateView({ page: lastPage });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, isPlaceholderData, page, lastPage]);

  const openNotification = (notification: Notification) => {
    if (!notification.isRead) markAsRead.mutate(String(notification._id));
    const target = notificationLinkTarget(notification.link);
    if (target) navigate(target);
  };

  const markOneRead = (notification: Notification) => {
    markAsRead.mutate(String(notification._id), {
      onError: (error) => toast.error(extractErrorMessage(error, 'Could not mark the notification as read')),
    });
  };

  const markEverythingRead = () => {
    markAllAsRead.mutate(undefined, {
      onSuccess: () => toast.success('All notifications marked as read'),
      onError: (error) => toast.error(extractErrorMessage(error, 'Could not mark all notifications as read')),
    });
  };

  if (isError && !data) return <PageError onRetry={refetch} />;

  const emptyState = notificationEmptyState(activeLabel, search);

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        eyebrow="Notifications"
        title={<>Stay <em>updated</em> on what matters.</>}
        description="View appointment, project, payment, and fabrication updates in one place."
        image="/landing/about-legacy-welder.png"
      />
      <div className="workspace-panel p-5 sm:p-6">
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="workspace-icon h-12 w-12 shrink-0">
                <Filter className="h-6 w-6" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold tracking-tight text-[#f7f7f5] sm:text-2xl">
                  Find the right update fast
                </h2>
                <p className="max-w-xl text-sm leading-6 text-slate-400 sm:text-[14px]">
                  Search all your notifications, then narrow them by category.
                </p>
              </div>
            </div>

            {/* One clear read-all action: it marks every unread notice read, on every page and chip. */}
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  unreadCount > 0 ? 'border-[#f5b400]/50 bg-[#f5b400]/10 text-[#ffd36b]' : 'border-white/10 bg-white/[.04] text-slate-400'
                }`}
                aria-live="polite"
              >
                {unreadCount > 0 ? `${unreadCount} unread` : 'All read'}
              </span>
              <Button
                variant="ghost"
                onClick={markEverythingRead}
                disabled={markAllAsRead.isPending || unreadCount === 0}
                className="h-10 rounded-full px-3 text-[#d7dee8] hover:bg-white/10 hover:text-white"
              >
                <CheckCheck className="mr-2 h-4 w-4" />
                Mark all read
              </Button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchInput}
              maxLength={100}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search notifications"
              aria-label="Search notifications"
              className="h-12 w-full rounded-lg border border-white/12 bg-black/20 pl-12 pr-4 text-sm font-medium text-slate-100 outline-none placeholder:text-slate-500 focus:border-[#f5b400]/70 focus:ring-2 focus:ring-[#f5b400]/15"
            />
          </div>

          <div className="flex flex-wrap gap-3" role="group" aria-label="Notification categories">
            {categoryTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateView({ filter: tab.value, page: 1 })}
                  className={`inline-flex h-11 cursor-pointer items-center gap-3 rounded-lg border px-4 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5b400] ${
                    active
                      ? 'border-[#f5b400]/75 bg-[#f5b400]/10 text-[#ffd36b]'
                      : 'border-white/10 bg-white/[.035] text-slate-300 hover:border-white/20 hover:bg-white/[.07] hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3" role="status" aria-label="Loading notifications">
          {Array.from({ length: 5 }).map((_, i) => (
            <Card key={i} className="rounded-xl shadow-none">
              <CardContent className="p-4">
                <div className="flex gap-4">
                  <Skeleton className="h-10 w-10 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-8 w-8" />}
          title={emptyState.title}
          description={emptyState.description}
          action={search || activeLabel ? (
            <Button variant="outline" className="rounded-lg" onClick={() => { setSearchInput(''); updateView({ filter: 'all', q: '', page: 1 }); }}>
              Show all notifications
            </Button>
          ) : undefined}
        />
      ) : (
        <div className="space-y-4">
          {isError && (
            <p role="alert" className="text-sm text-red-300">
              Could not refresh the notifications. <button type="button" className="underline" onClick={() => refetch()}>Try again</button>
            </p>
          )}
          <div className={`space-y-2.5 transition-opacity ${isFetching && isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={isFetching && isPlaceholderData}>
            {notifications.map((n) => {
              const target = notificationLinkTarget(n.link);
              return (
                <Card
                  key={String(n._id)}
                  onClick={() => openNotification(n)}
                  className={`transition-all duration-200 group hover:shadow-md rounded-xl ${
                    target || !n.isRead ? 'cursor-pointer' : ''
                  } ${
                    !n.isRead
                      ? 'metal-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_18px_30px_rgba(18,22,27,0.08)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_18px_32px_rgba(0,0,0,0.26)]'
                      : 'metal-panel opacity-95 hover:opacity-100'
                  }`}
                >
                  <CardContent className="flex items-start gap-4 p-5">
                    <div
                      className={`mt-0.5 rounded-xl p-2 flex-shrink-0 ${
                        !n.isRead
                            ? 'silver-sheen text-[#171b21]'
                          : 'metal-pill text-[#7a838d]'
                      }`}
                    >
                      {!n.isRead ? (
                        <Bell className="h-4 w-4" aria-label="Unread" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" aria-label="Read" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-sm font-medium ${
                            !n.isRead ? 'text-[#171b21] dark:text-slate-50' : 'text-[#4f5863] dark:text-slate-200'
                          }`}
                        >
                          {String(n.title || '')}
                        </p>
                        {n.createdAt ? (
                          // Relative time from when the notification was created, plus the exact Manila date and time.
                          <time
                            dateTime={String(n.createdAt)}
                            title={formatManilaDateTime(String(n.createdAt))}
                            className="flex shrink-0 flex-col items-end text-right"
                          >
                            <span className="flex items-center gap-1 whitespace-nowrap text-xs text-[#75808b] dark:text-slate-300">
                              <Clock className="h-3 w-3" />
                              {formatApiTimeAgo(String(n.createdAt), now)}
                            </span>
                            <span className="mt-0.5 whitespace-nowrap text-[11px] text-[#8b95a0] dark:text-slate-500">
                              {formatManilaDateTime(String(n.createdAt))}
                            </span>
                          </time>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-[#616a74] dark:text-slate-300 break-words">
                        {String(n.message || '')}
                      </p>
                      {target && (
                        <span className="inline-flex items-center gap-1 mt-2 text-xs font-medium text-[#3d4650] dark:text-slate-200 opacity-70 group-hover:opacity-100 transition-opacity">
                          <ExternalLink className="h-3 w-3" />
                          View details
                        </span>
                      )}
                    </div>

                    {!n.isRead && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="metal-pill h-8 w-8 rounded-lg text-[#7a838d] hover:text-[#171b21] dark:text-slate-300 dark:hover:text-slate-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          markOneRead(n);
                        }}
                        disabled={markAsRead.isPending}
                        title="Mark as read"
                        aria-label="Mark as read"
                      >
                        <Check className="h-4 w-4" />
                      </Button>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-300">
            <span>
              {total} {total === 1 ? 'notification' : 'notifications'}
              {search || activeLabel ? ' found' : ''}
            </span>
            {lastPage > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-xl dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  disabled={page <= 1}
                  onClick={() => updateView({ page: page - 1 })}
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span>Page {Math.min(page, lastPage)} of {lastPage}</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-xl dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  disabled={page >= lastPage}
                  onClick={() => updateView({ page: page + 1 })}
                  aria-label="Next page"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
