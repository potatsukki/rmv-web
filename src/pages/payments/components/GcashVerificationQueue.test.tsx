import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GcashQueuePayment } from './GcashVerificationQueue';

const { queue } = vi.hoisted(() => ({ queue: { pending: [] as unknown[] } }));

vi.mock('@/hooks/useGcash', () => ({
  useGcashQueue: (filter: string) => ({
    data: filter === 'pending' ? queue.pending : [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/hooks/useUsers', () => ({ useSignature: () => ({ data: { signatureKey: 'signatures/cashier.png' } }) }));
vi.mock('@/hooks/useUploads', () => ({ useAuthenticatedUrl: () => ({ url: undefined, isLoading: false, error: null }), forgetSignedUrl: vi.fn() }));

import { GcashVerificationQueue } from './GcashVerificationQueue';

function render(readOnly = false) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GcashVerificationQueue readOnly={readOnly} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The buttons of the pending table (its only tbody), in screen order. */
function pendingActions(html: string) {
  const body = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
  return [...body.matchAll(/<button[^>]*class="([^"]*)"[^>]*>([^<]*)<\/button>/g)]
    .map(([, className, label]) => ({ label, className }));
}

// The row from the QA screenshot (Cashier Queue → GCash Payment Verification, 11/30/2026).
const row = (overrides: Partial<GcashQueuePayment> = {}): GcashQueuePayment => ({
  _id: 'pay-1',
  customerName: 'gene legaspi',
  projectTitle: 'Canopy & Gates Project',
  bookingReference: 'PRJ-2026-00125',
  service: 'Canopy & Gates Project',
  amountRequired: 258750,
  amountPaid: 258750,
  referenceNumber: '0965843265489',
  paymentDate: '2026-11-30T12:40:23.000Z',
  createdAt: '2026-11-30T12:40:23.000Z',
  paymentStatus: 'pending_verification',
  ...overrides,
});

beforeEach(() => {
  queue.pending = [row()];
});

describe('GcashVerificationQueue actions (QA Errol 11/30: "Approve" walang kulay)', () => {
  it('shows View · Approve · Reject, with a green Approve next to the red Reject', () => {
    const actions = pendingActions(render());
    expect(actions.map((action) => action.label)).toEqual(['View', 'Approve', 'Reject']);

    const approve = actions[1]!.className;
    expect(approve).toContain('rgba(34,197,94,0.94)'); // the same green as the Cashier Queue "Verify"
    expect(approve).toContain('text-white');
    expect(approve).not.toContain('#20242a'); // no longer the dark default button
    expect(actions[2]!.className).toContain('#d5736b'); // Reject stays red
  });

  it('has no Approve for a flagged duplicate reference, only Reject', () => {
    queue.pending = [row({ duplicateReference: true })];
    expect(pendingActions(render()).map((action) => action.label)).toEqual(['View', 'Reject']);
  });

  it('shows View only when read-only', () => {
    expect(pendingActions(render(true)).map((action) => action.label)).toEqual(['View']);
  });
});

// QA 2026-12-05 (Cashier Queue): Approve/Reject were off-screen behind a sideways scroll.
describe('GcashVerificationQueue fits its panel', () => {
  it('has no sideways scroll: a 7-column table on wide panels and cards on narrow ones', () => {
    const html = render();
    expect(html).not.toContain('overflow-x-auto');
    const headers = [...html.slice(html.indexOf('<thead>'), html.indexOf('</thead>')).matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(([, label]) => label);
    expect(headers).toEqual(['Booking', 'Customer', 'Amount', 'GCash Reference', 'Dates', 'Status', 'Actions']);
    expect(html).toContain('hidden w-full text-sm @5xl:table');
    const table = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
    expect(table).toMatch(/class="[^"]*\bw-max flex-nowrap"[^>]*><button/);
    expect(table.match(/<dd class="whitespace-nowrap">/g)).toHaveLength(2);
    const start = html.indexOf('<ul class="space-y-3 @5xl:hidden">');
    const cards = html.slice(start, html.indexOf('</ul>', start));
    expect([...cards.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, label]) => label)).toEqual(['View', 'Approve', 'Reject']);
    expect(cards).toContain('0965843265489');
  });
});
