/** Months are handled as 'YYYY-MM' text and plain integers, so time zones never matter. */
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
