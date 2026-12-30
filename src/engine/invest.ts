import type { Paise } from './money.ts';
import { monthlyGrowth, monthlyIrr, yearlyGrowthPct } from './irr.ts';
import { outflow, type Schedule } from './schedule.ts';

export interface InvestResult {
  /** Wealth on the original closing date if the extra money is invested instead. */
  investInstead: Paise;
  /** Wealth on the same date if it is prepaid, and the freed-up EMIs are then invested. */
  prepayThenInvest: Paise;
  /** Growth a year, after tax, at which the two tie. */
  breakEvenPct: number | null;
}

/**
 * Both borrowers spend the same amount every month until the later closing date.
 * Any month in which one route costs less, that borrower invests the difference.
 */
export function prepayOrInvest(
  baseline: Schedule,
  plan: Schedule,
  annualReturnPct: number,
): InvestResult {
  const r = monthlyGrowth(annualReturnPct);
  const length = Math.max(baseline.months, plan.months);
  let investInstead = 0;
  let prepayThenInvest = 0;
  const flows: number[] = [];
  for (let i = 0; i < length; i++) {
    const extra = outflow(plan.rows[i]) - outflow(baseline.rows[i]);
    investInstead = investInstead * (1 + r) + Math.max(extra, 0);
    prepayThenInvest = prepayThenInvest * (1 + r) + Math.max(-extra, 0);
    flows.push(-extra);
  }
  const monthly = flows.some((x) => x !== 0) ? monthlyIrr(flows) : null;
  return {
    investInstead: Math.round(investInstead),
    prepayThenInvest: Math.round(prepayThenInvest),
    breakEvenPct: monthly === null ? null : yearlyGrowthPct(monthly),
  };
}
