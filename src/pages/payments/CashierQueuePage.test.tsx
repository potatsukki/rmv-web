import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

const { auth } = vi.hoisted(() => ({ auth: { user: { _id: 'user-1', roles: [] as string[] } } }));

vi.mock('@/stores/auth.store', () => ({ useAuthStore: () => auth }));
vi.mock('@/stores/theme.store', () => ({ useThemeStore: () => ({ resolvedTheme: 'dark' }) }));
vi.mock('@/hooks/usePayments', () => ({
  usePendingPayments: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useOverduePayments: () => ({ data: { items: [] }, isLoading: false }),
  useVerifyPayment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeclinePayment: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useUsers', () => ({ useSignature: () => ({ data: null }) }));
// Only the wiring is checked here; the queue itself has its own tests.
vi.mock('./components/GcashVerificationQueue', () => ({
  GcashVerificationQueue: ({ readOnly }: { readOnly?: boolean }) => <div data-gcash-read-only={String(Boolean(readOnly))} />,
}));

import { CashierQueuePage } from './CashierQueuePage';

function gcashReadOnly(roles: string[]) {
  auth.user.roles = roles;
  const html = renderToStaticMarkup(<MemoryRouter><CashierQueuePage /></MemoryRouter>);
  return html.match(/data-gcash-read-only="(true|false)"/)?.[1];
}

describe('CashierQueuePage → GCash Payment Verification', () => {
  it('gives the Admin Approve/Reject like the Cashier (QA 2026-11-30)', () => {
    expect(gcashReadOnly(['admin'])).toBe('false');
    expect(gcashReadOnly(['cashier'])).toBe('false');
  });

  it('stays read-only for any other role', () => {
    expect(gcashReadOnly(['sales_staff'])).toBe('true');
  });
});
