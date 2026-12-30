import { addMonths, financialYear } from './calendar.ts';
import { emiFor } from './emi.ts';
import { monthlyGrowth } from './irr.ts';
import { monthlyInterest, percentOf, type Paise } from './money.ts';

/** Percentages are used to four decimals, as in `percentOf`. */
const lower = (pct: number, by: number): number =>
  Math.max(0, Math.round((pct - by) * 10_000) / 10_000);

/** Help with the interest while you study, in PM-Vidyalaxmi and PM-USP CSIS. */
export const STUDY_HELP = {
  /** The most of a loan that it covers. */
  most: 10_00_000_00,
  /** Points of the rate that PM-Vidyalaxmi pays. CSIS pays all of it. */
  partPct: 3,
  /** Both end this many months after the course. */
  monthsAfter: 12,
} as const;

/** Tax years in which the interest comes off income, from the first one in which any is paid. */
export const STUDY_TAX_YEARS = 8;

/** Money the lender pays out in a month of the course, counted from 1. */
export interface Release {
  month: number;
  amount: Paise;
}

export interface EducationLoan {
  releases: readonly Release[];
  /** Month of the first release, 'YYYY-MM'. */
  start: string;
  /** The rate until the EMIs start, and the one from then on. */
  studyRatePct: number;
  annualRatePct: number;
  courseMonths: number;
  /** Months after the course in which nothing has to be paid either. */
  breakMonths: number;
  /** Number of EMIs. */
  months: number;
  /** When interest nobody has paid joins the loan: once, as the EMIs start, or every month. */
  adds: 'once' | 'monthly';
  /** What the government pays of the interest: nothing, PM-Vidyalaxmi's 3%, or all of it. */
  help: 'none' | 'part' | 'all';
}

/** Paid before the EMIs: the same amount every month, all interest as it is due, or in the end. */
export type EarlyPayment = Paise | 'interest' | 'last';

export interface EducationRow {
  month: number;
  date: string;
  released: Paise;
  /** Interest charged, and how much of it the government pays. */
  interest: Paise;
  helped: Paise;
  paid: Paise;
  /** The part of the payment that is interest. Interest that joined the loan is principal by then. */
  interestPaid: Paise;
  closing: Paise;
}

export interface EducationPlan {
  rows: EducationRow[];
  /** Owed as the EMIs start, and the part of it that is unpaid interest. */
  owed: Paise;
  unpaidInterest: Paise;
  emi: Paise;
  paidBefore: Paise;
  helped: Paise;
  /** Everything the borrower pays, less the money lent. */
  totalInterest: Paise;
}

/** Equal parts: the first at the start, then one every so many months of the course. 0 is all at once. */
export function equalReleases(amount: Paise, courseMonths: number, every: number): Release[] {
  const count = every === 0 ? 1 : Math.ceil(courseMonths / every);
  const part = Math.floor(amount / count);
  return Array.from({ length: count }, (_, i) => ({
    month: 1 + i * every,
    // The last part also has the paise that don't divide.
    amount: i === count - 1 ? amount - part * i : part,
  }));
}

/** A loan with nothing to repay until some time after the course, when the EMIs start. */
export function educationLoan(loan: EducationLoan, early: EarlyPayment = 0): EducationPlan {
  const { studyRatePct, annualRatePct, courseMonths, months } = loan;
  const before = courseMonths + loan.breakMonths;
  const helpPct = { none: 0, part: Math.min(STUDY_HELP.partPct, studyRatePct), all: studyRatePct }[
    loan.help
  ];
  const rows: EducationRow[] = [];
  const add = (row: Omit<EducationRow, 'month' | 'date'>): void => {
    const month = rows.length + 1;
    rows.push({ month, date: addMonths(loan.start, month), ...row });
  };

  let principal = 0;
  let unpaid = 0;
  for (let month = 1; month <= before; month++) {
    const released = loan.releases.reduce((t, r) => t + (r.month === month ? r.amount : 0), 0);
    principal += released;
    const interest = monthlyInterest(
      loan.adds === 'monthly' ? principal + unpaid : principal,
      studyRatePct,
    );
    const helped =
      month <= courseMonths + STUDY_HELP.monthsAfter
        ? monthlyInterest(Math.min(principal, STUDY_HELP.most), helpPct)
        : 0;
    unpaid += interest - helped;
    const paid =
      early === 'interest' || (early === 'last' && month === before)
        ? unpaid
        : early === 'last'
          ? 0
          : Math.min(early, principal + unpaid);
    // A payment covers the interest first.
    const interestPaid = Math.min(paid, unpaid);
    unpaid -= interestPaid;
    principal -= paid - interestPaid;
    add({ released, interest, helped, paid, interestPaid, closing: principal + unpaid });
  }

  const owed = principal + unpaid;
  const emi = owed > 0 ? emiFor(owed, annualRatePct, months) : 0;
  for (let balance = owed, left = months; balance > 0; left--) {
    const interest = monthlyInterest(balance, annualRatePct);
    const paid = left > 1 ? Math.min(emi, balance + interest) : balance + interest;
    balance += interest - paid;
    add({ released: 0, interest, helped: 0, paid, interestPaid: interest, closing: balance });
  }

  const sum = (of: 'released' | 'paid' | 'helped', upTo = rows.length): Paise =>
    rows.slice(0, upTo).reduce((t, r) => t + r[of], 0);
  return {
    rows,
    owed,
    unpaidInterest: unpaid,
    emi,
    paidBefore: sum('paid', before),
    helped: sum('helped'),
    totalInterest: sum('paid') - sum('released'),
  };
}

export interface StudyWay {
  /**
   * What is paid until the EMIs start: nothing, the same amount every month, all the interest every
   * month, or all of it at once in the end. 'sooner' has nothing to pay, but no break either.
   */
  id: 'nothing' | 'some' | 'interest' | 'last' | 'sooner';
  plan: EducationPlan;
  /** What the money for the interest earns while it waits to be paid. Only for 'last'. */
  earned: Paise;
  /** How much better off it leaves you than paying nothing until the EMIs. */
  saving: Paise;
}

export interface StudyOptions {
  /** What you could pay every month until the EMIs start. */
  monthly: Paise;
  /** Points off the rate for paying all interest as it falls due, and whether the EMIs get it too. */
  cutPct: number;
  cutLasts: boolean;
  /** Growth a year of the savings from which the interest is paid in the end. */
  savingsPct: number;
}

/** The ways to get to the first EMI, each against paying nothing until then. */
export function waysToFirstEmi(loan: EducationLoan, options: StudyOptions): StudyWay[] {
  const { monthly, cutPct, cutLasts, savingsPct } = options;
  const nothing = educationLoan(loan);
  const way = (id: StudyWay['id'], plan: EducationPlan, earned = 0): StudyWay => ({
    id,
    plan,
    earned,
    saving: nothing.totalInterest - plan.totalInterest + earned,
  });
  const ways = [way('nothing', nothing)];
  if (monthly > 0) ways.push(way('some', educationLoan(loan, monthly)));
  if (nothing.unpaidInterest > 0) {
    const atLowerRate = {
      ...loan,
      studyRatePct: lower(loan.studyRatePct, cutPct),
      annualRatePct: cutLasts ? lower(loan.annualRatePct, cutPct) : loan.annualRatePct,
    };
    ways.push(way('interest', educationLoan(atLowerRate, 'interest')));
    // Where interest is charged on unpaid interest, waiting costs more than savings earn.
    if (loan.adds === 'once') {
      const growth = monthlyGrowth(savingsPct);
      const paid = educationLoan(loan, 'interest').rows.slice(
        0,
        loan.courseMonths + loan.breakMonths,
      );
      const saved = paid.reduce((pot, row) => pot * (1 + growth) + row.paid, 0);
      const last = educationLoan(loan, 'last');
      ways.push(way('last', last, Math.round(saved - last.paidBefore)));
    }
  }
  if (loan.breakMonths > 0) ways.push(way('sooner', educationLoan({ ...loan, breakMonths: 0 })));
  return ways;
}

export interface StudyTaxYear {
  startYear: number;
  interestPaid: Paise;
  /** The part of it that comes off income: all, or nothing once the eight years are over. */
  deduction: Paise;
  taxSaved: Paise;
}

/** Tax saved in each year in which interest is paid. There is no upper limit, only a last year. */
export function educationTax(
  rows: readonly Pick<EducationRow, 'date' | 'interestPaid'>[],
  marginalRatePct: number,
): StudyTaxYear[] {
  const years = new Map<number, Paise>();
  for (const { date, interestPaid } of rows) {
    if (interestPaid === 0) continue;
    const year = financialYear(date);
    years.set(year, (years.get(year) ?? 0) + interestPaid);
  }
  const first = Math.min(...years.keys());
  return [...years].map(([startYear, interestPaid]) => {
    const deduction = startYear < first + STUDY_TAX_YEARS ? interestPaid : 0;
    return {
      startYear,
      interestPaid,
      deduction,
      taxSaved: percentOf(deduction, marginalRatePct),
    };
  });
}
