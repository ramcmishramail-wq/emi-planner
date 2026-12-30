import { monthlyInterest, type Paise } from './money.ts';

export interface Debt {
  balance: Paise;
  annualRatePct: number;
  /** Fixed payment due every month. */
  payment: Paise;
}

/** 'rate' clears the dearest debt first (avalanche). 'balance' clears the smallest first (snowball). */
export type DebtOrder = 'rate' | 'balance';

export interface DebtPlan {
  months: number;
  totalInterest: Paise;
  /** Month in which each debt closes, in the order the debts were given. 0 if nothing was owed. */
  closedIn: number[];
  /** Total owed after each month, starting with today. */
  owed: Paise[];
}

const LONGEST = 600;

/**
 * Pays every debt its fixed payment and sends the rest of the monthly budget to one debt at a
 * time. The budget stays the same as debts close, so freed-up payments go to the next debt.
 * With `order` null nothing is redirected: each debt just gets its own payment.
 *
 * Returns null if the debts are not cleared within 50 years.
 */
export function planDebts(
  debts: readonly Debt[],
  extra: Paise,
  order: DebtOrder | null,
): DebtPlan | null {
  const balance = debts.map((d) => d.balance);
  const closedIn = debts.map(() => 0);
  const budget = debts.reduce((t, d) => t + d.payment, 0) + extra;
  const total = (): Paise => balance.reduce((a, b) => a + b, 0);
  const owed = [total()];
  let totalInterest = 0;

  for (let month = 1; total() > 0; month++) {
    if (month > LONGEST) return null;
    let left = budget;
    debts.forEach((debt, i) => {
      const interest = monthlyInterest(balance[i] ?? 0, debt.annualRatePct);
      totalInterest += interest;
      const due = (balance[i] ?? 0) + interest;
      const paid = Math.min(debt.payment, due);
      balance[i] = due - paid;
      left -= paid;
    });
    if (order !== null) {
      const queue = debts
        .map((debt, i) => ({ i, rate: debt.annualRatePct, owed: balance[i] ?? 0 }))
        .filter((d) => d.owed > 0)
        .sort((a, b) =>
          order === 'rate'
            ? b.rate - a.rate || a.owed - b.owed
            : a.owed - b.owed || b.rate - a.rate,
        );
      for (const target of queue) {
        const paid = Math.min(left, target.owed);
        balance[target.i] = target.owed - paid;
        left -= paid;
      }
    }
    debts.forEach((debt, i) => {
      if (debt.balance > 0 && balance[i] === 0 && closedIn[i] === 0) closedIn[i] = month;
    });
    owed.push(total());
  }
  return { months: owed.length - 1, totalInterest, closedIn, owed };
}
