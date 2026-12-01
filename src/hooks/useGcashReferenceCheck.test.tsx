import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type CapturedQuery = {
  queryKey: unknown[];
  enabled?: boolean;
  gcTime?: number;
  retry?: boolean;
  refetchOnWindowFocus?: boolean;
  queryFn: (context: { signal: AbortSignal }) => Promise<unknown>;
};

const { queries, post } = vi.hoisted(() => ({ queries: [] as CapturedQuery[], post: vi.fn() }));

vi.mock('@/lib/api', () => ({ api: { post, get: vi.fn() } }));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQuery: (options: CapturedQuery) => {
    queries.push(options);
    return { data: undefined, isFetching: false, isError: false, refetch: vi.fn() };
  },
}));

import { fetchGcashReferenceAvailability, referenceCheckStatus, useGcashReferenceCheck } from './useGcash';

function Probe({ reference, enabled = true }: { reference: string; enabled?: boolean }) {
  const { status } = useGcashReferenceCheck(reference, { enabled });
  return <span>{status}</span>;
}

beforeEach(() => {
  queries.length = 0;
  post.mockReset();
});

describe('referenceCheckStatus', () => {
  const base = { valid: true, current: true, isFetching: false, isError: false };
  it('maps the live check to the form messages', () => {
    expect(referenceCheckStatus({ ...base, valid: false })).toBe('idle');
    expect(referenceCheckStatus({ ...base, current: false })).toBe('checking');
    expect(referenceCheckStatus({ ...base, isFetching: true, data: { available: true } })).toBe('checking');
    expect(referenceCheckStatus({ ...base, isError: true })).toBe('error');
    expect(referenceCheckStatus({ ...base, data: { available: true } })).toBe('available');
    expect(referenceCheckStatus({ ...base, data: { available: false } })).toBe('duplicate');
  });
});

describe('useGcashReferenceCheck', () => {
  it('shows "checking" for a fresh valid number and asks only after it settles (no stale answer)', () => {
    expect(renderToStaticMarkup(<Probe reference="1234567890123" />)).toContain('checking');
    expect(queries[0]!.enabled).toBe(false);
    expect(queries[0]!.queryKey).toEqual(['payments', 'gcash', 'reference-check', null]);
    expect(queries[0]!.gcTime).toBe(0);
    expect(queries[0]!.retry).toBe(false);
    expect(queries[0]!.refetchOnWindowFocus).toBe(false);
  });

  it('stays idle (no request) for an incomplete number or when the GCash form is not shown', () => {
    expect(renderToStaticMarkup(<Probe reference="12345" />)).toContain('idle');
    expect(renderToStaticMarkup(<Probe reference="1234567890123" enabled={false} />)).toContain('idle');
    expect(queries.every((query) => query.enabled === false)).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it('posts the reference in the body (never in the URL) with an abort signal', async () => {
    post.mockResolvedValue({ data: { success: true, data: { available: false } } });
    const signal = new AbortController().signal;
    await expect(fetchGcashReferenceAvailability('1234567890123', signal)).resolves.toEqual({ available: false });
    expect(post).toHaveBeenCalledWith('/payments/gcash/reference-check', { referenceNumber: '1234567890123' }, { signal });
  });
});
