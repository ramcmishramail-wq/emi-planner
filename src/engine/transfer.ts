import type { Paise } from './money.ts';
import { buildSchedule, outflow } from './schedule.ts';

export interface TransferInput {
  outstanding: Paise;
  currentRatePct: number;
  monthsLeft: number;
  newRatePct: number;
  newMonths: number;
  /** Everything paid to move: processing, legal, valuation, stamp duty on the new mortgage. */
  cost: Paise;
}

export interface TransferResult {
  currentEmi: Paise;
  newEmi: Paise;
  currentInterest: Paise;
  newInterest: Paise;
  /** Interest saved less the cost of moving. Negative means the move loses money. */
  netSaving: Paise;
  /** First month from which the borrower stays ahead for good, or null if never. */
  breakEvenMonth: number | null;
  /** Running gain or loss after each month, starting with the cost of moving at month 0. */
  cumulative: Paise[];
}

export function evaluateTransfer(input: TransferInput): TransferResult {
  const firstEmi = '2000-01';
  const now = buildSchedule({
    principal: input.outstanding,
    annualRatePct: input.currentRatePct,
    months: input.monthsLeft,
    firstEmi,
  });
  const next = buildSchedule({
    principal: input.outstanding,
    annualRatePct: input.newRatePct,
    months: input.newMonths,
    firstEmi,
  });
  const cumulative = [-input.cost];
  let running = -input.cost;
  for (let i = 0; i < Math.max(now.months, next.months); i++) {
    running += outflow(now.rows[i]) - outflow(next.rows[i]);
    cumulative.push(running);
  }
  // A longer new tenure can look like a gain for years and still end in a loss,
  // so only a lead that lasts to the end counts as breaking even.
  let breakEvenMonth: number | null = null;
  for (let i = cumulative.length - 1; i >= 0 && (cumulative[i] ?? -1) >= 0; i--) breakEvenMonth = i;
  if (running === 0 && input.cost === 0 && cumulative.every((x) => x === 0)) breakEvenMonth = null;
  return {
    currentEmi: now.firstEmi,
    newEmi: next.firstEmi,
    currentInterest: now.totalInterest,
    newInterest: next.totalInterest,
    netSaving: running,
    breakEvenMonth,
    cumulative,
  };
}
