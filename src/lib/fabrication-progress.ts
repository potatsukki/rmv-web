import { DeliveryType, FabricationStatus } from '@/lib/constants';

/**
 * Fixed progress of each fabrication stage (team chat 2026-12-05): Quality Check reads 75% on both
 * lifecycles. Same table as the server's utils/fabricationLifecycle.ts. Not started = 0%.
 */
export const SHOP_STAGE_PERCENT: Record<string, number> = {
  [FabricationStatus.MATERIAL_PREP]: 10,
  [FabricationStatus.CUTTING]: 20,
  [FabricationStatus.WELDING]: 35,
  [FabricationStatus.ASSEMBLY]: 50,
  [FabricationStatus.FINISHING]: 65,
  [FabricationStatus.QUALITY_CHECK]: 75,
  [FabricationStatus.READY_FOR_DELIVERY]: 90,
  [FabricationStatus.DONE]: 100,
};

export const ON_SITE_STAGE_PERCENT: Record<string, number> = {
  [FabricationStatus.FABRICATION]: 10,
  [FabricationStatus.WELDING_ASSEMBLY]: 40,
  [FabricationStatus.FINISHING]: 65,
  [FabricationStatus.QUALITY_CHECK]: 75,
  [FabricationStatus.INSTALLATION]: 90,
  [FabricationStatus.DONE]: 100,
};

export function fabricationStagePercent(stage: string | null | undefined, deliveryType?: string | null) {
  if (!stage) return 0;
  const table = deliveryType === DeliveryType.ON_SITE_INSTALLATION ? ON_SITE_STAGE_PERCENT : SHOP_STAGE_PERCENT;
  return table[stage] ?? 0;
}

/**
 * Overall percent of several tracks: their average, never 100 unless every track is Done.
 * Tracks marked `shared` (items reading the same project-level update) count once.
 */
export function overallFabricationPercent(tracks: Array<{ progressPercent: number; shared?: boolean }>) {
  const own = tracks.filter((track) => !track.shared);
  const shared = tracks.find((track) => track.shared);
  const counted = shared ? [...own, shared] : own;
  if (!counted.length) return 0;
  const average = Math.round(counted.reduce((sum, track) => sum + track.progressPercent, 0) / counted.length);
  return tracks.every((track) => track.progressPercent >= 100) ? 100 : Math.min(average, 99);
}
