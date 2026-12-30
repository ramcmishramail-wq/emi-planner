import { addMonths } from './calendar.ts';
import { emiFor, monthsFor } from './emi.ts';
import { ceilToRupee, monthlyInterest, percentOf, type Paise } from './money.ts';

/** What a prepayment or a rate change moves: the tenure (EMI stays) or the EMI (tenure stays). */
export type Adjust = 'tenure' | 'emi';

/** A rate change can also be split: the EMI moves half the way and the tenure takes the rest. */
export type RateAdjust = Adjust | 'both';

export interface Loan {
  principal: Paise;
  annualRatePct: number;
  months: number;
  /** Month of the first EMI, 'YYYY-MM'. */
  firstEmi: string;
  /** The EMI being paid, if it is not the usual one for this loan. `months` must be what it needs. */
  emi?: Paise;
}

export interface RateChange {
  /** 1-based instalment number from which the new rate applies. */
  month: number;
  annualRatePct: number;
  adjust: RateAdjust;
}

export interface Prepayment {
  amount: Paise;
  /** 1-based instalment number of the first payment. It is applied just after that EMI. */
  month: number;
  /** 0 = once, 1 = every month, 12 = every year. */
  everyMonths: number;
  adjust: Adjust;
}

export interface PlanOptions {
  rateChanges?: readonly RateChange[];
  prepayments?: readonly Prepayment[];
  /** Raise the EMI by this percentage after every 12 instalments. */
  annualStepUpPct?: number;
  /** Fee on each prepaid rupee, in percent, with any GST included. */
  prepaymentChargePct?: number;
  /** Longest total tenure the lender allows when a rate rise stretches the loan. */
  maxMonths?: number;
}

export interface Row {
  month: number;
  date: string;
  annualRatePct: number;
  opening: Paise;
  /** Regular instalment actually paid. The last one is usually smaller. */
  emi: Paise;
  interest: Paise;
  principal: Paise;
  prepayment: Paise;
  charge: Paise;
  closing: Paise;
}

export interface Notice {
  month: number;
  /** The tenure could not absorb the rate rise, so the EMI had to go up as well. */
  kind: 'emi-raised-to-cap';
  emi: Paise;
}

export interface Schedule {
  rows: Row[];
  notices: Notice[];
  months: number;
  firstEmi: Paise;
  totalInterest: Paise;
  totalPrepaid: Paise;
  totalCharges: Paise;
  /** Every rupee that leaves the borrower's account: EMIs, prepayments and charges. */
  totalPaid: Paise;
}

export const DEFAULT_MAX_MONTHS = 360;

const isDue = (p: Prepayment, month: number): boolean =>
  p.everyMonths === 0
    ? month === p.month
    : month >= p.month && (month - p.month) % p.everyMonths === 0;

/**
 * Month-by-month simulation of a reducing-balance loan.
 *
 * Order within a month: rate change, step-up, interest, EMI, then prepayments.
 * `end` is the instalment by which the loan must close; whatever is still owed
 * is collected there, which absorbs paise-level rounding.
 */
export function buildSchedule(loan: Loan, options: PlanOptions = {}): Schedule {
  const { principal, months, firstEmi } = loan;
  if (!Number.isSafeInteger(principal) || principal <= 0) {
    throw new RangeError('principal must be a positive whole number of paise');
  }
  if (!Number.isInteger(months) || months < 1) throw new RangeError('months must be 1 or more');

  const rateChanges = options.rateChanges ?? [];
  const prepayments = options.prepayments ?? [];
  const stepUp = options.annualStepUpPct ?? 0;
  const chargePct = options.prepaymentChargePct ?? 0;
  const cap = Math.max(months, options.maxMonths ?? DEFAULT_MAX_MONTHS);

  let balance = principal;
  let rate = loan.annualRatePct;
  let emi = loan.emi ?? emiFor(principal, rate, months);
  let end = months;

  const rows: Row[] = [];
  const notices: Notice[] = [];

  for (let month = 1; balance > 0; month++) {
    for (const change of rateChanges) {
      if (change.month !== month) continue;
      rate = change.annualRatePct;
      const paidSoFar = month - 1;
      if (change.adjust === 'emi') {
        emi = emiFor(balance, rate, end - paidSoFar);
      } else {
        if (change.adjust === 'both') {
          emi = ceilToRupee((emi + emiFor(balance, rate, end - paidSoFar)) / 2);
        }
        const needed = monthsFor(balance, rate, emi);
        if (paidSoFar + needed > cap) {
          // Stretching further would break the cap, or never repay the loan at all.
          end = cap;
          emi = emiFor(balance, rate, cap - paidSoFar);
          notices.push({ month, kind: 'emi-raised-to-cap', emi });
        } else {
          end = paidSoFar + needed;
        }
      }
    }

    if (stepUp > 0 && month > 1 && (month - 1) % 12 === 0) {
      emi = ceilToRupee(emi * (1 + stepUp / 100));
      end = Math.min(end, month - 1 + monthsFor(balance, rate, emi));
    }

    const opening = balance;
    const interest = monthlyInterest(opening, rate);
    const due = opening + interest;
    const paid = month >= end ? due : Math.min(emi, due);
    balance = due - paid;

    let prepaid = 0;
    let charge = 0;
    for (const p of prepayments) {
      if (balance <= 0 || p.amount <= 0 || !isDue(p, month)) continue;
      const amount = Math.min(p.amount, balance);
      prepaid += amount;
      charge += percentOf(amount, chargePct);
      balance -= amount;
      if (balance <= 0) break;
      if (p.adjust === 'emi') emi = emiFor(balance, rate, end - month);
      else end = Math.min(end, month + monthsFor(balance, rate, emi));
    }

    rows.push({
      month,
      date: addMonths(firstEmi, month - 1),
      annualRatePct: rate,
      opening,
      emi: paid,
      interest,
      principal: paid - interest,
      prepayment: prepaid,
      charge,
      closing: balance,
    });
  }

  const sum = (pick: (row: Row) => number): number => rows.reduce((t, row) => t + pick(row), 0);
  const totalInterest = sum((row) => row.interest);
  const totalCharges = sum((row) => row.charge);
  return {
    rows,
    notices,
    months: rows.length,
    firstEmi: rows[0]?.emi ?? 0,
    totalInterest,
    totalPrepaid: sum((row) => row.prepayment),
    totalCharges,
    totalPaid: principal + totalInterest + totalCharges,
  };
}

/** What leaves the borrower's account in one month. */
export const outflow = (row: Row | undefined): Paise =>
  row ? row.emi + row.prepayment + row.charge : 0;
