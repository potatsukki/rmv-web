import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Notification } from '@/lib/types';

const { auth, store, history, actions } = vi.hoisted(() => ({
  auth: { user: { _id: 'me', roles: ['cashier'] as string[] } },
  store: { unreadCount: 0 },
  history: {
    params: [] as Record<string, string>[],
    data: undefined as undefined | { items: unknown[]; total: number; page: number; limit: number; hasMore: boolean; unreadCount: number },
    isLoading: false,
  },
  actions: { markRead: vi.fn(), markAll: vi.fn() },
}));

vi.mock('@/stores/auth.store', () => ({ useAuthStore: (selector: (state: typeof auth) => unknown) => selector(auth) }));
vi.mock('@/stores/notification.store', () => ({ useNotificationStore: (selector: (state: typeof store) => unknown) => selector(store) }));
vi.mock('@/hooks/useNow', () => ({ useNow: () => new Date('2026-11-30T08:00:00.000Z') }));
vi.mock('@/hooks/useNotifications', () => ({
  useNotificationHistory: (params: Record<string, string>) => {
    history.params.push(params);
    return { data: history.data, isLoading: history.isLoading, isError: false, isFetching: false, isPlaceholderData: false, refetch: vi.fn() };
  },
  useMarkAsRead: () => ({ mutate: actions.markRead, isPending: false }),
  useMarkAllAsRead: () => ({ mutate: actions.markAll, isPending: false }),
}));

import { NotificationsPage, notificationEmptyState } from './NotificationsPage';

const notice = (overrides: Partial<Notification>): Notification => ({
  _id: 'n1', userId: 'me', category: 'payment', title: 'Cash to Receive', message: 'Kendl collected ₱650.00.',
  link: '/cash', isRead: false, createdAt: '2026-11-30T07:30:00.000Z', ...overrides,
});

function render(url = '/notifications', roles: string[] = ['cashier']) {
  auth.user.roles = roles;
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[url]}>
      <NotificationsPage />
    </MemoryRouter>,
  );
}

/** The chip labels, in order, and which one is pressed. */
function chips(html: string) {
  const group = html.slice(html.indexOf('aria-label="Notification categories"'));
  return [...group.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>.*?<span>([^<]+)<\/span><\/button>/g)]
    .map(([, pressed, label]) => (pressed === 'true' ? `[${label}]` : label));
}

beforeEach(() => {
  history.params.length = 0;
  history.isLoading = false;
  history.data = { items: [notice({})], total: 1, page: 1, limit: 20, hasMore: false, unreadCount: 1 };
  store.unreadCount = 1;
  actions.markRead.mockClear();
  actions.markAll.mockClear();
});

describe('NotificationsPage (history on the server, 2026-11-30)', () => {
  it('keeps the Cashier chips All / Payments / Blueprints / System', () => {
    expect(chips(render())).toEqual(['[All]', 'Payments', 'Blueprints', 'System']);
  });

  it('keeps the other roles\' chips', () => {
    expect(chips(render('/notifications', ['sales_staff']))).toEqual(
      ['[All]', 'Assigned', 'Appointments', 'Reschedule', 'Projects', 'Payments', 'Blueprints', 'Fabrication', 'System'],
    );
    expect(chips(render('/notifications', ['appointment_agent']))).toEqual(['[All]', 'Appointments', 'Reschedule', 'System']);
  });

  it('asks the server for the chip, the search and the page from the address bar', () => {
    const html = render('/notifications?filter=system&q=%20design%20fee%20&page=2');
    expect(chips(html)).toEqual(['All', 'Payments', 'Blueprints', '[System]']);
    expect(history.params.at(-1)).toEqual({ excludeCategories: 'payment,blueprint', q: 'design fee', page: '2', limit: '20' });
    expect(html).toContain('value=" design fee "');
  });

  it('ignores a chip this role does not have', () => {
    render('/notifications?filter=assigned');
    expect(history.params.at(-1)).toEqual({ page: '1', limit: '20' });
  });

  it('pages through every result with the count of what was found', () => {
    history.data = { items: [notice({})], total: 45, page: 2, limit: 20, hasMore: true, unreadCount: 3 };
    const html = render('/notifications?filter=payment&q=cash&page=2');
    expect(html).toContain('45 notifications found');
    expect(html).toContain('Page 2 of 3');
    expect(html).toContain('aria-label="Previous page"');
    expect(html).toContain('aria-label="Next page"');
  });

  it('shows the one global unread count and never marks everything read just by opening the page', () => {
    store.unreadCount = 7;
    const html = render();
    expect(html).toContain('7 unread');
    expect(actions.markAll).not.toHaveBeenCalled();
    expect(actions.markRead).not.toHaveBeenCalled();
    expect(html.match(/Mark all read/g)).toHaveLength(1);
  });

  it('disables Mark all read when nothing is unread', () => {
    store.unreadCount = 0;
    const html = render();
    expect(html).toContain('All read');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Mark all read<\/button>/);
  });

  it('shows "View details" only for a link this app can open, old cash links included', () => {
    history.data = {
      items: [
        notice({ _id: 'a', title: 'Cash Collection Recorded', link: '/cash/64b000000000000000000001' }),
        notice({ _id: 'b', title: 'Outside link', link: 'https://example.com' }),
        notice({ _id: 'c', title: 'No link', link: undefined, isRead: true }),
      ],
      total: 3, page: 1, limit: 20, hasMore: false, unreadCount: 2,
    };
    const html = render();
    expect(html.match(/View details/g)).toHaveLength(1);
    expect(html.match(/aria-label="Mark as read"/g)).toHaveLength(2);
  });

  it('explains an empty result for the search and the chip, with a way back to all', () => {
    history.data = { items: [], total: 0, page: 1, limit: 20, hasMore: false, unreadCount: 0 };
    const searched = render('/notifications?filter=payment&q=zzz');
    expect(searched).toContain('No notifications match “zzz”');
    expect(searched).toContain('Nothing in Payments matches. Try All or a shorter search.');
    expect(searched).toContain('Show all notifications');

    const chipOnly = render('/notifications?filter=blueprint');
    expect(chipOnly).toContain('No Blueprints notifications');

    const nothing = render('/notifications');
    expect(nothing).toContain('No notifications yet');
    expect(nothing).not.toContain('Show all notifications');
  });

  it('shows a skeleton while the first page loads', () => {
    history.isLoading = true;
    history.data = undefined;
    expect(render()).toContain('aria-label="Loading notifications"');
  });
});

describe('notificationEmptyState', () => {
  it('words each case', () => {
    expect(notificationEmptyState(null, '')).toEqual({ title: 'No notifications yet', description: 'Updates about your work will appear here as they happen.' });
    expect(notificationEmptyState('System', '')).toEqual({ title: 'No System notifications', description: 'System updates will appear here.' });
    expect(notificationEmptyState(null, 'gcash').title).toBe('No notifications match “gcash”');
  });
});
