import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blueprint } from '@/lib/types';

const state = vi.hoisted(() => ({
  role: 'customer',
  blueprint: undefined as Blueprint | undefined,
  itemBlueprints: [] as Blueprint[],
  items: [] as Array<{ _id: string; title: string; serviceType: string }>,
}));
vi.mock('@/hooks/useBlueprints', () => ({
  useLatestBlueprint: () => ({ data: state.blueprint }),
  useBlueprintsByProject: () => ({ data: state.blueprint ? [state.blueprint] : [], isLoading: false }),
  useLatestBlueprints: () => state.itemBlueprints.map((data) => ({ data })),
  useBlueprintDraft: () => ({}),
  useQuotationHistory: () => ({}),
  useApproveComponent: () => ({}),
  useRequestBlueprintRevision: () => ({}),
  useUpsertBlueprintDraft: () => ({}),
  useFinalizeBlueprintDraft: () => ({}),
}));
vi.mock('@/hooks/useProjects', () => ({
  useProject: () => ({ data: { _id: 'p1', title: 'Project', status: 'blueprint', engineerIds: ['engineer'], items: state.items } }),
  useProjectFeeSummary: () => ({}),
  useSelectProjectPaymentPlan: () => ({}),
}));
vi.mock('@/hooks/usePayments', () => ({ usePaymentPlan: () => ({ isFetched: true }) }));
vi.mock('@/hooks/useConfig', () => ({ useConfigs: () => ({ data: [] }) }));
vi.mock('@/hooks/useUploads', () => ({
  useAuthenticatedUrl: () => ({}), openAuthenticatedFile: vi.fn(), uploadFileToR2: vi.fn(),
}));
vi.mock('@/stores/auth.store', () => ({
  useAuthStore: (selector: (value: unknown) => unknown) => selector({ user: { _id: state.role, roles: [state.role] } }),
}));
vi.mock('@/stores/theme.store', () => ({ useThemeStore: () => ({ resolvedTheme: 'dark' }) }));

import { BlueprintTab } from './BlueprintTab';

function blueprint(overrides: Partial<Blueprint> = {}): Blueprint {
  return {
    _id: 'b1', projectId: 'p1', version: 1, blueprintKey: 'blueprint.pdf',
    blueprintApproved: true, costingApproved: false, status: 'uploaded',
    revisionRefKeys: [], quotationReviewStatus: 'sent_to_customer', createdAt: '2026-12-02T00:00:00Z',
    quotation: { total: 5000, subtotal: 5000, estimatedDuration: '2-3 Weeks', lineItems: [
      { label: 'Stainless railing', quantity: 1, materials: 4000, labor: 0, amount: 4000 },
      { label: 'Design Fee (Layout & Blueprint)', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ] },
    ...overrides,
  };
}
const page = () => renderToStaticMarkup(
  <MemoryRouter><BlueprintTab projectId="p1" mode="costing" /></MemoryRouter>,
).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

beforeEach(() => {
  state.role = 'customer';
  state.blueprint = blueprint();
  state.items = [];
  state.itemBlueprints = [];
});

describe('customer Costing tab', () => {
  it('gives the assigned engineer costing rows with Add costing row and the Costing Summary', () => {
    state.role = 'engineer';
    state.blueprint = undefined;
    const result = page();
    expect(result).toContain('0 editable items Direct Cost = Quantity × Unit Cost');
    expect(result).toContain('Add costing row');
    expect(result).toContain('No costing rows yet');
    expect(result).toContain('Costing Summary Direct cost ₱0.00');
    expect(result).toContain('Grand Total VAT inclusive ₱0.00');
    expect(result).not.toContain('OCM');
    expect(result).not.toContain('Quotation total');
    expect(result).toContain('Work duration Days Weeks Days count Monday to Saturday. 1 week = 7 days.');
  });

  it('shows released items and fees next to the unchanged total before billing approval', () => {
    const result = page();
    expect(result).toContain('Stainless railing 1 ₱4,000.00 ₱4,000.00');
    expect(result).toContain('Fixed design fee ₱1,000.00');
    expect(result).toContain('Grand Total VAT inclusive ₱5,000.00');
    expect(result).toContain('Total Billing ₱5,000.00');
    expect(result).toContain('Estimated Completion Time: 2-3 Weeks');
    expect(result).toContain('Approve Billing');
    expect(result).not.toContain('Internal Use Only');
  });

  it('keeps unreleased quotation rows hidden', () => {
    state.blueprint = blueprint({ quotationReviewStatus: 'for_review' });
    const result = page();
    expect(result).toContain('The quotation has not been released');
    expect(result).not.toContain('Stainless railing');
    expect(result).not.toContain('Design Fee (Layout');
    expect(result).not.toContain('Fixed design fee');
  });

  it('includes each approved project item breakdown and preserves the combined total', () => {
    state.items = [
      { _id: 'i1', title: 'Railing project item', serviceType: 'railings' },
      { _id: 'i2', title: 'Gate project item', serviceType: 'gates' },
    ];
    state.blueprint = blueprint({ costingApproved: true });
    state.itemBlueprints = [state.blueprint, blueprint({ _id: 'b2', costingApproved: true, quotation: {
      total: 2000, lineItems: [{ label: 'Stainless gate', quantity: 1, materials: 2000, labor: 0, amount: 2000 }],
    } })];
    const result = page();
    expect(result).toContain('Railing project item');
    expect(result).toContain('Gate project item');
    expect(result).toContain('Stainless railing 1 ₱4,000.00');
    expect(result).toContain('Stainless gate 1 ₱2,000.00');
    expect(result.match(/Fixed design fee/g)).toHaveLength(1);
    expect(result).toContain('Combined Total Billing ₱7,000.00');
  });

  it.each(['admin', 'engineer'])('shows the sent costing rows and summary to %s, view only', (role) => {
    state.role = role;
    state.blueprint = blueprint({ quotation: { total: 5000, subtotal: 5000, lineItems: [
      { label: 'Tube Material: SS304', quantity: 2, materials: 2000, labor: 0, amount: 4000, group: 'Materials (SS304, Brushed)', unit: 'length' },
      { label: 'Design Fee (Layout & Blueprint)', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ] } });
    const result = page();
    expect(result).toContain(role === 'admin' ? 'Costing Sheet' : 'Costing Pending Review');
    expect(result).toContain('Materials (SS304, Brushed) ₱4,000.00 Tube Material: SS304 2 length ₱2,000.00 ₱4,000.00');
    expect(result).toContain('Fixed design fee ₱1,000.00');
    expect(result).toContain('Grand Total VAT inclusive ₱5,000.00');
    expect(result).not.toContain('Add costing row');
  });
});
