import { describe, expect, it } from 'vitest';
import {
  addWorkingDays,
  formatManilaToday,
  formatWorkDurationDate,
  previewTargetFinish,
  weeksDurationText,
  weeksFromDuration,
} from './work-duration';

// Thu, Dec 3, 2026, 10:00 AM Manila.
const dec3 = new Date('2026-12-03T02:00:00Z');
const show = (date: Date | null) => (date ? formatWorkDurationDate(date) : null);

describe('work duration target date', () => {
  it('1 week from Dec 3 is Dec 10', () => {
    expect(show(previewTargetFinish('1', 'weeks', '', dec3))).toBe('Thu, Dec 10, 2026');
    expect(show(previewTargetFinish('2', 'weeks', '', dec3))).toBe('Thu, Dec 17, 2026');
  });

  it('days count Monday to Saturday from the next day (3 days from Dec 3 is Dec 7, 6 days is Dec 10)', () => {
    expect(show(previewTargetFinish('3', 'days', '', dec3))).toBe('Mon, Dec 7, 2026');
    expect(show(previewTargetFinish('6', 'days', '', dec3))).toBe('Thu, Dec 10, 2026');
    // A Saturday start skips Sunday.
    expect(show(addWorkingDays(new Date('2026-12-05T02:00:00Z'), 1))).toBe('Mon, Dec 7, 2026');
  });

  it('uses the Manila calendar date near midnight', () => {
    // 11:30 PM Dec 2 UTC is already Dec 3 in Manila.
    expect(formatManilaToday(new Date('2026-12-02T23:30:00Z'))).toBe('Thu, Dec 3, 2026');
  });

  it('a blank field uses the suggested duration like the server (upper end of a range)', () => {
    expect(show(previewTargetFinish('', 'days', '2-3 Weeks', dec3))).toBe('Thu, Dec 24, 2026');
    expect(show(previewTargetFinish('', 'weeks', '10 working days', dec3))).toBe('Tue, Dec 15, 2026');
    expect(previewTargetFinish('', 'days', 'To confirm', dec3)).toBeNull();
    expect(previewTargetFinish('0', 'weeks', '2-3 Weeks', dec3)).toBeNull();
  });

  it('reads and writes the weeks text saved on the quotation', () => {
    expect(weeksDurationText(1)).toBe('1 Week');
    expect(weeksDurationText(3)).toBe('3 Weeks');
    expect(weeksFromDuration('1 Week')).toBe(1);
    expect(weeksFromDuration(' 4 weeks ')).toBe(4);
    expect(weeksFromDuration('2-3 Weeks')).toBeNull();
    expect(weeksFromDuration('10 working days')).toBeNull();
    expect(weeksFromDuration(undefined)).toBeNull();
  });
});
