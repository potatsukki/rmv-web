import { describe, expect, it } from 'vitest';
import { HELD_FOR_WAITING_BOOKING_LABEL, staffBusySlotLabel, staffScheduleLine, takenSlotLabel, type StaffBusyReason } from './staff-busy';

// 2026-12-03 (Kendl, Dec 7): a taken time says why instead of only "Staff unavailable".
const kendl: StaffBusyReason = {
  appointmentNumber: 'APT-20261207-0001', type: 'ocular', slotCode: '10:00',
  busyFrom: '8:15 AM', busyUntil: '1:00 PM', needsFrom: '10:45 AM', needsUntil: '4:30 PM', busyFirst: true,
};

describe('staffBusySlotLabel', () => {
  it('1 PM at a far site: needs the staff from 10:45 AM, but they are busy until 1:00 PM', () => {
    expect(staffBusySlotLabel(kendl)).toBe('Needs 10:45 AM–4:30 PM; busy until 1:00 PM');
  });

  it('9 AM: this visit would still be out when the other one starts', () => {
    expect(staffBusySlotLabel({ ...kendl, needsFrom: '6:45 AM', needsUntil: '12:30 PM', busyFirst: false }))
      .toBe('Needs 6:45 AM–12:30 PM; busy from 8:15 AM');
  });

  it('an ocular with no site pin takes the day', () => {
    expect(staffBusySlotLabel({ ...kendl, busyFrom: null, busyUntil: null })).toBe('Ocular with no site pin takes the day');
  });

  it('without its own busy time, names only the other one', () => {
    expect(staffBusySlotLabel({ ...kendl, needsFrom: null, needsUntil: null })).toBe('busy until 1:00 PM');
  });

  it('falls back to "Staff unavailable" when an older server gives no reason', () => {
    expect(staffBusySlotLabel(undefined)).toBe('Staff unavailable');
  });
});

describe('takenSlotLabel', () => {
  it('says the time is kept for a customer booking that still needs a sales staff (QA OQ-F1)', () => {
    expect(takenSlotLabel({ heldForWaitingBooking: true })).toBe(HELD_FOR_WAITING_BOOKING_LABEL);
  });

  it('keeps the existing order: customer booked, then blocked, then the staff reason', () => {
    expect(takenSlotLabel({ customerBooked: true, blocked: true, heldForWaitingBooking: true })).toBe('Customer already booked');
    expect(takenSlotLabel({ blocked: true, heldForWaitingBooking: true })).toBe('Blocked');
    expect(takenSlotLabel({ staffBusy: kendl })).toBe('Needs 10:45 AM–4:30 PM; busy until 1:00 PM');
    expect(takenSlotLabel({})).toBe('Staff unavailable');
  });
});

describe('staffScheduleLine', () => {
  it('an ocular visit includes prep and travel', () => {
    expect(staffScheduleLine({ appointmentNumber: 'APT-20261207-0001', type: 'ocular', slotCode: '10:00', busyFrom: '8:15 AM', busyUntil: '1:00 PM' }))
      .toBe('Ocular visit APT-20261207-0001 at 10:00 AM: busy 8:15 AM–1:00 PM (prep and travel included)');
  });

  it('a consultation is its hour', () => {
    expect(staffScheduleLine({ type: 'office', slotCode: '14:00', busyFrom: '2:00 PM', busyUntil: '3:00 PM' }))
      .toBe('Consultation at 2:00 PM: busy 2:00 PM–3:00 PM');
  });

  it('an ocular with no site pin takes the whole day', () => {
    expect(staffScheduleLine({ appointmentNumber: 'APT-1', type: 'ocular', slotCode: '09:00', busyFrom: null, busyUntil: null }))
      .toBe('Ocular visit APT-1 at 9:00 AM: no site pin yet, takes the whole day');
  });
});
