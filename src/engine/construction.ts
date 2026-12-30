import { addMonths } from './calendar.ts';
import { emiFor } from './emi.ts';
import { monthlyInterest, percentOf, type Paise } from './money.ts';

export interface Stage {
  /** 1-based month in which the lender pays the builder. */
  month: number;
  /** Share of the loan released, in percent. */
  sharePct: number;
}

export interface ConstructionLoan {
  principal: Paise;
  annualRatePct: number;
  /** Months of full EMI. */
  months: number;
  /** Month of the first payment, 'YYYY-MM'. */
  start: string;
  stages: readonly Stage[];
  /** 1-based month in which you get the home. */
  possession: number;
}

/** 'interest' pays only interest until possession (pre-EMI). 'full' pays the whole EMI at once. */
export type ConstructionMode = 'interest' | 'full';

export interface ConstructionRow {
  month: number;
  date: string;
  released: Paise;
  paid: Paise;
  interest: Paise;
  principal: Paise;
  prepayment: 0;
  closing: Paise;
}

export interface ConstructionPlan {
  rows: ConstructionRow[];
  emi: Paise;
  totalInterest: Paise;
  paidBeforePossession: Paise;
}

/**
 * A loan released in stages. Interest runs only on what has been released.
 * Any share the stages leave out is released at possession.
 */
export function constructionLoan(loan: ConstructionLoan, mode: ConstructionMode): ConstructionPlan {
  const { principal, annualRatePct, months, possession } = loan;
  const emi = emiFor(principal, annualRatePct, months);
  const release = new Map<number, Paise>();
  let unreleased = principal;
  for (const stage of [...loan.stages].sort((a, b) => a.month - b.month)) {
    const amount = Math.min(unreleased, percentOf(principal, stage.sharePct));
    const month = Math.min(stage.month, possession);
    release.set(month, (release.get(month) ?? 0) + amount);
    unreleased -= amount;
  }
  release.set(possession, (release.get(possession) ?? 0) + unreleased);

  const rows: ConstructionRow[] = [];
  let balance = 0;
  const lastMonth = mode === 'interest' ? possession + months : months + possession;
  for (let month = 1; month <= possession || balance > 0; month++) {
    const released = release.get(month) ?? 0;
    balance += released;
    const interest = monthlyInterest(balance, annualRatePct);
    const due = balance + interest;
    const interestOnly = mode === 'interest' && month <= possession;
    const paid = interestOnly ? interest : month >= lastMonth ? due : Math.min(emi, due);
    balance = due - paid;
    rows.push({
      month,
      date: addMonths(loan.start, month - 1),
      released,
      paid,
      interest,
      principal: paid - interest,
      prepayment: 0,
      closing: balance,
    });
  }
  return {
    rows,
    emi,
    totalInterest: rows.reduce((t, r) => t + r.interest, 0),
    paidBeforePossession: rows.slice(0, possession).reduce((t, r) => t + r.paid, 0),
  };
}
