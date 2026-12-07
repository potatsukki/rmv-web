import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invalidated, mutations } = vi.hoisted(() => ({
  invalidated: [] as unknown[],
  mutations: [] as { onSuccess?: () => void }[],
}));

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQueryClient: () => ({ invalidateQueries: ({ queryKey }: { queryKey: unknown }) => { invalidated.push(queryKey); } }),
  useMutation: (options: { onSuccess?: () => void }) => {
    mutations.push(options);
    return options;
  },
}));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

import {
  normalizeCashCollectionPage,
  normalizeCashListPage,
  useCollectDesignFeeOnSite,
  useCollectOcularFeeOnSite,
  useReceiveCash,
  useRecordCashCollection,
  useResolveDiscrepancy,
} from './useCash';

beforeEach(() => {
  invalidated.length = 0;
  mutations.length = 0;
});

describe('normalizeCashCollectionPage', () => {
  it('keeps the server total of a paged response', () => {
    expect(normalizeCashCollectionPage({ items: [{ _id: 'a' }], total: 25, page: 2, limit: 20, hasMore: false }))
      .toEqual({ items: [{ _id: 'a' }], total: 25, page: 2, limit: 20, hasMore: false });
  });

  it('reads an older bare-array response as one complete page', () => {
    expect(normalizeCashCollectionPage([{ _id: 'a' }, { _id: 'b' }]))
      .toEqual({ items: [{ _id: 'a' }, { _id: 'b' }], total: 2, page: 1, limit: 2, hasMore: false });
    expect(normalizeCashCollectionPage(undefined)).toMatchObject({ items: [], total: 0, hasMore: false });
  });

  it('reads the paged discrepancy list the same way', () => {
    expect(normalizeCashListPage({ items: [{ _id: 'd1' }], total: 21, page: 1, limit: 20, hasMore: true }))
      .toEqual({ items: [{ _id: 'd1' }], total: 21, page: 1, limit: 20, hasMore: true });
  });
});

describe('cash actions refresh Cash Collections and the dashboard count', () => {
  it.each([
    ['Receive Cash', useReceiveCash],
    ['Resolve Discrepancy', useResolveDiscrepancy],
    ['Record Cash Collection', useRecordCashCollection],
    ['On-site ocular fee', useCollectOcularFeeOnSite],
    ['On-site design fee', useCollectDesignFeeOnSite],
  ])('%s invalidates cash lists and the dashboard summary', (_label, hook) => {
    hook();
    mutations[0]!.onSuccess!();
    expect(invalidated).toContainEqual(['cash']);
    expect(invalidated).toContainEqual(['reports', 'dashboard']);
  });
});
