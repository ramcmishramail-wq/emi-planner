import { buildSchedule, type Loan, type PlanOptions } from './schedule.ts';
import type { Paise } from './money.ts';

/**
 * Smallest whole-rupee amount to add every month, from the first EMI, so that the loan
 * closes within `targetMonths`. Other prepayments and rate changes in `options` still apply.
 */
export function extraToFinishBy(loan: Loan, options: PlanOptions, targetMonths: number): Paise {
  if (targetMonths < 1) throw new RangeError('targetMonths must be at least 1');
  const finishes = (rupees: number): boolean =>
    buildSchedule(loan, {
      ...options,
      prepayments: [
        ...(options.prepayments ?? []),
        { amount: rupees * 100, month: 1, everyMonths: 1, adjust: 'tenure' },
      ],
    }).months <= targetMonths;

  if (finishes(0)) return 0;
  let tooLittle = 0;
  let enough = Math.ceil(loan.principal / 100);
  while (enough - tooLittle > 1) {
    const middle = Math.floor((tooLittle + enough) / 2);
    if (finishes(middle)) enough = middle;
    else tooLittle = middle;
  }
  return enough * 100;
}
