import { shiftMonths } from './calendar.ts';
import { monthsFor } from './emi.ts';
import { monthlyInterest, percentOf, type Paise } from './money.ts';
import { buildSchedule, type Schedule } from './schedule.ts';

/** A time in which money is short, so that the EMI can't be paid in full. */
export interface Shortfall {
  /** Owed just before the first of these EMIs. */
  principal: Paise;
  annualRatePct: number;
  /** EMIs left, counting from the first one for which money is short. */
  months: number;
  /** Day on which that one is due. The others follow month by month. */
  firstDue: number;
  /** For how many EMIs money is short. */
  short: number;
  /** What can be paid a month meanwhile. */
  pay: Paise;
  /** Savings that top it up for as long as they last. */
  savings: Paise;
}

export interface ShortMonth {
  /** Day on which the EMI is due. */
  day: number;
  due: Paise;
  paid: Paise;
  /** What is still missing after this payment, from this EMI and the ones before it. */
  behind: Paise;
}

/** The loan as it was meant to go. */
export const plannedLoan = ({ principal, annualRatePct, months }: Shortfall): Schedule =>
  buildSchedule({ principal, annualRatePct, months, firstEmi: '2000-01' });

/** The EMIs for which money is short, and what is paid of them. */
export function shortMonths(shortfall: Shortfall, { rows }: Schedule): ShortMonth[] {
  let { savings } = shortfall;
  let behind = 0;
  return Array.from({ length: shortfall.short }, (_, i) => {
    const due = rows[i]?.emi ?? 0;
    const paid = Math.min(behind + due, shortfall.pay + savings);
    savings -= Math.max(0, paid - shortfall.pay);
    behind += due - paid;
    return { day: shiftMonths(shortfall.firstDue, i), due, paid, behind };
  });
}

const sum = (amounts: readonly Paise[]): Paise => amounts.reduce((total, x) => total + x, 0);

/** Never paying it back means that the EMI stays and the loan runs longer. */
export type CatchUp = 'once' | 'year' | 'end' | 'never';

export interface CaughtUp {
  /** Paid a month after the break. With 'year', it is this much for 12 months. */
  emi: Paise;
  /** The month in which the loan ends, counted from the first EMI for which money is short. */
  months: number;
  /** Paid in all beyond what would have been paid without a break. */
  cost: Paise;
}

export interface Break {
  /** What is missing from the EMIs. */
  missing: Paise;
  /** Owed after the break, and what would be owed then without one. */
  owed: Paise;
  planned: Paise;
  /** What each way to catch up comes to, or null if it is not possible. */
  ways: Record<Exclude<CatchUp, 'once'>, CaughtUp | null> & { once: CaughtUp };
}

/** What the wanted way to catch up comes to, or paying all at once if it is not possible. */
export function catchUpBy({ ways }: Break, wanted: CatchUp): CaughtUp & { way: CatchUp } {
  const chosen = ways[wanted];
  return chosen ? { way: wanted, ...chosen } : { way: 'once', ...ways.once };
}

/** A loan that would take longer than this is as good as never repaid. */
const LONGEST = 600;

/**
 * The lender takes what can be paid, and adds the rest of the interest to the loan.
 * What the borrower is then behind is like a small loan of its own at the same rate.
 */
export function takeBreak(shortfall: Shortfall): Break {
  const { principal, annualRatePct, months, short } = shortfall;
  const plan = plannedLoan(shortfall);
  const paid = shortMonths(shortfall, plan).map((month) => month.paid);
  const missing = sum(plan.rows.slice(0, short).map((row) => row.emi)) - sum(paid);
  const owed = paid.reduce(
    (balance, amount) => balance + monthlyInterest(balance, annualRatePct) - amount,
    principal,
  );
  const planned = plan.rows[short - 1]?.closing ?? 0;
  const behind = owed - planned;

  /** Repays `amount` in `length` months, or in as many as it takes with a given EMI. */
  const repay = (amount: Paise, length: number, emi?: Paise): Schedule | null =>
    amount > 0 && length >= 1 && length <= LONGEST
      ? buildSchedule({
          principal: amount,
          annualRatePct,
          months: length,
          firstEmi: '2000-01',
          ...(emi === undefined ? {} : { emi }),
        })
      : null;
  /** The whole loan after the break, repaid with `rest`. */
  const goOn = (rest: Schedule | null): CaughtUp | null =>
    rest && {
      emi: rest.firstEmi,
      months: short + rest.months,
      cost: sum(paid) + rest.totalPaid - plan.totalPaid,
    };
  const extra = repay(behind, 12);
  return {
    missing,
    owed,
    planned,
    ways: {
      once: { emi: plan.firstEmi, months: Math.max(months, short), cost: behind - missing },
      year: extra && {
        emi: extra.firstEmi + (planned > 0 ? plan.firstEmi : 0),
        months: Math.max(months, short + extra.months),
        cost: extra.totalPaid - missing,
      },
      end: goOn(repay(owed, months - short)),
      never: goOn(repay(owed, monthsFor(owed, annualRatePct, plan.firstEmi), plan.firstEmi)),
    },
  };
}

/** After how many days an EMI that is not paid changes how the RBI has lenders treat a loan. */
export const LATE_DAYS = { watched: 30, watchedMore: 60, bad: 90 } as const;
export type LateStage = keyof typeof LATE_DAYS;

/** Days that a lender has to wait before it can take a home and, after that, before it can sell it. */
export const HOME_NOTICE = { take: 60, sell: 30 } as const;

export interface Lateness {
  /** First day on which an EMI is that late, or null if none ever is. */
  reached: Record<LateStage, number | null>;
  /** How late the oldest EMI is on each due date, just before that day's payment. */
  ages: { day: number; late: number }[];
}

/** For how long after the money is back the EMIs are followed. */
const FOLLOWED = 12;

/**
 * No break is agreed, and EMIs are simply missed. What is paid goes to the oldest one first.
 * Once money is no longer short, the borrower pays the EMI again, with `extra` on top of the first
 * one and nothing on top of the others.
 */
export function goLate(
  shortfall: Shortfall,
  extra: Paise = 0,
  plan = plannedLoan(shortfall),
): Lateness {
  const { firstDue, short } = shortfall;
  const months = shortMonths(shortfall, plan);
  const day = (i: number): number => shiftMonths(firstDue, i);
  const length = short + FOLLOWED;
  /** All that has fallen due, and all that has been paid, up to and with each due date. */
  const due: Paise[] = [];
  const paid: Paise[] = [];
  for (let i = 0; i < length + short; i++) {
    due.push((due[i - 1] ?? 0) + (plan.rows[i]?.emi ?? 0));
    const more = months[i]?.paid ?? plan.firstEmi + (i === short ? extra : 0);
    paid.push(Math.min(due[i] ?? 0, (paid[i - 1] ?? 0) + more));
  }
  const settled = due.map((total) => paid.findIndex((amount) => amount >= total));
  const first = (days: number): number | null => {
    const i = settled.findIndex((at, k) => k < length && day(at) > day(k) + days);
    return i < 0 ? null : day(i) + days;
  };
  return {
    reached: {
      watched: first(LATE_DAYS.watched),
      watchedMore: first(LATE_DAYS.watchedMore),
      bad: first(LATE_DAYS.bad),
    },
    ages: Array.from({ length }, (_, i) => {
      const oldest = due.findIndex((total) => total > (paid[i - 1] ?? 0));
      return { day: day(i), late: oldest < 0 ? 0 : Math.max(0, day(i) - day(oldest)) };
    }),
  };
}

/** The smallest amount in whole rupees that works, given one that does. */
function leastThatWorks(works: (amount: Paise) => boolean, enough: Paise): Paise {
  if (works(0)) return 0;
  let [low, high] = [0, Math.ceil(enough / 100)];
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (works(middle * 100)) high = middle;
    else low = middle;
  }
  return high * 100;
}

/** The least that has to be paid a month, in whole rupees, for no EMI to be 90 days late. */
export function leastToStayGood(shortfall: Shortfall): Paise {
  const plan = plannedLoan(shortfall);
  // Whoever pays the whole EMI is never late.
  return leastThatWorks(
    (pay) => goLate({ ...shortfall, pay }, 0, plan).reached.bad === null,
    plan.firstEmi,
  );
}

/**
 * The least that has to be paid on top of the first EMI for which there is enough money again, in
 * whole rupees, for no EMI to be 90 days late. Null if one is by then.
 */
export function extraToStayGood(shortfall: Shortfall): Paise | null {
  const plan = plannedLoan(shortfall);
  const good = (extra: Paise): boolean => goLate(shortfall, extra, plan).reached.bad === null;
  const { missing } = takeBreak(shortfall);
  return good(missing) ? leastThatWorks(good, missing) : null;
}

export interface LateCharges {
  /** Charge a year on what is overdue, by the day. */
  latePct: number;
  /** Charge for every month in which the EMI can't be taken from the account. */
  bounce: Paise;
}

/** What missed EMIs cost in charges until the day on which money is no longer short. */
export function lateCharges(shortfall: Shortfall, { latePct, bounce }: LateCharges): Paise {
  const months = shortMonths(shortfall, plannedLoan(shortfall));
  const overdue = months.reduce(
    (total, { day, behind }, i) => total + behind * (shiftMonths(shortfall.firstDue, i + 1) - day),
    0,
  );
  const bounced = months.filter(({ due, paid }) => paid < due).length;
  return Math.round(percentOf(overdue, latePct) / 365) + bounced * bounce;
}
