import { monthsFor } from './emi.ts';
import { grown } from './gold.ts';
import { monthlyInterest, nearest, percentOf, type Paise } from './money.ts';
import { buildSchedule } from './schedule.ts';

/** A fixed deposit whose interest stays in it until the end. */
export interface Deposit {
  /** Put in at the start. */
  amount: Paise;
  annualRatePct: number;
  /** How long it runs, and how many whole months of that are over. */
  months: number;
  held: number;
  /** What the bank pays a year for the months that are over, if the deposit is broken now. */
  brokenPct: number;
  /** What a new deposit pays a year for the months that are left. */
  newPct: number;
  /** Tax on interest. */
  taxPct: number;
}

/** Up to this many months, banks pay simple interest. After that, it is added every quarter. */
const SIMPLE = 6;

/** How many times over a deposit grows. In a quarter that isn't over, interest is simple. */
export function growth(annualRatePct: number, months: number, quarterly = months > SIMPLE): number {
  const quarters = quarterly ? Math.floor(months / 3) : 0;
  return (
    (1 + annualRatePct / 400) ** quarters * (1 + (annualRatePct * (months - 3 * quarters)) / 1200)
  );
}

/** The same for an amount, with interest rounded to the paisa whenever it is added. */
function growsTo(
  amount: Paise,
  annualRatePct: number,
  months: number,
  quarterly = months > SIMPLE,
): Paise {
  let worth = amount;
  let left = months;
  // The interest of three months is that of one month at three times the rate.
  for (; quarterly && left >= 3; left -= 3) worth += monthlyInterest(worth, annualRatePct * 3);
  return worth + monthlyInterest(worth, annualRatePct * left);
}

/** What it has grown to after so many months, if it isn't broken. */
export const worthAfter = ({ amount, annualRatePct, months }: Deposit, passed = months): Paise =>
  growsTo(amount, annualRatePct, passed, months > SIMPLE);

/** What the bank pays out if it is broken now. */
export const brokenFor = ({ amount, brokenPct, held }: Deposit): Paise =>
  growsTo(amount, brokenPct, held);

/** Where a choice leads by the day on which the deposit was to end. */
export interface InTheEnd {
  /** What deposits come to, and the tax on their interest. */
  worth: Paise;
  tax: Paise;
  /** EMIs that were no longer due, saved in new deposits, after tax. */
  saved: Paise;
  /** What is still owed on a loan. */
  owed: Paise;
}

const inTheEnd = ({ amount, taxPct }: Deposit, worth: Paise): InTheEnd => ({
  worth,
  tax: percentOf(worth - amount, taxPct),
  saved: 0,
  owed: 0,
});

/** The deposit goes on. */
export const ifKept = (deposit: Deposit): InTheEnd => inTheEnd(deposit, worthAfter(deposit));

/** It is broken now, and all of it goes into a new deposit for the months that are left. */
export const ifMoved = (deposit: Deposit): InTheEnd =>
  inTheEnd(deposit, growsTo(brokenFor(deposit), deposit.newPct, deposit.months - deposit.held));

/** How much more one choice leaves than another. */
export const aheadBy = (one: InTheEnd, other: InTheEnd): Paise =>
  one.worth - one.tax + one.saved - one.owed - (other.worth - other.tax + other.saved - other.owed);

/** What the new deposit has to pay a year for the move to change nothing. */
export function rateToMove(deposit: Deposit): number {
  const left = deposit.months - deposit.held;
  const wanted = worthAfter(deposit) / brokenFor(deposit);
  if (left <= SIMPLE) return ((wanted - 1) * 1200) / left;
  let [low, high] = [-100, 1000];
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (growth(middle, left) < wanted) low = middle;
    else high = middle;
  }
  return high;
}

/** What a rupee that is saved after so many months comes to on the last day, after tax. */
const later = ({ months, held, newPct, taxPct }: Deposit, passed: number): number =>
  1 + (growth(newPct, months - held - passed) - 1) * (1 - taxPct / 100);

/** A loan that the deposit could repay. */
export interface OwnLoan {
  principal: Paise;
  annualRatePct: number;
  months: number;
  /** What the lender takes of the money repaid, with GST. */
  chargePct: number;
}

export interface Repayment {
  /** What the loan gets, what its lender takes for that, and what is broken of the money put in. */
  repaid: Paise;
  charge: Paise;
  taken: Paise;
  kept: InTheEnd;
  then: InTheEnd;
  /** How much sooner the loan is over, and how much less interest it costs in all. */
  sooner: number;
  lessInterest: Paise;
}

/**
 * Breaking the deposit now to repay a loan, against keeping both. The EMI stays the same.
 *
 * What the loan doesn't need stays in the deposit, or goes into a new one if the bank breaks only
 * all of it. EMIs that are no longer due go into new deposits too.
 */
export function repayWith(deposit: Deposit, loan: OwnLoan, partly: boolean): Repayment {
  const { amount, annualRatePct, months, held, newPct, taxPct } = deposit;
  const { principal, chargePct } = loan;
  const left = months - held;
  const broken = brokenFor(deposit);
  const inFull = principal + percentOf(principal, chargePct);
  const used = Math.min(broken, inFull);
  const repaid = used < inFull ? nearest(used / (1 + chargePct / 100)) : principal;
  const taken = partly ? nearest((amount * used) / broken) : amount;
  const worth = partly
    ? growsTo(amount - taken, annualRatePct, months)
    : growsTo(broken - used, newPct, left);

  const plain = { ...loan, firstEmi: '2000-01' };
  const before = buildSchedule(plain);
  const { firstEmi: emi } = before;
  const owes = principal - repaid;
  const after =
    owes > 0
      ? buildSchedule({
          ...plain,
          principal: owes,
          months: monthsFor(owes, loan.annualRatePct, emi),
          emi,
        })
      : null;
  const saved = before.rows
    .slice(0, left)
    .reduce(
      (sum, row, i) => sum + (row.emi - (after?.rows[i]?.emi ?? 0)) * later(deposit, i + 1),
      0,
    );
  return {
    repaid,
    charge: used - repaid,
    taken,
    kept: { ...ifKept(deposit), owed: before.rows[left - 1]?.closing ?? 0 },
    then: {
      worth,
      tax: percentOf(used + worth - amount, taxPct),
      saved: nearest(saved),
      owed: after?.rows[left - 1]?.closing ?? 0,
    },
    sooner: before.months - (after?.months ?? 0),
    lessInterest: before.totalInterest - (after?.totalInterest ?? 0),
  };
}

/** The lowest rate of the loan, to two decimals, at which repaying it pays. Null: not up to `most`. */
export function rateToRepay(
  deposit: Deposit,
  loan: OwnLoan,
  partly: boolean,
  most: number,
): number | null {
  const pays = (hundredths: number): boolean => {
    const { kept, then } = repayWith(deposit, { ...loan, annualRatePct: hundredths / 100 }, partly);
    return aheadBy(then, kept) >= 0;
  };
  let [low, high] = [-1, Math.round(most * 100)];
  if (!pays(high)) return null;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (pays(middle)) high = middle;
    else low = middle;
  }
  return high / 100;
}

/** Money that is needed now, and is there again some months later. */
export interface Need {
  amount: Paise;
  /** Not longer than the deposit still runs. */
  months: number;
  /** Whether it is paid back month by month, or all at the end. */
  way: 'monthly' | 'once';
}

export interface OtherLoan {
  annualRatePct: number;
  /** Paid at the start, with GST. */
  fee: Paise;
}

export type OtherLoans = Record<'borrow' | 'personal', OtherLoan>;

/** A loan on the deposit, a part of the deposit, all of it, or a loan that leaves it alone. */
export type MoneyFrom = 'borrow' | 'part' | 'all' | 'personal';

export interface MoneyWay {
  /** Paid a month, or once at the end: to the lender, or back into savings. */
  pay: Paise;
  /** How much less there is when the deposit was to end than if the money had cost nothing. */
  cost: Paise;
}

export type MoneyWays = Record<MoneyFrom, MoneyWay | null>;

/** Most banks lend no more than this of a deposit. */
export const LENT_PCT = 90;

/**
 * What the money costs, by where it comes from. A way that can't raise all of it is null.
 *
 * Whoever breaks the deposit pays the money back into new deposits, just as a borrower pays the
 * lender. Everything is counted on the day on which the deposit was to end, less tax on its interest.
 */
export function waysToRaise(deposit: Deposit, need: Need, loans: OtherLoans): MoneyWays {
  const { amount } = deposit;
  const untaxed = 1 - deposit.taxPct / 100;
  const last = later(deposit, need.months);
  const months = Array.from({ length: need.months }, (_, i) => later(deposit, i + 1));
  const back = need.way === 'once' ? need.amount : need.amount / need.months;
  const returned = back * (need.way === 'once' ? last : months.reduce((sum, x) => sum + x, 0));

  const lend = ({ annualRatePct, fee }: OtherLoan): MoneyWay => {
    if (need.way === 'once') {
      const pay = grown(need.amount, annualRatePct, need.months);
      return { pay, cost: nearest(pay * last + fee * later(deposit, 0) - returned) };
    }
    const { rows, firstEmi } = buildSchedule({
      principal: need.amount,
      annualRatePct,
      months: need.months,
      firstEmi: '2000-01',
    });
    const paid = rows.reduce((sum, { emi }, i) => sum + emi * (months[i] ?? 0), 0);
    return { pay: firstEmi, cost: nearest(paid + fee * later(deposit, 0) - returned) };
  };

  const broken = brokenFor(deposit);
  /** What the deposit would leave after tax, and the tax on what the bank pays if it is broken. */
  const kept = amount + (worthAfter(deposit) - amount) * untaxed;
  const tax = (broken - amount) * (1 - untaxed);
  const pay = nearest(back);
  const share = need.amount / broken;
  const enough = share <= 1;
  return {
    borrow: need.amount <= percentOf(amount, LENT_PCT) ? lend(loans.borrow) : null,
    part: enough ? { pay, cost: nearest(share * (kept + tax) - returned) } : null,
    all: enough
      ? { pay, cost: nearest(kept + tax - (broken - need.amount) * later(deposit, 0) - returned) }
      : null,
    personal: lend(loans.personal),
  };
}

/** What each way costs if the money is needed for one month, for two, and so on until the end. */
export const costsByLength = (deposit: Deposit, need: Need, loans: OtherLoans): MoneyWays[] =>
  Array.from({ length: deposit.months - deposit.held }, (_, i) =>
    waysToRaise(deposit, { ...need, months: i + 1 }, loans),
  );

/** The cheaper way to break the deposit. Not every bank pays out only a part of it. */
export function cheapestBreak({ part, all }: MoneyWays, partly: boolean): 'part' | 'all' | null {
  if (!all || !part) return null;
  return partly && part.cost <= all.cost ? 'part' : 'all';
}

/** For how many months a loan on the deposit costs no more than breaking it. */
export function borrowUpTo(byLength: readonly MoneyWays[], partly: boolean): number {
  const longer = byLength.findIndex((ways) => {
    const from = cheapestBreak(ways, partly);
    return !ways.borrow || (from && (ways[from]?.cost ?? Infinity) < ways.borrow.cost);
  });
  return longer < 0 ? byLength.length : longer;
}
