import { describe, expect, it } from 'vitest';
import { FabricationStatus } from './constants';
import { nextFabricationStage, nextStageActionLabel } from './fabrication-next-stage';

describe('fabrication next-stage button (QA #9, 2026-12-03)', () => {
  it.each([
    [FabricationStatus.MATERIAL_PREP, 'Material Prep', 'Start Material Prep'],
    [FabricationStatus.FABRICATION, 'Preparing Materials', 'Start Preparing Materials'],
    [FabricationStatus.WELDING_ASSEMBLY, 'Welding / Assembly', 'Start Welding / Assembly'],
    [FabricationStatus.QUALITY_CHECK, 'Quality Check', 'Start Quality Check'],
    [FabricationStatus.INSTALLATION, 'Installation', 'Start Installation'],
    [FabricationStatus.READY_FOR_DELIVERY, 'Ready for Delivery', 'Mark Ready for Delivery'],
    [FabricationStatus.DONE, 'Done', 'Mark as Done'],
  ])('labels %s as "%s"', (status, stageLabel, expected) => {
    expect(nextStageActionLabel(status, stageLabel)).toBe(expected);
  });

  it('takes the first allowed stage that the lifecycle shows, or none', () => {
    expect(nextFabricationStage(['welding_assembly'], ['fabrication', 'welding_assembly', 'done'])).toBe('welding_assembly');
    expect(nextFabricationStage(['turnover', 'done'], ['installation', 'done'])).toBe('done');
    expect(nextFabricationStage([], ['done'])).toBeUndefined();
  });
});
