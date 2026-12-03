import type { DraftDeliveryFee, QuotationInternalCosts } from './types';

export type BlueprintDraftFileCache = {
  name: string;
  type: string;
  size: number;
  key: string;
  uploadedAt: string;
};

export type BlueprintMaterialCostCache = {
  material: string;
  /** Omitted by older caches; those amounts were for a single unit. */
  quantity?: string;
  amount: string;
  /** Costing row (group) name; undefined for rows saved before costing rows existed. */
  group?: string;
  unit?: string;
  /** Client-only id that keeps a costing row together while it is renamed; never saved to the server. */
  groupId?: string;
};

export type BlueprintTabDraftCache = {
  blueprintFileMeta: BlueprintDraftFileCache | null;
  designFileMeta: BlueprintDraftFileCache | null;
  costingFileMeta: BlueprintDraftFileCache | null;
  quotInternalCosts: QuotationInternalCosts<string>;
  quotMaterialCosts: BlueprintMaterialCostCache[];
  quotValidityDays: string;
  quotSystemDuration: string;
  /** Engineer's work duration number, kept as typed (empty when not set). */
  quotWorkingDays: string;
  /** Unit of quotWorkingDays: working days (Mon-Sat) or weeks (7 days each). Older caches: days. */
  quotDurationUnit?: 'days' | 'weeks';
  /** Delivery / mobilization choices; null until the engineer or the saved draft sets them. */
  quotDeliveryFee: DraftDeliveryFee | null;
};

type DraftCacheDefaults = Pick<
  BlueprintTabDraftCache,
  'quotInternalCosts' | 'quotValidityDays' | 'quotSystemDuration'
>;

export function getBlueprintDraftCacheKey(
  projectId: string,
  projectItemId: string | undefined,
  mode: 'blueprint' | 'costing',
  revisionScope?: string,
) {
  return `blueprint-tab-cache:v2:${projectId}:${projectItemId || 'legacy'}:${mode}${revisionScope ? `:${revisionScope}` : ''}`;
}

export function resolveBlueprintDraftCache(
  raw: string | null,
  defaults: DraftCacheDefaults,
): BlueprintTabDraftCache {
  let cached: Partial<BlueprintTabDraftCache> = {};

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        cached = parsed as Partial<BlueprintTabDraftCache>;
      }
    } catch {
      // Treat malformed or outdated cache entries as an empty item draft.
    }
  }

  const cachedInternalCosts = cached.quotInternalCosts;
  const cachedMaterialCosts = Array.isArray(cached.quotMaterialCosts)
    ? cached.quotMaterialCosts.filter((item): item is BlueprintMaterialCostCache => (
      Boolean(item)
      && typeof item.material === 'string'
      && typeof item.amount === 'string'
      && (item.quantity === undefined || typeof item.quantity === 'string')
      && (item.group === undefined || typeof item.group === 'string')
      && (item.unit === undefined || typeof item.unit === 'string')
      && (item.groupId === undefined || typeof item.groupId === 'string')
    ))
    : [];

  return {
    blueprintFileMeta: cached.blueprintFileMeta ?? null,
    designFileMeta: cached.designFileMeta ?? null,
    costingFileMeta: cached.costingFileMeta ?? null,
    quotInternalCosts: {
      ...defaults.quotInternalCosts,
      ...(cachedInternalCosts && typeof cachedInternalCosts === 'object'
        ? cachedInternalCosts
        : {}),
    },
    quotMaterialCosts: cachedMaterialCosts.length > 0
      ? cachedMaterialCosts
      : [{ material: '', amount: '' }],
    quotValidityDays: typeof cached.quotValidityDays === 'string'
      ? cached.quotValidityDays
      : defaults.quotValidityDays,
    quotSystemDuration: typeof cached.quotSystemDuration === 'string'
      ? cached.quotSystemDuration
      : defaults.quotSystemDuration,
    quotWorkingDays: typeof cached.quotWorkingDays === 'string' ? cached.quotWorkingDays : '',
    quotDurationUnit: cached.quotDurationUnit === 'weeks' ? 'weeks' : 'days',
    quotDeliveryFee: cached.quotDeliveryFee && typeof cached.quotDeliveryFee === 'object'
      && typeof cached.quotDeliveryFee.enabled === 'boolean'
      ? cached.quotDeliveryFee
      : null,
  };
}
