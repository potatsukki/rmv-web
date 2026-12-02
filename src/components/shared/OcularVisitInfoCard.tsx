import type { ElementType, ReactNode } from 'react';
import { Car, Clock, FileText, FolderKanban, MapPin, Route, User, UserRound } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { OcularSchedule } from '@/lib/types';

/**
 * The info card of an ocular visit (user 2026-12-03: "dapat magka iba" from Appointment Details).
 * An ocular visit belongs to its project, so it shows the project, site and trip, and none of the
 * appointment fields (Appointment ID, Queue, Type, Purpose, sample designs, Created).
 */
export interface OcularVisitInfoCardProps {
  projectNumber?: string;
  projectTitle?: string;
  customerName?: string;
  customerNumber?: string;
  staffName?: string;
  /** "Wednesday, December 9, 2026 at 10:00 AM" */
  when: string;
  /** "Item" or "Items" and their names. */
  itemsLabel?: string;
  items?: string;
  siteAddress?: string;
  distanceKm?: number | null;
  /** The server's trip for this visit (prep, leave, on site, back). */
  schedule?: OcularSchedule | null;
  isCustomer: boolean;
  /** The saved site pin map, from the page (staff only). */
  sitePin?: ReactNode;
  /** Ocular fee and notes, from the page (shared with the Appointment Info card). */
  footer?: ReactNode;
}

function Row({ icon: Icon, label, value }: { icon: ElementType; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 rounded-lg border border-black/5 bg-[#f0f0f5] p-2 dark:border-white/5 dark:bg-slate-800/80">
        <Icon className="h-4 w-4 text-[#6e6e73] dark:text-slate-400" />
      </div>
      <div>
        <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">{label}</p>
        <p className="break-words text-sm text-[#6e6e73] dark:text-slate-200">{value}</p>
      </div>
    </div>
  );
}

export function OcularVisitInfoCard({
  projectNumber, projectTitle, customerName, customerNumber, staffName, when, itemsLabel, items,
  siteAddress, distanceKm, schedule, isCustomer, sitePin, footer,
}: OcularVisitInfoCardProps) {
  const customer = [customerName, customerNumber].filter(Boolean).join(' · ');
  return (
    <Card className="rounded-xl border-[#c8c8cd]/50 shadow-sm lg:col-span-2">
      <CardHeader>
        <CardTitle className="text-lg text-[#1d1d1f] dark:text-slate-100">Ocular Visit Info</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {projectNumber && (
          <Row icon={FolderKanban} label="Project" value={projectTitle ? `${projectNumber} · ${projectTitle}` : projectNumber} />
        )}
        {customer && <Row icon={User} label="Customer" value={customer} />}
        <Row icon={UserRound} label="Ocular Staff" value={staffName || 'Not assigned yet'} />
        <Row icon={Clock} label="Date & Time" value={when} />
        {items && <Row icon={FileText} label={itemsLabel || 'Item'} value={items} />}
        {siteAddress && <Row icon={MapPin} label="Site Address" value={siteAddress} />}
        {distanceKm != null && (
          <Row
            icon={Car}
            label="Travel from RMV shop"
            value={`${distanceKm.toFixed(1)} km${schedule ? ` · ~${schedule.travelLabel} drive` : ''}`}
          />
        )}
        {schedule && (
          <div>
            <Row
              icon={Route}
              label={isCustomer ? 'Site Visit' : 'Visit Schedule'}
              value={isCustomer
                ? `${schedule.onSiteStart}–${schedule.onSiteEnd} (about 1.5 hr)`
                : `Prepare ${schedule.prepFrom} · Leave ${schedule.leaveAt} · Measuring ${schedule.onSiteStart}–${schedule.onSiteEnd} · Back ~${schedule.backAt}`}
            />
            {!isCustomer && schedule.endsAfterWorkday && (
              <p className="ml-11 mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">The staff gets back after 5:00 PM.</p>
            )}
          </div>
        )}
        {sitePin}
        {footer && <div className="border-t border-[#e5e5ea] pt-4 dark:border-white/10">{footer}</div>}
      </CardContent>
    </Card>
  );
}
