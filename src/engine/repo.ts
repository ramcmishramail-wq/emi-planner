import { addMonths, dayNumber, monthsBetween, shiftMonths } from './calendar.ts';
import type { RateAdjust, RateChange } from './schedule.ts';

/**
 * Every change in the RBI's repo rate since March 2004: the day, and the new rate in percent. Until
 * then the rate came out of auctions, and the RBI did not set it.
 */
export const REPO_CHANGES: readonly (readonly [day: string, ratePct: number])[] = [
  ['2004-03-31', 6],
  ['2005-10-26', 6.25],
  ['2006-01-24', 6.5],
  ['2006-06-08', 6.75],
  ['2006-07-25', 7],
  ['2006-10-31', 7.25],
  ['2007-01-31', 7.5],
  ['2007-03-31', 7.75],
  ['2008-06-12', 8],
  ['2008-06-25', 8.5],
  ['2008-07-30', 9],
  ['2008-10-20', 8],
  ['2008-11-03', 7.5],
  ['2008-12-08', 6.5],
  ['2009-01-05', 5.5],
  ['2009-03-05', 5],
  ['2009-04-21', 4.75],
  ['2010-03-19', 5],
  ['2010-04-20', 5.25],
  ['2010-07-02', 5.5],
  ['2010-07-27', 5.75],
  ['2010-09-16', 6],
  ['2010-11-02', 6.25],
  ['2011-01-25', 6.5],
  ['2011-03-17', 6.75],
  ['2011-05-03', 7.25],
  ['2011-06-16', 7.5],
  ['2011-07-26', 8],
  ['2011-09-16', 8.25],
  ['2011-10-25', 8.5],
  ['2012-04-17', 8],
  ['2013-01-29', 7.75],
  ['2013-03-19', 7.5],
  ['2013-05-03', 7.25],
  ['2013-09-20', 7.5],
  ['2013-10-29', 7.75],
  ['2014-01-28', 8],
  ['2015-01-15', 7.75],
  ['2015-03-04', 7.5],
  ['2015-06-02', 7.25],
  ['2015-09-29', 6.75],
  ['2016-04-05', 6.5],
  ['2016-10-04', 6.25],
  ['2017-08-02', 6],
  ['2018-06-06', 6.25],
  ['2018-08-01', 6.5],
  ['2019-02-07', 6.25],
  ['2019-04-04', 6],
  ['2019-06-06', 5.75],
  ['2019-08-07', 5.4],
  ['2019-10-04', 5.15],
  ['2020-03-27', 4.4],
  ['2020-05-22', 4],
  ['2022-05-04', 4.4],
  ['2022-06-08', 4.9],
  ['2022-08-05', 5.4],
  ['2022-09-30', 5.9],
  ['2022-12-07', 6.25],
  ['2023-02-08', 6.5],
  ['2025-02-07', 6.25],
  ['2025-04-09', 6],
  ['2025-06-06', 5.5],
  ['2025-12-05', 5.25],
  ['2026-10-07', 5.5],
  ['2026-12-04', 6],
];

/** The repo rate until the first change above. */
const EARLIEST = 7;

export interface RepoPeriod {
  /** First and last month, 'YYYY-MM'. */
  from: string;
  to: string;
}

/** The changes made in a period, and how far the repo rate moved over it, in percentage points. */
export function repoMoves({ from, to }: RepoPeriod): { count: number; points: number } {
  const before = REPO_CHANGES.filter(([day]) => day.slice(0, 7) < from).at(-1)?.[1] ?? EARLIEST;
  const inside = REPO_CHANGES.filter(([day]) => day.slice(0, 7) >= from && day.slice(0, 7) <= to);
  const after = inside.at(-1)?.[1] ?? before;
  return { count: inside.length, points: Math.round((after - before) * 100) / 100 };
}

/** A lowest and a highest yearly rate, in percent. */
export interface RateRange {
  low: number;
  high: number;
}

const CHANGES = REPO_CHANGES.map(([day, ratePct]) => {
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
  return { day: dayNumber(year, month, date) ?? 0, ratePct };
});

/** The lowest and highest repo rate in force at any time in the `months` up to a day. */
export function repoRange(day: number, months: number): RateRange {
  const since = shiftMonths(day, -months);
  let range = { low: EARLIEST, high: EARLIEST };
  for (const { day: changed, ratePct } of CHANGES) {
    if (changed > day) break;
    if (changed <= since) range = { low: ratePct, high: ratePct };
    else range = { low: Math.min(range.low, ratePct), high: Math.max(range.high, ratePct) };
  }
  return range;
}

/**
 * The rate changes a loan would see if the RBI repeated its moves of a past period, starting now.
 *
 * Instalment 1 falls in the first month of the period. The loan's rate moves by as many points as the
 * repo rate has moved since the period began, and never below zero. A move reaches the loan at the
 * first reset after the month it was made in. Resets come every `resetEvery` instalments.
 */
export function replayRepo(
  startRatePct: number,
  period: RepoPeriod,
  resetEvery: number,
  adjust: RateAdjust,
): RateChange[] {
  const changes = new Map<number, RateChange>();
  for (let month = period.from; month <= period.to; month = addMonths(month, 1)) {
    if (!REPO_CHANGES.some(([day]) => day.startsWith(month))) continue;
    const { points } = repoMoves({ from: period.from, to: month });
    const elapsed = monthsBetween(period.from, month) + 1;
    const instalment = Math.ceil(elapsed / resetEvery) * resetEvery + 1;
    const annualRatePct = Math.max(0, Math.round((startRatePct + points) * 10_000) / 10_000);
    // Moves that share a reset count as one: only the last of them matters.
    changes.set(instalment, { month: instalment, annualRatePct, adjust });
  }
  return [...changes.values()];
}
