import { describe, expect, it } from 'vitest';

import {
  CASH_FLOW_PAGE_SIZE,
  cashFlowFilterLabel,
  cashFlowLastPage,
  cashFlowQueryParams,
  discrepancyFilterLabel,
  discrepancyQueryParams,
  parseCashFlowSearch,
  parseDiscrepancySearch,
} from './CashCollectionsPage';

const search = (query: string) => parseCashFlowSearch(new URLSearchParams(query));

describe('Cash Collections filter and pages', () => {
  it('opens the dashboard card link on the collected (To Receive) records, page 1', () => {
    expect(search('status=collected')).toEqual({ filter: 'collected', page: 1 });
    expect(cashFlowQueryParams('collected', 1)).toEqual({ status: 'collected', page: '1', limit: String(CASH_FLOW_PAGE_SIZE) });
  });

  it('defaults to All, so received and discrepancy history stays in reach', () => {
    expect(search('')).toEqual({ filter: 'all', page: 1 });
    expect(cashFlowQueryParams('all', 1)).toEqual({ page: '1', limit: '20' });
    expect(search('status=received&page=3')).toEqual({ filter: 'received', page: 3 });
    expect(cashFlowQueryParams('received', 3)).toEqual({ status: 'received', page: '3', limit: '20' });
  });

  it('ignores an unknown status or a bad page number', () => {
    expect(search('status=cash_pending&page=-2')).toEqual({ filter: 'all', page: 1 });
    expect(search('status=discrepancy&page=abc')).toEqual({ filter: 'discrepancy', page: 1 });
  });

  it('pages through more than 20 records', () => {
    expect(cashFlowLastPage(0)).toBe(1);
    expect(cashFlowLastPage(20)).toBe(1);
    expect(cashFlowLastPage(25)).toBe(2);
    expect(cashFlowLastPage(41, 20)).toBe(3);
  });

  it('opens the Admin card link on unresolved discrepancies, paged on its own', () => {
    const parsed = parseDiscrepancySearch(new URLSearchParams('discrepancy=unresolved'));
    expect(parsed).toEqual({ filter: 'unresolved', page: 1, requested: true });
    expect(discrepancyQueryParams('unresolved', 1)).toEqual({ resolved: 'false', page: '1', limit: '20' });
    expect(discrepancyQueryParams('resolved', 2)).toEqual({ resolved: 'true', page: '2', limit: '20' });
    expect(discrepancyQueryParams('all', 1)).toEqual({ page: '1', limit: '20' });
    // Collections and discrepancies keep separate filters and pages.
    const both = new URLSearchParams('status=collected&page=2&discrepancy=resolved&dpage=3');
    expect(parseCashFlowSearch(both)).toEqual({ filter: 'collected', page: 2 });
    expect(parseDiscrepancySearch(both)).toEqual({ filter: 'resolved', page: 3, requested: true });
  });

  it('shows all discrepancies by default and ignores unknown values', () => {
    expect(parseDiscrepancySearch(new URLSearchParams(''))).toEqual({ filter: 'all', page: 1, requested: false });
    expect(parseDiscrepancySearch(new URLSearchParams('discrepancy=open&dpage=0'))).toMatchObject({ filter: 'all', page: 1 });
    expect(discrepancyFilterLabel('unresolved')).toBe('Unresolved');
  });

  it('names the collected filter from the viewer side', () => {
    expect(cashFlowFilterLabel('collected', false)).toBe('To Receive');
    expect(cashFlowFilterLabel('collected', true)).toBe('Pending Turnover');
    expect(cashFlowFilterLabel('all', true)).toBe('All');
  });
});
