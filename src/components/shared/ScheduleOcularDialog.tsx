import { lazy, Suspense, useEffect, useState } from 'react';
import { CalendarDays, Car, Loader2, UserRound } from 'lucide-react';
import toast from 'react-hot-toast';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAvailableDays, useAvailableSlots } from '@/hooks/useAppointments';
import { useScheduleProjectOcular } from '@/hooks/useProjects';
import { fetchOcularFeePreview, type MapPoint, type OcularFeePreview } from '@/lib/maps';
import { cn, extractErrorMessage } from '@/lib/utils';
import { conflictForSelection, getCustomerScheduleConflict, type CustomerScheduleConflict } from '@/lib/schedule-conflict';
import { staffScheduleLine, takenSlotLabel } from '@/lib/staff-busy';
import { ScheduleConflictAlert } from '@/components/shared/ScheduleConflictAlert';
import { MIN_BOOKING_LEAD_DAYS, OCULAR_MIN_DAYS_AFTER_CONSULTATION } from '@/lib/constants';

const LazyLocationPicker = lazy(() =>
  import('@/components/maps/LocationPicker').then((module) => ({ default: module.LocationPicker })),
);
const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

export function formatSlotTime(slot: string) {
  const [hour = 0, minute = 0] = slot.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

/** "45 min", "1 hr 20 min", "2 hr". */
export function formatTravelDuration(minutes: number) {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/*
 * Travel time, prep, leave and back times are NOT computed here: the server sends them
 * (OcularSchedule from scheduling/travel-time.ts) so every screen and every availability check agree.
 */

/** Today's date (yyyy-MM-dd) in Asia/Manila, whatever the browser's time zone. */
function manilaToday(now: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Asia/Manila yyyy-MM-dd for today + `days`. */
export function localDateAfter(days: number, now: Date = new Date()) {
  return dateAfter(manilaToday(now), days);
}

/**
 * Earliest ocular date: the advance-booking lead from today (Manila), and at least
 * OCULAR_MIN_DAYS_AFTER_CONSULTATION days after the consultation's booked date (same rule as the server).
 */
export function ocularMinDate(consultationDate: string | undefined, now: Date = new Date()) {
  const leadMinDate = localDateAfter(MIN_BOOKING_LEAD_DAYS, now);
  const consultationMinDate = consultationDate
    ? dateAfter(consultationDate.slice(0, 10), OCULAR_MIN_DAYS_AFTER_CONSULTATION)
    : '';
  return {
    consultationDay: consultationDate ? consultationDate.slice(0, 10) : '',
    consultationMinDate,
    minDate: consultationMinDate > leadMinDate ? consultationMinDate : leadMinDate,
  };
}

/** yyyy-MM-dd `days` after a yyyy-MM-dd date. */
function dateAfter(dateStr: string, days: number) {
  const [year = 0, month = 1, day = 1] = dateStr.slice(0, 10).split('-').map(Number);
  const date = new Date(year, month - 1, day + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** yyyy-MM-dd → local Date (midnight). */
function ymdToDate(dateStr: string) {
  const [year = 0, month = 1, day = 1] = dateStr.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** Local Date → yyyy-MM-dd. */
function dateToYmd(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatLongDate(dateStr: string) {
  const [year = 0, month = 1, day = 1] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

interface ScheduleOcularDialogProps {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Consultation date (yyyy-MM-dd); the ocular must be at least 3 days after it. */
  consultationDate?: string;
  /** The project's sales staff: the one who handled the customer always takes the ocular visit. */
  salesStaffId?: string;
  salesStaffName?: string;
}

/** Sales staff schedules the ocular visit agreed face-to-face with the customer. */
export function ScheduleOcularDialog({ projectId, open, onOpenChange, consultationDate, salesStaffId, salesStaffName }: ScheduleOcularDialogProps) {
  const scheduleOcular = useScheduleProjectOcular();
  const { consultationDay, consultationMinDate, minDate } = ocularMinDate(consultationDate);
  const staffName = salesStaffName?.trim() || 'The project sales staff';
  const [date, setDate] = useState('');
  const [slotCode, setSlotCode] = useState('');
  const [sitePin, setSitePin] = useState<MapPoint | null>(null);
  const [siteAddress, setSiteAddress] = useState('');
  const [feePreview, setFee] = useState<OcularFeePreview | null>(null);
  const [feePinKey, setFeePinKey] = useState('');
  const pinKey = sitePin ? `${sitePin.lat},${sitePin.lng}` : '';
  const fee = pinKey === feePinKey ? feePreview : null;
  const [feeLoading, setFeeLoading] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);
  // The customer's own appointment at the chosen time; shown until the date or time changes.
  const [scheduleConflict, setScheduleConflict] = useState<CustomerScheduleConflict | null>(null);
  const visibleConflict = conflictForSelection(scheduleConflict, date, slotCode);
  // Order: pin the site, then the date, then the time. With the pinned site's route the staff is
  // only busy from preparing at the shop until back (travel + traffic allowance + 1.5 hr on site),
  // so a day with other schedules can still take the visit.
  // The pin goes along so the server can chain this visit with the staff's other oculars that day.
  const route = fee
    ? { travelMinutes: Math.ceil(fee.route.durationMinutes), distanceKm: fee.route.distanceKm, siteLat: sitePin?.lat, siteLng: sitePin?.lng }
    : undefined;
  const routeReady = Boolean(route) && !feeLoading;
  // Only times when the project's own sales staff and its customer are both free are offered.
  const slots = useAvailableSlots(open && routeReady ? date : '', 'ocular', { route, salesStaffId, projectId });
  // Calendar colors for the shown month, from the same availability: red = no free time, yellow = others taken.
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => minDate.slice(0, 7));
  const days = useAvailableDays(calendarMonth, 'ocular', { route, salesStaffId, projectId, enabled: open && routeReady && calendarOpen });
  const monthDays = days.data?.month === calendarMonth ? days.data.days : [];
  const dayStatus = new Map(monthDays.map((day) => [day.date, day.status]));
  const fullDays = monthDays.filter((day) => day.status === 'full').map((day) => ymdToDate(day.date));
  const partialDays = monthDays.filter((day) => day.status === 'partial').map((day) => ymdToDate(day.date));
  // The server's schedule for the picked time (prep, leave, measuring, back), and any one of them for the traffic note.
  const selectedSchedule = slotCode ? fee?.ocularSchedules?.[slotCode] : undefined;
  const anySchedule = fee?.ocularSchedules ? Object.values(fee.ocularSchedules)[0] : undefined;

  useEffect(() => {
    setFee(null);
    setFeeError(null);
    setFeeLoading(Boolean(sitePin));
    if (!sitePin) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setFeeLoading(true);
      setFeeError(null);
      try {
        const preview = await fetchOcularFeePreview(sitePin);
        if (!cancelled) {
          setFee(preview);
          setFeePinKey(pinKey);
        }
      } catch (error) {
        if (!cancelled) {
          setFee(null);
          setFeeError(extractErrorMessage(error, 'Unable to calculate the route to this location. Select a reachable location on mainland Luzon.'));
        }
      } finally {
        if (!cancelled) setFeeLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sitePin?.lat, sitePin?.lng]);

  // A new pin changes the visit's busy time: drop a date or time that no longer fits.
  const slotList = slots.data?.slots;
  // The dropdown lists the free times first, then the taken ones with a short reason.
  const freeSlots = (slotList ?? []).filter((slot) => slot.available);
  const takenSlots = (slotList ?? []).filter((slot) => !slot.available);
  useEffect(() => {
    if (!slotCode || !slotList || slots.isFetching) return;
    if (!slotList.find((slot) => slot.slotCode === slotCode)?.available) setSlotCode('');
  }, [slotList, slotCode, slots.isFetching]);
  const chosenDayStatus = date ? dayStatus.get(date) : undefined;
  useEffect(() => {
    if (days.isFetching) return;
    if (chosenDayStatus === 'full' || chosenDayStatus === 'closed') {
      setDate('');
      setSlotCode('');
    }
  }, [chosenDayStatus, days.isFetching]);

  async function handleSchedule() {
    if (!sitePin) {
      toast.error('Pin the project site location first.');
      return;
    }
    if (!date || !slotCode) {
      toast.error('Select the ocular visit date and time.');
      return;
    }
    if (date < minDate) {
      toast.error(consultationMinDate
        ? `The ocular visit must be at least ${OCULAR_MIN_DAYS_AFTER_CONSULTATION} days after the consultation on ${formatLongDate(consultationDay)}. Choose ${formatLongDate(minDate)} or later.`
        : `Choose ${formatLongDate(minDate)} or later.`);
      return;
    }
    if (!routeReady || slots.isFetching || slots.isError || !slots.data?.slots.find((slot) => slot.slotCode === slotCode)?.available) {
      toast.error('Select an available ocular visit time.');
      return;
    }
    try {
      await scheduleOcular.mutateAsync({
        id: projectId,
        date,
        slotCode,
        customerLocation: sitePin,
        formattedAddress: siteAddress || undefined,
      });
      toast.success('Ocular visit scheduled.');
      onOpenChange(false);
    } catch (error) {
      setScheduleConflict(getCustomerScheduleConflict(error));
      toast.error(extractErrorMessage(error, 'Failed to schedule the ocular visit.'));
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !scheduleOcular.isPending && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Schedule Ocular Visit</DialogTitle>
          <DialogDescription>Pin the project site, then choose the date and time agreed with the customer.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-3 sm:col-span-2">
            <div>
              <Label>1. Project Site Map Pin</Label>
              <p className="mt-1 text-xs text-muted-foreground">Pin the project site first: search, use the current location, or tap the map. The date and time open after the travel time is calculated.</p>
            </div>
            {open && (
              <Suspense fallback={<div className="flex min-h-56 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>}>
                <LazyLocationPicker
                  value={sitePin}
                  address={siteAddress}
                  onChange={(nextLocation, nextAddress) => {
                    if (nextLocation?.lat !== sitePin?.lat || nextLocation?.lng !== sitePin?.lng) setSlotCode('');
                    setSitePin(nextLocation);
                    setSiteAddress(nextAddress || '');
                  }}
                />
              </Suspense>
            )}
            {siteAddress && (
              <div className="rounded-lg border bg-background p-3">
                <p className="text-xs font-medium text-muted-foreground">Project site address</p>
                <p className="mt-1 break-words text-sm">{siteAddress}</p>
              </div>
            )}
            {(feeLoading || (sitePin && !fee && !feeError)) && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Calculating travel time and visit fee…</p>
            )}
            {feeError && <p className="text-sm text-destructive">{feeError}</p>}
            {fee && !feeLoading && (
              <>
                <div className="rounded-lg border bg-background p-3 text-sm">
                  <p className="flex items-center gap-2 font-semibold">
                    <Car className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Travel time: ~{fee.travelLabel ?? formatTravelDuration(fee.route.durationMinutes)} from the company ({fee.route.distanceKm.toFixed(1)} km)
                  </p>
                  {anySchedule && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {anySchedule.nearShop
                        ? 'Near the shop: no traffic allowance added.'
                        : `Includes ${formatTravelDuration(anySchedule.trafficMinutes)} for traffic each way (the route estimate has no live traffic).`}
                    </p>
                  )}
                </div>
                <div className="rounded-lg border bg-background p-3 text-sm">
                  <p className="font-semibold">
                    Ocular Visit Fee: {fee.fee.isWithinNCR ? 'FREE (within Metro Manila)' : peso.format(fee.fee.total)}
                  </p>
                  {!fee.fee.isWithinNCR && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      The customer pays this fee from their appointment page. ₱{fee.fee.baseFee} covers the first {fee.fee.baseCoveredKm} km, then ₱{fee.fee.perKmRate}/km. {fee.fee.tollNote || 'Toll fees are shouldered by RMV.'}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label>Ocular Staff</Label>
            <div className="flex items-center gap-3 rounded-lg border bg-background p-3">
              <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="text-sm font-medium">{salesStaffName?.trim() || 'Project sales staff'}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              The sales staff who handled this project takes the ocular visit. They can still take it on a day with other schedules, as long as the times don&apos;t clash (15 min prep, travel, traffic allowance and 1.5 hr on site). From one ocular site they can go straight to the next.
            </p>
            <p className="text-xs text-muted-foreground">
              Can't make it? Ask an Appointment Agent to reassign the ocular visit to another sales staff.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="schedule-ocular-date">2. Ocular Visit Date</Label>
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger asChild>
                <Button
                  id="schedule-ocular-date"
                  type="button"
                  variant="outline"
                  disabled={!routeReady}
                  className={cn('h-11 w-full justify-between font-normal', !date && 'text-muted-foreground')}
                >
                  {date ? formatLongDate(date) : routeReady ? 'Select a date' : 'Pin the site first'}
                  <CalendarDays className="h-4 w-4 opacity-70" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={date ? ymdToDate(date) : undefined}
                  onSelect={(day) => {
                    if (!day) return;
                    setDate(dateToYmd(day));
                    setSlotCode('');
                    setCalendarOpen(false);
                  }}
                  month={ymdToDate(`${calendarMonth}-01`)}
                  onMonthChange={(next) => setCalendarMonth(dateToYmd(next).slice(0, 7))}
                  startMonth={ymdToDate(`${minDate.slice(0, 7)}-01`)}
                  disabled={(day) => {
                    const ymd = dateToYmd(day);
                    const status = dayStatus.get(ymd);
                    return ymd < minDate || status === 'closed' || status === 'full';
                  }}
                  modifiers={{ full: fullDays, partial: partialDays }}
                  modifiersClassNames={{
                    full: '!opacity-100 [&>button]:bg-red-500/15 [&>button]:text-red-600 dark:[&>button]:text-red-400',
                    partial: '[&>button]:bg-amber-400/20 [&>button]:text-amber-700 dark:[&>button]:text-amber-300',
                  }}
                />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-red-500" />Fully booked</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />Has other schedules</span>
                  {days.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Checking days" />}
                </div>
                {days.isError && <p className="px-3 pb-2 text-xs text-destructive">Unable to check calendar days. Select a date to check its times.</p>}
              </PopoverContent>
            </Popover>
            {consultationMinDate && (
              <p className="text-xs text-muted-foreground">
                Earliest date: {formatLongDate(minDate)} (at least {OCULAR_MIN_DAYS_AFTER_CONSULTATION} days after the consultation on {formatLongDate(consultationDay)})
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="schedule-ocular-slot">3. Time Slot</Label>
            <Select value={slotCode} onValueChange={setSlotCode} disabled={!routeReady || !date || slots.isFetching || slots.isError}>
              <SelectTrigger id="schedule-ocular-slot" className="h-11">
                <SelectValue
                  placeholder={!routeReady ? 'Pin the site first' : !date ? 'Select a date first' : slots.isLoading ? 'Checking slots…' : 'Select an available time'}
                />
              </SelectTrigger>
              {/* Free times first, then taken times with a short reason below each; keep the list on a phone screen (it wraps). */}
              <SelectContent className="max-w-[calc(100vw-2rem)]">
                {freeSlots.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Available</SelectLabel>
                    {freeSlots.map((slot) => (
                      <SelectItem key={slot.slotCode} value={slot.slotCode}>{formatSlotTime(slot.slotCode)}</SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {freeSlots.length > 0 && takenSlots.length > 0 && <SelectSeparator />}
                {takenSlots.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Not available</SelectLabel>
                    {takenSlots.map((slot) => (
                      <SelectItem key={slot.slotCode} value={slot.slotCode} disabled>
                        {formatSlotTime(slot.slotCode)}
                        <span className="block text-xs">{takenSlotLabel(slot)}</span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {routeReady && date && !slots.isFetching && !slots.isError && slots.data && (
              <p className="text-xs text-muted-foreground">{slots.data.slots.filter((slot) => slot.available).length} of {slots.data.slots.length} times available. Travel and existing schedules are included.</p>
            )}
            {routeReady && date && !slots.isFetching && slots.data?.slots.some((slot) => slot.staffBusy) && (
              <p className="text-xs text-muted-foreground">After an ocular visit, {staffName} can go straight to the next site without going back to the shop.</p>
            )}
            {date && slots.isError && <p className="text-xs text-destructive">{extractErrorMessage(slots.error, 'Unable to load slots for this date.')}</p>}
            {date && !slots.isLoading && slots.data?.slots.every((slot) => !slot.available) && (
              <p className="text-xs text-destructive">
                No free time on this date for {staffName} and the customer. Choose another date.
              </p>
            )}
          </div>
          {routeReady && date && !slots.isFetching && !slots.isError && Boolean(slots.data?.staffSchedule?.length) && (
            <div className="rounded-lg border bg-background p-3 text-sm sm:col-span-2">
              <p className="text-xs font-medium">{staffName}&apos;s other schedules on {formatLongDate(date)}:</p>
              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                {slots.data?.staffSchedule?.map((entry) => (
                  <li key={`${entry.appointmentNumber ?? ''}-${entry.slotCode}-${entry.type}`}>{staffScheduleLine(entry)}</li>
                ))}
              </ul>
            </div>
          )}
          {visibleConflict && <ScheduleConflictAlert conflict={visibleConflict} className="sm:col-span-2" />}

          {selectedSchedule && (
            <div className="rounded-lg border bg-background p-3 text-sm sm:col-span-2">
              <p className="text-xs font-medium">{staffName}&apos;s schedule:</p>
              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                <li>Prepare at the shop from {selectedSchedule.prepFrom} ({selectedSchedule.prepMinutes} min)</li>
                <li>Leave the shop by {selectedSchedule.leaveAt}</li>
                <li>Measuring {selectedSchedule.onSiteStart}–{selectedSchedule.onSiteEnd} ({formatTravelDuration(selectedSchedule.siteMinutes)})</li>
                <li>Back at the shop around {selectedSchedule.backAt}</li>
              </ul>
              {selectedSchedule.endsAfterWorkday && (
                <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                  The staff gets back after 5:00 PM. Choose an earlier time if possible.
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={scheduleOcular.isPending}>Cancel</Button>
          <Button type="button" onClick={handleSchedule} disabled={scheduleOcular.isPending || !routeReady || !date || !slotCode || slots.isFetching || slots.isError || !slots.data?.slots.some((slot) => slot.slotCode === slotCode && slot.available)}>
            {scheduleOcular.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Schedule Ocular Visit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
