import { beforeEach, describe, expect, it, vi } from 'vitest';

type Query = { queryFn: (context: { signal: AbortSignal }) => Promise<unknown>; queryKey: unknown[]; enabled: boolean; placeholderData?: unknown; refetchInterval?: () => number | false };
const { queries, get } = vi.hoisted(() => ({ queries: [] as Query[], get: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { get } }));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQuery: (query: Query) => { queries.push(query); return {}; },
}));
import { useAvailableDays, useAvailableSlots } from './useAppointments';

beforeEach(() => { queries.length = 0; vi.clearAllMocks(); });

describe('availability requests', () => {
  it('refreshes visible booking slots even when another customer does not receive the ocular notification', () => {
    useAvailableSlots('2026-12-07', 'office');
    expect(queries[0]!.refetchInterval?.()).toBe(30_000);
  });
  it.each(['day', 'month'])('passes cancellation through to the %s HTTP request', async (kind) => {
    get.mockResolvedValue({ data: { data: { slots: [], days: [] } } });
    const options = { salesStaffId: 'sales-1', projectId: 'project-1', route: { travelMinutes: 31, distanceKm: 9 } };
    if (kind === 'day') useAvailableSlots('2027-01-15', 'ocular', options);
    else useAvailableDays('2027-01', 'ocular', options);
    const controller = new AbortController();
    await queries[0]!.queryFn({ signal: controller.signal });
    expect(get).toHaveBeenCalledWith(kind === 'day' ? '/appointments/slots' : '/appointments/slots/days', {
      signal: controller.signal,
      params: { ...(kind === 'day' ? { date: '2027-01-15' } : { month: '2027-01' }), type: 'ocular', salesStaffId: 'sales-1', projectId: 'project-1', travelMinutes: 31, distanceKm: 9 },
    });
    controller.abort();
    expect(get.mock.calls[0]![1].signal.aborted).toBe(true);
  });

  it('does not carry another route or month summary into a new availability lookup', () => {
    useAvailableDays('2027-01', 'ocular', { route: { travelMinutes: 10 }, enabled: false });
    useAvailableDays('2027-01', 'ocular', { route: { travelMinutes: 90 } });
    useAvailableDays('2027-02', 'ocular', { route: { travelMinutes: 90 } });
    expect(queries[0]!.enabled).toBe(false);
    expect(queries[1]!.queryKey).not.toEqual(queries[0]!.queryKey);
    expect(queries[2]!.queryKey).not.toEqual(queries[1]!.queryKey);
    expect(queries.every((query) => query.placeholderData === undefined)).toBe(true);
  });
});
