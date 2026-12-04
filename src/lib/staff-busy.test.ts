import { describe, expect, it } from 'vitest';
import { HELD_FOR_WAITING_BOOKING_LABEL, staffBusySlotLabel, staffScheduleLine, takenSlotLabel, type StaffBusyReason } from './staff-busy';

// 2026-12-03 (Kendl, Dec 7): a taken time says why instead of only "Staff unavailable".
const kendl: StaffBusyReason = {
  appointmentNumber: 'APT-20261207-0001', type: 'ocular', slotCode: '10:00',
  busyFrom: '8:15 AM', busyUntil: '1:00 PM', needsFrom: '10:45 AM', needsUntil: '4:30 PM', busyFirst: true,
};

// QA 2026-12-04 (Bugoy, Dec 24 with a 9 AM ocular): a short reason naming the clashing visit,
// instead of "Needs …; busy until …" repeated on every taken time.
const bugoy: StaffBusyReason = {
  appointmentNumber: 'APT-20261224-0001', type: 'ocular', slotCode: '09:00',
  busyFrom: '6:45 AM', busyUntil: '12:30 PM', needsFrom: '7:45 AM', needsUntil: '1:30 PM', busyFirst: true,
};

describe('staffBusySlotLabel', () => {
  it('the same time as the other visit', () => {
    expect(staffBusySlotLabel(bugoy, '09:00')).toBe('Same time as the 9:00 AM ocular visit');
  });

  it('after the other visit: not enough time to finish it and get here', () => {
    expect(staffBusySlotLabel(bugoy, '11:00')).toBe('Not enough time after the 9:00 AM ocular visit');
    expect(staffBusySlotLabel(kendl, '13:00')).toBe('Not enough time after the 10:00 AM ocular visit');
  });

  it('before the other visit: this one would still be out when it starts', () => {
    expect(staffBusySlotLabel({ ...kendl, busyFirst: false }, '09:00')).toBe('Not enough time before the 10:00 AM ocular visit');
  });

  it('names a consultation as such', () => {
    expect(staffBusySlotLabel({ ...kendl, type: 'office', slotCode: '14:00', busyFirst: false }, '13:00'))
      .toBe('Not enough time before the 2:00 PM consultation');
  });

  it('an ocular with no site pin takes the day', () => {
    expect(staffBusySlotLabel({ ...kendl, busyFrom: null, busyUntil: null }, '13:00'))
      .toBe('The 10:00 AM ocular visit has no site pin yet (takes the whole day)');
  });

  it('never repeats this visit\'s own busy time', () => {
    expect(staffBusySlotLabel(kendl, '13:00')).not.toContain('Needs');
    expect(staffBusySlotLabel(kendl)).toBe('Not enough time after the 10:00 AM ocular visit');
  });

  it('falls back to "Staff unavailable" when an older server gives no reason', () => {
    expect(staffBusySlotLabel(undefined, '13:00')).toBe('Staff unavailable');
  });
});

describe('takenSlotLabel', () => {
  it('says the time is kept for a customer booking that still needs a sales staff (QA OQ-F1)', () => {
    expect(takenSlotLabel({ heldForWaitingBooking: true })).toBe(HELD_FOR_WAITING_BOOKING_LABEL);
  });

  it('keeps the existing order: customer booked, then blocked, then the staff reason', () => {
    expect(takenSlotLabel({ customerBooked: true, blocked: true, heldForWaitingBooking: true })).toBe('Customer already booked');
    expect(takenSlotLabel({ blocked: true, heldForWaitingBooking: true })).toBe('Blocked');
    expect(takenSlotLabel({ slotCode: '10:00', staffBusy: bugoy })).toBe('Not enough time after the 9:00 AM ocular visit');
    expect(takenSlotLabel({ slotCode: '09:00', staffBusy: bugoy })).toBe('Same time as the 9:00 AM ocular visit');
    expect(takenSlotLabel({})).toBe('Staff unavailable');
  });
});

describe('staffScheduleLine', () => {
  it('an ocular visit: time first, then prep and the trip back if returning to the shop', () => {
    expect(staffScheduleLine({ appointmentNumber: 'APT-20261224-0001', type: 'ocular', slotCode: '09:00', busyFrom: '6:45 AM', busyUntil: '12:30 PM' }))
      .toBe('9:00 AM · Ocular visit APT-20261224-0001 · prep at the shop from 6:45 AM, back ~12:30 PM if returning to the shop');
  });

  it('a consultation is its hour', () => {
    expect(staffScheduleLine({ type: 'office', slotCode: '14:00', busyFrom: '2:00 PM', busyUntil: '3:00 PM' }))
      .toBe('2:00 PM · Consultation · 2:00 PM–3:00 PM');
  });

  it('an ocular with no site pin takes the whole day', () => {
    expect(staffScheduleLine({ appointmentNumber: 'APT-1', type: 'ocular', slotCode: '09:00', busyFrom: null, busyUntil: null }))
      .toBe('9:00 AM · Ocular visit APT-1 · no site pin yet, takes the whole day');
  });
});
