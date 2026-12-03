import { Link, useLocation } from 'react-router';
import { CheckCircle2, FileText, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';

import { Button } from '@/components/ui/button';
import { useUpdateVisitStatus } from '@/hooks/useAppointments';
import { useSubmitVisitReport, useVisitReportsByAppointment } from '@/hooks/useVisitReports';
import { AppointmentStatus } from '@/lib/constants';
import type { Appointment } from '@/lib/types';
import { extractErrorMessage } from '@/lib/utils';
import { readyOcularReports } from '@/lib/ocular-report-readiness';
import { PROCEED_BUTTON_CLASS } from '@/lib/button-styles';

const SITE_REQUIRED = 'Customer map pin and complete site address are required before starting the ocular visit.';

/** Statuses where the staff is at (or done with) the site: the visit report opens from here on. */
const REPORT_STATUSES = [AppointmentStatus.ARRIVED_AT_SITE, AppointmentStatus.IN_PROGRESS, AppointmentStatus.COMPLETED] as string[];

/**
 * The ocular visit's steps on the project page, for the staff taking it:
 * On The Way → Arrived at Site → Go to Visit Report (+ Complete Ocular Visit), all green (QA 2026-12-03).
 */
export function ProjectOcularVisitActions({ appointment }: { appointment: Appointment }) {
  const location = useLocation();
  const visitStatus = useUpdateVisitStatus();
  const submitReport = useSubmitVisitReport();
  const status = appointment.status as string;
  const showReport = REPORT_STATUSES.includes(status);
  const { data: visitReports, isFetching: reportsFetching, isError: reportsError } = useVisitReportsByAppointment(showReport ? appointment._id : '');
  const canCompleteReport = !reportsFetching && !reportsError && readyOcularReports(visitReports, appointment._id).length > 0;
  const hasSite = Boolean(
    appointment.customerLocation
    && Number.isFinite(appointment.customerLocation.lat)
    && Number.isFinite(appointment.customerLocation.lng)
    && (appointment.formattedAddress?.trim() || appointment.customerAddress?.trim() || appointment.address?.trim()),
  );

  const moveTo = (next: 'on_the_way' | 'arrived_at_site', success: string) => {
    if (!hasSite) {
      toast.error(SITE_REQUIRED);
      return;
    }
    visitStatus.mutateAsync({ id: appointment._id, status: next })
      .then(() => toast.success(success))
      .catch((err: unknown) => toast.error(extractErrorMessage(err, 'Failed to update')));
  };

  const completeVisit = async () => {
    const pending = readyOcularReports(visitReports, appointment._id);
    if (reportsFetching || reportsError || !pending.length) {
      toast.error('Create the visit report with the measurements and photos first.');
      return;
    }
    try {
      for (const report of pending) await submitReport.mutateAsync(String(report._id));
      toast.success('Ocular visit completed. Submit the ocular report to send the project for review.');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Complete the visit report before finishing the ocular visit.'), { duration: 7000 });
    }
  };

  const updating = visitStatus.isPending;
  const firstReport = visitReports?.[0];

  return (
    <>
      {status === AppointmentStatus.CONFIRMED && (
        <Button type="button" className={PROCEED_BUTTON_CLASS} disabled={updating || !hasSite}
          onClick={() => moveTo('on_the_way', 'Status updated: On the Way — the customer has been notified.')}>
          {updating ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Updating...</> : 'On The Way'}
        </Button>
      )}
      {status === AppointmentStatus.ON_THE_WAY && (
        <Button type="button" className={PROCEED_BUTTON_CLASS} disabled={updating || !hasSite}
          onClick={() => moveTo('arrived_at_site', 'Arrived at Site. The site visit has started.')}>
          {updating ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Updating...</> : 'Arrived at Site'}
        </Button>
      )}
      {showReport && (
        <Button asChild className={PROCEED_BUTTON_CLASS}>
          <Link to={firstReport ? `/visit-reports/${firstReport._id}` : '/visit-reports'} state={{ from: `${location.pathname}${location.search}` }}>
            <FileText className="mr-2 h-4 w-4" />
            {firstReport ? 'Go to Visit Report' : 'Visit Reports'}
          </Link>
        </Button>
      )}
      {status === AppointmentStatus.IN_PROGRESS && canCompleteReport && (
        <Button type="button" onClick={() => void completeVisit()} disabled={submitReport.isPending} className={PROCEED_BUTTON_CLASS}>
          {submitReport.isPending
            ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Completing...</>
            : <><CheckCircle2 className="mr-2 h-4 w-4" />Complete Ocular Visit</>}
        </Button>
      )}
    </>
  );
}
