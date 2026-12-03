import { FabricationStatus } from '@/lib/constants';

/**
 * Text of the one green lifecycle button (QA #9, 2026-12-03): the lifecycle is linear, so the
 * fabrication team only moves to the next stage, like On The Way / Arrived at Site.
 */
export function nextStageActionLabel(nextStatus: string, stageLabel: string) {
  if (nextStatus === FabricationStatus.READY_FOR_DELIVERY) return 'Mark Ready for Delivery';
  if (nextStatus === FabricationStatus.DONE) return 'Mark as Done';
  return `Start ${stageLabel}`;
}

/** The next lifecycle stage: the first allowed transition that is one of the shown stages. */
export function nextFabricationStage(allowedTransitions: string[], stageKeys: string[]) {
  return allowedTransitions.find((value) => stageKeys.includes(value));
}
