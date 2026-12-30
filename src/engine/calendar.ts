/** Months are 'YYYY-MM' text and days are plain counts, so time zones never matter. */
const PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export const isMonth = (value: string): boolean => PATTERN.test(value);

function serial(month: string): number {
  const match = PATTERN.exec(month);
  if (!match) throw new RangeError(`Not a YYYY-MM month: ${month}`);
  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

export function addMonths(month: string, count: number): string {
  const total = serial(month) + count;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export const monthsBetween = (from: string, to: string): number => serial(to) - serial(from);

/** First calendar year of the Indian financial year (April to March) that holds `month`. */
export const financialYear = (month: string): number => Math.floor((serial(month) - 3) / 12);

export const financialYearLabel = (startYear: number): string =>
  `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;

const DAY_MS = 864e5;

/** Days since 1 January 1970, or null if there is no such day, as with 31 April. */
export function dayNumber(year: number, month: number, day: number): number | null {
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? ms / DAY_MS : null;
}

/** The day as 'YYYY-MM-DD'. */
export const dayText = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** The same day of the month, `count` months later, or the last day of a shorter month. */
export function shiftMonths(day: number, count: number): number {
  const date = new Date(day * DAY_MS);
  const month = date.getUTCMonth() + count;
  const last = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return Date.UTC(date.getUTCFullYear(), month, Math.min(date.getUTCDate(), last)) / DAY_MS;
}

export const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
