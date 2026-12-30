import { dayNumber, dayText, toPaise, type Paise } from '../engine/index.ts';

/** The day each rate starts, on a loan agreed at the repo rate plus 2.65 points. */
const RATES: readonly (readonly [year: number, month: number, ratePct: number])[] = [
  [2024, 4, 9.15],
  [2025, 5, 8.9],
  [2025, 7, 8.65],
  // The RBI cut its rate by half a point in June 2025. This lender passes it on five months late.
  [2026, 2, 8.15],
  [2026, 3, 7.9],
  [2026, 11, 8.15],
];
const EMI = toPaise(36_400);
const OPENING = toPaise(38_62_450);

const money = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 });

/**
 * A made-up bank statement, laid out as most are. Interest is counted on each day's balance and
 * added on the last day of the month. The EMI is paid on the 5th.
 */
export function exampleStatement(): string {
  const lines = ['Date Details Debit Credit Balance'];
  let balance = OPENING;
  const add = (day: number, details: string, change: Paise): void => {
    balance += change;
    const date = dayText(day).split('-').reverse().join('/');
    const amounts = [Math.abs(change), balance].map((paise) => money.format(paise / 100));
    lines.push(`${date} ${details} ${amounts.join(' ')}`);
  };
  add(dayNumber(2024, 3, 31) ?? 0, 'INTEREST FOR MARCH', toPaise(30_050));
  for (let i = 3; i < 35; i++) {
    const year = 2024 + Math.floor(i / 12);
    const month = (i % 12) + 1;
    const start = dayNumber(year, month, 1) ?? 0;
    const end = (dayNumber(year + Math.floor(month / 12), (month % 12) + 1, 1) ?? 0) - 1;
    const rate = RATES.filter(([y, m]) => y * 12 + m <= year * 12 + month).at(-1)?.[2] ?? 0;
    const before = balance;
    add(start + 4, 'EMI RECEIVED', -EMI);
    const daily = before * 5 + balance * (end - start - 4);
    add(end, 'INTEREST', Math.round((daily * rate) / 36_500 / 100) * 100);
  }
  return lines.join('\n');
}
