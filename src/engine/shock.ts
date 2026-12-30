import { emiFor, monthsFor } from './emi.ts';
import type { Loan } from './schedule.ts';
import type { Paise } from './money.ts';

export interface Shock {
  deltaPct: number;
  ratePct: number;
  /** New EMI if the tenure stays as it is. */
  emi: Paise;
  /** New tenure if the EMI stays as it is. Null when that EMI could never repay the loan. */
  months: number | null;
}

/** Effect of the rate moving today, shown both ways a borrower may choose to absorb it. */
export function rateShocks(loan: Loan, deltas: readonly number[]): Shock[] {
  const currentEmi = loan.emi ?? emiFor(loan.principal, loan.annualRatePct, loan.months);
  return deltas
    .map((deltaPct) => ({ deltaPct, ratePct: loan.annualRatePct + deltaPct }))
    .filter(({ ratePct }) => ratePct >= 0)
    .map(({ deltaPct, ratePct }) => {
      const months = monthsFor(loan.principal, ratePct, currentEmi);
      return {
        deltaPct,
        ratePct,
        emi: emiFor(loan.principal, ratePct, loan.months),
        months: Number.isFinite(months) ? months : null,
      };
    });
}
