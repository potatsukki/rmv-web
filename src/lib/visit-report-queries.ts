import type { QueryClient } from '@tanstack/react-query';

/**
 * Every visit report list (stage tabs, My Pending Reports, by appointment, detail) and the
 * dashboard's Pending Reports count reload together after a report or its visit changes
 * (QA 2026-11-30: the count and the list it opens must never disagree).
 */
export function invalidateVisitReportQueries(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['visit-reports'] });
  qc.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
}
