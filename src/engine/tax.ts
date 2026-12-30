import { financialYear } from './calendar.ts';
import type { Paise } from './money.ts';
import type { Schedule } from './schedule.ts';

/**
 * Deductions on a self-occupied home under the old tax regime. The new regime
 * allows neither. Section numbers: Income-tax Act, 2025, with the 1961 Act's in brackets.
 */
export const TAX_LIMITS = {
  /** Section 22 (24(b)). */
  interest: 2_00_000_00,
  /** Section 123 (80C). Shared with EPF, PPF, ELSS and life insurance. */
  principal: 1_50_000_00,
} as const;

export interface TaxInput {
  /** Marginal rate including cess, such as 31.2. Zero under the new regime. */
  marginalRatePct: number;
  /** Part of the section 123 limit already used by other savings. */
  otherSection123: Paise;
}

export interface TaxYear {
  startYear: number;
  interestPaid: Paise;
  principalPaid: Paise;
  interestDeduction: Paise;
  principalDeduction: Paise;
  taxSaved: Paise;
}

export function taxByYear(schedule: Schedule, input: TaxInput): TaxYear[] {
  const totals = new Map<number, { interest: Paise; principal: Paise }>();
  for (const row of schedule.rows) {
    const year = financialYear(row.date);
    const entry = totals.get(year) ?? { interest: 0, principal: 0 };
    entry.interest += row.interest;
    // A prepayment repays principal, so it counts towards the same limit.
    entry.principal += row.principal + row.prepayment;
    totals.set(year, entry);
  }
  const room = Math.max(0, TAX_LIMITS.principal - input.otherSection123);
  return [...totals].map(([startYear, { interest, principal }]) => {
    const interestDeduction = Math.min(interest, TAX_LIMITS.interest);
    const principalDeduction = Math.min(principal, room);
    return {
      startYear,
      interestPaid: interest,
      principalPaid: principal,
      interestDeduction,
      principalDeduction,
      taxSaved: Math.round(
        ((interestDeduction + principalDeduction) * input.marginalRatePct) / 100,
      ),
    };
  });
}
