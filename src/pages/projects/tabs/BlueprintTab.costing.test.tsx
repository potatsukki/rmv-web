import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blueprint } from '@/lib/types';

const state = vi.hoisted(() => ({
  role: 'customer',
  blueprint: undefined as Blueprint | undefined,
  itemBlueprints: [] as Blueprint[],
  items: [] as Array<{ _id: string; title: string; serviceType: string }>,
  plan: undefined as { _id: string; createdAt: string; stages: unknown[] } | undefined,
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
vi.mock('@/hooks/usePayments', () => ({ usePaymentPlan: () => ({ isFetched: true, data: state.plan }) }));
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
  state.plan = undefined;
});

/** Sent the QA #8/#9 way: the engineer's Review & Send approves the design and billing. */
const engineerApproved = (overrides: Partial<Blueprint> = {}) => blueprint({ costingApproved: true, status: 'approved', ...overrides });

describe('customer Costing tab', () => {
  it('gives the assigned engineer the fixed costing rows A. Materials … D. Others and the Costing Summary', () => {
    state.role = 'engineer';
    state.blueprint = undefined;
    const result = page();
    expect(result).not.toContain('editable items');
    expect(result).toContain('List the materials, work and fees under A. Materials, B. Fabrication, C. Installation and D. Others. Shop Drawing is auto-filled in D. Others.');
    expect(result).toContain('A. Materials 0 ₱0.00 No items yet. + Add item B. Fabrication 0 ₱0.00');
    expect(result).toContain('C. Installation 0 ₱0.00 No items yet. + Add item D. Others');
    expect(result).not.toContain('Add costing row');
    expect(result).not.toContain('No costing rows yet');
    expect(result).toContain('Costing Summary Direct cost ₱0.00');
    expect(result).toContain('Grand Total VAT inclusive ₱0.00');
    expect(result).not.toContain('OCM');
    expect(result).not.toContain('Quotation total');
    expect(result).toContain('Work duration weeks 1 week = 7 days.');
  });

  it('shows the customer the billing summary table (items and totals, no quotation header), then Choose Payment Plan with no Approve step (QA #8/#9)', () => {
    state.blueprint = engineerApproved();
    const result = page();
    expect(result).toContain('Your quotation, reviewed and approved by the engineer.');
    // Billing summary table only (2026-12-03): items and totals, no quotation title/details/signatures.
    expect(result).toContain('Billing Summary Completed');
    expect(result).toContain('No. Description Qty Unit Unit Price Amount');
    expect(result).toContain('Stainless railing 1 — ₱4,000.00 ₱4,000.00');
    expect(result).toContain('D. OTHERS');
    expect(result).toContain('Shop Drawing 1 lot ₱1,000.00 ₱1,000.00');
    expect(result).toContain('TOTAL ₱5,000.00 VAT inclusive');
    expect(result).not.toContain('Total Amount');
    expect(result).not.toContain('Costing Summary');
    expect(result).not.toContain('QUOTATION');
    expect(result).not.toContain('Quote No.');
    expect(result).not.toContain('Conforme');
    expect(result).toContain('Design &amp; Billing Approved');
    expect(result).toContain('Choose Payment Plan');
    expect(result).toContain('Request Revision');
    expect(result).not.toContain('Approve Billing');
    expect(result).not.toContain('Approve Design');
    expect(result).not.toContain('Design Fee');
    expect(result).not.toContain('Internal Use Only');
  });

  it('removes Request Revision once the customer chose a payment plan (QA #9)', () => {
    state.blueprint = engineerApproved();
    state.plan = { _id: 'pp1', createdAt: '2026-12-03T00:00:00Z', stages: [] };
    const result = page();
    expect(result).toContain('Payment Plan Ready');
    expect(result).not.toContain('Request Revision');
    expect(result).not.toContain('Choose Payment Plan');
  });

  it('still lets the customer approve a quotation sent before QA #9 (not yet approved)', () => {
    const result = page();
    expect(result).toContain('Quotation Sent');
    expect(result).toContain('Your quotation from the engineer. Approve it, or request a revision.');
    expect(result).toContain('Approve Design &amp; Billing');
    expect(result).toContain('Request Revision');
    expect(result).not.toContain('Choose Payment Plan');
  });

  it('shows the cashier a read-only copy for payment verification', () => {
    state.role = 'cashier';
    state.blueprint = engineerApproved();
    const result = page();
    expect(result).toContain('Read-only copy for payment verification. The engineer prepares, reviews and approves the quotation.');
    // The cashier keeps the costing breakdown (only the customer sees just the total).
    expect(result).toContain('Billing Summary Completed');
    expect(result).toContain('Description Stainless railing Qty 1');
    expect(result).toContain('Grand Total VAT inclusive ₱5,000.00');
    expect(result).not.toContain('Choose Payment Plan');
    expect(result).not.toContain('Request Revision');
    expect(result).not.toContain('Approve Design');
  });

  it('keeps unreleased quotation rows hidden', () => {
    state.blueprint = blueprint({ quotationReviewStatus: 'for_review' });
    const result = page();
    expect(result).toContain('The quotation has not been released');
    expect(result).not.toContain('Stainless railing');
    expect(result).not.toContain('Design Fee (Layout');
    expect(result).not.toContain('Shop Drawing');
  });

  it.each(['customer', 'cashier'])('shows each approved project item total and the combined total to the %s', (role) => {
    state.role = role;
    state.items = [
      { _id: 'i1', title: 'Railing project item', serviceType: 'railings' },
      { _id: 'i2', title: 'Gate project item', serviceType: 'gates' },
    ];
    state.blueprint = blueprint({ costingApproved: true });
    state.itemBlueprints = [state.blueprint, blueprint({ _id: 'b2', costingApproved: true, quotation: {
      total: 2000, lineItems: [{ label: 'Stainless gate', quantity: 1, materials: 2000, labor: 0, amount: 2000 }],
    } })];
    const result = page();
    expect(result).toContain('Railing project item Estimated Completion Time: 2-3 Weeks ₱5,000.00');
    expect(result).toContain('Gate project item ₱2,000.00');
    expect(result).toContain('Combined Total Billing ₱7,000.00');
    if (role === 'customer') {
      // The customer sees each item's billing summary table (2026-12-03).
      expect(result).toContain('Project Billing Summary');
      expect(result).toContain('Stainless railing 1 — ₱4,000.00 ₱4,000.00');
      expect(result).toContain('Stainless gate 1 — ₱2,000.00 ₱2,000.00');
      expect(result).not.toContain('Costing Summary');
    } else {
      expect(result).toContain('Project Billing Summary');
      expect(result).toContain('Stainless railing Qty 1 Unit — Unit Price ₱4,000.00');
      expect(result).toContain('Stainless gate Qty 1 Unit — Unit Price ₱2,000.00');
      // Only the first item has Shop Drawing: its row in D. Others and its summary line.
      expect(result.match(/Shop Drawing/g)).toHaveLength(2);
    }
  });

  it.each(['admin', 'engineer'])('shows the sent costing rows and summary to %s, view only', (role) => {
    state.role = role;
    state.blueprint = engineerApproved({ quotation: { total: 5000, subtotal: 5000, lineItems: [
      { label: 'Tube Material: SS304', quantity: 2, materials: 2000, labor: 0, amount: 4000, group: 'Materials (SS304, Brushed)', unit: 'length' },
      { label: 'Design Fee (Layout & Blueprint)', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ] } });
    const result = page();
    expect(result).toContain(role === 'admin' ? 'Costing Sheet Completed' : 'Design &amp; Billing Approved Costing Completed');
    expect(result).toContain('A. Materials 1 ₱4,000.00 Description Qty Unit Unit Price Amount Description Tube Material: SS304 Qty 2 Unit length Unit Price ₱2,000.00 Amount ₱4,000.00');
    expect(result).toContain('D. Others 1 ₱1,000.00 Description Qty Unit Unit Price Amount Description Shop Drawing Qty 1 Unit lot');
    expect(result).toContain('Grand Total VAT inclusive ₱5,000.00');
    expect(result).not.toContain('Pending Review');
    expect(result).not.toContain('Add costing row');
  });
});
