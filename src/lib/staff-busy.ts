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
  /** The new visit's own busy time at this slot (prep at the shop until back); not shown in the list. */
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

function visitName(type: string, slotCode: string) {
  return `the ${slotLabel(slotCode)} ${type === 'ocular' ? 'ocular visit' : 'consultation'}`;
}

/**
 * Short reason under a taken time, naming the clashing schedule: the same time, or not enough time
 * after / before it (travel included). "Staff unavailable" when the server gives none (older API).
 */
export function staffBusySlotLabel(busy: StaffBusyReason | undefined, slotCode?: string): string {
  if (!busy) return 'Staff unavailable';
  const other = visitName(busy.type, busy.slotCode);
  if (!busy.busyFrom || !busy.busyUntil) return `${other.charAt(0).toUpperCase()}${other.slice(1)} has no site pin yet (takes the whole day)`;
  if (slotCode && busy.slotCode === slotCode) return `Same time as ${other}`;
  return busy.busyFirst ? `Not enough time after ${other}` : `Not enough time before ${other}`;
}

/** The staff is free, but the only staff left is needed by a customer booking with no staff yet (QA OQ-F1). */
export const HELD_FOR_WAITING_BOOKING_LABEL = 'Kept for a customer booking that needs a sales staff';

/** Why a time in the Schedule Ocular list can't be picked. */
export function takenSlotLabel(slot: { slotCode?: string; customerBooked?: boolean; blocked?: boolean; heldForWaitingBooking?: boolean; staffBusy?: StaffBusyReason }): string {
  if (slot.customerBooked) return 'Customer already booked';
  if (slot.blocked) return 'Blocked';
  if (slot.heldForWaitingBooking) return HELD_FOR_WAITING_BOOKING_LABEL;
  return staffBusySlotLabel(slot.staffBusy, slot.slotCode);
}

/**
 * "9:00 AM · Ocular visit APT-… · prep at the shop from 6:45 AM, back ~12:30 PM if returning to the shop".
 * The time comes first; "if returning" because from one ocular site the staff may go straight to the next.
 */
export function staffScheduleLine(entry: StaffScheduleEntry): string {
  const ocular = entry.type === 'ocular';
  const what = `${slotLabel(entry.slotCode)} · ${ocular ? 'Ocular visit' : 'Consultation'}${entry.appointmentNumber ? ` ${entry.appointmentNumber}` : ''}`;
  if (!entry.busyFrom || !entry.busyUntil) return `${what} · no site pin yet, takes the whole day`;
  return ocular
    ? `${what} · prep at the shop from ${entry.busyFrom}, back ~${entry.busyUntil} if returning to the shop`
    : `${what} · ${entry.busyFrom}–${entry.busyUntil}`;
}
