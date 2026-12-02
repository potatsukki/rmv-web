import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { addDays, format, parseISO, startOfMonth } from 'date-fns';
import { ArrowLeft, ArrowRight, CheckCircle, CheckCircle2, Loader2, Calendar, FileText, Image as ImageIcon, Info, Wrench, X } from 'lucide-react';
import toast from 'react-hot-toast';

import { extractErrorMessage } from '@/lib/utils';
import { conflictForSelection, getCustomerScheduleConflict, type CustomerScheduleConflict } from '@/lib/schedule-conflict';
import { buildAppointmentPurpose } from '@/lib/booking-intent';
import { CUSTOMER_BOOKING_CUTOFF, getCustomerBookingWindow } from '@/lib/customer-booking-time';
import { serverNow, serverNowMs } from '@/lib/server-clock';
import { Calendar as CalendarUI } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ServiceTypePicker } from '@/components/shared/ServiceTypePicker';
import { useAppointments, useAvailableSlots, useRequestAppointment } from '@/hooks/useAppointments';
import { useHolidays } from '@/hooks/useConfig';
import { SLOT_CODES, ServiceType, APPOINTMENT_TYPE_LABELS, MAX_ACTIVE_APPOINTMENTS_PER_CUSTOMER } from '@/lib/constants';
import { cn } from '@/lib/utils';
import { resolveAppointmentWorkflowStatus } from '@/lib/workflow-status';
import type { CustomerSlotBooking } from '@/lib/customer-slot-booking';
import { BookedSlotDialog } from './BookedSlotDialog';
import {
  hasDesignSelection,
  MAX_SELECTED_DESIGNS,
  toggleDesignSelection,
} from '@/lib/design-selection';
import {
  SERVICE_CATALOG,
  findServiceProjectReference,
  getServiceProjectReferences,
  type ServiceProjectReference,
} from '@/lib/service-catalog';

interface SelectedDesign {
  id: string;
  name: string;
  imageUrl: string;
  serviceId: string;
  serviceLabel: string;
  serviceType: ServiceType;
  description?: string;
}

function toSelectedDesign(project: ServiceProjectReference): SelectedDesign {
  return {
    id: project.id,
    name: project.title,
    imageUrl: project.image,
    serviceId: project.serviceId,
    serviceLabel: project.serviceLabel,
    serviceType: project.serviceType,
    description: project.description,
  };
}

function getSafeDesignImage(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.startsWith('/') && !value.startsWith('//') ? value : undefined;
}

function getInitialSelectedDesign(searchParams: URLSearchParams): SelectedDesign | null {
  const serviceType = searchParams.get('serviceType') || undefined;
  const serviceId = searchParams.get('serviceId') || undefined;
  const designId = searchParams.get('designId') || undefined;
  const designName = searchParams.get('design') || undefined;
  const designImage = getSafeDesignImage(searchParams.get('designImage') || undefined);
  if (!designId && !designName) return null;

  const catalogProject = findServiceProjectReference({
    serviceId,
    serviceType,
    designId,
    designName,
    designImage,
  });
  if (catalogProject) return toSelectedDesign(catalogProject);
  return null;
}

function formatSlotTime(slotCode: string): string {
  const hour = parseInt(slotCode.split(':')[0] ?? '0');
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
  return `${displayHour}:00 ${ampm}`;
}

const DATE_TIME_STEP = 1;
const MINUTE_MS = 60_000;

function getBookingError(error: unknown) {
  const apiError = (error as {
    response?: { data?: { error?: { code?: string; details?: { serverTime?: number } } } };
  })?.response?.data?.error;
  if (apiError?.code !== 'BOOKING_TIME_UNAVAILABLE') return { code: apiError?.code };

  const timestamp = apiError.details?.serverTime;
  const unavailableAt = typeof timestamp === 'number' && Number.isFinite(timestamp) ? new Date(timestamp) : serverNow();
  return { code: apiError.code, unavailableAt };
}

const bookingSchema = z.object({
  type: z.literal('office'),
  date: z.string().min(1, 'Please select a date'),
  slotCode: z.string().min(1, 'Please select a time slot'),
});

type BookingForm = z.infer<typeof bookingSchema>;

export function BookAppointmentPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedServiceTypeParam = searchParams.get('serviceType');
  const selectedServiceIdParam = searchParams.get('serviceId');
  const initialSelectedDesign = useMemo(() => getInitialSelectedDesign(searchParams), [searchParams]);
  const [bookingNow, setBookingNow] = useState(serverNow);
  const [scheduleConflict, setScheduleConflict] = useState<CustomerScheduleConflict | null>(null);
  // The customer's appointment behind a clicked "Already booked" slot.
  const [openBooking, setOpenBooking] = useState<CustomerSlotBooking | null>(null);
  const bookingWindow = getCustomerBookingWindow(bookingNow);

  useEffect(() => {
    const refreshClock = () => setBookingNow(serverNow());
    const nextMinute = (Math.floor(bookingNow.getTime() / MINUTE_MS) + 1) * MINUTE_MS;
    const timer = window.setTimeout(refreshClock, Math.max(0, nextMinute - serverNowMs()));
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshClock();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refreshClock);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refreshClock);
    };
  }, [bookingNow]);

  const {
    watch,
    setValue,
    formState: { errors },
  } = useForm<BookingForm>({
    resolver: zodResolver(bookingSchema),
    defaultValues: {
      type: 'office',
      date: bookingWindow.earliestDate,
    },
  });

  const selectedDate = watch('date');
  const selectedSlot = watch('slotCode');

  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(parseISO(bookingWindow.earliestDate)));

  // Load restrictions for the year the customer is currently viewing.
  const visibleYear = String(visibleMonth.getFullYear());
  const { data: holidays } = useHolidays(visibleYear);

  const holidayDates = useMemo(() => {
    if (!holidays) return new Set<string>();
    return new Set(holidays.map((h) => h.date.slice(0, 10)));
  }, [holidays]);

  /** True when a calendar day should be disabled (too soon or holiday). */
  const isDateDisabled = (day: Date): boolean => {
    const dateStr = format(day, 'yyyy-MM-dd');
    return dateStr < bookingWindow.earliestDate || holidayDates.has(dateStr);
  };
  const dateUnavailable = selectedDate < bookingWindow.earliestDate || holidayDates.has(selectedDate);
  const eligibleDate = dateUnavailable ? '' : selectedDate;
  const selectedDateIsToday = selectedDate === bookingWindow.today;
  const slotElapsed = Boolean(selectedDateIsToday && selectedSlot && selectedSlot <= bookingWindow.time);

  // Service types + notes state
  const [serviceTypes, setServiceTypes] = useState<string[]>(
    initialSelectedDesign ? [initialSelectedDesign.serviceType] : [],
  );
  const [serviceTypeCustom, setServiceTypeCustom] = useState(
    initialSelectedDesign?.serviceType === ServiceType.CUSTOM
      ? initialSelectedDesign.serviceLabel
      : '',
  );
  const [notes, setNotes] = useState('');
  const [selectedDesigns, setSelectedDesigns] = useState<SelectedDesign[]>(
    initialSelectedDesign ? [initialSelectedDesign] : [],
  );
  const initialCatalogService = SERVICE_CATALOG.find((service) => (
    service.id === selectedServiceIdParam || service.serviceType === selectedServiceTypeParam
  ));
  const [bookingMode, setBookingMode] = useState<'sample' | 'custom' | null>(() => (
    initialSelectedDesign
      ? 'sample'
      : searchParams.get('mode') === 'custom' || (selectedServiceTypeParam && !initialCatalogService)
        ? 'custom'
        : null
  ));
  const [activeServiceId, setActiveServiceId] = useState(
    initialSelectedDesign?.serviceId || initialCatalogService?.id || SERVICE_CATALOG[0]?.id || '',
  );
  const activeCatalogService = SERVICE_CATALOG.find((service) => service.id === activeServiceId);
  const activeSampleDesigns = activeCatalogService
    ? getServiceProjectReferences(activeCatalogService)
    : [];
  const requestedWork = bookingMode === 'sample' && selectedDesigns.length > 0
    ? selectedDesigns.length === 1
      ? buildAppointmentPurpose(selectedDesigns[0]?.name)
      : `I selected ${selectedDesigns.length} sample designs as project references.`
    : '';
  const appointmentPurpose = [requestedWork, notes.trim()].filter(Boolean).join('\n\n');
  const maxNotesLength = 500 - (requestedWork ? requestedWork.length + 2 : 0);

  useEffect(() => {
    if (!selectedServiceTypeParam) return;
    if (serviceTypes.length > 0) return;
    const validType = Object.values(ServiceType).includes(selectedServiceTypeParam as ServiceType);
    if (!validType) return;

    setServiceTypes([selectedServiceTypeParam]);
    if (selectedServiceTypeParam === ServiceType.CUSTOM) {
      setServiceTypeCustom('Custom fabrication');
    }
  }, [selectedServiceTypeParam, serviceTypes]);

  const updateSampleSelections = (nextDesigns: SelectedDesign[]) => {
    setBookingMode('sample');
    setSelectedDesigns(nextDesigns);
    setServiceTypes([...new Set(nextDesigns.map((selected) => selected.serviceType))]);
    setServiceTypeCustom('');

    const next = new URLSearchParams(searchParams);
    next.delete('mode');
    const latestDesign = nextDesigns.at(-1);
    if (latestDesign) {
      next.set('serviceType', latestDesign.serviceType);
      next.set('serviceId', latestDesign.serviceId);
      next.set('designId', latestDesign.id);
      next.set('design', latestDesign.name);
      next.set('designImage', latestDesign.imageUrl);
    } else {
      next.delete('serviceType');
      next.delete('serviceId');
      next.delete('designId');
      next.delete('design');
      next.delete('designImage');
    }
    setSearchParams(next, { replace: true });
  };

  const selectSampleDesign = (project: ServiceProjectReference) => {
    const design = toSelectedDesign(project);
    const alreadySelected = hasDesignSelection(selectedDesigns, design);
    if (!alreadySelected && selectedDesigns.length >= MAX_SELECTED_DESIGNS) {
      toast.error(`You can select up to ${MAX_SELECTED_DESIGNS} sample designs per appointment.`);
      return;
    }
    updateSampleSelections(toggleDesignSelection(selectedDesigns, design));
  };

  const selectCustomMade = () => {
    setBookingMode('custom');
    setSelectedDesigns([]);
    const next = new URLSearchParams(searchParams);
    next.set('mode', 'custom');
    next.delete('designId');
    next.delete('design');
    next.delete('designImage');
    setSearchParams(next, { replace: true });
  };

  const {
    data: slotsData, dataUpdatedAt: slotsUpdatedAt, isLoading: slotsLoading, isFetching: slotsFetching,
    isError: slotsIsError, error: slotsError, refetch: refetchSlots,
  } = useAvailableSlots(
    eligibleDate,
    'office',
    { flow: 'customer_booking' },
  );
  const isAlreadyBooked = (slotCode: string | undefined) => Boolean(
    (slotsData?.date === selectedDate && slotsData.slots.some((slot) => slot.slotCode === slotCode && slot.customerBooked))
    || conflictForSelection(scheduleConflict, selectedDate, slotCode),
  );
  const selectedSlotBooked = isAlreadyBooked(selectedSlot);
  const selectedSlotAvailable = Boolean(slotsData?.date === selectedDate && slotsData.slots.some((slot) => slot.slotCode === selectedSlot && slot.available));
  const selectedSlotUnavailable = Boolean(selectedSlot && slotsData?.date === selectedDate && !selectedSlotAvailable && !slotsFetching && !slotsIsError);
  const hasValidSchedule = Boolean(eligibleDate && selectedSlotAvailable && !slotsFetching && !slotsIsError && !slotElapsed && !selectedSlotBooked);

  useEffect(() => { setScheduleConflict(null); }, [selectedDate, slotsUpdatedAt]);

  useEffect(() => {
    const { unavailableAt } = getBookingError(slotsError);
    if (unavailableAt) setBookingNow(unavailableAt);
    else if (slotsUpdatedAt) setBookingNow(serverNow());
  }, [slotsError, slotsUpdatedAt]);

  const activeAppointmentsQuery = useAppointments();

  const requestMutation = useRequestAppointment();
  const isPending = requestMutation.isPending;

  // ── Step Wizard Logic ──
  const steps = [
    { key: 'service', label: 'Design & Details', icon: FileText },
    { key: 'date', label: 'Date & Time', icon: Calendar },
    { key: 'review', label: 'Review', icon: CheckCircle },
  ];

  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    if (!dateUnavailable && !slotElapsed && !selectedSlotBooked && !selectedSlotUnavailable) return;
    if (dateUnavailable) {
      let nextDay = parseISO(bookingWindow.earliestDate);
      while (holidayDates.has(format(nextDay, 'yyyy-MM-dd'))) nextDay = addDays(nextDay, 1);
      setValue('date', format(nextDay, 'yyyy-MM-dd'));
      setVisibleMonth(startOfMonth(nextDay));
    }
    if (selectedSlot) {
      setValue('slotCode', '');
      setCurrentStep((step) => Math.min(step, DATE_TIME_STEP));
    }
  }, [bookingWindow.earliestDate, dateUnavailable, holidayDates, selectedSlot, selectedSlotBooked, selectedSlotUnavailable, setValue, slotElapsed]);
  // Not-yet-finished appointments (same statuses the server counts). A customer may hold several,
  // each at its own date and time, up to MAX_ACTIVE_APPOINTMENTS_PER_CUSTOMER.
  const activeAppointments = useMemo(() => {
    return (activeAppointmentsQuery.data?.items ?? []).filter((appointment) => [
      'requested',
      'assigned',
      'confirmed',
      'preparing',
      'on_the_way',
      'arrived_at_site',
      'in_progress',
      'reschedule_requested',
    ].includes(appointment.status));
  }, [activeAppointmentsQuery.data?.items]);
  const activeLimitReached = activeAppointments.length >= MAX_ACTIVE_APPOINTMENTS_PER_CUSTOMER;

  const canProceed = useMemo(() => {
    const stepKey = steps[currentStep]?.key;
    if (stepKey === 'service') {
      if (appointmentPurpose.length > 500) return false;
      if (bookingMode === 'sample') return selectedDesigns.length > 0;
      if (bookingMode === 'custom') {
        const hasCustomLabel = !serviceTypes.includes(ServiceType.CUSTOM) || Boolean(serviceTypeCustom.trim());
        return serviceTypes.length > 0 && hasCustomLabel && Boolean(notes.trim());
      }
      return false;
    }
    if (stepKey === 'date') return hasValidSchedule;
    if (stepKey === 'review') return true;
    return false;
  }, [
    currentStep,
    steps,
    hasValidSchedule,
    bookingMode,
    selectedDesigns,
    serviceTypes,
    serviceTypeCustom,
    notes,
    appointmentPurpose,
  ]);

  const handleNext = () => {
    if (currentStep < steps.length - 1) setCurrentStep((s) => s + 1);
  };
  const handleBack = () => {
    if (currentStep > 0) setCurrentStep((s) => s - 1);
  };

  const onSubmit = async () => {
    if (!hasValidSchedule) return;
    try {
      // Another customer may have booked this staff's ocular trip since the form was opened.
      const latest = await refetchSlots();
      if (latest.isError || latest.data?.date !== selectedDate || !latest.data.slots.some((slot) => slot.slotCode === selectedSlot && slot.available)) {
        setValue('slotCode', '');
        setCurrentStep(DATE_TIME_STEP);
        toast.error('This time is no longer available. Choose another time.');
        return;
      }
      if (appointmentPurpose.length > 500) {
        toast.error('Shorten the additional notes so the appointment request stays within 500 characters.');
        return;
      }
      const result = await requestMutation.mutateAsync({
        type: 'office',
        date: selectedDate,
        slotCode: selectedSlot,
        purpose: appointmentPurpose || undefined,
        serviceTypes: serviceTypes as import('@/lib/constants').ServiceType[],
        serviceTypeCustom: serviceTypeCustom || undefined,
        selectedDesignTemplateId: selectedDesigns[0]?.id,
        selectedDesignTemplateName: selectedDesigns[0]?.name,
        selectedDesignTemplateImageUrl: selectedDesigns[0]?.imageUrl,
        selectedDesignTemplates: selectedDesigns.map((design) => ({
          id: design.id,
          name: design.name,
          imageUrl: design.imageUrl,
          serviceId: design.serviceId,
          serviceLabel: design.serviceLabel,
          serviceType: design.serviceType,
        })),
      });

      // The request is forwarded to the team; it is confirmed once a sales staff member is assigned.
      toast.success('Appointment request sent. Please wait for confirmation.');
      window.scrollTo({ top: 0, behavior: 'instant' });
      navigate(
        bookingMode === 'custom'
          ? `/appointments/${result._id}/site-details`
          : `/appointments/${result._id}`,
        { state: { showConsultationAttendanceReminder: true } },
      );
    } catch (error: unknown) {
      const { code, unavailableAt } = getBookingError(error);

      // Already holding the maximum number of active appointments: show them on the Appointments page.
      if (code === 'ACTIVE_APPOINTMENT_LIMIT') {
        toast.error(extractErrorMessage(error, 'Booking failed'), { duration: 6000 });
        navigate('/appointments');
        return;
      }

      if (unavailableAt) {
        setBookingNow(unavailableAt);
        setValue('slotCode', '');
        setCurrentStep(DATE_TIME_STEP);
        if (selectedDate >= getCustomerBookingWindow(unavailableAt).earliestDate) void refetchSlots();
      }

      // Another appointment of theirs is at this time: back to Date & Time, where that slot shows "Already booked".
      const conflict = getCustomerScheduleConflict(error);
      if (conflict) {
        setScheduleConflict(conflict);
        setValue('slotCode', '');
        setCurrentStep(DATE_TIME_STEP);
        void refetchSlots();
        return;
      }
      toast.error(extractErrorMessage(error, 'Booking failed'));
    }
  };

  const backButtonClassName =
    'rounded-xl border-[#d2d2d7] text-[#6e6e73] hover:text-[#1d1d1f] dark:border-white/[0.14] dark:bg-transparent dark:text-slate-400 dark:hover:border-white/[0.24] dark:hover:bg-white/[0.05] dark:hover:text-slate-200';

  const nextButtonClassName =
    'rounded-xl [background-image:none] bg-[#1d1d1f] text-white hover:bg-[#3a3a3e] disabled:opacity-50 dark:border dark:border-white/12 dark:[background-image:none] dark:bg-white dark:text-[#0f1923] dark:shadow-[0_8px_24px_rgba(0,0,0,0.38)] dark:hover:bg-slate-100 dark:hover:border-white/20 dark:disabled:border-white/10 dark:disabled:bg-white/[0.08] dark:disabled:text-slate-500 disabled:opacity-100';

  const submitButtonClassName = 'rounded-xl border border-[#d7b267] bg-[linear-gradient(135deg,#f5dfab_0%,#ddb66a_42%,#b88233_100%)] text-[#24180b] shadow-[0_20px_40px_rgba(165,118,44,0.28),inset_0_1px_0_rgba(255,248,225,0.7)] hover:bg-[linear-gradient(135deg,#f8e6bb_0%,#e4c078_42%,#c38c3d_100%)] hover:text-[#1f1509] disabled:opacity-50 dark:border-[#d8bb72] dark:bg-[linear-gradient(180deg,rgba(255,247,225,0.98)_0%,rgba(240,210,132,0.96)_52%,rgba(214,166,58,0.94)_100%)] dark:text-[#1f1404] dark:shadow-[0_0_0_1px_rgba(216,187,114,0.34),0_18px_38px_rgba(196,145,45,0.32),inset_0_1px_0_rgba(255,255,255,0.62)] dark:hover:bg-[linear-gradient(180deg,rgba(255,250,234,1)_0%,rgba(244,216,141,0.98)_52%,rgba(221,174,64,0.96)_100%)] dark:hover:text-[#160d02] disabled:opacity-50';

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => (currentStep > 0 ? handleBack() : navigate(-1))}
          className="rounded-xl text-[#6e6e73] hover:text-[#1d1d1f] dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-slate-100"
          aria-label="Go back"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f] dark:text-slate-100">
            Book Appointment
          </h1>
          <p className="text-[#6e6e73] text-sm dark:text-slate-400">
            {`Book your ${(APPOINTMENT_TYPE_LABELS.office || 'Consultation').toLowerCase()} first`}
          </p>
        </div>
      </div>

      {/* Step Indicator */}
      <div className="flex items-center gap-1">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          const isActive = idx === currentStep;
          const isCompleted = idx < currentStep;
          return (
            <div key={step.key} className="flex items-center flex-1">
              <button
                type="button"
                onClick={() => idx < currentStep && setCurrentStep(idx)}
                disabled={idx > currentStep}
                className={cn(
                  'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all w-full justify-center',
                  isActive && 'bg-[#f0f0f5] text-[#1d1d1f] ring-1 ring-[#d2d2d7] dark:bg-[linear-gradient(180deg,rgba(248,250,252,0.98)_0%,rgba(228,233,239,0.96)_100%)] dark:text-slate-950 dark:ring-white/25',
                  isCompleted && 'bg-emerald-50 text-emerald-700 cursor-pointer hover:bg-emerald-100 dark:bg-emerald-500/12 dark:text-emerald-200 dark:hover:bg-emerald-500/18',
                  !isActive && !isCompleted && 'text-[#86868b] dark:text-slate-400',
                )}
              >
                <Icon className="h-3.5 w-3.5 flex-shrink-0" />
                <span className="hidden sm:inline truncate">{step.label}</span>
              </button>
              {idx < steps.length - 1 && (
                <div className={cn(
                  'h-px w-4 flex-shrink-0 mx-1',
                  idx < currentStep ? 'bg-emerald-300 dark:bg-emerald-400/60' : 'bg-[#d2d2d7] dark:bg-white/15',
                )} />
              )}
            </div>
          );
        })}
      </div>

      {activeLimitReached && (
        <Card className="rounded-2xl border border-[#f3c7cf] bg-[linear-gradient(135deg,rgba(255,255,255,1)_0%,rgba(255,244,246,0.95)_55%,rgba(255,248,240,0.98)_100%)] shadow-sm dark:border-red-900/40 dark:bg-[linear-gradient(135deg,rgba(40,20,25,0.9)_0%,rgba(25,12,15,0.85)_100%)]">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#1d1d1f] text-white shadow-sm dark:bg-white/10 dark:text-red-200">
                <Calendar className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                    You already have {activeAppointments.length} active appointments
                  </p>
                  <span className="rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.08em] text-[#b42318] ring-1 ring-[#f3c7cf] dark:bg-red-500/20 dark:text-red-200 dark:ring-red-500/30">
                    Booking blocked
                  </span>
                </div>
                <p className="text-sm leading-6 text-[#6e6e73] dark:text-slate-300">
                  You can hold up to {MAX_ACTIVE_APPOINTMENTS_PER_CUSTOMER} active appointments at a time. Complete or cancel one before booking another. To change a date or time, contact an appointment agent.
                </p>
                <ul className="space-y-0.5 text-xs text-[#86868b] dark:text-slate-400">
                  {activeAppointments.map((appointment) => (
                    <li key={appointment._id}>
                      <span className="font-semibold text-[#1d1d1f] dark:text-slate-100">{appointment.appointmentNumber || 'Appointment'}</span>
                      {appointment.date ? ` · ${format(new Date(`${appointment.date.slice(0, 10)}T00:00:00`), 'MMM d, yyyy')}` : ''}
                      {appointment.slotCode ? `, ${formatSlotTime(appointment.slotCode)}` : ''}
                      {` · ${resolveAppointmentWorkflowStatus(appointment).label}`}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                asChild
                variant="outline"
                className="h-11 rounded-xl border-white/80 bg-white/80 text-[#3a3a3e] shadow-sm hover:bg-white dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-200 dark:hover:bg-red-500/20 dark:hover:text-red-100"
              >
                <button type="button" onClick={() => navigate('/appointments')}>
                  View Appointments
                </button>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {!activeLimitReached && activeAppointments.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-[#d2d2d7]/50 bg-[#f0f0f5]/70 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#6e6e73] dark:text-slate-300" />
          <p className="text-sm text-[#3a3a3e] dark:text-slate-300">
            You have {activeAppointments.length} active appointment{activeAppointments.length === 1 ? '' : 's'}. You can book another one on a different date or time (up to {MAX_ACTIVE_APPOINTMENTS_PER_CUSTOMER} active at a time).
          </p>
        </div>
      )}

      <form onSubmit={(e) => e.preventDefault()} className="space-y-6">
        {/* Step: Design & Details */}
        {steps[currentStep]?.key === 'service' && (
          <div className="space-y-6">
            <Card className="rounded-xl border-[#c8c8cd]/50 shadow-sm dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(17,23,30,0.9)_0%,rgba(8,12,18,0.96)_100%)]">
              <CardHeader>
                <CardTitle className="text-lg text-[#1d1d1f] dark:text-slate-100">Choose a Design</CardTitle>
                <CardDescription className="text-[#6e6e73] dark:text-slate-400">
                  Select one or more sample designs—even from different categories—or choose Custom Made.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <button
                  type="button"
                  onClick={selectCustomMade}
                  className={cn(
                    'flex w-full items-start gap-4 rounded-2xl border p-4 text-left transition sm:p-5',
                    bookingMode === 'custom'
                      ? 'border-[#f5b400] bg-[#fff8df] ring-2 ring-[#f5b400]/25 dark:border-[#f5b400]/70 dark:bg-[#f5b400]/10'
                      : 'border-[#d2d2d7] bg-[#f8f9fb] hover:border-[#f5b400]/70 dark:border-white/12 dark:bg-white/[0.03] dark:hover:border-[#f5b400]/50',
                  )}
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1d1d1f] text-white dark:bg-white/10 dark:text-[#f5b400]">
                    <Wrench className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-3">
                      <span className="font-semibold text-[#1d1d1f] dark:text-slate-100">Custom Made</span>
                      {bookingMode === 'custom' && <CheckCircle2 className="h-5 w-5 shrink-0 text-[#b77900] dark:text-[#f5b400]" />}
                    </span>
                    <span className="mt-1 block text-sm leading-6 text-[#6e6e73] dark:text-slate-400">
                      Tell us the service category and the design you want. Measurements and full specifications can be completed in the existing custom request flow.
                    </span>
                  </span>
                </button>

                {bookingMode === 'custom' && (
                  <div className="space-y-5 rounded-2xl border border-[#d2d2d7] bg-[#f8f9fb] p-4 dark:border-white/12 dark:bg-white/[0.025]">
                    <ServiceTypePicker
                      value={serviceTypes}
                      customValue={serviceTypeCustom}
                      onChange={(types, custom) => {
                        setServiceTypes(types);
                        setServiceTypeCustom(custom || '');
                      }}
                    />
                  </div>
                )}

                <div className="space-y-3">
                  <div>
                    <p className="text-[13px] font-semibold text-[#3a3a3e] dark:text-slate-300">Sample Designs</p>
                    <p className="mt-1 text-xs text-[#86868b] dark:text-slate-500">Your selections stay selected when you move between Railings, Gates, Kitchen Counter, and other categories.</p>
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {SERVICE_CATALOG.map((service) => {
                      const selectedCount = selectedDesigns.filter((design) => design.serviceId === service.id).length;
                      return (
                        <button
                          key={service.id}
                          type="button"
                          onClick={() => setActiveServiceId(service.id)}
                          className={cn(
                            'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition',
                            activeCatalogService?.id === service.id
                              ? 'border-[#1d1d1f] bg-[#1d1d1f] text-white dark:border-[#f5b400] dark:bg-[#f5b400] dark:text-[#090b0d]'
                              : 'border-[#d2d2d7] bg-white text-[#6e6e73] hover:border-[#86868b] dark:border-white/12 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-white/25',
                          )}
                        >
                          {service.label}
                          {selectedCount > 0 && (
                            <span className={cn(
                              'inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px]',
                              activeCatalogService?.id === service.id
                                ? 'bg-white/20 text-white dark:bg-black/20 dark:text-[#090b0d]'
                                : 'bg-[#f5b400] text-[#291b00]',
                            )}>
                              {selectedCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {activeSampleDesigns.map((project) => {
                    const isSelected = bookingMode === 'sample'
                      && hasDesignSelection(selectedDesigns, project);
                    return (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => selectSampleDesign(project)}
                        className={cn(
                          'group overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:bg-white/[0.03]',
                          isSelected
                            ? 'border-[#f5b400] ring-2 ring-[#f5b400]/25 dark:border-[#f5b400]/75'
                            : 'border-[#d2d2d7] hover:border-[#f5b400]/70 dark:border-white/12 dark:hover:border-[#f5b400]/45',
                        )}
                      >
                        <span className="relative block h-36 overflow-hidden bg-[#e8e8ed] dark:bg-slate-900">
                          <img src={project.image} alt={project.alt} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                          {isSelected && (
                            <span className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-[#f5b400] text-[#090b0d] shadow-lg">
                              <CheckCircle2 className="h-5 w-5" />
                            </span>
                          )}
                        </span>
                        <span className="block p-3.5">
                          <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#b77900] dark:text-[#f5b400]">{project.serviceLabel}</span>
                          <span className="mt-1 block text-sm font-semibold leading-5 text-[#1d1d1f] dark:text-slate-100">{project.title}</span>
                          {project.description && <span className="mt-1.5 line-clamp-2 block text-xs leading-5 text-[#6e6e73] dark:text-slate-400">{project.description}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {bookingMode === 'sample' && selectedDesigns.length > 0 && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-300">
                          {selectedDesigns.length} Selected {selectedDesigns.length === 1 ? 'Design' : 'Designs'}
                        </p>
                        <p className="mt-1 text-xs text-emerald-900/80 dark:text-emerald-100/80">You can continue browsing categories and add more.</p>
                      </div>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {selectedDesigns.map((design) => (
                        <div key={`${design.serviceId}-${design.id}`} className="flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-white/70 p-2 dark:border-emerald-500/20 dark:bg-black/15">
                          <img src={design.imageUrl} alt={design.name} className="h-12 w-14 shrink-0 rounded-lg object-cover" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-[#1d1d1f] dark:text-slate-100">{design.name}</p>
                            <p className="truncate text-[10px] text-[#6e6e73] dark:text-slate-400">{design.serviceLabel}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateSampleSelections(toggleDesignSelection(selectedDesigns, design))}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-emerald-800 transition hover:bg-emerald-100 dark:text-emerald-200 dark:hover:bg-emerald-500/15"
                            aria-label={`Remove ${design.name}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {bookingMode && (
                  <div className="space-y-1.5">
                    <label htmlFor="appointment-notes" className="text-[13px] font-medium text-[#3a3a3e] dark:text-slate-300">
                      {bookingMode === 'custom' ? 'Describe Your Custom Request' : 'Additional Notes'}{' '}
                      {bookingMode === 'sample' && <span className="text-[#86868b] dark:text-slate-500">(optional)</span>}
                    </label>
                    <Textarea
                      id="appointment-notes"
                      maxLength={maxNotesLength}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={bookingMode === 'custom'
                        ? 'Describe the design, measurements you already know, preferred material, and any special requirements.'
                        : 'Add any changes or site details our team should know about this design.'}
                      className="min-h-[100px] rounded-xl border-[#d2d2d7] focus:border-[#9aa3ad] focus:ring-[#9aa3ad]/40 dark:border-white/15 dark:bg-white/[0.03] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#7f96b3] dark:focus:ring-[#7f96b3]/30"
                    />
                    {notes.length > maxNotesLength && <p role="alert" className="text-sm text-destructive">Shorten your notes to {maxNotesLength} characters for this design.</p>}
                    <p className="text-xs text-[#86868b] dark:text-slate-500">
                      The first appointment is an office consultation. If a site visit is needed, RMV will schedule it after the consultation.
                    </p>
                  </div>
                )}

                {(!bookingMode || (bookingMode === 'sample' && selectedDesigns.length === 0)) && (
                  <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3.5 dark:border-sky-500/20 dark:bg-sky-500/10">
                    <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-sky-300" />
                    <p className="text-sm text-blue-800 dark:text-sky-100/90">Select one or more sample designs above, or choose Custom Made to continue.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* Step: Date & Time */}
        {steps[currentStep]?.key === 'date' && (
          <>
            <Card className="rounded-xl border-[#c8c8cd]/50 shadow-sm dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(17,23,30,0.9)_0%,rgba(8,12,18,0.96)_100%)]">
              <CardHeader>
                <CardTitle className="text-lg text-[#1d1d1f] dark:text-slate-100">Pick a Date</CardTitle>
                <CardDescription className="text-[#6e6e73] dark:text-slate-400">
                  Choose your preferred appointment date
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="mb-4 flex items-start gap-3 rounded-xl border border-[#d2d2d7]/50 bg-[#f0f0f5]/70 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#6e6e73] dark:text-slate-300" />
                  <div className="space-y-0.5 text-sm text-[#3a3a3e] dark:text-slate-300">
                    <p className="font-medium">Scheduling Rules</p>
                    <ul className="list-inside list-disc space-y-0.5 text-xs text-[#6e6e73] dark:text-slate-400">
                      <li>Same-day booking closes at <span className="font-medium text-[#1d1d1f] dark:text-slate-100">{formatSlotTime(CUSTOMER_BOOKING_CUTOFF)} Manila time</span>. After that, choose tomorrow or a later date.</li>
                      <li>Bookings are open <span className="font-medium text-[#1d1d1f] dark:text-slate-100">every day, including weekends</span> (holidays excluded)</li>
                      <li>You can hold <span className="font-medium text-[#1d1d1f] dark:text-slate-100">up to {MAX_ACTIVE_APPOINTMENTS_PER_CUSTOMER} active appointments</span>, each on a different date or time</li>
                    </ul>
                  </div>
                </div>
                <div className="flex justify-center">
                  <CalendarUI
                    mode="single"
                    selected={eligibleDate ? parseISO(eligibleDate) : undefined}
                    onSelect={(day) => {
                      if (!day) return;
                      const nextDate = format(day, 'yyyy-MM-dd');
                      if (nextDate !== selectedDate) setValue('slotCode', '');
                      setValue('date', nextDate);
                    }}
                    month={visibleMonth}
                    onMonthChange={setVisibleMonth}
                    disabled={isDateDisabled}
                    today={parseISO(bookingWindow.today)}
                    startMonth={startOfMonth(parseISO(bookingWindow.today))}
                    className="rounded-xl border border-[#c8c8cd]/50 dark:border-white/10 dark:bg-white/[0.02]"
                  />
                </div>
                {eligibleDate && (
                  <p className="mt-3 text-center text-sm text-[#6e6e73] dark:text-slate-400">
                    Selected: <span className="font-medium text-[#1d1d1f] dark:text-slate-100">{format(parseISO(eligibleDate), 'MMMM d, yyyy')}</span>
                  </p>
                )}
                {errors.date && <p className="text-sm text-red-500 mt-2">{errors.date.message}</p>}
              </CardContent>
            </Card>

            <Card className="rounded-xl border-[#c8c8cd]/50 shadow-sm dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(17,23,30,0.9)_0%,rgba(8,12,18,0.96)_100%)]">
              <CardHeader>
                <CardTitle className="text-lg text-[#1d1d1f] dark:text-slate-100">Select a Time Slot</CardTitle>
                <CardDescription className="text-[#6e6e73] dark:text-slate-400">
                  {eligibleDate
                    ? `Showing slots for ${format(parseISO(eligibleDate), 'MMMM d, yyyy')}`
                    : 'Select a date first'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {!eligibleDate ? null : slotsLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin text-[#6e6e73] dark:text-slate-400" />
                  </div>
                ) : slotsIsError ? (
                  // Show why the date can't be booked (e.g. too soon) instead of "No staff available".
                  <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {extractErrorMessage(slotsError, 'Unable to load time slots for this date.')}
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                    {SLOT_CODES.map((slot) => {
                      const slotInfo = slotsData?.slots.find((entry) => entry.slotCode === slot);
                      const elapsed = selectedDateIsToday && slot <= bookingWindow.time;
                      const alreadyBooked = isAlreadyBooked(slot);
                      const available = Boolean(slotInfo?.available && !elapsed && !alreadyBooked);
                      const remaining = slotInfo?.remaining ?? 0;
                      // The customer's own appointment: clicking shows it, never selects the slot.
                      const ownBooking = alreadyBooked && slotsData?.date === selectedDate ? slotInfo?.customerBooking : undefined;

                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={!available && !ownBooking}
                          onClick={() => (ownBooking ? setOpenBooking(ownBooking) : setValue('slotCode', slot))}
                          aria-label={ownBooking ? `${formatSlotTime(slot)}: already booked, view your appointment` : undefined}
                          className={cn(
                            'rounded-xl border-2 p-3 text-center transition-all',
                            alreadyBooked
                              ? ownBooking
                                ? 'cursor-pointer border-red-500/60 bg-red-50 text-red-800 hover:border-red-500 hover:bg-red-100 dark:border-red-500/60 dark:bg-red-500/15 dark:text-red-200 dark:hover:border-red-400 dark:hover:bg-red-500/25'
                                : 'cursor-not-allowed border-red-500/60 bg-red-50 text-red-800 dark:border-red-500/60 dark:bg-red-500/15 dark:text-red-200'
                              : selectedSlot === slot
                              ? 'border-[#86868b] bg-[#f5f5f7]/50 text-[#1d1d1f] ring-2 ring-[#d2d2d7] dark:border-[#d6b36a]/35 dark:bg-[linear-gradient(180deg,rgba(255,248,235,0.88)_0%,rgba(224,209,181,0.78)_100%)] dark:text-[#4a3617] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] dark:ring-[#d6b36a]/12'
                              : available
                                ? 'border-[#d2d2d7] hover:border-[#c8c8cd] dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200 dark:hover:border-white/20 dark:hover:bg-white/[0.05]'
                                : 'cursor-not-allowed border-[#c8c8cd]/50 bg-[#f5f5f7] text-[#86868b] opacity-50 dark:border-white/8 dark:bg-white/[0.02] dark:text-slate-500',
                          )}
                        >
                          <p className="text-sm font-medium">{formatSlotTime(slot)}</p>
                          {available ? (
                            <p className="mt-0.5 text-xs text-emerald-600 dark:text-emerald-400">
                              {remaining} staff available
                            </p>
                          ) : (
                            <p className={cn('mt-0.5 text-xs', alreadyBooked ? 'text-red-700 dark:text-red-300' : 'text-red-400')}>
                              {alreadyBooked ? (ownBooking ? 'Already booked · View' : 'Already booked') : elapsed ? 'Time passed' : slotInfo?.blocked ? 'Blocked' : 'No staff available'}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {errors.slotCode && <p className="mt-2 text-sm text-red-500">{errors.slotCode.message}</p>}
                <BookedSlotDialog booking={openBooking} onClose={() => setOpenBooking(null)} />
              </CardContent>
            </Card>
          </>
        )}

        {/* Step: Review & Confirm */}
        {steps[currentStep]?.key === 'review' && (
          <Card className="rounded-xl border-[#c8c8cd]/50 shadow-sm dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(17,23,30,0.9)_0%,rgba(8,12,18,0.96)_100%)]">
            <CardHeader>
              <CardTitle className="text-lg text-[#1d1d1f] dark:text-slate-100">Review Your Booking</CardTitle>
              <CardDescription className="text-[#6e6e73] dark:text-slate-400">
                Confirm the details below before submitting
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {bookingMode === 'sample' && selectedDesigns.length > 0 && (
                <div className="rounded-2xl border border-[#f5b400]/45 bg-[#fffaf0] p-4 dark:border-[#f5b400]/30 dark:bg-[#f5b400]/[0.07]">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#b77900] dark:text-[#f5b400]">Selected Sample Designs</p>
                      <p className="mt-1 text-sm text-[#6e6e73] dark:text-slate-400">{selectedDesigns.length} project {selectedDesigns.length === 1 ? 'reference' : 'references'}</p>
                    </div>
                    <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-[#f5b400] px-2 text-sm font-bold text-[#291b00]">
                      {selectedDesigns.length}
                    </span>
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {selectedDesigns.map((design) => (
                      <div key={`${design.serviceId}-${design.id}`} className="overflow-hidden rounded-xl border border-[#ead8a7] bg-white/75 dark:border-[#f5b400]/20 dark:bg-black/15">
                        <img src={design.imageUrl} alt={design.name} className="h-28 w-full object-cover" />
                        <div className="p-3">
                          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#b77900] dark:text-[#f5b400]">{design.serviceLabel}</p>
                          <p className="mt-1 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">{design.name}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-4 text-sm font-medium text-[#1d1d1f] dark:text-slate-100">{requestedWork}</p>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#c8c8cd]/50 bg-[#f5f5f7]/30 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#86868b] dark:text-slate-500">Request</p>
                  <p className="mt-1 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">{bookingMode === 'sample' ? 'Existing sample design' : 'Custom made'}</p>
                </div>
                <div className="rounded-xl border border-[#c8c8cd]/50 bg-[#f5f5f7]/30 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#86868b] dark:text-slate-500">Visit Type</p>
                  <p className="mt-1 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">{APPOINTMENT_TYPE_LABELS['office']}</p>
                </div>
                <div className="rounded-xl border border-[#c8c8cd]/50 bg-[#f5f5f7]/30 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#86868b] dark:text-slate-500">Date</p>
                  <p className="mt-1 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                    {selectedDate ? format(new Date(`${selectedDate}T00:00:00`), 'MMMM d, yyyy') : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#c8c8cd]/50 bg-[#f5f5f7]/30 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#86868b] dark:text-slate-500">Time Slot</p>
                  <p className="mt-1 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                    {selectedSlot ? formatSlotTime(selectedSlot) : '—'}
                  </p>
                </div>
                {serviceTypes && serviceTypes.length > 0 && (
                  <div className="rounded-xl border border-[#c8c8cd]/50 bg-[#f5f5f7]/30 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                    <p className="text-xs font-medium uppercase tracking-wider text-[#86868b] dark:text-slate-500">Service Category</p>
                    <p className="mt-1 text-sm font-semibold capitalize text-[#1d1d1f] dark:text-slate-100">
                      {serviceTypes.map(st => st === ServiceType.CUSTOM && serviceTypeCustom ? serviceTypeCustom : st.replace(/_/g, ' ')).join(', ')}
                    </p>
                  </div>
                )}
              </div>

              {notes && (
                <div className="rounded-xl border border-[#c8c8cd]/50 bg-[#f5f5f7]/30 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#86868b] dark:text-slate-500">Notes</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#1d1d1f] dark:text-slate-100">{notes}</p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Navigation Buttons */}
        <div className="flex justify-between gap-4 pt-2">
          {currentStep > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={handleBack}
              className={backButtonClassName}
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back
            </Button>
          )}
          <div className="ml-auto">
            {currentStep < steps.length - 1 ? (
              <Button
                type="button"
                onClick={handleNext}
                disabled={!canProceed}
                className={nextButtonClassName}
              >
                Next
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                onClick={onSubmit}
                disabled={isPending || !hasValidSchedule}
                className={submitButtonClassName}
              >
                {isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle className="mr-2 h-4 w-4" />
                )}
                Book Appointment
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
