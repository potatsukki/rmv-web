import { describe, expect, it } from 'vitest';
import { consultationClosedAtLabel, getAutoNoShowAt, getAutoNoShowNotice, getNextConsultationAttendanceBoundary, getNoShowAvailability } from './consultation-attendance';
import {
  AppointmentAttendanceStatus,
  AppointmentStatus,
} from './constants';

const consultation = {
  type: 'office',
  status: AppointmentStatus.CONFIRMED,
  date: '2026-09-10',
  slotCode: '09:00',
  attendanceStatus: AppointmentAttendanceStatus.SCHEDULED,
};

describe('getNextConsultationAttendanceBoundary', () => {
  it('uses the Philippine-time slot start before the consultation begins', () => {
    expect(getNextConsultationAttendanceBoundary(
      consultation,
      new Date('2026-09-10T00:30:00.000Z'),
    )).toEqual(new Date('2026-09-10T01:00:00.000Z'));
  });

  it('stops scheduling refreshes once the consultation is in progress', () => {
    expect(getNextConsultationAttendanceBoundary(
      { ...consultation, attendanceStatus: AppointmentAttendanceStatus.IN_PROGRESS },
      new Date('2026-09-10T03:30:00.000Z'),
    )).toBeUndefined();
  });

  it('does not schedule automatic refreshes for terminal or unconfirmed attendance', () => {
    expect(getNextConsultationAttendanceBoundary({
      ...consultation,
      attendanceStatus: AppointmentAttendanceStatus.COMPLETED,
    })).toBeUndefined();
    expect(getNextConsultationAttendanceBoundary({
      ...consultation,
      status: AppointmentStatus.REQUESTED,
    })).toBeUndefined();
  });
});

describe('getNoShowAvailability (from the scheduled time, later days too)', () => {
  // A 10:00 AM appointment on Nov 15, 2026 (Manila is UTC+8).
  const at = (manilaTime: string, day = '2026-11-15') => new Date(`${day}T${manilaTime}:00+08:00`);
  const check = (now: Date) => getNoShowAvailability('2026-11-15', '10:00', now);

  it('is disabled before the scheduled time, with when it opens', () => {
    expect(check(at('08:00'))).toEqual({ allowed: false, hint: 'Available on Nov 15 from 10:00 AM', opensAt: at('10:00') });
    expect(check(at('09:59')).allowed).toBe(false);
    expect(check(at('10:30', '2026-11-14'))).toMatchObject({ allowed: false, hint: 'Available on Nov 15 from 10:00 AM' });
  });

  it('is allowed from 10:00 AM, inside the 15-minute grace period too', () => {
    expect(check(at('10:00'))).toEqual({ allowed: true });
    expect(check(at('10:05'))).toEqual({ allowed: true });
    expect(check(at('23:59'))).toEqual({ allowed: true });
  });

  it('stays allowed after the appointment date (QA 2026-12-04: a consultation left open without a check-in)', () => {
    expect(check(at('09:00', '2026-11-16'))).toEqual({ allowed: true });
  });

  it('uses the Manila time, whatever the browser time zone', () => {
    expect(check(new Date('2026-11-15T01:59:00Z')).allowed).toBe(false);
    expect(check(new Date('2026-11-15T02:00:00Z')).allowed).toBe(true);
  });
});

describe('getAutoNoShowAt', () => {
  it('is 15 minutes after the scheduled time (Manila)', () => {
    expect(getAutoNoShowAt('2026-11-15', '10:00')).toEqual(new Date('2026-11-15T10:15:00+08:00'));
    expect(getAutoNoShowAt('2026-11-15', undefined)).toBeUndefined();
  });
});

describe('getAutoNoShowNotice (automatic No Show 15 minutes after the scheduled time)', () => {
  const at = (manilaTime: string, day = '2026-11-15') => new Date(`${day}T${manilaTime}:00+08:00`);
  const notice = (now: Date) => getAutoNoShowNotice('2026-11-15', '10:00', now);

  it('tells staff the check-in deadline, with the date when it is not today', () => {
    expect(notice(at('09:30'))).toBe('Check in the customer by 10:15 AM. After that, the system marks this consultation as No Show automatically.');
    expect(notice(at('09:30', '2026-11-14'))).toContain('by 10:15 AM on Nov 15');
  });

  it('says the grace period has passed once it is 10:15 AM', () => {
    expect(notice(at('10:16'))).toContain('grace period has passed');
  });

  it('shows nothing after the appointment date', () => {
    expect(notice(at('09:00', '2026-11-16'))).toBeUndefined();
  });
});

describe('consultationClosedAtLabel (what the consultationCompletedAt time means)', () => {
  it('labels the time a consultation was closed as No Show, never as Marked Present', () => {
    expect(consultationClosedAtLabel(AppointmentAttendanceStatus.NO_SHOW)).toEqual({
      label: 'Marked No Show',
      hint: 'When the consultation was closed as No Show',
    });
  });

  it('keeps Marked Present for every other outcome (Customer Declined is unchanged)', () => {
    for (const status of [
      AppointmentAttendanceStatus.COMPLETED,
      AppointmentAttendanceStatus.CUSTOMER_DECLINED,
      undefined,
    ]) {
      expect(consultationClosedAtLabel(status)).toEqual({
        label: 'Marked Present',
        hint: 'Set when the consultation report is submitted',
      });
    }
  });
});
