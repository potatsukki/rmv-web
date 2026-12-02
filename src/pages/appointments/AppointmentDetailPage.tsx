import { useParams, useNavigate, Link, useLocation } from 'react-router';
import { format } from 'date-fns';
import { ArrowLeft, MapPin, Clock, User, Phone, CreditCard, CheckCircle2, Users, FileText, Camera, Image, Loader2, Banknote, Info, CalendarX, Hash, Ticket } from 'lucide-react';
import toast from 'react-hot-toast';

import { extractErrorMessage, cn } from '@/lib/utils';
import { serverNowMs } from '@/lib/server-clock';
import { fetchOcularFeePreview, type MapPoint, type OcularFeePreview } from '@/lib/maps';
import { consultationAttendanceLabel, consultationClosedAtLabel, getAutoNoShowNotice, getNextConsultationAttendanceBoundary, getNoShowAvailability } from '@/lib/consultation-attendance';
import { resolveAppointmentWorkflowStatus, resolveOcularVisitStatus } from '@/lib/workflow-status';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PageLoader } from '@/components/shared/PageLoader';
import { PageError } from '@/components/shared/PageError';
import {
  useAppointment,
  useConfirmAppointment,
  useReviewAssignedAppointment,
  useReassignAppointmentSales,
  useCancelAppointment,
  useCompleteReschedule,
  useRejectReschedule,
  useUpdateVisitStatus,
  useUpdateConsultationAttendance,
  useAgentFinalizeOcular,
  useCustomerSubmitLocation,
} from '@/hooks/useAppointments';
import { useSubmitVisitReport, useVisitReportsByAppointment } from '@/hooks/useVisitReports';
import { readyOcularReports } from '@/lib/ocular-report-readiness';
import { useActivityHistory } from '@/hooks/useReports';
import { ActivityTimeline } from '@/components/shared/ActivityTimeline';
import { OnsiteCashDialog, type OnsiteCashTarget } from '@/components/shared/OnsiteCashDialog';
import { canRecordOcularCashNow, isUnpaidOcularFeeStatus, ocularFeeAmount } from '@/lib/onsite-cash';
import { getVisitReportReferenceId } from '@/lib/visit-report-cache';

import { useAuthStore } from '@/stores/auth.store';
import { Role, AppointmentStatus, AppointmentAttendanceStatus, StaffAvailabilityStatus } from '@/lib/constants';
import { SERVICE_TYPE_LABELS } from '@/lib/constants';
import { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import type { ApiResponse } from '@/lib/types';
import { ConsultationAttendanceReminder } from './ConsultationAttendanceReminder';
import { OcularVisitInfoCard } from '@/components/shared/OcularVisitInfoCard';

const LazyLocationView = lazy(() =>
  import('@/components/maps/LocationView').then((module) => ({ default: module.LocationView })),
);
const LazyLocationPicker = lazy(() =>
  import('@/components/maps/LocationPicker').then((module) => ({ default: module.LocationPicker })),
);

function hasRole(roles: readonly string[] | undefined, expectedRole: Role) {
  return roles?.some((role) => (
    String(role).trim().toLowerCase().replace(/[\s-]+/g, '_') === expectedRole
  )) ?? false;
}

export function AppointmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthStore();
  const { data: appt, isLoading, isError, refetch } = useAppointment(id!);

  const savedProfileLocation =
    user?.addressData?.lat != null && user?.addressData?.lng != null
      ? { lat: user.addressData.lat, lng: user.addressData.lng }
      : null;
  const savedProfileFormattedAddress = user?.addressData?.formattedAddress || '';

  const confirmMutation = useConfirmAppointment();
  const reassignSalesMutation = useReassignAppointmentSales();
  const reviewAssignmentMutation = useReviewAssignedAppointment();
  const completeRescheduleMutation = useCompleteReschedule();
  const rejectRescheduleMutation = useRejectReschedule();
  const cancelMutation = useCancelAppointment();
  const visitStatusMutation = useUpdateVisitStatus();
  const submitReportMutation = useSubmitVisitReport();
  const attendanceMutation = useUpdateConsultationAttendance();

  const finalizeMutation = useAgentFinalizeOcular();
  const submitLocationMutation = useCustomerSubmitLocation();

  // Customer location submission state
  const [customerLocationPin, setCustomerLocationPin] = useState<MapPoint | null>(savedProfileLocation);
  const [customerAddress, setCustomerAddress] = useState(savedProfileFormattedAddress);
  const customerChangedSiteRef = useRef(false);
  const [feePreview, setFeePreview] = useState<OcularFeePreview | null>(null);
  const [feeLoading, setFeeLoading] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);

  const isCustomer = hasRole(user?.roles, Role.CUSTOMER);
  const isAgent = hasRole(user?.roles, Role.APPOINTMENT_AGENT);
  const isSalesStaff = hasRole(user?.roles, Role.SALES_STAFF);
  const isAdmin = hasRole(user?.roles, Role.ADMIN);
  // Activity history (who did what, and when) is for staff only.
  const canSeeActivity = isAgent || isSalesStaff || isAdmin || hasRole(user?.roles, Role.CASHIER);
  const activityHistory = useActivityHistory('appointments', id || '', canSeeActivity);

  // Fetch visit reports — only for roles that have access (not customers)
  const canSeeVisitReports = isSalesStaff || isAdmin || hasRole(user?.roles, Role.ENGINEER) || isAgent;
  const { data: visitReports, isFetching: reportsFetching, isError: reportsError } = useVisitReportsByAppointment(canSeeVisitReports ? id! : '');
  const canCompleteOcularReport = !reportsFetching && !reportsError && readyOcularReports(visitReports, id || '').length > 0;

  // Sales staff assignment state (for agents/admins)
  const [salesStaffList, setSalesStaffList] = useState<{ 
    _id: string; 
    firstName: string; 
    lastName: string;
    availabilityStatus?: StaffAvailabilityStatus;
    assignmentEligible?: boolean;
    assignmentBlockedReason?: string;
  }[]>([]);
  const [selectedSalesStaff, setSelectedSalesStaff] = useState<string>('');
  const [reassignmentReason, setReassignmentReason] = useState('');

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [onsiteCashOpen, setOnsiteCashOpen] = useState(false);



  const canConfirmAppointment = !!(isAgent || isAdmin);
  // A project's own sales staff can open an ocular visit another staff member takes, but only to view it.
  const apptSalesStaffId = typeof appt?.salesStaffId === 'string' ? appt.salesStaffId : appt?.salesStaffId?._id;
  const isViewOnlySales = Boolean(isSalesStaff && !isAdmin && apptSalesStaffId && apptSalesStaffId !== user?._id);
  const apptSalesStaffName = appt?.salesStaffId && typeof appt.salesStaffId !== 'string'
    ? `${appt.salesStaffId.firstName} ${appt.salesStaffId.lastName}`.trim()
    : appt?.salesStaffName;
  const canFinalizeOcular = !!isSalesStaff && !isViewOnlySales;
  const canCompleteAppointment = isSalesStaff && !isViewOnlySales;
  // The assigned sales staff takes the customer's cash for the ocular fee at the site (or right after).
  const ocularCashTarget: OnsiteCashTarget | null = appt && canCompleteAppointment && canRecordOcularCashNow(appt)
    ? {
      kind: 'ocular',
      appointmentId: appt._id,
      amount: ocularFeeAmount(appt),
      customerAcknowledged: Boolean(appt.ocularFeeNonRefundableAckAt),
    }
    : null;
  const isStaff = user?.roles.some((role) =>
    [Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.ADMIN].includes(
      String(role).trim().toLowerCase().replace(/[\s-]+/g, '_') as Role,
    ),
  );
  // Philippines bounding box (rough)
  const PH_BOUNDS = { latMin: 4.5, latMax: 21.5, lngMin: 116.0, lngMax: 127.0 };

  useEffect(() => {
    if (!customerChangedSiteRef.current && !customerLocationPin && savedProfileLocation) {
      setCustomerLocationPin(savedProfileLocation);
    }

    if (!customerChangedSiteRef.current && !customerAddress && savedProfileFormattedAddress) {
      setCustomerAddress(savedProfileFormattedAddress);
    }
  }, [customerAddress, customerLocationPin, savedProfileFormattedAddress, savedProfileLocation]);

  // Live fee computation when customer moves pin
  useEffect(() => {
    if (!customerLocationPin) {
      setFeePreview(null);
      setFeeError(null);
      return;
    }
    const { lat, lng } = customerLocationPin;
    if (lat < PH_BOUNDS.latMin || lat > PH_BOUNDS.latMax || lng < PH_BOUNDS.lngMin || lng > PH_BOUNDS.lngMax) {
      setFeePreview(null);
      setFeeError('Location must be within the Philippines. Please select a valid land location.');
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setFeeLoading(true);
      setFeeError(null);
      try {
        const preview = await fetchOcularFeePreview(customerLocationPin);
        if (!cancelled) setFeePreview(preview);
      } catch (error) {
        if (!cancelled) {
          setFeePreview(null);
          // Shows the server reason, e.g. locations outside mainland Luzon are not accepted.
          setFeeError(extractErrorMessage(error, 'Unable to calculate route to this location. Please select a reachable location on mainland Luzon.'));
        }
      } finally {
        if (!cancelled) setFeeLoading(false);
      }
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [customerLocationPin]);

  // Fetch sales staff list for consultation assignment
  useEffect(() => {
    const scheduleDate = appt?.status === AppointmentStatus.RESCHEDULE_REQUESTED
      ? (appt.requestedRescheduleDate || appt.date)
      : appt?.date;
    const scheduleSlotCode = appt?.status === AppointmentStatus.RESCHEDULE_REQUESTED
      ? (appt.requestedRescheduleSlotCode || appt.slotCode)
      : appt?.slotCode;

    if (canConfirmAppointment && scheduleDate && scheduleSlotCode) {
      const params = new URLSearchParams({
        date: scheduleDate,
        slotCode: scheduleSlotCode,
        appointmentId: id!,
      });
      
      api.get<ApiResponse<{ 
        _id: string; 
        firstName: string; 
        lastName: string;
        availabilityStatus?: StaffAvailabilityStatus;
        assignmentEligible?: boolean;
        assignmentBlockedReason?: string;
      }[]>>(`/users/sales-staff?${params.toString()}`)
        .then(res => setSalesStaffList(res.data.data))
        .catch(() => {});
    }
  }, [canConfirmAppointment, appt?.date, appt?.slotCode, appt?.requestedRescheduleDate, appt?.requestedRescheduleSlotCode, appt?.status, id]);

  useEffect(() => {
    if (
      canConfirmAppointment
      && appt?.salesStaffId
      && (appt.status === AppointmentStatus.REQUESTED || appt.status === AppointmentStatus.ASSIGNED)
      && salesStaffList.length > 0
      && !selectedSalesStaff
    ) {
      const assignedId = typeof appt.salesStaffId === 'string'
        ? appt.salesStaffId
        : appt.salesStaffId?._id;
      if (assignedId) {
        const assignedStaff = salesStaffList.find((s) => s._id === assignedId);
        if (assignedStaff && assignedStaff.assignmentEligible !== false) {
          setSelectedSalesStaff(assignedId);
        }
      }
    }
  }, [canConfirmAppointment, appt?.salesStaffId, appt?.status, salesStaffList, selectedSalesStaff]);

  useEffect(() => {
    const boundary = getNextConsultationAttendanceBoundary(appt);
    if (!boundary) return;

    const timer = window.setTimeout(() => {
      void refetch();
    }, Math.max(0, boundary.getTime() - serverNowMs()) + 100);

    return () => window.clearTimeout(timer);
  }, [appt, refetch]);

  // Re-render when "Mark as No Show" opens (15 minutes after the scheduled time, server clock) so it
  // enables itself, then reload once the server's automatic no-show has run: it runs at the start of
  // each minute (+2 s), so 15 s later; the 75 s reload covers a server that runs it later in the minute.
  const [, setNoShowClock] = useState(0);
  const apptDate = appt?.date;
  const apptSlotCode = appt?.slotCode;
  useEffect(() => {
    const { opensAt } = getNoShowAvailability(apptDate, apptSlotCode);
    const wait = opensAt ? opensAt.getTime() - serverNowMs() : -1;
    if (wait <= 0 || wait > 24 * 60 * 60 * 1000) return;
    const timer = window.setTimeout(() => setNoShowClock((tick) => tick + 1), wait + 100);
    const reload = window.setTimeout(() => { void refetch(); }, wait + 15_000);
    const lateReload = window.setTimeout(() => { void refetch(); }, wait + 75_000);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(reload);
      window.clearTimeout(lateReload);
    };
  }, [apptDate, apptSlotCode, refetch]);

  // A project's ocular visit belongs to the project: sales staff and admins see it under Projects.
  // Appointment agents (who reassign it), cashiers and customers keep the appointment page.
  const onProjectRoute = location.pathname.startsWith('/projects/');
  const ocularProjectId = appt?.type === 'ocular' ? appt.linkedProject?._id : undefined;
  const projectOcularPath = ocularProjectId && id ? `/projects/${ocularProjectId}/ocular/${id}` : '';
  useEffect(() => {
    if (!onProjectRoute && projectOcularPath && (isSalesStaff || isAdmin)) {
      navigate(projectOcularPath, { replace: true });
    }
  }, [onProjectRoute, projectOcularPath, isSalesStaff, isAdmin, navigate]);

  if (isLoading) return <PageLoader />;
  if (isError || !appt) return <PageError onRetry={refetch} />;

  const isOcularAppointment = appt.type === 'ocular';
  const isReadyForOcularConsultation =
    appt.type === 'office'
    && appt.status === AppointmentStatus.READY_FOR_OCULAR;
  const hasCustomerMapPin = Boolean(
    appt.customerLocation
    && Number.isFinite(appt.customerLocation.lat)
    && Number.isFinite(appt.customerLocation.lng),
  );
  const hasCustomerSiteAddress = Boolean(
    appt.formattedAddress?.trim()
    || appt.customerAddress?.trim()
    || appt.address?.trim()
    || appt.addressStructured?.city?.trim(),
  );
  const hasCustomerSiteLocation = hasCustomerMapPin && hasCustomerSiteAddress;
  const canCustomerSubmitOcularLocation = Boolean(
    isCustomer
    && !hasCustomerSiteLocation
    && (
      (
        isOcularAppointment
        && [AppointmentStatus.REQUESTED, AppointmentStatus.CONFIRMED].includes(appt.status as AppointmentStatus)
      )
      || isReadyForOcularConsultation
    ),
  );
  const canStartOcularProgress = !isOcularAppointment || hasCustomerSiteLocation;
  // The project's own staff runs its ocular visit (On The Way, Arrived, Visit Report) from the project
  // page. Someone an agent handed the visit to has no project access, so they keep the buttons here.
  const runsFromProject = Boolean(
    isOcularAppointment && appt.linkedProject?.salesStaffId && appt.linkedProject.salesStaffId === user?._id,
  );
  const canRunVisitHere = canCompleteAppointment && !runsFromProject;
  const customerSiteLocationRequiredMessage = 'Customer map pin and complete site address are required before starting the ocular visit.';
  const customerCanManageAppointment =
    isCustomer &&
    [AppointmentStatus.REQUESTED, AppointmentStatus.ASSIGNED, AppointmentStatus.CONFIRMED, AppointmentStatus.PREPARING].includes(
      appt.status as AppointmentStatus,
    );
  const handleConfirm = async () => {
    const staff = salesStaffList.find(s => s._id === selectedSalesStaff);
    const isRescheduleAcceptance = appt.status === AppointmentStatus.RESCHEDULE_REQUESTED;
    if ((!isRescheduleAcceptance && !selectedSalesStaff) || staff?.assignmentEligible === false) {
      toast.error(staff?.assignmentEligible === false 
        ? `Staff ineligible: ${staff.assignmentBlockedReason}` 
        : 'Please select a sales staff member to assign'
      );
      return;
    }
    try {
      if (appt.status === AppointmentStatus.RESCHEDULE_REQUESTED) {
        await completeRescheduleMutation.mutateAsync({
          id: id!,
          date: appt.requestedRescheduleDate || appt.date,
          slotCode: appt.requestedRescheduleSlotCode || appt.slotCode,
          salesStaffId: isRescheduleAcceptance ? undefined : selectedSalesStaff,
        });
      } else {
        await confirmMutation.mutateAsync({ id: id!, salesStaffId: selectedSalesStaff });
      }
      toast.success(
        appt.status === AppointmentStatus.RESCHEDULE_REQUESTED
          ? 'Reschedule accepted. Assign an available sales staff member for review.'
          : isOcularAppointment
            ? 'Appointment confirmed! The assigned sales staff has been notified and can proceed with the scheduled visit flow.'
            : 'Consultation confirmed! The assigned sales staff has been notified and can prepare for the office consultation.',
        { duration: 5000 },
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to confirm'));
    }
  };

  const handleRejectReschedule = async () => {
    if (!window.confirm('Reject this reschedule request and keep the current appointment schedule?')) {
      return;
    }

    try {
      await rejectRescheduleMutation.mutateAsync({ id: id! });
      toast.success('Reschedule request rejected');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to reject reschedule'));
    }
  };

  // Only older "assigned" records still wait for the staff; new assignments are confirmed by the agent.
  const handleConfirmAssignment = async () => {
    try {
      await reviewAssignmentMutation.mutateAsync({ id: id!, decision: 'accept' });
      toast.success('Appointment confirmed.');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to update the appointment'));
    }
  };

  const handleAssignSalesStaff = async () => {
    if (!selectedSalesStaff) {
      toast.error('Please select a sales staff member');
      return;
    }

    const currentSalesStaffId = typeof appt.salesStaffId === 'string'
      ? appt.salesStaffId
      : appt.salesStaffId?._id;
    if (currentSalesStaffId === selectedSalesStaff) {
      toast.error('Please select a different sales staff member');
      return;
    }
    if (currentSalesStaffId && !reassignmentReason.trim()) {
      toast.error('Please enter the reason for reassignment');
      return;
    }

    try {
      await reassignSalesMutation.mutateAsync({
        id: id!,
        salesStaffId: selectedSalesStaff,
        reason: reassignmentReason.trim() || undefined,
      });
      toast.success(
        currentSalesStaffId
          ? 'Customer appointment transferred to the selected sales staff.'
          : 'Sales staff assigned. The appointment is now confirmed on their schedule.',
      );
      setSelectedSalesStaff('');
      setReassignmentReason('');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to assign or transfer sales staff'));
    }
  };


  const handleCancel = async () => {
    if (!cancelReason.trim()) {
      toast.error('Please provide a reason for cancellation');
      return;
    }
    try {
      await cancelMutation.mutateAsync({ id: id!, reason: cancelReason.trim() });
      toast.success('Appointment cancelled');
      setCancelOpen(false);
      setCancelReason('');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to cancel'));
    }
  };

  const formatSlotTime = (slot: string) => {
    const parts = slot.split(':').map(Number);
    const h = parts[0] ?? 0;
    const m = parts[1] ?? 0;
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 || 12;
    return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
  };

  const formatConsultationWindow = (slot: string) => {
    const parts = slot.split(':').map(Number);
    const startHour = parts[0] ?? 0;
    const startMinute = parts[1] ?? 0;
    const endHour = startHour + 1;
    return `${formatSlotTime(`${String(startHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')}`)} - ${formatSlotTime(`${String(endHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')}`)}`;
  };

  const formatDateTime = (value?: string) =>
    value ? format(new Date(value), 'MMM d, yyyy h:mm a') : 'Not recorded';

  const recommendedOcularDateValue = appt.recommendedOcularDate
    ? appt.recommendedOcularDate.slice(0, 10)
    : undefined;
  const ocularVisitDateLabel = recommendedOcularDateValue || appt.date;
  const ocularVisitSlotLabel = appt.recommendedOcularSlot || appt.slotCode;
  const formattedOcularVisitDate = format(new Date(`${ocularVisitDateLabel}T00:00:00`), 'MMMM d, yyyy');
  const formattedOcularVisitTime = formatSlotTime(ocularVisitSlotLabel);

  const isOutsideConsultationWindow = (arrivalAt?: string) => {
    if (!arrivalAt) return false;
    const [hourRaw, minuteRaw] = appt.slotCode.split(':').map(Number);
    const hour = Number.isFinite(hourRaw) ? hourRaw ?? 0 : 0;
    const minute = Number.isFinite(minuteRaw) ? minuteRaw ?? 0 : 0;
    const windowEnd = new Date(`${appt.date}T${String(hour + 1).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+08:00`);
    return new Date(arrivalAt) > windowEnd;
  };

  const attendanceStatus = appt.attendanceStatus || AppointmentAttendanceStatus.SCHEDULED;
  const isOfficeConsultation = appt.type === 'office';
  const showBookingAttendanceReminder = location.state?.showConsultationAttendanceReminder === true
    && (appt.status === AppointmentStatus.REQUESTED || appt.status === AppointmentStatus.ASSIGNED);
  const hasConfirmedConsultation = appt.status === AppointmentStatus.CONFIRMED && Boolean(appt.salesStaffId);
  // A No Show consultation closes as Completed; attendanceStatus keeps the No Show outcome.
  const isNoShowConsultation = isOfficeConsultation && attendanceStatus === AppointmentAttendanceStatus.NO_SHOW;
  const closedAt = consultationClosedAtLabel(attendanceStatus);
  // An ocular visit's badge follows its steps (For Ocular → On The Way → …), never "Appointed".
  const appointmentWorkflowStatus = isOcularAppointment
    ? resolveOcularVisitStatus(appt)
    : resolveAppointmentWorkflowStatus(appt);
  const selectedDesignTemplates = appt.selectedDesignTemplates?.length
    ? appt.selectedDesignTemplates
    : appt.selectedDesignTemplateName
      ? [{
          id: appt.selectedDesignTemplateId || appt.selectedDesignTemplateName,
          name: appt.selectedDesignTemplateName,
          imageUrl: appt.selectedDesignTemplateImageUrl || '',
          serviceId: '',
          serviceLabel: '',
          serviceType: '',
        }]
      : [];
  const canSeeConsultationAttendance = Boolean(isOfficeConsultation && (isSalesStaff || isAdmin));
  const assignedSalesStaffId = typeof appt.salesStaffId === 'string'
    ? appt.salesStaffId
    : appt.salesStaffId?._id;
  const canAssignOrReassignSales = canConfirmAppointment && [
    AppointmentStatus.REQUESTED,
    AppointmentStatus.ASSIGNED,
    AppointmentStatus.CONFIRMED,
    AppointmentStatus.PREPARING,
    AppointmentStatus.ON_THE_WAY,
    AppointmentStatus.ARRIVED_AT_SITE,
    AppointmentStatus.IN_PROGRESS,
    AppointmentStatus.RESCHEDULE_REQUESTED,
  ].includes(appt.status as AppointmentStatus);
  const isAssignedSalesForReview = Boolean(
    isSalesStaff
    && appt.status === AppointmentStatus.ASSIGNED
    && assignedSalesStaffId === user?._id,
  );
  const canUpdateAttendance = Boolean(
    isOfficeConsultation &&
    appt.status === AppointmentStatus.CONFIRMED &&
    (isAdmin || (isSalesStaff && assignedSalesStaffId === user?._id)),
  );
  // Submits every unsubmitted ocular report; the server validates each one and completes the
  // appointment. Submitting the ocular report then sends the project for review.
  const completeOcularVisit = async () => {
    const pending = readyOcularReports(visitReports, id || '');
    if (reportsFetching || reportsError || !pending.length) {
      toast.error('Create the visit report with the measurements and photos first.');
      return;
    }
    try {
      let projectId = '';
      for (const report of pending) {
        const submitted = await submitReportMutation.mutateAsync(String(report._id));
        projectId = getVisitReportReferenceId(submitted.linkedProjectId) || projectId;
      }
      toast.success('Ocular visit completed. Submit the ocular report to send the project for review.');
      navigate(projectId ? `/projects/${projectId}` : '/projects');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Complete the visit report before finishing the ocular visit.'), { duration: 7000 });
    }
  };

  const updateAttendance = async (
    action: 'check_in' | 'no_show' | 'customer_declined',
  ) => {
    const notesRequired = action === 'no_show' || action === 'customer_declined';
    const notes = notesRequired
      ? window.prompt(
          action === 'no_show'
            ? 'Enter no-show notes'
            : 'Enter the reason the customer declined to proceed',
        )
      : undefined;
    if (notesRequired && !notes?.trim()) {
      toast.error('Notes are required for this attendance action');
      return;
    }

    try {
      await attendanceMutation.mutateAsync({
        id: id!,
        action,
        notes: notes?.trim(),
      });
      toast.success(
        action === 'customer_declined'
          ? 'Consultation recorded as completed (customer declined). No further workflow will follow.'
          : 'Consultation attendance updated',
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to update attendance'));
    }
  };

  // No-show: only on the appointment date, from 15 minutes after the scheduled time (server rule too).
  const noShow = getNoShowAvailability(appt.date, appt.slotCode);
  // Without a check-in, the server closes the consultation as No Show 15 minutes after its time.
  const awaitingCheckIn = !appt.actualArrivalAt && (
    attendanceStatus === AppointmentAttendanceStatus.SCHEDULED
    || attendanceStatus === AppointmentAttendanceStatus.IN_PROGRESS
  );
  const autoNoShowNotice = awaitingCheckIn ? getAutoNoShowNotice(appt.date, appt.slotCode) : undefined;
  const checkInButton = (
    <button
      type="button"
      onClick={() => updateAttendance('check_in')}
      disabled={attendanceMutation.isPending}
      className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md border border-[#4f77f2] bg-[#315bd8] px-6 text-sm font-semibold text-white transition-colors hover:border-[#5f86ff] hover:bg-[#3d68e8] disabled:pointer-events-none disabled:opacity-50"
    >
      <Clock className="mr-2 h-4 w-4" />
      Check In
    </button>
  );
  const noShowButton = (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => updateAttendance('no_show')}
        disabled={attendanceMutation.isPending || !noShow.allowed}
        title={noShow.hint}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-6 text-sm font-semibold text-[#dc2626] transition-colors hover:bg-red-50 hover:text-[#b91c1c] disabled:pointer-events-none disabled:opacity-50 dark:border-white/12 dark:bg-transparent dark:text-[#ff6b63] dark:hover:bg-white/8 dark:hover:text-[#ff8a84]"
      >
        <CalendarX className="mr-2 h-4 w-4" />
        Mark as No Show
      </button>
      {noShow.hint && (
        <p className="text-center text-xs text-slate-500 dark:text-slate-400">{noShow.hint}</p>
      )}
    </div>
  );

  const formatCurrency = (v: number) =>
    new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(v);

  const getServiceTypeNames = (
    serviceTypes?: string[],
    fallbackServiceType?: string,
    serviceTypeCustom?: string,
  ) => {
    const normalized = (serviceTypes && serviceTypes.length > 0
      ? serviceTypes
      : fallbackServiceType
        ? [fallbackServiceType]
        : []
    )
      .map((serviceType) => (
        serviceType === 'custom'
          ? (serviceTypeCustom || 'Custom')
          : (SERVICE_TYPE_LABELS[serviceType] || serviceType)
      ))
      .filter(Boolean);

    return normalized;
  };

  const formatServiceTypeList = (
    serviceTypes?: string[],
    fallbackServiceType?: string,
    serviceTypeCustom?: string,
  ) => {
    const normalized = getServiceTypeNames(serviceTypes, fallbackServiceType, serviceTypeCustom);
    return normalized.length > 0 ? normalized.join(', ') : '';
  };

  const getServiceItemLabel = (
    serviceTypes?: string[],
    fallbackServiceType?: string,
    serviceTypeCustom?: string,
  ) => {
    const normalized = getServiceTypeNames(serviceTypes, fallbackServiceType, serviceTypeCustom);
    return normalized.length > 1 ? 'Items' : 'Item';
  };

  const InfoRow = ({
    icon: Icon,
    label,
    value,
  }: {
    icon: React.ElementType;
    label: string;
    value: string;
  }) => (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 rounded-lg bg-[#f0f0f5] dark:bg-slate-800/80 p-2 border border-black/5 dark:border-white/5">
        <Icon className="h-4 w-4 text-[#6e6e73] dark:text-slate-400" />
      </div>
      <div>
        <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">{label}</p>
        <p className="break-words text-sm text-[#6e6e73] dark:text-slate-200">{value}</p>
      </div>
    </div>
  );

  const MapPanelFallback = ({ message }: { message: string }) => (
    <div className="flex min-h-[280px] flex-col items-center justify-center rounded-2xl border border-[#d2d2d7] dark:border-slate-700 bg-[#f5f5f7]/80 dark:bg-slate-800/80 px-5 py-8 text-center">
      <Loader2 className="h-5 w-5 animate-spin text-[#6e6e73] dark:text-slate-400" />
      <p className="mt-3 text-sm font-medium text-[#1d1d1f] dark:text-slate-100">Loading map tools</p>
      <p className="mt-1 max-w-sm text-xs text-[#6e6e73] dark:text-slate-400">{message}</p>
    </div>
  );
  const sourcePath = `${location.pathname}${location.search}${location.hash}`;

  // Shared by the office "Appointment Info" card and the ocular "Ocular Visit Info" card.
  // Customer pin location map — visible to staff/admin.
  const sitePinBlock = !isCustomer && appt.customerLocation ? (
    <div>
      <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400 mb-2">{isOcularAppointment ? 'Site Pin Location' : 'Customer Pin Location'}</p>
      <Suspense fallback={<MapPanelFallback message="Loading the saved site pin preview for staff review." />}>
        <LazyLocationView lat={appt.customerLocation.lat} lng={appt.customerLocation.lng} />
      </Suspense>
      <a
        href={`https://www.google.com/maps?q=${appt.customerLocation.lat},${appt.customerLocation.lng}`}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-flex flex-wrap items-center gap-1 text-xs text-blue-600 hover:underline dark:text-blue-300"
      >
        <MapPin className="h-3 w-3" /> Open in Google Maps
      </a>
    </div>
  ) : null;
  const ocularFeeBlock = appt.ocularFee != null && appt.ocularFee > 0 ? (
    <div>
      {appt.ocularFeePaid ? (
        <>
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Ocular Fee</p>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2.5 py-0.5">
              <CheckCircle2 className="h-3 w-3" /> Paid
            </span>
          </div>
          <p className="text-lg font-semibold text-[#1d1d1f] dark:text-slate-100 mt-1">
            {formatCurrency(appt.ocularFee)}
          </p>
        </>
      ) : isCustomer && isUnpaidOcularFeeStatus(appt.ocularFeeStatus) ? (
        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[linear-gradient(135deg,rgba(18,24,34,0.96)_0%,rgba(10,17,26,0.98)_100%)] p-4 space-y-3 shadow-md shadow-black/5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">Ocular Fee Required</p>
            <p className="text-lg font-bold text-[#1d1d1f] dark:text-slate-100">{formatCurrency(appt.ocularFee)}</p>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Pay online now, or in cash or GCash to your sales staff during the ocular visit. This fee is non-refundable; toll fees are shouldered by RMV.</p>
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-blue-200/70 bg-blue-50/70 p-3 sm:grid-cols-2 dark:border-blue-400/20 dark:bg-blue-500/10">
            <div>
              <p className="text-xs font-semibold text-blue-700 dark:text-[#8dbcf2]">Ocular Visit Date</p>
              <p className="mt-0.5 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                {formattedOcularVisitDate}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold text-blue-700 dark:text-[#8dbcf2]">Ocular Visit Time</p>
              <p className="mt-0.5 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                {formattedOcularVisitTime}
              </p>
            </div>
          </div>
          <Button
            asChild
            variant="prominent"
            className="w-full h-11 rounded-xl shadow-lg transition-all active:scale-[0.98]"
          >
            <Link to={`/appointments/${appt._id}/pay-ocular-fee`} className="text-inherit no-underline">
              <CreditCard className="mr-2 h-4 w-4" />
              {appt.ocularFeeStatus === 'declined' ? 'Pay again' : 'Pay'} {formatCurrency(appt.ocularFee)} online
            </Link>
          </Button>
        </div>
      ) : (
        <>
          <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Ocular Fee</p>
          <p className="text-lg font-semibold text-[#1d1d1f] dark:text-slate-100 mt-1">
            {formatCurrency(appt.ocularFee)}
          </p>
        </>
      )}
      {appt.ocularFeeMethod && (
        <p className="text-xs text-[#6e6e73] dark:text-slate-400 capitalize mt-1">
          via {appt.ocularFeeMethod.replace('_', ' ')}
        </p>
      )}
    </div>
  ) : null;
  const cancelReasonBlock = appt.status === AppointmentStatus.CANCELLED && (appt.cancelReason || appt.internalNotes) ? (
    <div className="mt-4">
      <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">
        Customer reason for cancellation
      </p>
      <p className="text-sm text-[#6e6e73] dark:text-slate-300">
        {appt.cancelReason || appt.internalNotes}
      </p>
    </div>
  ) : null;
  const internalNotesBlock = appt.internalNotes && isStaff && appt.status !== AppointmentStatus.CANCELLED ? (
    <div className="mt-4">
      <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Internal Notes</p>
      <p className="text-sm text-[#6e6e73] dark:text-slate-300">{appt.internalNotes}</p>
    </div>
  ) : null;
  // An ocular visit belongs to its project: it is referred to by the project, not an appointment number.
  const ocularReference = appt.linkedProject?.projectNumber || appt.appointmentNumber;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => navigate(appt.linkedProject ? `/projects/${appt.linkedProject._id}` : '/appointments')}
          className="rounded-xl text-[#6e6e73] dark:text-slate-300 hover:text-[#1d1d1f] dark:hover:text-slate-100"
          aria-label="Go back"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f] dark:text-slate-100">
            {/* Appointment Details is for appointments (consultations) only; an ocular visit is its own page. */}
            {isOcularAppointment ? 'Ocular Visit' : 'Appointment Details'}
          </h1>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-[#69737d] dark:text-slate-400">
            {isOcularAppointment ? (
              <>
                {ocularReference && <span>{ocularReference}</span>}
                {!isCustomer && appt.customerName && <span className="font-sans">{appt.customerName}</span>}
              </>
            ) : (
              appt.appointmentNumber && <span>{appt.appointmentNumber}</span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={appointmentWorkflowStatus.key} label={appointmentWorkflowStatus.label} />
          {appointmentWorkflowStatus.secondaryKey && (
            <StatusBadge status={appointmentWorkflowStatus.secondaryKey} />
          )}
        </div>
      </div>

      {isViewOnlySales && (
        <Card className="rounded-xl border-blue-200 bg-blue-50/60 dark:border-blue-500/30 dark:bg-blue-500/10">
          <CardContent className="flex items-start gap-3 px-4 py-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-300" />
            <p className="text-sm text-blue-900 dark:text-blue-100">
              {apptSalesStaffName || 'Another sales staff member'} takes this ocular visit. You can view it, but only they can update the visit and its report.
            </p>
          </CardContent>
        </Card>
      )}

      {/* ── Status Guide Banner ── */}
      {appt.status === AppointmentStatus.REQUESTED && (
        <Card className="rounded-xl border border-[#d7dce3] bg-[linear-gradient(135deg,rgba(255,255,255,0.98)_0%,rgba(246,248,251,0.98)_100%)] dark:border-white/10 dark:bg-[linear-gradient(135deg,rgba(18,24,34,0.94)_0%,rgba(9,14,22,0.98)_100%)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_16px_34px_rgba(0,0,0,0.2)]">
          <CardContent className="flex items-start gap-3 px-4 py-3">
            <div className="metal-pill mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#66707b] dark:text-slate-300">
              <Info className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#2f3740] dark:text-slate-100">
                {isCustomer && !isOcularAppointment
                  ? appt.salesStaffId
                    ? 'Waiting for confirmation'
                    : 'Appointed - Waiting for Sales Staff Assignment'
                  : 'Pending'}
              </p>
              <p className="mt-0.5 text-xs text-[#69737d] dark:text-slate-400">
                {isCustomer
                  ? isOcularAppointment && !hasCustomerSiteLocation
                    ? 'Please submit your site location below so your assigned sales staff can finalize your appointment.'
                    : isOcularAppointment && !appt.ocularFeePaid
                    ? 'Please pay the ocular visit fee to proceed. Your assigned sales staff will finalize your appointment once payment is received.'
                    : appt.salesStaffId
                      ? 'A sales staff member is reviewing your appointment. We will notify you once it is confirmed.'
                      : isOcularAppointment
                        ? 'Your request was sent to our team. It is not confirmed yet: an agent is checking sales staff availability, and we will notify and email you once it is confirmed.'
                        : 'Your consultation request is received. An appointment agent will assign a Sales Staff to your appointment. You will be notified once the assignment is confirmed.'
                  : appt.salesStaffId
                    ? 'The assigned sales staff is reviewing this appointment.'
                    : 'Assign an available sales staff member for review.'}
              </p>
              {isCustomer && !isOcularAppointment && (
                <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Please check this page or your notifications for updates before the scheduled date.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}
      {canConfirmAppointment && appt.status === AppointmentStatus.RESCHEDULE_REQUESTED && (
        <Card className="rounded-xl border border-amber-300 bg-amber-50 shadow-sm dark:border-amber-500/30 dark:bg-amber-500/10">
          <CardContent className="space-y-4 p-4">
            <div>
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">Customer reschedule request</p>
              <p className="mt-1 text-sm text-amber-900 dark:text-amber-200">
                Requested schedule: <span className="font-semibold">{format(new Date(`${appt.requestedRescheduleDate || appt.date}T00:00:00`), 'EEEE, MMMM d, yyyy')} at {formatSlotTime(appt.requestedRescheduleSlotCode || appt.slotCode)}</span>
              </p>
              {appt.rescheduleReason && (
                <p className="mt-1 text-sm text-amber-900 dark:text-amber-200">Reason: {appt.rescheduleReason}</p>
              )}
              <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">Accept updates the appointment to this date and time. Reject keeps the current date and time unchanged.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Button
                type="button"
                onClick={handleConfirm}
                disabled={completeRescheduleMutation.isPending}
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                {completeRescheduleMutation.isPending ? 'Accepting...' : 'Accept Reschedule'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleRejectReschedule}
                disabled={rejectRescheduleMutation.isPending}
              >
                {rejectRescheduleMutation.isPending ? 'Rejecting...' : 'Reject Reschedule'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {appt.status === AppointmentStatus.ASSIGNED && (
        <Card className="rounded-xl border-cyan-200 bg-cyan-50/50 dark:border-cyan-900/60 dark:bg-cyan-950/40">
          <CardContent className="space-y-3 px-4 py-3">
            <div className="flex items-start gap-3">
              <Info className="mt-0.5 h-5 w-5 shrink-0 text-cyan-700 dark:text-cyan-300" />
              <div>
                <p className="text-sm font-semibold text-cyan-950 dark:text-cyan-100">
                  {isAssignedSalesForReview ? 'Requested - Please confirm' : 'Requested - Waiting for sales staff confirmation'}
                </p>
                <p className="mt-0.5 text-xs text-cyan-800 dark:text-cyan-200">
                  {isCustomer
                    ? 'A sales staff member has been assigned to your consultation. We will notify you once it is confirmed.'
                    : isAssignedSalesForReview
                      ? 'This appointment was assigned before automatic confirmation. Confirm it to add it to your schedule.'
                      : 'The assigned sales staff needs to accept this appointment before it becomes Appointed.'}
                </p>
              </div>
            </div>
            {isAssignedSalesForReview && (
              <Button
                type="button"
                onClick={handleConfirmAssignment}
                disabled={reviewAssignmentMutation.isPending}
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="mr-2 h-4 w-4" />
                {reviewAssignmentMutation.isPending ? 'Confirming...' : 'Confirm Appointment'}
              </Button>
            )}
          </CardContent>
        </Card>
      )}
      {appt.status === AppointmentStatus.CONFIRMED && (
        <Card className="rounded-xl border-blue-200 bg-blue-50/50 dark:border-blue-900/60 dark:bg-blue-950/40">
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <Info className="h-5 w-5 text-blue-600 dark:text-blue-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-blue-900 dark:text-blue-100">
                {/* An ocular visit is never "Appointed" (user 2026-12-03); it is For Ocular until the staff leaves. */}
                {isOcularAppointment ? 'For Ocular - Ready for the Site Visit' : 'Appointed - Office Consultation Scheduled'}
              </p>
              <p className="text-xs text-blue-700 dark:text-blue-200 mt-0.5">
                {isCustomer
                  ? isOcularAppointment
                    ? hasCustomerSiteLocation
                      ? 'Your ocular visit is confirmed. The assigned sales staff will visit your site on the scheduled date.'
                      : 'Your ocular visit is confirmed. Submit your site location below so we can calculate any required ocular fee before the visit starts.'
                    : apptSalesStaffName
                      ? `Your consultation is confirmed with ${apptSalesStaffName}. Please visit the RMV office on the scheduled date.`
                      : 'Your consultation is confirmed. Please visit the RMV office on the scheduled date.'
                  : isOcularAppointment
                    ? 'Mark yourself as "On the Way" when heading to the site.'
                    : 'This consultation is scheduled at the RMV office. Review the customer details and prepare for the appointment.'}
              </p>
            </div>
          </CardContent>
        </Card>
      )}
      {isCustomer && isOfficeConsultation && (showBookingAttendanceReminder || hasConfirmedConsultation) && (
        <ConsultationAttendanceReminder />
      )}
      {canCustomerSubmitOcularLocation && ![AppointmentStatus.REQUESTED, AppointmentStatus.CONFIRMED].includes(appt.status as AppointmentStatus) && (
        <Card className="rounded-xl border-blue-200 bg-blue-50/50 dark:border-blue-900/60 dark:bg-blue-950/40">
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <MapPin className="h-5 w-5 text-blue-600 dark:text-blue-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-blue-900 dark:text-blue-100">Site Location Required</p>
              <p className="text-xs text-blue-700 dark:text-blue-200 mt-0.5">
                This project has a scheduled ocular visit. Submit your site pin and official address below so we can calculate whether the visit is free within Metro Manila or has an outside-area fee.
              </p>
            </div>
          </CardContent>
        </Card>
      )}
      {appt.status === AppointmentStatus.ON_THE_WAY && (
        <Card className="rounded-xl border-indigo-200 bg-indigo-50/50 dark:border-indigo-900/60 dark:bg-indigo-950/40">
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <Info className="h-5 w-5 text-indigo-600 dark:text-indigo-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-indigo-900 dark:text-indigo-100">
                {isCustomer ? 'Our staff is on the way' : 'On the Way to Visit'}
              </p>
              <p className="text-xs text-indigo-700 dark:text-indigo-200 mt-0.5">
                {isCustomer
                  ? 'The sales staff is on their way to your location. Please be available at the site.'
                  : 'You are on the way. Mark the visit as "Arrived at Site" once you reach the location.'}
              </p>
            </div>
          </CardContent>
        </Card>
      )}
      {appt.status === AppointmentStatus.ARRIVED_AT_SITE && (
        <Card className="rounded-xl border-cyan-200 bg-cyan-50/50 dark:border-cyan-900/60 dark:bg-cyan-950/40">
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <MapPin className="h-5 w-5 text-cyan-600 dark:text-cyan-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-cyan-900 dark:text-cyan-100">
                {isCustomer ? 'Staff Arrived at Site' : 'Arrived at Site'}
              </p>
              <p className="text-xs text-cyan-700 dark:text-cyan-200 mt-0.5">
                {isCustomer
                  ? 'The assigned sales staff has arrived at your location and will start the site visit shortly.'
                  : 'You have arrived at the site. The site visit has started.'}
              </p>
            </div>
          </CardContent>
        </Card>
      )}
      {appt.status === AppointmentStatus.IN_PROGRESS && (
        <Card className="rounded-xl border-sky-200 bg-sky-50/50 dark:border-sky-900/60 dark:bg-sky-950/40">
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <Clock className="h-5 w-5 text-sky-600 dark:text-sky-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-sky-900 dark:text-sky-100">
                {isCustomer ? 'Site Visit in Progress' : 'Site Visit in Progress'}
              </p>
              <p className="text-xs text-sky-700 dark:text-sky-200 mt-0.5">
                {isCustomer
                  ? 'The site visit inspection is currently ongoing.'
                  : 'Site visit is in progress. Complete and submit the final ocular visit report when done.'}
              </p>
            </div>
          </CardContent>
        </Card>
      )}
      {appt.status === AppointmentStatus.COMPLETED && isNoShowConsultation && (
        <Card className="rounded-xl border-slate-200 bg-slate-50/70 dark:border-slate-700/60 dark:bg-slate-900/50">
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <CalendarX className="h-5 w-5 text-slate-500 dark:text-slate-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Closed as No Show</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {isCustomer
                  ? 'This consultation was closed as No Show because no check-in was recorded. Book a new consultation when you are ready.'
                  : 'No check-in was recorded, so this consultation was closed as No Show. No visit report is needed.'}
              </p>
            </div>
          </CardContent>
        </Card>
      )}
      {appt.status === AppointmentStatus.COMPLETED && !isNoShowConsultation && (
        <Card className="rounded-xl border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/40">
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">Visit Completed</p>
              <p className="text-xs text-emerald-700 dark:text-emerald-200 mt-0.5">
                {isCustomer
                  ? 'The visit is complete. The sales staff will submit the visit report.'
                  : 'Visit complete. Submit the visit report to record the outcome and site observations.'}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {canSeeConsultationAttendance && (
        <Card className="overflow-hidden rounded-[1.5rem] border border-slate-200 bg-white shadow-[0_18px_48px_rgba(15,23,42,0.08)] dark:border-[#1d2734] dark:bg-[#121723] dark:shadow-[0_18px_48px_rgba(0,0,0,0.28)]">
          <CardHeader className="pb-0 pt-6">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:bg-[#232a36] dark:text-[#8a9ab3] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-[22px] font-semibold tracking-tight text-slate-950 dark:text-slate-100">
                  Consultation Attendance
                </CardTitle>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Attendance updates automatically from the scheduled consultation time
                </p>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5 p-4 pt-6 sm:p-5 sm:pt-6">
            <div className="grid gap-0 overflow-hidden rounded-[1.25rem] border border-slate-200 bg-slate-50 sm:grid-cols-3 dark:border-white/5 dark:bg-[#161c28]">
              <div className="flex items-start gap-3 p-4 sm:border-r sm:border-slate-200 dark:sm:border-white/5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600 dark:bg-[#232a36] dark:text-[#8a9ab3]">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Attendance Status</p>
                  <div className="mt-2">
                    <StatusBadge status={attendanceStatus} label={consultationAttendanceLabel(attendanceStatus)} />
                  </div>
                  <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                    {attendanceStatus === AppointmentAttendanceStatus.NO_SHOW
                      ? 'The customer did not check in. The consultation is closed.'
                      : attendanceStatus === AppointmentAttendanceStatus.IN_PROGRESS
                        ? 'Started automatically at the scheduled time'
                        : attendanceStatus === AppointmentAttendanceStatus.COMPLETED
                          ? 'Marked present automatically at the end of the time slot'
                          : 'Will start automatically at the scheduled time'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-4 sm:border-r sm:border-slate-200 dark:sm:border-white/5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600 dark:bg-[#232a36] dark:text-[#8a9ab3]">
                  <User className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Arrival</p>
                  <p className="mt-1 text-[17px] font-semibold text-slate-950 dark:text-slate-100">{formatDateTime(appt.actualArrivalAt)}</p>
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                    {isNoShowConsultation ? 'No check-in was recorded' : 'Check-in when you arrive'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600 dark:bg-[#232a36] dark:text-[#8a9ab3]">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{closedAt.label}</p>
                  <p className="mt-1 text-[17px] font-semibold text-slate-950 dark:text-slate-100">{formatDateTime(appt.consultationCompletedAt)}</p>
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{closedAt.hint}</p>
                </div>
              </div>
            </div>

            {appt.consultationStartedAt && (
              <InfoRow icon={Clock} label="Started" value={formatDateTime(appt.consultationStartedAt)} />
            )}
            {appt.attendanceNotes && (
              <div>
                <p className="text-[13px] font-medium text-slate-600 dark:text-slate-300">Attendance Notes</p>
                <p className="mt-1 text-sm leading-6 text-slate-700 dark:text-slate-200">{appt.attendanceNotes}</p>
              </div>
            )}
            {attendanceStatus === AppointmentAttendanceStatus.LATE_ARRIVAL && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100">
                Customer arrived after the grace period.
              </div>
            )}
            {attendanceStatus === AppointmentAttendanceStatus.CUSTOMER_DECLINED && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm leading-6 text-rose-900 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-100">
                Customer declined to proceed during consultation. The appointment is recorded as completed and will not continue to the report workflow.
              </div>
            )}
            {isOutsideConsultationWindow(appt.actualArrivalAt) && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm leading-6 text-rose-900 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-100">
                Customer is outside the booked consultation window. Continue only if the staff schedule allows it.
              </div>
            )}
            {canUpdateAttendance && (
              <div className="space-y-4 pt-1">
                {autoNoShowNotice && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100">
                    <Clock className="mt-1 h-4 w-4 shrink-0" />
                    {autoNoShowNotice}
                  </div>
                )}
                {attendanceStatus === AppointmentAttendanceStatus.SCHEDULED && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {checkInButton}
                    {noShowButton}
                  </div>
                )}
                {[AppointmentAttendanceStatus.ON_TIME, AppointmentAttendanceStatus.LATE_ARRIVAL].includes(attendanceStatus as AppointmentAttendanceStatus) && (
                  <div className="grid gap-4">
                    <button
                      type="button"
                      onClick={() => updateAttendance('customer_declined')}
                      disabled={attendanceMutation.isPending}
                      className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-6 text-sm font-semibold text-[#dc2626] transition-colors hover:bg-red-50 hover:text-[#b91c1c] disabled:pointer-events-none disabled:opacity-50 dark:border-white/12 dark:bg-transparent dark:text-[#ff6b63] dark:hover:bg-white/8 dark:hover:text-[#ff8a84]"
                    >
                      <CalendarX className="mr-2 h-4 w-4" />
                      Customer Declined
                    </button>
                  </div>
                )}
                {attendanceStatus === AppointmentAttendanceStatus.IN_PROGRESS && !appt.actualArrivalAt && (
                  // Started automatically at the scheduled time; a customer who arrives within the grace period can still check in.
                  checkInButton
                )}
                {attendanceStatus === AppointmentAttendanceStatus.IN_PROGRESS && (
                  <div className={cn('grid gap-4', !appt.actualArrivalAt && 'sm:grid-cols-2')}>
                    {/* Started automatically at the scheduled time, but the customer never checked in. */}
                    {!appt.actualArrivalAt && noShowButton}
                    <button
                      type="button"
                      onClick={() => updateAttendance('customer_declined')}
                      disabled={attendanceMutation.isPending}
                      className="inline-flex h-12 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-6 text-sm font-semibold text-[#dc2626] transition-colors hover:bg-red-50 hover:text-[#b91c1c] disabled:pointer-events-none disabled:opacity-50 dark:border-white/12 dark:bg-transparent dark:text-[#ff6b63] dark:hover:bg-white/8 dark:hover:text-[#ff8a84]"
                    >
                      <CalendarX className="h-4 w-4" />
                      Customer Declined
                    </button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {customerCanManageAppointment && (
        <Card className="overflow-hidden rounded-2xl border border-[#d5d8de] bg-[linear-gradient(135deg,rgba(255,255,255,1)_0%,rgba(247,249,251,0.98)_55%,rgba(240,244,248,0.98)_100%)] shadow-sm dark:border-white/10 dark:bg-[linear-gradient(135deg,rgba(17,24,34,0.96)_0%,rgba(10,17,26,0.98)_55%,rgba(6,12,19,1)_100%)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_36px_rgba(0,0,0,0.28)]">
          <CardContent className="space-y-4 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="metal-pill flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[#5c6672] ring-1 ring-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_10px_22px_rgba(18,22,27,0.1)] dark:text-slate-400 dark:ring-white/8 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_24px_rgba(0,0,0,0.22)]">
                <Clock className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">Manage This Appointment</p>
                </div>
                <p className="text-xs leading-5 text-[#6e6e73] dark:text-slate-400 sm:text-sm">
                  Need to free this slot so you can book again? You can reschedule or cancel this appointment here.
                </p>
              </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-2 self-start rounded-full border border-[#a7b8c8]/45 bg-[linear-gradient(180deg,rgba(246,249,252,0.96)_0%,rgba(226,234,242,0.92)_100%)] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5d7184] shadow-[inset_0_1px_0_rgba(255,255,255,0.72)] dark:border-[#7aa6c8]/26 dark:bg-[linear-gradient(180deg,rgba(40,57,75,0.72)_0%,rgba(18,27,38,0.92)_100%)] dark:text-[#c5d8ea] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_10px_20px_rgba(0,0,0,0.16)]">
                <span className="h-2 w-2 rounded-full bg-[#6f8faa] shadow-[0_0_0_3px_rgba(111,143,170,0.16)] dark:bg-[#8dc2ec] dark:shadow-[0_0_0_3px_rgba(141,194,236,0.14)]" />
                Current Booking
              </span>
            </div>
            <div className="grid gap-2 sm:flex sm:flex-wrap sm:justify-end">
              <Button
                variant="destructive"
                onClick={() => setCancelOpen(true)}
                className="h-11 w-full rounded-xl shadow-sm sm:w-auto"
              >
                Cancel Appointment
              </Button>
            </div>
            <p className="text-xs leading-5 text-[#6e6e73] dark:text-slate-400">
              To change the date or time, contact an appointment agent.
            </p>
          </CardContent>
        </Card>
      )}

      {isCustomer
        && appt.type === 'office'
        && [AppointmentStatus.REQUESTED, AppointmentStatus.ASSIGNED, AppointmentStatus.CONFIRMED].includes(appt.status as AppointmentStatus)
        && appt.siteDetailsStatus === 'pending'
        && !appt.consultationStartedAt
        && ![
          AppointmentAttendanceStatus.IN_PROGRESS,
          AppointmentAttendanceStatus.COMPLETED,
        ].includes(attendanceStatus as AppointmentAttendanceStatus)
        && !appt.selectedDesignTemplateId
        && !appt.selectedDesignTemplateName && (
          <Card className="rounded-xl border border-[#f5b400]/40 bg-[#fffaf0] shadow-sm dark:border-[#f5b400]/25 dark:bg-[#f5b400]/[0.07]">
            <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">Complete your custom request</p>
                <p className="mt-1 text-sm leading-6 text-[#6e6e73] dark:text-slate-400">Add measurements, site photos, materials, and design references before the consultation.</p>
              </div>
              <Button asChild className="shrink-0 bg-[#1d1d1f] text-white hover:bg-[#3a3a3e] dark:bg-[#f5b400] dark:text-[#090b0d] dark:hover:bg-[#ffd047]">
                <Link to={`/appointments/${appt._id}/site-details`}>Continue Custom Request</Link>
              </Button>
            </CardContent>
          </Card>
        )}

      <div className="grid gap-6">
        {/* Info: an ocular visit has its own card (user 2026-12-03: not the Appointment Details card). */}
        {isOcularAppointment ? (
          <OcularVisitInfoCard
            projectNumber={appt.linkedProject?.projectNumber}
            projectTitle={appt.linkedProject?.title}
            customerName={appt.customerName}
            customerNumber={appt.customerNumber}
            staffName={apptSalesStaffName || appt.salesStaffName}
            when={`${format(new Date(appt.date), 'EEEE, MMMM d, yyyy')} at ${formatSlotTime(appt.slotCode)}`}
            itemsLabel={getServiceItemLabel(appt.serviceTypes, appt.serviceType, appt.serviceTypeCustom)}
            items={formatServiceTypeList(appt.serviceTypes, appt.serviceType, appt.serviceTypeCustom)}
            siteAddress={appt.formattedAddress || appt.address || appt.customerAddress}
            distanceKm={appt.distanceKm}
            schedule={appt.ocularSchedule}
            isCustomer={isCustomer}
            sitePin={sitePinBlock}
            footer={ocularFeeBlock || cancelReasonBlock || internalNotesBlock ? (
              <>{ocularFeeBlock}{cancelReasonBlock}{internalNotesBlock}</>
            ) : null}
          />
        ) : (
        <Card className="rounded-xl border-[#c8c8cd]/50 shadow-sm lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg text-[#1d1d1f] dark:text-slate-100">Appointment Info</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <InfoRow icon={Hash} label="Appointment ID" value={appt.appointmentNumber || 'Sync pending'} />

            <InfoRow icon={User} label="Customer ID" value={appt.customerNumber || 'Sync pending'} />

            <InfoRow
              icon={Ticket}
              label="Queue"
              value={appt.queueNumber
                ? `Queue ${appt.queueNumber}`
                : appt.type !== 'office'
                  ? 'Not required'
                  : ['completed', 'cancelled', 'no_show'].includes(appt.status)
                    ? 'Not issued'
                    : 'Assigned at check-in'}
            />

            <InfoRow
              icon={Clock}
              label="Date & Time"
              value={`${format(new Date(appt.date), 'EEEE, MMMM d, yyyy')} at ${isOfficeConsultation ? formatConsultationWindow(appt.slotCode) : formatSlotTime(appt.slotCode)}`}
            />

            <InfoRow
              icon={User}
              label="Type"
              value={`${appt.type.charAt(0).toUpperCase() + appt.type.slice(1)} Visit`}
            />

            {formatServiceTypeList(appt.serviceTypes, appt.serviceType, appt.serviceTypeCustom) && (
              <InfoRow
                icon={FileText}
                label={getServiceItemLabel(appt.serviceTypes, appt.serviceType, appt.serviceTypeCustom)}
                value={formatServiceTypeList(appt.serviceTypes, appt.serviceType, appt.serviceTypeCustom)}
              />
            )}

            {selectedDesignTemplates.length > 0 && (
              <div className="rounded-2xl border border-[#d8dee6] bg-[#f8fafc] p-4 dark:border-white/10 dark:bg-white/[0.03]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#b77900] dark:text-[#f5b400]">
                      Customer-Selected {selectedDesignTemplates.length === 1 ? 'Design' : 'Designs'}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-[#6e6e73] dark:text-slate-400">
                      {selectedDesignTemplates.length === 1 ? 'This sample design stays' : 'These sample designs stay'} linked to the appointment for the sales consultation.
                    </p>
                  </div>
                  <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-[#f5b400] px-2 text-sm font-bold text-[#291b00]">
                    {selectedDesignTemplates.length}
                  </span>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {selectedDesignTemplates.map((design) => (
                    <div key={`${design.serviceId}-${design.id}`} className="overflow-hidden rounded-xl border border-[#d8dee6] bg-white dark:border-white/10 dark:bg-black/15">
                      {design.imageUrl && (
                        <img
                          src={design.imageUrl}
                          alt={design.name}
                          className="h-32 w-full object-cover"
                        />
                      )}
                      <div className="p-3">
                        {design.serviceLabel && (
                          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#b77900] dark:text-[#f5b400]">{design.serviceLabel}</p>
                        )}
                        <p className="mt-1 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">{design.name}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {appt.purpose && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Purpose</p>
                <p className="text-sm text-[#6e6e73] dark:text-slate-300 mt-1">{appt.purpose}</p>
              </div>
            )}

            {appt.customerName && (
              <InfoRow icon={User} label="Customer" value={appt.customerName} />
            )}

            {appt.salesStaffName && (
              <InfoRow icon={Phone} label="Sales Staff" value={appt.salesStaffName} />
            )}

            {appt.address && (
              <InfoRow icon={MapPin} label="Address" value={appt.address} />
            )}

            {appt.distanceKm != null && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Distance</p>
                <p className="text-sm text-[#6e6e73] dark:text-slate-300">
                  {appt.distanceKm.toFixed(1)} km
                  {appt.ocularSchedule && ` · ~${appt.ocularSchedule.travelLabel} drive from the RMV shop`}
                </p>
              </div>
            )}

            {/* The ocular visit's time, computed by the server: staff see their whole trip (prep and
                traffic allowance included), customers the visit itself. */}
            {isOcularAppointment && appt.ocularSchedule && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">{isCustomer ? 'Site Visit' : 'Visit Schedule'}</p>
                <p className="text-sm text-[#6e6e73] dark:text-slate-300">
                  {isCustomer
                    ? `${appt.ocularSchedule.onSiteStart}–${appt.ocularSchedule.onSiteEnd} (about 1.5 hr)`
                    : `Prepare ${appt.ocularSchedule.prepFrom} · Leave ${appt.ocularSchedule.leaveAt} · Measuring ${appt.ocularSchedule.onSiteStart}–${appt.ocularSchedule.onSiteEnd} · Back ~${appt.ocularSchedule.backAt}`}
                </p>
                {!isCustomer && appt.ocularSchedule.endsAfterWorkday && (
                  <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">The staff gets back after 5:00 PM.</p>
                )}
              </div>
            )}

            {sitePinBlock}

            <div className="border-t border-[#e5e5ea] pt-4 dark:border-white/10">
              {ocularFeeBlock}
              {cancelReasonBlock}
              {internalNotesBlock}

              <div className="mt-4">
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Created</p>
                <p className="text-sm text-[#6e6e73] dark:text-slate-300">
                  {format(new Date(appt.createdAt), 'MMM d, yyyy h:mm a')}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        )}

      {/* Customer: Submit Location for Ocular Visit */}
      {canCustomerSubmitOcularLocation && (
        <Card className="rounded-xl border-blue-200 bg-blue-50/50 shadow-sm dark:border-blue-500/30 dark:bg-blue-900/10 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg text-blue-900 dark:text-blue-100">
              <MapPin className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              Submit Site Location
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-blue-800 dark:text-blue-200/90">
              {isReadyForOcularConsultation ? (
                'This project has a scheduled ocular visit. Select the exact project site below so we can calculate the visit fee and finalize the schedule.'
              ) : (
                <>
                  An ocular visit has been scheduled for{' '}
                  <strong>{formattedOcularVisitDate}</strong>.
                  Select the exact project site below to calculate the visit fee and finalize your appointment.
                </>
              )}
            </p>
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-blue-200 bg-white p-3 sm:grid-cols-2 dark:border-[#35557d] dark:bg-[#0d1724]">
              <div>
                <p className="text-xs font-medium text-blue-700 dark:text-[#8dbcf2]">Ocular Visit Date</p>
                <p className="mt-0.5 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                  {formattedOcularVisitDate}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-blue-700 dark:text-[#8dbcf2]">Ocular Visit Time</p>
                <p className="mt-0.5 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                  {formattedOcularVisitTime}
                </p>
              </div>
            </div>
            <div className="space-y-3 rounded-xl border border-blue-200 bg-white p-3 dark:border-[#35557d] dark:bg-[#0d1724]">
              <div>
                <p className="text-sm font-semibold text-blue-900 dark:text-blue-100">Project Site Map Pin</p>
                <p className="mt-1 text-xs text-blue-700 dark:text-blue-200/80">
                  Search, use your current location, or move the pin. Your saved profile location is only the starting point and can be changed.
                </p>
              </div>
              <Suspense fallback={<div className="flex min-h-56 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>}>
                <LazyLocationPicker
                  value={customerLocationPin}
                  address={customerAddress}
                  onChange={(nextLocation, nextAddress) => {
                    customerChangedSiteRef.current = true;
                    setCustomerLocationPin(nextLocation);
                    setCustomerAddress(nextAddress || '');
                  }}
                />
              </Suspense>
              {customerAddress && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-500/30 dark:bg-blue-500/10">
                  <p className="text-xs font-medium text-blue-700 dark:text-blue-200">Selected project site address</p>
                  <p className="mt-1 break-words text-sm text-[#3a3a3e] dark:text-slate-100">{customerAddress}</p>
                </div>
              )}
            </div>

            {/* Live fee preview */}
            {feeLoading && (
              <div className="flex items-center gap-2 text-sm text-blue-600 dark:text-[#8dbcf2]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Calculating visit fee...
              </div>
            )}
            {feeError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-500/30 dark:bg-red-500/10">
                <p className="text-sm text-red-700 dark:text-red-200">{feeError}</p>
              </div>
            )}
            {feePreview && !feeLoading && (
              <div className={`space-y-2 rounded-lg border p-4 ${feePreview.fee.isWithinNCR 
                ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-800/40 dark:bg-emerald-950/20' 
                : 'border-amber-200 bg-amber-50 dark:border-amber-800/40 dark:bg-amber-950/20'}`}>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">Ocular Visit Fee</p>
                  {feePreview.fee.isWithinNCR ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-400/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" /> FREE
                    </span>
                  ) : (
                    <span className="text-lg font-bold text-amber-800 dark:text-amber-300">
                      {new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(feePreview.fee.total)}
                    </span>
                  )}
                </div>
                <div className="space-y-0.5 text-xs text-[#6e6e73] dark:text-slate-200">
                  <p>Distance: {feePreview.route.distanceKm.toFixed(1)} km · ~{feePreview.route.durationMinutes} min drive</p>
                  {feePreview.fee.isWithinNCR ? (
                    <p className="text-emerald-700 dark:text-emerald-300 font-medium">Within Metro Manila — no ocular visit fee</p>
                  ) : (
                    <>
                      <p>Base fee: ₱{feePreview.fee.baseFee} (first {feePreview.fee.baseCoveredKm} km)</p>
                      {feePreview.fee.additionalDistanceKm > 0 && (
                        <p>Additional: ₱{feePreview.fee.perKmRate}/km × {feePreview.fee.additionalDistanceKm.toFixed(1)} km = ₱{feePreview.fee.additionalFee}</p>
                      )}
                      <p>{feePreview.fee.tollNote || 'Toll fees are shouldered by RMV and are not added to the ocular fee.'}</p>
                      <p className="mt-1 font-semibold text-amber-700 dark:text-amber-300">Payment required before your appointment can be confirmed.</p>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Submit / Pay button */}
            {feePreview && !feeLoading && !feeError && (
              (() => {
                const handleSubmit = async (redirect?: boolean) => {
                  if (!customerLocationPin) return;
                  if (!customerAddress.trim()) {
                    toast.error('Please select a map pin with a resolved project site address');
                    return;
                  }
                  try {
                    const updatedAppointment = await submitLocationMutation.mutateAsync({
                      id: id!,
                      customerLocation: customerLocationPin,
                      formattedAddress: customerAddress.trim(),
                    });
                    if (redirect) {
                      navigate(`/appointments/${updatedAppointment._id}/pay-ocular-fee`);
                    } else if (updatedAppointment._id !== id) {
                      toast.success('Location submitted! Your ocular appointment is ready for sales to finalize.');
                      navigate(`/appointments/${updatedAppointment._id}`);
                    } else {
                      toast.success('Location submitted! Your assigned sales staff will finalize your appointment.');
                    }
                  } catch (err) {
                    toast.error(extractErrorMessage(err, 'Failed to submit location'));
                  }
                };
                return feePreview.fee.isWithinNCR ? (
                  <Button
                    variant="prominent"
                    onClick={() => handleSubmit(false)}
                    disabled={submitLocationMutation.isPending || !customerAddress.trim()}
                    className="h-11 w-full rounded-xl font-semibold sm:w-auto"
                  >
                    {submitLocationMutation.isPending ? (
                      <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Submitting...</>
                    ) : (
                      <>
                        <MapPin className="mr-2 h-4 w-4" />
                        Submit Site Location
                      </>
                    )}
                  </Button>
                ) : (
                  <Button
                    variant="prominent"
                    onClick={() => handleSubmit(true)}
                    disabled={submitLocationMutation.isPending || !customerAddress.trim()}
                    className="h-11 w-full rounded-xl font-semibold sm:w-auto"
                  >
                    {submitLocationMutation.isPending ? (
                      <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Processing...</>
                    ) : (
                      <>
                        <CreditCard className="mr-2 h-4 w-4" />
                        Submit & Pay Ocular Fee ({new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(feePreview.fee.total)})
                      </>
                    )}
                  </Button>
                );
              })()
            )}
          </CardContent>
        </Card>
      )}

      {isSalesStaff && appt.type === 'ocular' && !hasCustomerSiteLocation && (
        <Card className="rounded-xl border-amber-200 bg-amber-50/50 shadow-sm dark:border-amber-500/30 dark:bg-amber-500/10 lg:col-span-2">
          <CardContent className="flex items-start gap-3 py-5">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" />
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">Waiting for Customer Location</p>
              <p className="mt-1 text-sm text-amber-800 dark:text-amber-200/90">
                The customer must submit their site address and map pin before you can start the ocular site visit workflow.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Customer / Staff: Read-only view of submitted site details */}
      {appt.siteDetailsStatus === 'submitted' && appt.customerSiteDetails && (
        <Card className="rounded-xl border-[#c8c8cd]/50 shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg text-[#1d1d1f] dark:text-slate-100 flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#6e6e73] dark:text-slate-400" />
              Customer Site Details
              <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2.5 py-0.5">
                <CheckCircle2 className="h-3 w-3" /> Submitted
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {formatServiceTypeList(
              appt.customerSiteDetails.serviceTypes,
              appt.customerSiteDetails.serviceType,
              appt.customerSiteDetails.serviceTypeCustom,
            ) && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">
                  {getServiceItemLabel(
                    appt.customerSiteDetails.serviceTypes,
                    appt.customerSiteDetails.serviceType,
                    appt.customerSiteDetails.serviceTypeCustom,
                  )}
                </p>
                <p className="text-sm text-[#6e6e73] dark:text-slate-300">
                  {formatServiceTypeList(
                    appt.customerSiteDetails.serviceTypes,
                    appt.customerSiteDetails.serviceType,
                    appt.customerSiteDetails.serviceTypeCustom,
                  )}
                </p>
              </div>
            )}

            {appt.customerSiteDetails.customerRequirements && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Customer Requirements</p>
                <p className="text-sm text-[#6e6e73] dark:text-slate-300 whitespace-pre-wrap">{appt.customerSiteDetails.customerRequirements}</p>
              </div>
            )}

            {appt.customerSiteDetails.lineItems && appt.customerSiteDetails.lineItems.length > 0 && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400 mb-1">Measurements</p>
                <div className="rounded-lg border border-[#c8c8cd]/50 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#f5f5f7] text-[#6e6e73]">
                      <tr>
                        <th className="px-3 py-2 text-left text-xs font-medium">Item</th>
                        <th className="px-3 py-2 text-right text-xs font-medium">L</th>
                        <th className="px-3 py-2 text-right text-xs font-medium">W</th>
                        <th className="px-3 py-2 text-right text-xs font-medium">H</th>
                        <th className="px-3 py-2 text-right text-xs font-medium">Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f5]">
                      {appt.customerSiteDetails.lineItems.map((item, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 text-[#3a3a3e] dark:text-slate-300">{item.label || `Item ${i + 1}`}</td>
                          <td className="px-3 py-2 text-right text-[#6e6e73]">{item.length ?? '-'}</td>
                          <td className="px-3 py-2 text-right text-[#6e6e73]">{item.width ?? '-'}</td>
                          <td className="px-3 py-2 text-right text-[#6e6e73]">{item.height ?? '-'}</td>
                          <td className="px-3 py-2 text-right text-[#6e6e73]">{item.quantity ?? 1}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {appt.customerSiteDetails.siteConditions && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400 mb-1">Site Conditions</p>
                <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 text-sm">
                  {appt.customerSiteDetails.siteConditions.environment && (
                    <div>
                      <span className="text-[#6e6e73]">Environment:</span>{' '}
                      <span className="text-[#3a3a3e] dark:text-slate-300 capitalize">{appt.customerSiteDetails.siteConditions.environment}</span>
                    </div>
                  )}
                  {appt.customerSiteDetails.siteConditions.hasElectrical != null && (
                    <div>
                      <span className="text-[#6e6e73]">Electrical:</span>{' '}
                      <span className="text-[#3a3a3e] dark:text-slate-300">{appt.customerSiteDetails.siteConditions.hasElectrical ? 'Yes' : 'No'}</span>
                    </div>
                  )}
                  {appt.customerSiteDetails.siteConditions.accessNotes && (
                    <div className="col-span-2">
                      <span className="text-[#6e6e73]">Access Notes:</span>{' '}
                      <span className="text-[#3a3a3e] dark:text-slate-300">{appt.customerSiteDetails.siteConditions.accessNotes}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {(appt.customerSiteDetails.materials || appt.customerSiteDetails.finishes || appt.customerSiteDetails.preferredDesign) && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400 mb-1">Materials & Design</p>
                <div className="space-y-1 text-sm">
                  {appt.customerSiteDetails.materials && (
                    <p><span className="text-[#6e6e73] dark:text-slate-400">Materials:</span> <span className="text-[#3a3a3e] dark:text-slate-300">{appt.customerSiteDetails.materials}</span></p>
                  )}
                  {appt.customerSiteDetails.finishes && (
                    <p><span className="text-[#6e6e73] dark:text-slate-400">Finishes:</span> <span className="text-[#3a3a3e] dark:text-slate-300">{appt.customerSiteDetails.finishes}</span></p>
                  )}
                  {appt.customerSiteDetails.preferredDesign && (
                    <p><span className="text-[#6e6e73] dark:text-slate-400">Preferred Design:</span> <span className="text-[#3a3a3e] dark:text-slate-300">{appt.customerSiteDetails.preferredDesign}</span></p>
                  )}
                </div>
              </div>
            )}

            {appt.customerSiteDetails.notes && (
              <div>
                <p className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Additional Notes</p>
                <p className="text-sm text-[#6e6e73] dark:text-slate-300 whitespace-pre-wrap">{appt.customerSiteDetails.notes}</p>
              </div>
            )}

            {/* Photo / file count summary */}
            <div className="flex flex-wrap gap-3 pt-1">
              {appt.customerSiteDetails.photoKeys && appt.customerSiteDetails.photoKeys.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#6e6e73] bg-[#f0f0f5] rounded-full px-3 py-1">
                  <Camera className="h-3.5 w-3.5" /> {appt.customerSiteDetails.photoKeys.length} photo(s)
                </span>
              )}
              {appt.customerSiteDetails.referenceImageKeys && appt.customerSiteDetails.referenceImageKeys.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#6e6e73] bg-[#f0f0f5] rounded-full px-3 py-1">
                  <Image className="h-3.5 w-3.5" /> {appt.customerSiteDetails.referenceImageKeys.length} reference(s)
                </span>
              )}
              {appt.customerSiteDetails.videoKeys && appt.customerSiteDetails.videoKeys.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#6e6e73] bg-[#f0f0f5] rounded-full px-3 py-1">
                  {appt.customerSiteDetails.videoKeys.length} video(s)
                </span>
              )}
              {appt.customerSiteDetails.sketchKeys && appt.customerSiteDetails.sketchKeys.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#6e6e73] bg-[#f0f0f5] rounded-full px-3 py-1">
                  {appt.customerSiteDetails.sketchKeys.length} sketch(es)
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Agent: Assign Sales Staff & Confirm */}
      {canAssignOrReassignSales && (
        <Card className="rounded-xl border-[#c8c8cd]/50 shadow-sm dark:border-white/10 dark:bg-[linear-gradient(135deg,rgba(17,24,34,0.96)_0%,rgba(10,17,26,0.98)_100%)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_36px_rgba(0,0,0,0.26)] lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg text-[#1d1d1f] dark:text-slate-100">
              {assignedSalesStaffId
                ? isOcularAppointment ? 'Transfer Ocular Visit to Another Sales Staff' : 'Transfer Customer to Another Sales Staff'
                : 'Assign Sales Staff'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {salesStaffList.length === 0 ? (
              <div className="flex items-center gap-2.5 rounded-lg bg-amber-50 border border-amber-100 px-4 py-3 text-sm text-amber-700 dark:bg-amber-500/5 dark:border-amber-500/10 dark:text-amber-400">
                <Users className="h-4 w-4 shrink-0" />
                <span>No sales staff found. Please create one in the admin panel first.</span>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block text-[13px] font-medium text-[#3a3a3e] dark:text-slate-400">Select a staff member</label>
                <div className="max-h-[320px] overflow-y-auto space-y-2 pr-1">
                  {[...salesStaffList].sort((a, b) => {
                    const aAvailable = a.availabilityStatus === StaffAvailabilityStatus.AVAILABLE
                      && a.assignmentEligible !== false && a._id !== assignedSalesStaffId;
                    const bAvailable = b.availabilityStatus === StaffAvailabilityStatus.AVAILABLE
                      && b.assignmentEligible !== false && b._id !== assignedSalesStaffId;
                    return Number(bAvailable) - Number(aAvailable);
                  }).map((s) => {
                    const isSelected = selectedSalesStaff === s._id;
                    const isBlocked = s.assignmentEligible === false;
                    const isCurrent = assignedSalesStaffId === s._id;
                    const isAvailable = s.availabilityStatus === StaffAvailabilityStatus.AVAILABLE && !isBlocked && !isCurrent;
                    
                    return (
                      <button
                        key={s._id}
                        type="button"
                        onClick={() => !isBlocked && !isCurrent && setSelectedSalesStaff(s._id)}
                        aria-disabled={isBlocked || isCurrent}
                        className={cn(
                          "w-full flex items-center gap-4 rounded-xl px-4 py-4 text-left transition-all duration-200 border relative group",
                          isSelected
                            ? "border-blue-500/50 bg-blue-500/10 ring-1 ring-blue-500/20 dark:border-blue-400/40 dark:bg-blue-500/10"
                            : "border-transparent bg-[#f5f5f7] hover:bg-[#ebebed] dark:bg-white/[0.04] dark:hover:bg-white/[0.07]",
                          (isBlocked || isCurrent) && !isSelected && "opacity-60 pointer-events-none"
                        )}
                      >
                        {isCurrent && (
                          <div className="absolute top-2 right-2 rounded-md border border-blue-100 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-600 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-400">
                            Current staff
                          </div>
                        )}
                        <div className={cn(
                          "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors",
                          isSelected
                            ? "bg-blue-600 text-white"
                            : "bg-[#e5e5ea] text-[#6e6e73] dark:bg-white/10 dark:text-slate-400"
                        )}>
                          {s.firstName?.[0]}{s.lastName?.[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#1d1d1f] dark:text-slate-100 text-[15px] truncate block">
                              {s.firstName} {s.lastName}
                            </span>
                            <div className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              isAvailable ? "bg-emerald-500" : "bg-slate-400"
                            )} />
                          </div>
                          <div className="flex flex-col gap-0.5 mt-0.5">
                            <span className="text-[11px] font-medium text-[#6e6e73] dark:text-slate-500 uppercase tracking-wider">
                              {(isCurrent
                                ? 'Already assigned'
                                : isBlocked
                                  ? s.assignmentBlockedReason || 'Ineligible'
                                  : s.availabilityStatus || StaffAvailabilityStatus.AVAILABLE).replace(/_/g, ' ')}
                            </span>
                          </div>
                        </div>
                        {isSelected && (
                          <div className="h-6 w-6 rounded-full bg-blue-500 flex items-center justify-center shadow-lg shadow-blue-500/20">
                            <CheckCircle2 className="h-4 w-4 text-white shrink-0" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-[#6e6e73] dark:text-slate-500">
                  Availability and schedule conflicts are checked for {format(new Date(`${(appt.status === AppointmentStatus.RESCHEDULE_REQUESTED && appt.requestedRescheduleDate) || appt.date}T00:00:00`), 'MMMM d, yyyy')} at {formatSlotTime((appt.status === AppointmentStatus.RESCHEDULE_REQUESTED && appt.requestedRescheduleSlotCode) || appt.slotCode)}. Staff who already have an appointment at this time can't take another one; other time slots that day stay open.
                </p>
              </div>
            )}
            {assignedSalesStaffId && (
              <div className="space-y-2">
                <Label htmlFor="reassignment-reason">Reason for transfer</Label>
                <Textarea
                  id="reassignment-reason"
                  value={reassignmentReason}
                  onChange={(event) => setReassignmentReason(event.target.value)}
                  maxLength={500}
                  placeholder="Example: Assigned sales staff is absent on this date"
                />
              </div>
            )}
            <Button
              onClick={handleAssignSalesStaff}
              disabled={
                reassignSalesMutation.isPending ||
                !selectedSalesStaff ||
                (Boolean(assignedSalesStaffId) && !reassignmentReason.trim()) ||
                salesStaffList.find(s => s._id === selectedSalesStaff)?.assignmentEligible === false
              }
              className="h-10 w-full rounded-xl [background-image:none] bg-emerald-600 text-sm text-white hover:bg-emerald-700 disabled:opacity-50 dark:border dark:border-emerald-700/40 dark:[background-image:none] dark:bg-[#1f7a5b] dark:text-white dark:shadow-[0_12px_24px_rgba(16,97,71,0.24)] dark:hover:bg-[#248667] dark:hover:border-emerald-500/40 dark:disabled:border-white/10 dark:disabled:bg-[#1b2432] dark:disabled:text-slate-500 dark:disabled:shadow-none"
            >
              {reassignSalesMutation.isPending
                ? (assignedSalesStaffId ? 'Transferring...' : 'Assigning...')
                : assignedSalesStaffId
                  ? isOcularAppointment ? 'Transfer Ocular Visit' : 'Transfer Customer Appointment'
                  : 'Assign & Confirm'}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Sales Staff: Finalize Ocular (for REQUESTED oculars where customer has submitted location) */}
      {canFinalizeOcular && appt.type === 'ocular' && appt.status === AppointmentStatus.REQUESTED && hasCustomerSiteLocation && (
        <Card className="rounded-xl border-emerald-200 bg-emerald-50 shadow-sm dark:border-[#295447] dark:bg-[linear-gradient(180deg,rgba(10,28,24,0.96)_0%,rgba(8,19,19,0.98)_100%)] lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg text-emerald-900 dark:text-emerald-200">Finalize Ocular Visit</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-emerald-800 dark:text-emerald-100/85">
              Customer has submitted their location. Finalize this ocular visit to proceed with your on-site workflow.
            </p>
            {appt.address && (
              <div className="rounded-lg border border-emerald-200 bg-white/70 p-3 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-200">Customer Address</p>
                <p className="mt-0.5 break-words text-sm text-emerald-900 dark:text-slate-100">{appt.address}</p>
              </div>
            )}
            {appt.ocularFee != null && appt.ocularFee > 0 && (
              <div className="rounded-lg border border-emerald-200 bg-white/70 p-3 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-200">Ocular Fee</p>
                <p className="mt-0.5 text-sm font-semibold text-emerald-900 dark:text-slate-100">{formatCurrency(appt.ocularFee)}</p>
              </div>
            )}
            <Button
              variant="prominent"
              onClick={async () => {
                try {
                  await finalizeMutation.mutateAsync({ id: id! });
                  toast.success('Ocular visit finalized. You can now proceed with the site visit workflow.', { duration: 5000 });
                } catch (err) {
                  toast.error(extractErrorMessage(err, 'Failed to finalize ocular'));
                }
              }}
              disabled={finalizeMutation.isPending}
              className="h-11 w-full rounded-xl text-sm font-semibold sm:w-auto"
            >
              {finalizeMutation.isPending ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Finalizing...</>
              ) : (
                <>
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                  Finalize & Confirm
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-3">

        {/* Sales staff: CONFIRMED → actions */}
        {canRunVisitHere && appt.status === AppointmentStatus.CONFIRMED && (
          <>
            {visitReports && visitReports.length > 0 ? (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to={`/visit-reports/${visitReports[0]!._id}`} state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Go to Visit Report
                </Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to="/visit-reports" state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Visit Reports
                </Link>
              </Button>
            )}
            {/* Ocular: CONFIRMED → On The Way */}
            {isOcularAppointment && (
              <Button
                onClick={() => {
                  if (!canStartOcularProgress) {
                    toast.error(customerSiteLocationRequiredMessage);
                    return;
                  }
                  visitStatusMutation.mutateAsync({ id: id!, status: 'on_the_way' }).then(() => toast.success('Status updated: On the Way — the customer has been notified.')).catch((err: unknown) => toast.error(extractErrorMessage(err, 'Failed to update')));
                }}
                disabled={visitStatusMutation.isPending || !canStartOcularProgress}
                className="rounded-xl [background-image:none] bg-[#1d1d1f] text-white hover:bg-[#2d2d2f] dark:border dark:border-[#39577a] dark:[background-image:none] dark:bg-[#21364f] dark:text-[#e3efff] dark:shadow-[0_12px_24px_rgba(19,47,79,0.24)] dark:hover:bg-[#294465]"
              >
                {visitStatusMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Updating...</> : 'On The Way'}
              </Button>
            )}
          </>
        )}

        {/* Sales staff: ON_THE_WAY → Arrived at Site */}
        {canRunVisitHere && appt.status === AppointmentStatus.ON_THE_WAY && (
          <>
            {visitReports && visitReports.length > 0 ? (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to={`/visit-reports/${visitReports[0]!._id}`} state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Go to Visit Report
                </Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to="/visit-reports" state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Visit Reports
                </Link>
              </Button>
            )}
            {isOcularAppointment && (
              <Button
                onClick={() => {
                  if (!canStartOcularProgress) {
                    toast.error(customerSiteLocationRequiredMessage);
                    return;
                  }
                  visitStatusMutation.mutateAsync({ id: id!, status: 'arrived_at_site' }).then(() => toast.success('Arrived at Site. The site visit has started.')).catch((err: unknown) => toast.error(extractErrorMessage(err, 'Failed to update')));
                }}
                disabled={visitStatusMutation.isPending || !canStartOcularProgress}
                className="rounded-xl [background-image:none] bg-[#1d1d1f] text-white hover:bg-[#2d2d2f] dark:border dark:border-[#39577a] dark:[background-image:none] dark:bg-[#21364f] dark:text-[#e3efff] dark:shadow-[0_12px_24px_rgba(19,47,79,0.24)] dark:hover:bg-[#294465]"
              >
                {visitStatusMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Updating...</> : 'Arrived at Site'}
              </Button>
            )}
          </>
        )}

        {/* Sales staff: ARRIVED_AT_SITE (older visits; arrival now starts the visit) → Visit Report link */}
        {canRunVisitHere && appt.status === AppointmentStatus.ARRIVED_AT_SITE && (
          <>
            {visitReports && visitReports.length > 0 ? (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to={`/visit-reports/${visitReports[0]!._id}`} state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Go to Visit Report
                </Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to="/visit-reports" state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Visit Reports
                </Link>
              </Button>
            )}
          </>
        )}

        {/* Sales staff: IN_PROGRESS → Visit Report link */}
        {canRunVisitHere && appt.status === AppointmentStatus.IN_PROGRESS && (
          <>
            {visitReports && visitReports.length > 0 ? (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to={`/visit-reports/${visitReports[0]!._id}`} state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Go to Visit Report
                </Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to="/visit-reports" state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Visit Reports
                </Link>
              </Button>
            )}
            {isOcularAppointment && canCompleteOcularReport && (
              <Button
                onClick={() => void completeOcularVisit()}
                disabled={submitReportMutation.isPending}
                className="rounded-xl [background-image:none] bg-emerald-600 text-white hover:bg-emerald-500 dark:[background-image:none] dark:bg-[#1f7a5b] dark:hover:bg-[#2aa77c]"
              >
                {submitReportMutation.isPending
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Completing...</>
                  : <><CheckCircle2 className="mr-2 h-4 w-4" />Complete Ocular Visit</>}
              </Button>
            )}
          </>
        )}

        {/* Sales staff: COMPLETED → Visit Report link */}
        {canRunVisitHere && appt.status === AppointmentStatus.COMPLETED && (
          <>
            {visitReports && visitReports.length > 0 ? (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to={`/visit-reports/${visitReports[0]!._id}`} state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Go to Visit Report
                </Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                className="rounded-xl border-[#d2d2d7] text-[#3a3a3e] dark:border-[#39577a] dark:bg-[#16253a] dark:text-[#c8dfff] dark:hover:border-[#4d7099] dark:hover:bg-[#1d314d] dark:hover:text-[#e2efff]"
              >
                <Link to="/visit-reports" state={{ from: sourcePath }}>
                  <FileText className="mr-2 h-4 w-4" />
                  Visit Reports
                </Link>
              </Button>
            )}
          </>
        )}

        {isAdmin &&
          [AppointmentStatus.REQUESTED, AppointmentStatus.ASSIGNED, AppointmentStatus.CONFIRMED, AppointmentStatus.PREPARING].includes(
            appt.status as AppointmentStatus,
          ) && (
            <>
              <Button
                variant="destructive"
                onClick={() => setCancelOpen(true)}
                className="rounded-xl"
              >
                Cancel
              </Button>
            </>
          )}

        {/* Customer: Reschedule guidance card (on_the_way or completed) */}
        {isCustomer && appt.ocularFeePaid &&
          [AppointmentStatus.ON_THE_WAY, AppointmentStatus.COMPLETED].includes(appt.status as AppointmentStatus) && (
          <Card className="rounded-xl border-blue-200 bg-blue-50 w-full">
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                <Info className="h-5 w-5 text-blue-600 mt-0.5 shrink-0" />
                <div className="text-sm text-blue-800">
                  <p className="font-semibold">Visit Information</p>
                  <p className="mt-1 text-blue-700">
                    If you need to reschedule or have issues with the current visit, please contact us immediately:
                  </p>
                  <div className="mt-2 space-y-0.5 text-blue-600">
                    <p>Email: rmvstainless@gmail.com</p>
                    <p>Phone: 02-9506187 / 0945 285 2974</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Sales Staff: the customer pays the ocular fee in cash at the site */}
        {ocularCashTarget && (
          <Button
            onClick={() => setOnsiteCashOpen(true)}
            variant="prominent"
            className="rounded-xl h-10 px-6"
          >
            <Banknote className="mr-2 h-4 w-4" />
            Record Cash Payment
          </Button>
        )}
      </div>
      {ocularCashTarget && (
        <OnsiteCashDialog target={ocularCashTarget} open={onsiteCashOpen} onOpenChange={setOnsiteCashOpen} />
      )}

      {/* Cancel with reason dialog */}
      <Dialog open={cancelOpen} onOpenChange={(open) => { setCancelOpen(open); if (!open) setCancelReason(''); }}>
        <DialogContent className="max-w-md rounded-2xl border border-[#d6d9df] bg-[linear-gradient(180deg,rgba(255,255,255,1)_0%,rgba(246,248,251,1)_100%)] text-[#111827] shadow-[0_28px_70px_rgba(15,23,42,0.18)] dark:border-white/12 dark:bg-[linear-gradient(180deg,rgba(9,14,22,1)_0%,rgba(6,10,17,1)_100%)] dark:text-slate-100 dark:shadow-[0_30px_80px_rgba(0,0,0,0.52)]">
          <DialogHeader>
            <DialogTitle className="text-[#1d1d1f] dark:text-slate-100">Cancel Appointment</DialogTitle>
            <DialogDescription className="text-[#6e6e73] dark:text-slate-400">
              Please provide a reason for cancellation. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label htmlFor="cancel-reason" className="text-sm font-medium text-[#3a3a3e] dark:text-slate-300">Reason for cancellation</Label>
            <Textarea
              id="cancel-reason"
              placeholder="e.g., Schedule conflict, changed plans..."
              value={cancelReason}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setCancelReason(e.target.value)}
              className="min-h-[112px] rounded-2xl border border-[#cfd5dd] bg-[#ffffff] text-[#111827] placeholder:text-[#6b7280] shadow-[inset_0_1px_0_rgba(255,255,255,0.72)] focus-visible:ring-[#1f2937]/20 dark:border-white/14 dark:bg-[#0d1724] dark:text-slate-100 dark:placeholder:text-slate-500 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] dark:focus-visible:ring-white/15"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="secondary"
              onClick={() => { setCancelOpen(false); setCancelReason(''); }}
              className="rounded-xl h-10 px-6 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              Keep Appointment
            </Button>
            <Button
              variant="destructive"
              onClick={handleCancel}
              disabled={cancelMutation.isPending || !cancelReason.trim()}
              className="rounded-xl"
            >
              {cancelMutation.isPending ? 'Cancelling...' : 'Yes, Cancel'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canSeeActivity && (
        <ActivityTimeline
          items={activityHistory.data}
          isLoading={activityHistory.isLoading}
          isError={activityHistory.isError}
          showTarget
        />
      )}
    </div>
  );
}
