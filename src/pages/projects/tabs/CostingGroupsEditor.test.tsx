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
/** The markup of one fixed costing row (A. Materials … D. Others). */
const section = (html: string, label: string) => {
  const start = html.indexOf(`aria-label="${label}"`);
  const end = html.indexOf('<section', start + 1);
  return html.slice(start, end < 0 ? undefined : end);
};

describe('engineer costing rows editor', () => {
  it('always shows the fixed A. Materials, B. Fabrication, C. Installation and D. Others (rmvcos.xlsx)', () => {
    const { html, text } = render([fee]);
    expect(text).toContain('A. Materials 0 ₱0.00 No items yet. + Add item');
    expect(text).toContain('B. Fabrication 0 ₱0.00 No items yet. + Add item');
    expect(text).toContain('C. Installation 0 ₱0.00 No items yet. + Add item');
    expect(text).toContain('D. Others 1 ₱1,000.00');
    expect(html).toContain('aria-label="Add item to Installation"');
    // Fixed: no adding, renaming, moving or removing a costing row.
    expect(text).not.toContain('Add costing row');
    expect(text).not.toContain('No costing rows yet');
    expect(html).not.toContain('Untitled costing row');
    expect(html).not.toContain('Move costing row');
    expect(html).not.toContain('Remove costing row');
  });

  it('auto-fills Shop Drawing inside D. Others, not editable and not removable', () => {
    const { html, text } = render([{ material: '', quantity: '1', amount: '', group: 'Others', unit: '' }, fee]);
    const others = section(html, 'D. Others');
    expect(others).toMatch(/<input type="text" readOnly="" aria-label="Description for shop drawing"[^>]*value="Shop Drawing"/);
    expect(others).toContain('value="lot"');
    expect(others).toContain('value="1000"');
    expect(others).toContain('₱1,000.00');
    expect(others).toContain('placeholder="Enter description"');
    expect(text).not.toContain('auto-filled from Settings');
    expect(text).not.toContain('Fixed shop drawing fee');
    expect(html).not.toContain('aria-label="Remove shop drawing"');
    // Another item of the project may still drop an older shop drawing line.
    expect(render([fee], false).html).toContain('aria-label="Remove shop drawing"');
  });

  it('puts a pre-made item\'s Materials & Design under A. Materials and flags blank prices', () => {
    const rows = [...premadeCostingRows({
      serviceType: ServiceType.RAILINGS,
      selectedDesignTemplateId: 'railings-commercial-stainless-guardrail',
      specifications: { materialsDesign: { tubeMaterial: 'Stainless steel 304 tubular frame', finishType: 'Brushed satin finish' } },
    })!, fee];
    const { html, text } = render(rows);
    const materials = section(html, 'A. Materials');
    expect(materials).toContain('value="Tube Material: Stainless steel 304 tubular frame"');
    expect(materials).toContain('value="Finish Type: Brushed satin finish"');
    expect(text).toContain('2 rows need attention. Complete the highlighted fields with values greater than zero.');
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(text).toContain('Description Qty Unit Unit Price Amount');
    expect(html).toContain('>Select unit</option><option value="pcs">pcs</option>');
    expect(html).toContain('<option value="lin.m.">lin.m.</option>');
    expect(html).toContain('<option value="holes">holes</option>');
    expect(html).toContain('aria-label="Unit price for item 1 of Materials"');
  });

  it('shows older costing row names under their fixed costing row and an older design fee as Shop Drawing', () => {
    const { html, text } = render([
      { material: 'Welding', quantity: '1', amount: '500', group: 'Fabrication Works' },
      { material: 'Sealant', quantity: '2', amount: '150', group: 'Labor' },
      { material: 'Anchor drilling', quantity: '4', amount: '80', group: 'Installation Works' },
      { material: 'Design Fee (Layout & Blueprint)', amount: '1000' },
    ]);
    expect(section(html, 'B. Fabrication')).toContain('value="Welding"');
    expect(section(html, 'C. Installation')).toContain('value="Anchor drilling"');
    expect(section(html, 'D. Others')).toContain('value="Sealant"');
    expect(section(html, 'D. Others')).toContain('value="Shop Drawing"');
    expect(text).toContain('D. Others 2 ₱1,300.00');
    expect(html).not.toContain('Design Fee');
  });

  it('totals a complete row in its costing row', () => {
    const { text } = render([{ material: 'Base plate', quantity: '4', amount: '250', group: 'Materials', unit: 'pcs' }]);
    expect(text).toContain('A. Materials 1 ₱1,000.00');
  });
});
