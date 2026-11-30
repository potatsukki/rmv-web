import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type CapturedQuery = { queryKey: unknown[]; enabled?: boolean; staleTime?: number; refetchOnWindowFocus?: boolean; queryFn: () => Promise<unknown> };

const { queries, get } = vi.hoisted(() => ({
  queries: [] as CapturedQuery[],
  get: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: { get } }));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQuery: (options: CapturedQuery) => {
    queries.push(options);
    return { data: undefined, isLoading: false, isError: false };
  },
}));

import { useFabricationQueue, useFabricationStaffWorkload } from './useProjects';

function QueueProbe({ id, enabled }: { id?: string; enabled?: boolean }) {
  useFabricationQueue(id, enabled);
  return null;
}

function WorkloadProbe() {
  useFabricationStaffWorkload(true);
  return null;
}

beforeEach(() => {
  queries.length = 0;
  get.mockReset();
});

// QA 2026-11-30: the waiting card shows the place in line / the reserved lead, in realtime.
describe('useFabricationQueue', () => {
  it('reads the queue of one project under the projects key, so every fabrication team push reloads it', async () => {
    renderToStaticMarkup(<QueueProbe id="project-1" enabled />);
    expect(queries[0]!.queryKey).toEqual(['projects', 'project-1', 'fabrication-queue']);
    expect(queries[0]!.enabled).toBe(true);
    expect(queries[0]!.staleTime).toBe(0);
    expect(queries[0]!.refetchOnWindowFocus).toBe(true);

    get.mockResolvedValue({ data: { success: true, data: { kind: 'general', position: 2, total: 3, nextFree: null } } });
    await expect(queries[0]!.queryFn()).resolves.toEqual({ kind: 'general', position: 2, total: 3, nextFree: null });
    expect(get).toHaveBeenCalledWith('/projects/project-1/fabrication-queue');
  });

  it('stays off without a project or when the viewer may not see it', () => {
    renderToStaticMarkup(<QueueProbe id={undefined} enabled />);
    renderToStaticMarkup(<QueueProbe id="project-1" enabled={false} />);
    expect(queries.map((query) => query.enabled)).toEqual([false, false]);
  });
});

describe('useFabricationStaffWorkload', () => {
  it('reloads when the tab comes back (a fabricator added in another tab shows up)', () => {
    renderToStaticMarkup(<WorkloadProbe />);
    expect(queries[0]!.queryKey).toEqual(['fabrication-staff-workload']);
    expect(queries[0]!.refetchOnWindowFocus).toBe(true);
    expect(queries[0]!.staleTime).toBe(0);
  });
});
