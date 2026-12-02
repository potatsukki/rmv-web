import type { LineItem, ServiceSpecifications, SiteConditions, VisitReport } from './types';
import { hasMeaningfulSpecifications } from './service-specifications';
import { getVisitReportReferenceId } from './visit-report-cache';

const isNonEmptyString = (value?: string | null) => Boolean(value?.trim());

export function getIncompleteOcularFields(report: {
  actualVisitDateTime?: string;
  lineItems?: LineItem[];
  measurements?: {
    length?: number;
    width?: number;
    height?: number;
    area?: number;
    thickness?: number;
    raw?: string;
  };
  siteConditions?: SiteConditions;
  materials?: string;
  finishes?: string;
  preferredDesign?: string;
  specifications?: ServiceSpecifications;
  photoKeys?: string[];
  initialDesignKeys?: string[];
  initialDesignNotes?: string;
  selectedDesignTemplateId?: string;
  selectedDesignTemplateName?: string;
  selectedDesignTemplateImageUrl?: string;
}) {
  const missing: string[] = [];

  if (!isNonEmptyString(report.actualVisitDateTime)) {
    missing.push('actual visit date and time');
  }

  const lineItems = report.lineItems || [];
  const hasSpecMeasurements = hasMeaningfulSpecifications(report.specifications, 'measurements');
  if (lineItems.length > 0 && !hasSpecMeasurements) {
    lineItems.forEach((item, index) => {
      const isComplete = isNonEmptyString(item.label)
        && item.quantity >= 1
        && item.length != null
        && item.width != null
        && item.height != null
        && item.thickness != null
        && item.area != null
        && isNonEmptyString(item.notes);

      if (!isComplete) {
        missing.push(`complete measurement details for line item ${index + 1}`);
      }
    });
  } else {
    const legacy = report.measurements;
    const hasCompleteLegacyMeasurements = Boolean(
      legacy
      && legacy.length != null
      && legacy.width != null
      && legacy.height != null
      && legacy.thickness != null
      && legacy.area != null
      && isNonEmptyString(legacy.raw),
    );

    if (!hasCompleteLegacyMeasurements && !hasSpecMeasurements) {
      missing.push('at least one complete measurement item');
    }
  }

  if (!hasMeaningfulSpecifications(report.specifications, 'siteConditions')) {
    if (!isNonEmptyString(report.siteConditions?.environment)) missing.push('site environment');
    if (!isNonEmptyString(report.siteConditions?.floorType)) missing.push('floor type');
    if (!isNonEmptyString(report.siteConditions?.wallMaterial)) missing.push('wall material');
    if (!isNonEmptyString(report.siteConditions?.accessNotes)) missing.push('access notes');
    if (!isNonEmptyString(report.siteConditions?.obstaclesOrConstraints)) missing.push('obstacles or constraints');
  }

  if ((report.photoKeys?.length || 0) === 0) missing.push('site photos');

  return [...new Set(missing)];
}


/** Only saved ocular drafts for this visit may be submitted by Complete Ocular Visit. */
export function readyOcularReports(reports: VisitReport[] | undefined, appointmentId: string): VisitReport[] {
  const pending = (reports ?? []).filter((report) => report.visitType === 'ocular'
    && getVisitReportReferenceId(report.appointmentId) === appointmentId
    && (report.status === 'draft' || report.status === 'returned'));
  return pending.length && pending.every((report) => getIncompleteOcularFields(report).length === 0) ? pending : [];
}
