import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { invalidateVisitReportQueries } from './visit-report-queries';

describe('invalidateVisitReportQueries', () => {
  it('reloads every visit report list, My Pending Reports and the dashboard count together', () => {
    const qc = new QueryClient();
    const keys = [
      ['visit-reports', 'list', { stage: 'appointment', limit: '100' }],
      ['visit-reports', 'pending', { page: '2', limit: '20', visitType: 'ocular' }],
      ['visit-reports', 'appointment', 'visit-1'],
      ['reports', 'dashboard'],
      ['projects', 'list'],
    ];
    for (const key of keys) qc.setQueryData(key, { ok: true });

    invalidateVisitReportQueries(qc);

    const stale = (key: unknown[]) => qc.getQueryState(key)?.isInvalidated;
    expect(keys.slice(0, 4).map(stale)).toEqual([true, true, true, true]);
    expect(stale(keys[4]!)).toBe(false);
  });
});
