import { toArabicDigits } from '@/lib/format';

const CAIRO_TIME_ZONE = 'Africa/Cairo';

const cairoFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CAIRO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const dayLabelFormatter = new Intl.DateTimeFormat('ar-EG', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const monthLabelFormatter = new Intl.DateTimeFormat('ar-EG', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});

const monthNameFormatter = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  timeZone: 'UTC',
  month: 'long',
});

const dayMonthFormatter = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
});

interface CairoParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const pad2 = (value: number) => String(value).padStart(2, '0');

function cairoParts(timestamp: number): CairoParts {
  const values: Record<string, string> = {};
  for (const part of cairoFormatter.formatToParts(timestamp)) {
    values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
  };
}

export function cairoDateKey(timestamp: number): string {
  const { year, month, day } = cairoParts(timestamp);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function cairoMonthKey(timestamp: number): string {
  return cairoDateKey(timestamp).slice(0, 7);
}

export function wallTimeToMs(dateKey: string, hour: number, minute: number): number {
  const wallTime = `${dateKey}T${pad2(hour)}:${pad2(minute)}:00`;
  const candidates = ['+02:00', '+03:00'].map((offset) => Date.parse(`${wallTime}${offset}`));
  const match = candidates.find((timestamp) => {
    const parts = cairoParts(timestamp);
    return cairoDateKey(timestamp) === dateKey && parts.hour === hour && parts.minute === minute;
  });
  return match ?? candidates[0];
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}`;
}

// ---------------------------------------------------------------------------
// Payroll cycle helpers
// ---------------------------------------------------------------------------

/**
 * A payroll cycle is identified by the month in which payday falls.
 * The cycle for "November 2026" runs from October 25 → November 24.
 * Key format: "YYYY-MM" (same as monthKey but semantically the payday month).
 *
 * PAYROLL_CYCLE_START_DAY = 25
 *  - Day 25 of (month - 1) is the first day of the cycle.
 *  - Day 24 of (month)     is the last day of the cycle.
 */
const PAYROLL_CYCLE_START_DAY = 25;

export interface PayrollCycleRange {
  /** Payroll key in "YYYY-MM" format (payday month) */
  payrollKey: string;
  /** First date in the cycle, e.g. "2026-10-25" for the Nov 2026 payroll */
  startDateKey: string;
  /** Last date in the cycle, e.g. "2026-11-24" for the Nov 2026 payroll */
  endDateKey: string;
  /** Payday date, e.g. "2026-11-25" */
  paydayDateKey: string;
}

/**
 * Given a Cairo date key ("YYYY-MM-DD"), determine which payroll cycle it belongs to.
 * Returns a payroll key in "YYYY-MM" format representing the payday month.
 *
 * Logic:
 *  - Day >= 25 → belongs to NEXT month's payroll cycle.
 *  - Day <= 24 → belongs to THIS month's payroll cycle.
 */
export function payrollKeyForDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (day >= PAYROLL_CYCLE_START_DAY) {
    // Belongs to next month's payroll
    const d = new Date(Date.UTC(year, month, 1)); // month is already 1-based, so Date.UTC(y, m, 1) = m+1
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
  }
  // Belongs to this month's payroll
  return `${year}-${pad2(month)}`;
}

/**
 * Given a timestamp, determine which payroll cycle it belongs to.
 * Uses Cairo timezone to resolve the date.
 */
export function payrollKeyForTimestamp(timestamp: number): string {
  return payrollKeyForDate(cairoDateKey(timestamp));
}

/**
 * Get the full date range for a payroll cycle identified by its payroll key.
 */
export function payrollCycleRange(payrollKey: string): PayrollCycleRange {
  const [year, month] = payrollKey.split('-').map(Number);
  // Start: 25th of previous month
  const prevMonth = new Date(Date.UTC(year, month - 2, PAYROLL_CYCLE_START_DAY));
  const startDateKey = `${prevMonth.getUTCFullYear()}-${pad2(prevMonth.getUTCMonth() + 1)}-${pad2(prevMonth.getUTCDate())}`;
  // End: 24th of this month
  const endDateKey = `${year}-${pad2(month)}-24`;
  // Payday: 25th of this month
  const paydayDateKey = `${year}-${pad2(month)}-${pad2(PAYROLL_CYCLE_START_DAY)}`;

  return { payrollKey, startDateKey, endDateKey, paydayDateKey };
}

/**
 * Shift a payroll key forward or backward by `delta` months.
 */
export function shiftPayrollKey(payrollKey: string, delta: number): string {
  return shiftMonthKey(payrollKey, delta);
}

/**
 * Check if a date key falls within a payroll cycle's range (inclusive).
 */
export function isDateInPayrollCycle(dateKey: string, payrollKey: string): boolean {
  const range = payrollCycleRange(payrollKey);
  return dateKey >= range.startDateKey && dateKey <= range.endDateKey;
}

/**
 * Format a payroll cycle label for display.
 * Returns an object with:
 *  - title: "قبض نوفمبر ٢٠٢٦"
 *  - subtitle: "من ٢٥ أكتوبر إلى ٢٤ نوفمبر"
 *  - payday: "موعد القبض: ٢٥ نوفمبر"
 *  - monthLabel: "نوفمبر ٢٠٢٦"
 */
export function formatPayrollLabels(payrollKey: string): {
  title: string;
  subtitle: string;
  payday: string;
  monthLabel: string;
} {
  const range = payrollCycleRange(payrollKey);
  const paydayMonth = new Date(`${payrollKey}-15T12:00:00Z`);
  const monthLabel = monthLabelFormatter.format(paydayMonth);
  const monthName = monthNameFormatter.format(paydayMonth);

  const startDate = new Date(`${range.startDateKey}T12:00:00Z`);
  const endDate = new Date(`${range.endDateKey}T12:00:00Z`);
  const paydayDate = new Date(`${range.paydayDateKey}T12:00:00Z`);

  const startLabel = dayMonthFormatter.format(startDate);
  const endLabel = dayMonthFormatter.format(endDate);
  const paydayLabel = dayMonthFormatter.format(paydayDate);

  return {
    title: `قبض ${monthName} ${payrollKey.split('-')[0]}`,
    subtitle: `من ${startLabel} إلى ${endLabel}`,
    payday: `موعد القبض: ${paydayLabel}`,
    monthLabel: `${monthName} ${payrollKey.split('-')[0]}`,
  };
}

// ---------------------------------------------------------------------------

export function formatClock(timestamp: number): string {
  const { hour, minute } = cairoParts(timestamp);
  const hour12 = hour % 12 || 12;
  const suffix = hour < 12 ? 'ص' : 'م';
  return `${toArabicDigits(`${hour12}:${pad2(minute)}`)} ${suffix}`;
}

export function formatTimeInputValue(timestamp: number): string {
  const { hour, minute } = cairoParts(timestamp);
  return `${pad2(hour)}:${pad2(minute)}`;
}

export function parseTimeInput(value: string): { hour: number; minute: number } {
  const [hour, minute] = value.split(':').map(Number);
  return { hour, minute };
}

export function formatDayLabel(dateKey: string): string {
  return dayLabelFormatter.format(new Date(`${dateKey}T12:00:00Z`));
}

export function formatMonthLabel(monthKey: string): string {
  return monthLabelFormatter.format(new Date(`${monthKey}-15T12:00:00Z`));
}

export function getGreeting(timestamp: number): string {
  const { hour } = cairoParts(timestamp);
  if (hour < 12) return 'صباح الخير';
  if (hour < 18) return 'مساء الخير';
  return 'مساء النور';
}
