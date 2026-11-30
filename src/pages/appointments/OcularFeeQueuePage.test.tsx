import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, fees } = vi.hoisted(() => ({
  auth: { user: { _id: 'user-1', roles: [] as string[] } },
  fees: { items: [] as unknown[] },
}));

vi.mock('@/stores/auth.store', () => ({
  useAuthStore: (selector: (state: typeof auth) => unknown) => selector(auth),
}));
vi.mock('@/hooks/useAppointments', () => ({
  usePendingOcularFees: () => ({ data: fees.items, isLoading: false, isError: false, refetch: vi.fn() }),
  useVerifyOcularFee: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeclineOcularFee: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useUploads', () => ({ useGetDownloadUrl: () => ({ mutateAsync: vi.fn(), isPending: false }) }));

import { OcularFeeQueuePage } from './OcularFeeQueuePage';

// The card from the QA screenshot (Payments → Ocular Fees, 11/30/2026).
const awaitingPayment = {
  _id: 'appt-1',
  customerName: 'Eizen Sosuke',
  date: '2026-11-30',
  formattedAddress: 'Tagulod, Candaba, Pampanga, Central Luzon, Philippines',
  ocularFee: 4660,
  distanceKm: 77.8,
  ocularFeeStatus: 'pending',
};

function render(roles: string[]) {
  auth.user.roles = roles;
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <OcularFeeQueuePage isEmbedded />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fees.items = [awaitingPayment];
});

describe('OcularFeeQueuePage → Record Cash Received', () => {
  it('shows it to the Admin as well as the Cashier (QA 2026-11-30)', () => {
    const admin = render(['admin']);
    expect(admin).toContain('Eizen Sosuke');
    expect(admin).toContain('Awaiting Payment');
    expect(admin).toContain('Record Cash Received');
    expect(render(['cashier'])).toContain('Record Cash Received');
  });

  it('still hides it from other roles', () => {
    expect(render(['sales_staff'])).not.toContain('Record Cash Received');
  });

  it('keeps Verify / Decline for an online payment waiting for review, without Record Cash', () => {
    fees.items = [{ ...awaitingPayment, ocularFeeStatus: 'proof_submitted' }];
    const admin = render(['admin']);
    expect(admin).toContain('Verify');
    expect(admin).toContain('Decline');
    expect(admin).not.toContain('Record Cash Received');
  });
});
