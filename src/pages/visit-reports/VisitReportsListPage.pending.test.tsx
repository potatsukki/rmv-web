import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PendingVisitReportGroup, PendingVisitReportsResponse, VisitReport } from '@/lib/types';

// My Pending Reports (QA 2026-11-30): the visits behind the Sales Staff dashboard's Pending Reports.
const { pendingQuery, requests, stageRequests } = vi.hoisted(() => ({
  pendingQuery: {
    data: undefined as PendingVisitReportsResponse | undefined,
    isLoading: false,
    isError: false,
    refetch: () => undefined,
  },
  requests: [] as Record<string, string>[],
  stageRequests: [] as unknown[],
}));

vi.mock('@/stores/auth.store', () => ({ useAuthStore: () => ({ user: { _id: 'sales-1', roles: ['sales_staff'] } }) }));
vi.mock('@/hooks/useVisitReports', () => ({
  usePendingVisitReports: (params: Record<string, string>) => { requests.push(params); return pendingQuery; },
  useVisitReports: (params: unknown) => { stageRequests.push(params); return { data: { items: [] }, isLoading: false, isError: false, refetch: () => undefined }; },
}));

import { VisitReportsListPage, visitTypeLabel } from './VisitReportsListPage';

function report(id: string, extra: Partial<VisitReport> = {}): VisitReport {
  return {
    _id: id,
    appointmentId: { _id: `${id}-visit`, date: '2026-11-27', slotCode: '16:00' },
    customerId: { _id: 'c1', firstName: 'R-jay', lastName: 'Salazar' } as unknown as string,
    salesStaffId: 'sales-1',
    status: 'draft',
    visitType: 'consultation',
    serviceType: 'railings',
    photoKeys: [], videoKeys: [], sketchKeys: [], referenceImageKeys: [],
    createdAt: '2026-11-26T02:00:00Z',
    updatedAt: '2026-11-28T13:11:00Z',
    ...extra,
  } as VisitReport;
}

function group(appointmentId: string, reports: VisitReport[], extra: Partial<PendingVisitReportGroup> = {}): PendingVisitReportGroup {
  return { appointmentId, visitTypes: ['consultation'], status: 'draft', latestUpdate: '2026-11-28T13:11:00Z', reports, ...extra };
}

function render(path = '/visit-reports/pending') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}><VisitReportsListPage mode="pending" /></MemoryRouter>,
  );
}

beforeEach(() => {
  requests.length = 0;
  stageRequests.length = 0;
  pendingQuery.isLoading = false;
  pendingQuery.isError = false;
  pendingQuery.data = {
    items: [
      group('visit-1', [report('returned-1', { status: 'returned' }), report('draft-1', { serviceType: 'grills' })], { status: 'returned' }),
      group('visit-2', [report('ocular-1', {
        visitType: 'ocular',
        customerId: { _id: 'c2', firstName: 'Leon', lastName: 'Kennedy' } as unknown as string,
      })], { visitTypes: ['ocular'] }),
    ],
    total: 14,
    counts: { all: 14, consultation: 9, ocular: 5 },
    page: 1,
    limit: 20,
    hasMore: false,
  };
});

describe('My Pending Reports', () => {
  it('lists consultation and ocular visits with the dashboard total and per-type counts', () => {
    const html = render();
    expect(requests).toEqual([{ page: '1', limit: '20' }]);
    expect(stageRequests).toEqual([]);
    expect(html).toContain('My Pending Reports');
    for (const chip of ['All (14)', 'Consultation (9)', 'Ocular (5)']) expect(html).toContain(`>${chip}</button>`);
    expect(html).toContain('14 pending visits');
    expect(html).toContain('R-jay Salazar');
    expect(html).toContain('Leon Kennedy');
    expect(html).toContain('>Ocular<');
    expect(html).toContain('>Consultation<');
    // Draft / Returned badge and pending item count.
    expect(html).toContain('>Returned<');
    expect(html).toContain('>Draft<');
    expect(html).toContain('2 pending items');
    expect(html).toContain('Nov 27, 2026 · 4:00 PM');
    // Nothing here is submitted, so there is no Submitted column; the stage lists keep theirs.
    expect(html).not.toContain('>Submitted<');
    expect(html).toContain('Pending Items');
  });

  it('opens the first pending report of a visit (returned first)', () => {
    const html = render();
    expect(html).toContain('href="/visit-reports/returned-1"');
    expect(html).toContain('href="/visit-reports/ocular-1"');
    expect(html).not.toContain('href="/visit-reports/draft-1"');
  });

  it('reads the visit type, search and page from the URL, so Back restores them', () => {
    pendingQuery.data!.total = 25;
    pendingQuery.data!.page = 2;
    const html = render('/visit-reports/pending?type=ocular&q=leon&page=2');
    expect(requests).toEqual([{ page: '2', limit: '20', visitType: 'ocular', search: 'leon' }]);
    expect(html).toContain('25 pending visits · Showing 21–25');
    expect(html).toContain('Page 2 of 2');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Ocular \(5\)<\/button>/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>All \(14\)<\/button>/);
  });

  it('shows a skeleton, not a zero, while loading', () => {
    pendingQuery.data = undefined;
    pendingQuery.isLoading = true;
    const html = render();
    expect(html).not.toContain('0 pending visits');
    expect(html).not.toContain('No pending reports');
    expect(html).toContain('>All</button>');
  });

  it('shows an error with Retry instead of an empty list', () => {
    pendingQuery.data = undefined;
    pendingQuery.isError = true;
    const html = render();
    expect(html).toContain('Unable to load');
    expect(html).not.toContain('No pending reports');
  });

  it('says when nothing is pending', () => {
    pendingQuery.data = { items: [], total: 0, counts: { all: 0, consultation: 0, ocular: 0 }, page: 1, limit: 20, hasMore: false };
    expect(render()).toContain('No pending reports');
  });
});

describe('visitTypeLabel', () => {
  it('names one or both visit types', () => {
    expect(visitTypeLabel(['consultation'])).toBe('Consultation');
    expect(visitTypeLabel(['ocular'])).toBe('Ocular');
    expect(visitTypeLabel(['ocular', 'consultation'])).toBe('Consultation + Ocular');
  });
});
