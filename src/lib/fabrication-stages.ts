import { DeliveryType, FabricationStatus } from '@/lib/constants';

/** The fabrication lifecycle stages in order, as the Fabrication tab and the fabricator picker show them. */
export interface FabricationStepMarker {
  key: string;
  label: string;
}

export const SHOP_FABRICATION_STEP_MARKERS: FabricationStepMarker[] = [
  { key: FabricationStatus.MATERIAL_PREP, label: 'Material Prep' },
  { key: FabricationStatus.CUTTING, label: 'Cutting' },
  { key: FabricationStatus.WELDING, label: 'Welding' },
  { key: FabricationStatus.ASSEMBLY, label: 'Assembly' },
  { key: FabricationStatus.FINISHING, label: 'Finishing' },
  { key: FabricationStatus.QUALITY_CHECK, label: 'Quality Check' },
  { key: FabricationStatus.READY_FOR_DELIVERY, label: 'Ready for Delivery' },
  { key: FabricationStatus.DONE, label: 'Done' },
];

// Installation comes after Quality Check, so the customer's installation banner only shows there
// (QA 2026-11-27: it showed while the work was still at Welding).
export const ON_SITE_INSTALLATION_STEP_MARKERS: FabricationStepMarker[] = [
  { key: FabricationStatus.FABRICATION, label: 'Preparing Materials' },
  { key: FabricationStatus.WELDING_ASSEMBLY, label: 'Welding / Assembly' },
  { key: FabricationStatus.FINISHING, label: 'Finishing' },
  { key: FabricationStatus.QUALITY_CHECK, label: 'Quality Check' },
  { key: FabricationStatus.INSTALLATION, label: 'Installation' },
  { key: FabricationStatus.DONE, label: 'Done' },
];

export function getFabricationStepMarkers(deliveryType?: string | null) {
  return deliveryType === DeliveryType.ON_SITE_INSTALLATION
    ? ON_SITE_INSTALLATION_STEP_MARKERS
    : SHOP_FABRICATION_STEP_MARKERS;
}
