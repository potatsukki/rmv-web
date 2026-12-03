/**
 * Why one sales staff member can't take a time (GET /appointments/slots with salesStaffId).
 * Times come from the server's staffBusyWindow; the web only words them.
 */
export interface StaffBusyReason {
  appointmentNumber?: string;
  type: string;
  slotCode: string;
  /** The clashing appointment's busy time; null when it takes the whole day (ocular with no site pin). */
  busyFrom: string | null;
  busyUntil: string | null;
  /** The new visit's own busy time at this slot (prep at the shop until back). */
  needsFrom: string | null;
  needsUntil: string | null;
  /** The other appointment starts first, so the staff is not back yet when this visit needs them. */
  busyFirst: boolean;
}

/** One of the staff member's own schedules on the chosen date. */
export interface StaffScheduleEntry {
  appointmentNumber?: string;
  type: string;
  slotCode: string;
  busyFrom: string | null;
  busyUntil: string | null;
}

function slotLabel(slotCode: string) {
  const [hour = 0, minute = 0] = slotCode.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

/** Short reason after a taken time; "Staff unavailable" when the server gives none (older API). */
export function staffBusySlotLabel(busy: StaffBusyReason | undefined): string {
  if (!busy) return 'Staff unavailable';
  if (!busy.busyFrom || !busy.busyUntil) return 'Ocular with no site pin takes the day';
  const needs = busy.needsFrom && busy.needsUntil ? `Needs ${busy.needsFrom}–${busy.needsUntil}; ` : '';
  return busy.busyFirst ? `${needs}busy until ${busy.busyUntil}` : `${needs}busy from ${busy.busyFrom}`;
}

/** The staff is free, but the only staff left is needed by a customer booking with no staff yet (QA OQ-F1). */
export const HELD_FOR_WAITING_BOOKING_LABEL = 'Kept for a customer booking that needs a sales staff';

/** Why a time in the Schedule Ocular list can't be picked. */
export function takenSlotLabel(slot: { customerBooked?: boolean; blocked?: boolean; heldForWaitingBooking?: boolean; staffBusy?: StaffBusyReason }): string {
  if (slot.customerBooked) return 'Customer already booked';
  if (slot.blocked) return 'Blocked';
  if (slot.heldForWaitingBooking) return HELD_FOR_WAITING_BOOKING_LABEL;
  return staffBusySlotLabel(slot.staffBusy);
}

/** "Ocular visit APT-… at 10:00 AM: busy 8:15 AM–1:00 PM (prep and travel included)". */
export function staffScheduleLine(entry: StaffScheduleEntry): string {
  const ocular = entry.type === 'ocular';
  const what = `${ocular ? 'Ocular visit' : 'Consultation'}${entry.appointmentNumber ? ` ${entry.appointmentNumber}` : ''} at ${slotLabel(entry.slotCode)}`;
  if (!entry.busyFrom || !entry.busyUntil) return `${what}: no site pin yet, takes the whole day`;
  return `${what}: busy ${entry.busyFrom}–${entry.busyUntil}${ocular ? ' (prep and travel included)' : ''}`;
}
