import { emiFor, rawEmi } from './emi.ts';
import { aprPct } from './irr.ts';
import type { Paise } from './money.ts';

/**
 * What an insurer pays back of a single premium, without its GST, when the loan ends early: a share
 * of it for the months that are left, in line with the cover that is left. 'half' goes by the months
 * alone, and pays nothing in the first year.
 */
export type RefundRule = 'seventy' | 'sixty' | 'half' | 'none';
const IN_LINE_WITH_COVER = { seventy: 0.7, sixty: 0.6, none: 0 };

/** A loan, and two ways to have it repaid if the borrower dies. */
export interface InsuredLoan {
  /** What the borrower needs. The bank's premium is lent on top of it. */
  principal: Paise;
  months: number;
  annualRatePct: number;
  /** The bank's single premium, with GST. */
  premium: Paise;
  gstPct: number;
  /** How long the bank's insurance lasts. */
  coverMonths: number;
  refund: RefundRule;
  /** Points that the bank adds to the rate of a borrower who says no to its insurance. */
  extraPct: number;
  /** What a term plan of one's own costs a year, for a cover as big as the loan. */
  yearly: Paise;
}

/** Where the borrower stands if the loan ends after some month. */
export interface InsuredMonth {
  /** Premiums paid by then. */
  premiums: Paise;
  /** Interest paid by then that the loan alone would not have cost. */
  interest: Paise;
  /** What the insurer pays back. */
  refund: Paise;
  /** What being insured has cost: the premiums and the interest, less the refund. */
  cost: Paise;
  owed: Paise;
  /** What the insurance would pay out. */
  cover: Paise;
}

export interface InsuredWay {
  emi: Paise;
  /** Index 0 is the first day. */
  months: InsuredMonth[];
}

/**
 * What has become of one rupee of a loan after some months. EMIs are not rounded in this module: a
 * few paise more a month can make a long loan end so much sooner that they would hide the cost of a
 * small premium.
 */
function oneRupee(annualRatePct: number, months: number, month: number) {
  const emi = rawEmi(1, annualRatePct, months);
  // What is still owed is what the EMIs that are left can repay.
  const owed = month < months ? emi / rawEmi(1, annualRatePct, months - month) : 0;
  return { owed, interest: emi * month + owed - 1 };
}

/**
 * The part of a premium, without its GST, that the insurer pays back if the loan ends after
 * `month`. `owed` is the part of the loan that is still to be repaid then.
 */
function partBack({ refund, coverMonths }: InsuredLoan, month: number, owed: number): number {
  const unused = Math.max(0, 1 - month / coverMonths);
  if (refund === 'half') return month < 12 ? 0 : unused / 2;
  return IN_LINE_WITH_COVER[refund] * unused * owed;
}

/** The bank's insurance: one premium, lent on top of the loan. Its cover shrinks with the loan. */
function byBank(loan: InsuredLoan, month: number): InsuredMonth {
  const { premium } = loan;
  const rupee = oneRupee(loan.annualRatePct, loan.months, month);
  const back = partBack(loan, month, rupee.owed) / (1 + loan.gstPct / 100);
  const interest = Math.round(premium * rupee.interest);
  const refund = Math.round(premium * back);
  const owed = Math.round((loan.principal + premium) * rupee.owed);
  const cover = month < loan.coverMonths ? owed : 0;
  return { premiums: premium, interest, refund, cost: premium + interest - refund, owed, cover };
}

/** A term plan of one's own: a premium at the start of every year, and a cover that stays level. */
function byOneself(loan: InsuredLoan, month: number): InsuredMonth {
  const { principal, months, annualRatePct } = loan;
  const usual = oneRupee(annualRatePct, months, month);
  const dearer = oneRupee(annualRatePct + loan.extraPct, months, month);
  const interest = Math.round(principal * (dearer.interest - usual.interest));
  const premiums = loan.yearly * Math.max(1, Math.ceil(month / 12));
  const owed = Math.round(principal * dearer.owed);
  return { premiums, interest, refund: 0, cost: premiums + interest, owed, cover: principal };
}

/** The two ways, each with what it costs on top of the same loan without any insurance. */
export function insureLoan(loan: InsuredLoan): {
  bank: InsuredWay;
  own: InsuredWay;
  /** Yearly rate of the loan with the bank's premium counted as a cost of borrowing. */
  aprPct: number | null;
} {
  const { principal, months, annualRatePct } = loan;
  const lent = principal + loan.premium;
  const emi = rawEmi(lent, annualRatePct, months);
  const everyMonth = <T>(one: (month: number) => T): T[] =>
    Array.from({ length: months + 1 }, (_, month) => one(month));
  return {
    bank: {
      emi: emiFor(lent, annualRatePct, months),
      months: everyMonth((month) => byBank(loan, month)),
    },
    own: {
      emi: emiFor(principal, annualRatePct + loan.extraPct, months),
      months: everyMonth((month) => byOneself(loan, month)),
    },
    aprPct: aprPct(
      principal,
      Array.from({ length: months }, () => emi),
    ),
  };
}

/**
 * What every rupee of the bank's premium has cost if the loan ends after `month`: the rupee and its
 * interest, less what the insurer pays back.
 */
export function costPerRupee(loan: InsuredLoan, month: number): number {
  const { owed, interest } = oneRupee(loan.annualRatePct, loan.months, month);
  return 1 + interest - partBack(loan, month, owed) / (1 + loan.gstPct / 100);
}
