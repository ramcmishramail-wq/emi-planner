import { monthlyInterest, percentOf, toPaise, type Paise } from './money.ts';

/** How a card company works out the least it asks for in a month. GST always comes on top. */
export interface MinimumDue {
  /** Share of the balance, in percent. */
  sharePct: number;
  /** Whether that share is of the interest as well. If not, all of the interest is added to it. */
  ofInterest: boolean;
  /** The minimum is never less than this, unless less is owed. */
  floor: Paise;
}

/** The ways in use in December 2026, named after the share. The README says which banks use which. */
export const MINIMUMS = {
  5: { sharePct: 5, ofInterest: true, floor: toPaise(200) },
  2: { sharePct: 2, ofInterest: false, floor: toPaise(200) },
  1: { sharePct: 1, ofInterest: false, floor: toPaise(100) },
} satisfies Record<number, MinimumDue>;
export type MinimumId = keyof typeof MINIMUMS;

export interface Debt {
  balance: Paise;
  annualRatePct: number;
  /** What is paid every month: a fixed amount, or only the minimum on a card. */
  payment: Paise | MinimumDue;
  /** GST on the interest, in percent. Only credit cards have it. */
  gstPct?: number;
}

/** 'rate' clears the dearest debt first (avalanche). 'balance' clears the smallest first (snowball). */
export type DebtOrder = 'rate' | 'balance';

export interface DebtPlan {
  months: number;
  /** With the GST on it. */
  totalInterest: Paise;
  /** Month in which each debt closes, in the order the debts were given. 0 if nothing was owed. */
  closedIn: number[];
  /** Total owed after each month, starting with today. */
  owed: Paise[];
}

const LONGEST = 600;

/** What a debt costs a year in percent, with the GST on its interest. */
export const costPct = ({ annualRatePct, gstPct = 0 }: Debt): number =>
  annualRatePct * (1 + gstPct / 100);

/** What a month adds to a debt that stands at `balance`, and what is then to be paid. */
function bill(debt: Debt, balance: Paise): { charges: Paise; payment: Paise } {
  const interest = monthlyInterest(balance, debt.annualRatePct);
  const gst = percentOf(interest, debt.gstPct ?? 0);
  const charges = interest + gst;
  if (typeof debt.payment === 'number') return { charges, payment: debt.payment };
  const { sharePct, ofInterest, floor } = debt.payment;
  const share = ofInterest
    ? // The RBI does not let a minimum fall short of the interest, or the debt could grow.
      Math.max(interest, percentOf(balance + interest, sharePct))
    : interest + percentOf(balance, sharePct);
  return { charges, payment: Math.min(balance + charges, Math.max(floor, gst + share)) };
}

/** What is to be paid on a debt this month. */
export const paymentNow = (debt: Debt): Paise => bill(debt, debt.balance).payment;

/**
 * Pays every debt its own payment and sends the rest of the monthly budget to one debt at a time.
 * The budget stays at the first month's payments and the extra, so what a closed debt or a falling
 * minimum frees up goes to the next debt. With `order` null nothing is redirected: each debt just
 * gets its own payment.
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
  const budget = debts.reduce((t, d) => t + paymentNow(d), 0) + extra;
  const total = (): Paise => balance.reduce((a, b) => a + b, 0);
  const owed = [total()];
  let totalInterest = 0;

  for (let month = 1; total() > 0; month++) {
    if (month > LONGEST) return null;
    let left = budget;
    debts.forEach((debt, i) => {
      const { charges, payment } = bill(debt, balance[i] ?? 0);
      totalInterest += charges;
      const due = (balance[i] ?? 0) + charges;
      const paid = Math.min(payment, due);
      balance[i] = due - paid;
      left -= paid;
    });
    if (order !== null) {
      const queue = debts
        .map((debt, i) => ({ i, cost: costPct(debt), owed: balance[i] ?? 0 }))
        .filter((d) => d.owed > 0)
        .sort((a, b) =>
          order === 'rate'
            ? b.cost - a.cost || a.owed - b.owed
            : a.owed - b.owed || b.cost - a.cost,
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
