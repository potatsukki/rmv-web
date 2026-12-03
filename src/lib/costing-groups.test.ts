import { describe, expect, it } from 'vitest';
import {
  addCostingGroup,
  addCostingGroupItem,
  costingAttentionCount,
  costingSummaryFromRows,
  editableCostingRowCount,
  groupCostingRows,
  premadeCostingRows,
  removeCostingGroup,
  renameCostingGroup,
  moveCostingGroup,
  seedNewCostingRows,
  withoutBlankStandardGroups,
  vatIncludedIn,
  withCostingGroupIds,
} from './costing-groups';
import { costingDraftLineItems, costingRowsFromDraft } from './costing-quantity';
import { withFixedDesignFee } from './design-fee-costing';
import { getDesignTemplates } from './design-templates';
import { ServiceType } from './constants';

const fee = { material: 'Design Fee (Layout & Blueprint)', amount: '1000' };

describe('costing rows (groups)', () => {
  it('groups consecutive rows by costing row and keeps the design fee out of every group', () => {
    const rows = [
      { material: 'Tube', quantity: '3', amount: '1200', group: 'Materials' },
      { material: 'Base plate', quantity: '4', amount: '250', group: 'Materials' },
      { material: 'Welding', quantity: '1', amount: '5000', group: 'Fabrication Works' },
      fee,
    ];
    const groups = groupCostingRows(rows);
    expect(groups.map((group) => [group.name, group.indexes, group.subtotal])).toEqual([
      ['Materials', [0, 1], 4600],
      ['Fabrication Works', [2], 5000],
    ]);
    expect(editableCostingRowCount(rows)).toBe(3);
  });

  it('shows old ungrouped rows as one unnamed costing row and hides the old blank placeholder', () => {
    const rows = [{ material: '', amount: '' }, { material: 'Gate', amount: '5000' }, fee];
    expect(groupCostingRows(rows).map((group) => [group.name, group.indexes])).toEqual([['', [1]]]);
  });

  it('adds a blank, unnamed costing row before the design fee and keeps two unnamed rows apart', () => {
    const custom = withFixedDesignFee([], 1000);
    const once = addCostingGroup(custom, 'g-1');
    expect(once).toEqual([{ material: '', quantity: '1', amount: '', group: '', unit: '', groupId: 'g-1' }, fee]);
    const twice = addCostingGroup(once, 'g-2');
    expect(groupCostingRows(twice).map((group) => group.indexes)).toEqual([[0], [1]]);
    expect(withFixedDesignFee(twice, 1000)).toBe(twice);
  });

  it('renames, adds items inside, and removes a costing row', () => {
    let rows = addCostingGroup([fee], 'g-1');
    rows = renameCostingGroup(rows, groupCostingRows(rows)[0]!, 'Additional Items');
    rows = addCostingGroupItem(rows, groupCostingRows(rows)[0]!);
    rows = rows.map((row, index) => (index === 1 ? { ...row, material: 'Sealant', amount: '300' } : row));
    const [group] = groupCostingRows(rows);
    expect(group).toMatchObject({ name: 'Additional Items', indexes: [0, 1], subtotal: 300 });
    expect(removeCostingGroup(rows, group!)).toEqual([fee]);
  });

  it('flags typed rows with no name, quantity below 1 or no unit cost, and ignores blank rows', () => {
    const rows = [
      { material: '', quantity: '1', amount: '', group: 'G' },
      { material: 'Tube', quantity: '1', amount: '', group: 'G' },
      { material: '', quantity: '1', amount: '500', group: 'G' },
      { material: 'Plate', quantity: '0', amount: '500', group: 'G' },
      { material: 'Bolt', quantity: '2', amount: '50', group: 'G' },
      fee,
    ];
    expect(costingAttentionCount(rows)).toBe(3);
    expect(costingSummaryFromRows(rows)).toEqual({
      directCost: 100, designFee: 1000, otherFees: 0, subtotal: 1100, vatIncluded: 117.86, grandTotal: 1100, excludedRows: 3,
    });
  });

  it('shows VAT as already included (Grand Total = Subtotal), like the Official Receipt', () => {
    expect(vatIncludedIn(1000)).toBe(107.14);
    expect(costingSummaryFromRows([fee])).toMatchObject({ subtotal: 1000, vatIncluded: 107.14, grandTotal: 1000 });
    expect(costingSummaryFromRows([], 1800).grandTotal).toBe(1800);
  });

  it('saves the costing row name and unit, but never the client-only id', () => {
    const rows = [{ material: 'Tube', quantity: '2', amount: '100', group: 'Materials', unit: 'length', groupId: 'g-1' }];
    const saved = costingDraftLineItems(rows);
    expect(saved).toEqual([{ label: 'Tube', quantity: 2, materials: '100', labor: '', group: 'Materials', unit: 'length' }]);
    expect(costingRowsFromDraft(saved)).toEqual([{ material: 'Tube', quantity: '2', amount: '100', group: 'Materials', unit: 'length' }]);
  });
});

describe('pre-made (portfolio) starting rows', () => {
  const railing = {
    serviceType: ServiceType.RAILINGS,
    selectedDesignTemplateId: 'railings-commercial-stainless-guardrail',
    specifications: {
      materialsDesign: {
        tubeMaterial: 'Stainless steel 304 tubular frame',
        finishType: 'Brushed satin finish',
        handrailStyle: 'Commercial Stainless Guardrail',
        balusterStyle: 'Commercial Stainless Guardrail',
      },
    },
  };

  it('fills the Materials costing row from the item\'s Materials & Design with blank prices', () => {
    const rows = premadeCostingRows(railing)!;
    const groups = groupCostingRows(rows);
    expect(groups.map((group) => group.name)).toEqual([
      'Materials (Stainless steel 304 tubular frame, Brushed satin finish)',
    ]);
    expect(groups[0]!.indexes.map((index) => rows[index]!.material)).toEqual([
      'Tube Material: Stainless steel 304 tubular frame',
      'Finish Type: Brushed satin finish',
      'Handrail Style: Commercial Stainless Guardrail',
      'Baluster Style: Commercial Stainless Guardrail',
    ]);
    expect(rows.every((row) => row.amount === '' && row.quantity === '1')).toBe(true);
    // Rows with a name but no price need the engineer's attention; blank rows do not.
    expect(costingAttentionCount(rows)).toBe(4);
  });

  it('falls back to the portfolio design\'s own Materials & Design when the item has none', () => {
    const design = getDesignTemplates(ServiceType.RAILINGS)[0]!;
    const rows = premadeCostingRows({ serviceType: ServiceType.RAILINGS, selectedDesignTemplateId: design.id })!;
    const materials = groupCostingRows(rows)[0]!;
    expect(materials.name).toMatch(/^Materials \(/);
    expect(materials.indexes.length).toBeGreaterThan(0);
    expect(rows[materials.indexes[0]!]!.material).toMatch(/^Tube Material: /);
  });

  it('starts a custom item (no portfolio design) with no costing rows', () => {
    expect(premadeCostingRows({ serviceType: ServiceType.CUSTOM })).toBeNull();
    expect(premadeCostingRows(null)).toBeNull();
    const custom = seedNewCostingRows([{ material: '', amount: '' }], { serviceType: ServiceType.CUSTOM }, { firstItem: true, designFee: 1000 });
    expect(groupCostingRows(custom)).toEqual([]);
    expect(custom.at(-1)).toEqual(fee);
  });

  it('seeds only a brand-new costing: pre-made rows plus the design fee on the first item', () => {
    const seeded = seedNewCostingRows([{ material: '', amount: '' }], railing, { firstItem: true, designFee: 1000 });
    expect(groupCostingRows(seeded).map((group) => group.name)).toEqual(['Materials (Stainless steel 304 tubular frame, Brushed satin finish)']);
    expect(seeded.at(-1)).toEqual(fee);
    const otherItem = seedNewCostingRows([], railing, { firstItem: false, designFee: 1000 });
    expect(otherItem.some((row) => row.material.startsWith('Design Fee'))).toBe(false);
    const typed = [{ material: 'Gate', amount: '5000' }];
    expect(seedNewCostingRows(typed, railing, { firstItem: true, designFee: 1000 })).toBe(typed);
  });

  it('fills a saved draft that has only blank rows and the design fee', () => {
    const draft = [
      { material: '', quantity: '1', amount: '', group: 'Materials', unit: '' },
      { material: '', quantity: '1', amount: '', group: 'Materials', unit: '' },
      fee,
    ];
    const seeded = seedNewCostingRows(draft, railing, { firstItem: true, designFee: 1000 });
    expect(groupCostingRows(seeded).map((group) => group.name)).toEqual([
      'Materials (Stainless steel 304 tubular frame, Brushed satin finish)',
    ]);
    expect(seeded.filter((row) => row.material.startsWith('Design Fee'))).toEqual([fee]);
    expect(seeded.at(-1)).toEqual(fee);
    // A custom item keeps its saved rows.
    expect(seedNewCostingRows(draft, { serviceType: ServiceType.CUSTOM }, { firstItem: true, designFee: 1000 })).toBe(draft);
  });

  it('removes blank standard costing rows an earlier version added to a pre-made draft', () => {
    const draft = [
      { material: '', quantity: '1', amount: '', group: 'General Requirements', unit: '' },
      { material: 'Material: Stainless 304', quantity: '1', amount: '', group: 'Materials (Stainless 304)', unit: '' },
      { material: '', quantity: '1', amount: '', group: 'Fabrication Works', unit: '' },
      { material: 'Welding', quantity: '1', amount: '800', group: 'Installation Works', unit: '' },
      fee,
    ];
    const cleaned = seedNewCostingRows(draft, railing, { firstItem: true, designFee: 1000 });
    expect(groupCostingRows(cleaned).map((group) => group.name)).toEqual(['Materials (Stainless 304)', 'Installation Works']);
    expect(cleaned.at(-1)).toEqual(fee);
    // Only pre-made items had them added, so a custom item keeps everything.
    expect(seedNewCostingRows(draft, { serviceType: ServiceType.CUSTOM }, { firstItem: true, designFee: 1000 })).toBe(draft);
    expect(withoutBlankStandardGroups(cleaned)).toBe(cleaned);
  });

  it('moves a whole costing row up or down, keeping the design fee last', () => {
    const rows = [
      { material: 'Tube', quantity: '1', amount: '100', group: 'Materials', groupId: 'g-1' },
      { material: 'Plate', quantity: '1', amount: '50', group: 'Materials', groupId: 'g-1' },
      { material: 'Welding', quantity: '1', amount: '500', group: 'Labor', groupId: 'g-2' },
      { material: 'Truck', quantity: '1', amount: '300', group: 'Delivery', groupId: 'g-3' },
      fee,
    ];
    const names = (items: typeof rows) => groupCostingRows(items).map((group) => group.name);
    const down = moveCostingGroup(rows, 0, 1);
    expect(names(down)).toEqual(['Labor', 'Materials', 'Delivery']);
    expect(down.map((row) => row.material)).toEqual(['Welding', 'Tube', 'Plate', 'Truck', fee.material]);
    expect(names(moveCostingGroup(rows, 2, -1))).toEqual(['Materials', 'Delivery', 'Labor']);
    expect(moveCostingGroup(rows, 0, -1)).toBe(rows);
    expect(moveCostingGroup(rows, 2, 1)).toBe(rows);
    expect(costingSummaryFromRows(down)).toEqual(costingSummaryFromRows(rows));
  });

  it('fills a pre-made custom item\'s Material and Finish Preference', () => {
    const design = getDesignTemplates(ServiceType.CUSTOM)[0]!;
    const rows = premadeCostingRows({
      serviceType: ServiceType.CUSTOM,
      selectedDesignTemplateId: design.id,
      specifications: { materialsDesign: { materialPreference: 'Stainless 304', finishPreference: 'Hairline / Brushed' } },
    })!;
    const materials = groupCostingRows(rows)[0]!;
    expect(materials.name).toBe('Materials (Stainless 304, Hairline / Brushed)');
    expect(materials.indexes.map((index) => rows[index]!.material)).toEqual([
      'Material Preference: Stainless 304',
      'Finish Preference: Hairline / Brushed',
    ]);
  });

  it('keeps Materials & Design values the service form does not list, and the project\'s material and finish', () => {
    const rows = premadeCostingRows({
      ...railing,
      specifications: { materialsDesign: { tubeMaterial: 'Stainless 316', glassPanelType: '10mm tempered', anchorBolts: true } },
      materials: 'Stainless 316',
      finishes: 'Mirror / Polished',
    })!;
    const materials = groupCostingRows(rows)[0]!;
    expect(materials.name).toBe('Materials (Stainless 316, Mirror / Polished)');
    expect(materials.indexes.map((index) => rows[index]!.material)).toEqual([
      'Tube Material: Stainless 316',
      'Glass Panel Type: 10mm tempered',
      'Finish: Mirror / Polished',
    ]);
  });

  it('gives saved rows one client id per costing row so renaming keeps them together', () => {
    const rows = withCostingGroupIds([
      { material: 'A', amount: '1', group: '' },
      { material: 'B', amount: '1', group: '' },
      { material: 'C', amount: '1', group: 'Fabrication Works' },
      fee,
    ]);
    expect(rows[0]!.groupId).toBe(rows[1]!.groupId);
    expect(rows[2]!.groupId).not.toBe(rows[0]!.groupId);
    expect(rows[3]).toBe(fee);
    expect(withCostingGroupIds(rows)).toBe(rows);
  });
});
