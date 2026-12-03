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
  it('gives the assigned engineer costing rows with Add costing row and the Costing Summary', () => {
    state.role = 'engineer';
    state.blueprint = undefined;
    const result = page();
    expect(result).not.toContain('editable items');
    expect(result).toContain('Add costing row');
    expect(result).toContain('No costing rows yet');
    expect(result).toContain('Costing Summary Direct cost ₱0.00');
    expect(result).toContain('Grand Total VAT inclusive ₱0.00');
    expect(result).not.toContain('OCM');
    expect(result).not.toContain('Quotation total');
    expect(result).toContain('Work duration weeks 1 week = 7 days.');
  });

  it('shows the engineer-approved quotation like the costing sheet, then Choose Payment Plan with no Approve step (QA #8/#9)', () => {
    state.blueprint = engineerApproved();
    const result = page();
    expect(result).toContain('Your quotation, reviewed and approved by the engineer.');
    expect(result).toContain('RMV STAINLESS STEEL FABRICATION');
    expect(result).toContain('Quote No.: RMV-V1');
    expect(result).toContain('Scope: Project · Estimated completion: 2-3 Weeks');
    expect(result).toContain('No. Description Qty Unit Unit Price Amount 1 Stainless railing 1 — ₱4,000.00 ₱4,000.00');
    expect(result).toContain('A. OTHERS 2 Shop Drawing 1 lot ₱1,000.00 ₱1,000.00');
    expect(result).toContain('Subtotal ₱5,000.00 VAT 12% (included) ₱535.71 TOTAL ₱5,000.00 VAT inclusive');
    expect(result).toContain('Prepared, reviewed &amp; approved by:');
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
    expect(result).toContain('Conforme: — Payment plan chosen Dec 3, 2026');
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
    expect(result).toContain('TOTAL ₱5,000.00');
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
    expect(result.match(/Shop Drawing/g)).toHaveLength(1);
    expect(result).toContain('Combined Total Billing ₱7,000.00');
  });

  it.each(['admin', 'engineer'])('shows the sent costing rows and summary to %s, view only', (role) => {
    state.role = role;
    state.blueprint = engineerApproved({ quotation: { total: 5000, subtotal: 5000, lineItems: [
      { label: 'Tube Material: SS304', quantity: 2, materials: 2000, labor: 0, amount: 4000, group: 'Materials (SS304, Brushed)', unit: 'length' },
      { label: 'Design Fee (Layout & Blueprint)', quantity: 1, materials: 1000, labor: 0, amount: 1000 },
    ] } });
    const result = page();
    expect(result).toContain(role === 'admin' ? 'Costing Sheet Approved' : 'Design &amp; Billing Approved Costing Approved');
    expect(result).toContain('A. MATERIALS (SS304, BRUSHED) 1 Tube Material: SS304 2 length ₱2,000.00 ₱4,000.00');
    expect(result).toContain('B. OTHERS 2 Shop Drawing 1 lot ₱1,000.00 ₱1,000.00');
    expect(result).toContain('TOTAL ₱5,000.00 VAT inclusive');
    expect(result).not.toContain('Pending Review');
    expect(result).not.toContain('Add costing row');
  });
});
