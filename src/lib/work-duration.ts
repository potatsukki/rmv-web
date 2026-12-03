/**
 * Engineer work duration: Days are working days (Monday to Saturday), Weeks are 7 calendar days
 * each. Mirrors the server's target finish date (rmv-server projects/target-finish.ts), which
 * counts from the day fabrication starts on the Manila calendar.
 */
export type WorkDurationUnit = 'days' | 'weeks';

const MANILA_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});
const DISPLAY_DATE = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
});

/** The Manila calendar date of `date`, as UTC midnight. */
function manilaDay(date: Date) {
  const [year, month, day] = MANILA_DATE.format(date).split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day));
}

/** `days` working days after `start` (Sundays skipped; day 1 is the next working day). */
export function addWorkingDays(start: Date, days: number) {
  const cursor = manilaDay(start);
  let counted = 0;
  while (counted < days) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (cursor.getUTCDay() !== 0) counted += 1;
  }
  return cursor;
}

export function addWeeks(start: Date, weeks: number) {
  const cursor = manilaDay(start);
  cursor.setUTCDate(cursor.getUTCDate() + weeks * 7);
  return cursor;
}

/** "1 Week" / "3 weeks" → 1 / 3. Ranges and other text → null. */
export function weeksFromDuration(text?: string | null) {
  const match = text?.trim().match(/^(\d+)\s*(?:weeks?|wks?)$/i);
  const weeks = match ? Number(match[1]) : NaN;
  return Number.isSafeInteger(weeks) && weeks > 0 ? weeks : null;
}

export function weeksDurationText(weeks: number) {
  return `${weeks} ${weeks === 1 ? 'Week' : 'Weeks'}`;
}

/** Same reading as the server for a blank field: "N working days", or weeks (a range uses its upper end). */
function suggestedTarget(suggested: string, start: Date) {
  const working = suggested.trim().match(/^(\d+)\s+working\s+days?$/i);
  if (working) return addWorkingDays(start, Number(working[1]));
  const range = suggested.trim().match(/^(\d+)(?:\s*[-–—]\s*(\d+))?\s*(?:weeks?|wks?)$/i);
  if (!range) return null;
  const weeks = Number(range[2] ?? range[1]);
  return weeks > 0 ? addWeeks(start, weeks) : null;
}

/** Target finish date if fabrication started on `start`; null when it cannot be worked out. */
export function previewTargetFinish(
  count: string,
  unit: WorkDurationUnit,
  suggested: string,
  start = new Date(),
) {
  const value = Number(count);
  if (count.trim() && Number.isSafeInteger(value) && value > 0) {
    return unit === 'weeks' ? addWeeks(start, value) : addWorkingDays(start, value);
  }
  return count.trim() ? null : suggestedTarget(suggested, start);
}

/** e.g. "Thu, Dec 10, 2026" (dates from this module are Manila calendar days at UTC midnight). */
export function formatWorkDurationDate(date: Date) {
  return DISPLAY_DATE.format(date);
}

/** "e.g. Thu, Dec 3, 2026" for the start date used by the preview. */
export function formatManilaToday(now = new Date()) {
  return formatWorkDurationDate(manilaDay(now));
}
