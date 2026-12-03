import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { premadeCostingRows } from '@/lib/costing-groups';
import { ServiceType } from '@/lib/constants';
import { CostingGroupsEditor } from './CostingGroupsEditor';

type Rows = Parameters<typeof CostingGroupsEditor>[0]['rows'];
const fee = { material: 'Shop Drawing', amount: '1000' };
const render = (rows: Rows, fixedDesignFee = true) => {
  const html = renderToStaticMarkup(
    <CostingGroupsEditor rows={rows} onChange={vi.fn()} disabled={false} isDark fixedDesignFee={fixedDesignFee} />,
  );
  return { html, text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') };
};

describe('engineer costing rows editor', () => {
  it('shows a pre-made item\'s Materials & Design with blank prices and flags them for attention', () => {
    const rows = [...premadeCostingRows({
      serviceType: ServiceType.RAILINGS,
      selectedDesignTemplateId: 'railings-commercial-stainless-guardrail',
      specifications: { materialsDesign: { tubeMaterial: 'Stainless steel 304 tubular frame', finishType: 'Brushed satin finish' } },
    })!, fee];
    const { html, text } = render(rows);
    expect(text).not.toContain('Direct Cost = Quantity');
    expect(html).not.toContain('value="General Requirements"');
    expect(html).not.toContain('value="Fabrication Works"');
    expect(html).not.toContain('aria-label="Costing rows"');
    expect(html).toContain('value="Tube Material: Stainless steel 304 tubular frame"');
    expect(html).toContain('value="Finish Type: Brushed satin finish"');
    expect(text).toContain('2 rows need attention. Complete the highlighted fields with values greater than zero.');
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    // Same columns and lettering as the RMV costing sheet (QA #8, 2026-12-03).
    expect(text).toContain('Description Qty Unit Unit Price Amount');
    expect(html).toMatch(/>A\.<\/span><input[^>]*value="Materials \(Stainless steel 304 tubular frame, Brushed satin finish\)"/);
    expect(html).toContain('>Select unit</option><option value="pcs">pcs</option>');
    expect(html).toContain('<option value="lin.m.">lin.m.</option>');
    expect(html).toContain('<option value="holes">holes</option>');
    expect(html).toContain('aria-label="Unit price for item 1 of Materials (Stainless steel 304 tubular frame, Brushed satin finish)"');
    expect(text).toContain('Shop Drawing Qty: 1 · Fixed shop drawing fee (set in Settings) ₱1,000.00');
    expect(html).not.toContain('aria-label="Remove shop drawing"');
  });

  it('letters each costing row A., B., … and shows an older design fee row as Shop Drawing', () => {
    const { html, text } = render([
      { material: 'Tube', quantity: '1', amount: '100', group: 'Materials', groupId: 'g-1' },
      { material: 'Welding', quantity: '1', amount: '500', group: 'Labor', groupId: 'g-2' },
      { material: 'Design Fee (Layout & Blueprint)', amount: '1000' },
    ]);
    expect(html).toMatch(/>A\.<\/span><input[^>]*value="Materials"/);
    expect(html).toMatch(/>B\.<\/span><input[^>]*value="Labor"/);
    expect(text).toContain('Shop Drawing Qty: 1');
    expect(text).not.toContain('Design Fee');
  });

  it('shows a new unnamed costing row ready to rename, with its own Add item', () => {
    const { html, text } = render([{ material: '', quantity: '1', amount: '', group: '', unit: '', groupId: 'g-1' }, fee]);
    expect(html).toContain('placeholder="Untitled costing row"');
    expect(html).toContain('data-costing-group-id="g-1"');
    expect(text).toContain('+ Add item');
    expect(text).not.toContain('need attention');
    // One costing row: nothing to arrange.
    expect(html).not.toContain('Move costing row');
  });

  it('lets the engineer move costing rows up and down', () => {
    const { html } = render([
      { material: 'Tube', quantity: '1', amount: '100', group: 'Materials', groupId: 'g-1' },
      { material: 'Welding', quantity: '1', amount: '500', group: 'Labor', groupId: 'g-2' },
      fee,
    ]);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move costing row 1 up"/);
    expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*aria-label="Move costing row 1 down"/);
    expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*aria-label="Move costing row 2 up"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move costing row 2 down"/);
  });

  it('totals a complete row and shows an empty state when there are no costing rows', () => {
    const { text } = render([{ material: 'Base plate', quantity: '4', amount: '250', group: 'Materials', unit: 'pcs' }]);
    expect(text).toContain('₱1,000.00');
    expect(render([fee]).text).toContain('No costing rows yet. Click Add costing row to start.');
  });
});
