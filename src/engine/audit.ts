import { addMonths, dayText, isLeapYear } from './calendar.ts';
import type { Paise } from './money.ts';
import { repoRange, type RateRange } from './repo.ts';
import type { Entry } from './statement.ts';

/** How a lender counts interest: on each day's balance, or a twelfth of a year at a time. */
export type InterestBasis = 'days' | 'months';

/** The interest added on one day, and the rate it works out to. */
export interface ChargedPeriod {
  /** It covers the days from `from` up to, but not including, `to`, the day it was added. */
  from: number;
  to: number;
  interest: Paise;
  ratePct: number;
  /** The balance that the interest was counted on. If that changed from day to day, the average. */
  balance: Paise;
  /** Interest given back inside the period. */
  refund: Paise;
  /** Interest that a rate of 1% a year adds on each day. */
  perDay: readonly { from: number; days: number; interest: number }[];
  /** What moving every payment in the period by one day changes, for a rate of 1%. */
  oneDay: number;
}

export interface Charged {
  basis: InterestBasis;
  periods: ChargedPeriod[];
  /** Interest given back after the last period. */
  refund: Paise;
}

interface Stretch {
  from: number;
  to: number;
  interest: Paise;
  refund: Paise;
  /** Paid in and added, all together. */
  moved: Paise;
  held: { from: number; days: number; balance: Paise }[];
}

/** Splits a statement into the stretches between one interest entry and the next. */
function stretches(entries: readonly Entry[]): { found: Stretch[]; refund: Paise } {
  const found: Stretch[] = [];
  const begin = (day: number): Stretch => ({
    from: day,
    to: day,
    interest: 0,
    refund: 0,
    moved: 0,
    held: [],
  });
  /** The stretch being read. Null while it isn't known up to when interest has been added. */
  let open: Stretch | null = null;
  let last: Entry | undefined;
  for (const entry of entries) {
    const { day, kind, amount } = entry;
    if (open && last && day > last.day) {
      open.held.push({ from: last.day, days: day - last.day, balance: last.balance });
    }
    if (kind === 'unknown') open = null;
    else if (kind === 'start') open = begin(day);
    else if (kind === 'interest') {
      const previous = found.at(-1);
      if (open && day > open.from) found.push({ ...open, to: day, interest: amount });
      // Some lenders split a month's interest over two entries on one day.
      else if (open && previous?.to === day) previous.interest += amount;
      open = begin(day);
    } else if (open) {
      open.moved += amount;
      if (kind === 'refund') open.refund += amount;
    }
    last = entry;
  }
  return { found, refund: open?.refund ?? 0 };
}

const sum = (values: readonly number[]): number => values.reduce((t, v) => t + v, 0);

/** The balance that interest was counted on, and what a rate of 1% a year adds to it each day. */
function countInterest(
  { from, to, held }: Stretch,
  basis: InterestBasis,
): Pick<ChargedPeriod, 'balance' | 'perDay'> {
  const days = to - from;
  if (basis === 'days') {
    return {
      balance: sum(held.map((h) => h.balance * h.days)) / days,
      perDay: held.map((h) => ({ from: h.from, days: h.days, interest: h.balance / 36_500 })),
    };
  }
  // A payment made during the month lowers the interest only from the next one.
  const balance = held[0]?.balance ?? 0;
  const months = Math.abs(days - 30.4) < 4 ? 1 : (days * 12) / 365;
  return { balance, perDay: [{ from, days, interest: (balance * months) / 1200 / days }] };
}

/** The middle value or, of two, the lower. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
}

/**
 * The yearly rate behind each interest entry.
 *
 * A statement doesn't say how the interest was counted, but a loan's rate stays put in most months.
 * Counted the wrong way, it seems to jump with the length of each month. So counting by months is
 * taken to be right only if it gives a clearly steadier rate.
 */
export function chargedRates(entries: readonly Entry[], basis?: InterestBasis): Charged {
  const { found, refund } = stretches(entries);
  const count = (by: InterestBasis): { periods: ChargedPeriod[]; jump: number } => {
    const periods = found.flatMap((stretch): ChargedPeriod[] => {
      const { from, to, interest, moved } = stretch;
      const { balance, perDay } = countInterest(stretch, by);
      const onePercent = sum(perDay.map((part) => part.interest * part.days));
      // Nothing can be said while nothing is owed.
      if (onePercent <= 0) return [];
      const ratePct = interest / onePercent;
      const oneDay = by === 'days' ? moved / 36_500 : 0;
      return [{ from, to, interest, ratePct, balance, refund: stretch.refund, perDay, oneDay }];
    });
    const rates = periods.map((period) => period.ratePct);
    const jumps = rates.slice(1).map((rate, i) => Math.abs(rate - (rates[i] ?? 0)));
    return { periods, jump: median(jumps) };
  };
  const byDays = count('days');
  const byMonths = count('months');
  const chosen = basis ?? (byMonths.jump < byDays.jump / 2 ? 'months' : 'days');
  return { basis: chosen, periods: (chosen === 'days' ? byDays : byMonths).periods, refund };
}

/** The rates that a lender may charge on a day. */
export type AgreedRate = (day: number) => RateRange;

/**
 * A margin over the repo rate. The lender may take up to `resetMonths` to pass a change on, so any
 * repo rate from those months is allowed.
 */
export const repoLinked =
  (marginPct: number, resetMonths: number): AgreedRate =>
  (day) => {
    const { low, high } = repoRange(day, resetMonths);
    return { low: low + marginPct, high: high + marginPct };
  };

/** Rates the lender has announced. In the month of a change, the old and new rate are both allowed. */
export function announcedRates(
  firstPct: number,
  changes: readonly { from: string; ratePct: number }[],
): AgreedRate {
  const ordered = [...changes].sort((a, b) => a.from.localeCompare(b.from));
  return (day) => {
    const month = dayText(day).slice(0, 7);
    const past = ordered.filter((c) => c.from < month).at(-1)?.ratePct ?? firstPct;
    const now = ordered.filter((c) => c.from === month).map((c) => c.ratePct);
    return { low: Math.min(past, ...now), high: Math.max(past, ...now) };
  };
}

const yearOf = (day: number): number => Number(dayText(day).slice(0, 4));

/** Whether a lender may have divided the interest of a period by 366 days instead of 365. */
const mayUse366 = (basis: InterestBasis, { from, to }: ChargedPeriod): boolean =>
  basis === 'days' && (isLeapYear(yearOf(from)) || isLeapYear(yearOf(to - 1)));

const interestAt1Pct = ({ perDay }: ChargedPeriod): number =>
  sum(perDay.map((part) => part.interest * part.days));

/** Room for rounding to the rupee, and for counting the day of a payment either way. */
const roomAt = (ratePct: number, { oneDay }: ChargedPeriod): number => 100 + oneDay * ratePct;

/**
 * The rate a lender most likely used for a period. Rates are round figures, so of those that explain
 * the interest, the roundest is taken.
 */
export function likelyRate(period: ChargedPeriod, basis: InterestBasis): number {
  const { ratePct } = period;
  const toTheRupee = 50 / interestAt1Pct(period);
  const withinRoom = roomAt(ratePct, period) / interestAt1Pct(period);
  const by366 = mayUse366(basis, period) ? (ratePct * 366) / 365 : ratePct;
  // Each try has a rate, how many steps there are in one percent, and how far off it may be.
  for (const [rate, steps, off] of [
    [ratePct, 20, toTheRupee],
    [ratePct, 100, toTheRupee],
    [by366, 20, toTheRupee],
    [by366, 100, toTheRupee],
    [ratePct, 20, withinRoom],
    [ratePct, 100, withinRoom],
  ] as const) {
    const rounded = Math.round(rate * steps) / steps;
    if (Math.abs(rounded - rate) <= off) return rounded;
  }
  return Math.round(ratePct * 1000) / 1000;
}

/** The margin over the repo rate at the start of a statement. */
export function firstMargin({ basis, periods }: Charged, resetMonths: number): number | null {
  const margins = periods.map((period) => {
    const before = repoRange(period.from, resetMonths);
    const after = repoRange(period.to - 1, resetMonths);
    // Exact only once the repo rate has been still for long enough to have reached the loan.
    const still =
      before.low === before.high && after.low === after.high && after.low === before.low;
    return { still, margin: likelyRate(period, basis) - before.high };
  });
  const first = margins.find((m) => m.still) ?? margins[0];
  return first ? Math.max(0, Math.round(first.margin * 1000) / 1000) : null;
}

export interface CheckedPeriod extends ChargedPeriod {
  /** Lowest and highest agreed rate, averaged over the period. */
  agreed: RateRange;
  /** Interest beyond the highest agreed rate or, below zero, short of the lowest. */
  excess: Paise;
}

export interface InterestCheck {
  periods: CheckedPeriod[];
  /** Sum of the periods above the agreed rate, and of those below it. */
  over: Paise;
  under: Paise;
  /** Interest the lender gave back. */
  refunded: Paise;
  /** How much more is owed than there should be: the excess, and the interest it has drawn since. */
  total: Paise;
}

/** Compares the interest charged with the rates that were agreed. */
export function checkInterest(charged: Charged, agreed: AgreedRate): InterestCheck {
  // Interest runs from one day to the next, and lenders differ on which of the two it belongs to.
  const overnight = (day: number): RateRange => {
    const [before, after] = [agreed(day), agreed(day + 1)];
    return { low: Math.min(before.low, after.low), high: Math.max(before.high, after.high) };
  };
  let total = 0;
  const periods = charged.periods.map((period): CheckedPeriod => {
    const { interest, balance, refund } = period;
    const parts = period.perDay.flatMap(({ from, days, interest: weight }) =>
      Array.from({ length: days }, (_, i) => ({ weight, ...overnight(from + i) })),
    );
    const onePercent = interestAt1Pct(period);
    const byDays = charged.basis === 'days';
    // A lender that counts in months uses one rate for the whole month.
    const high = byDays
      ? sum(parts.map((p) => p.weight * p.high)) / onePercent
      : Math.max(...parts.map((p) => p.high));
    const low = byDays
      ? sum(parts.map((p) => p.weight * p.low)) / onePercent
      : Math.min(...parts.map((p) => p.low));
    const most = onePercent * high;
    const least = onePercent * low;
    const room = roomAt(high, period);
    const over = interest > most + room ? interest - most : 0;
    const lowest = mayUse366(charged.basis, period) ? (least * 365) / 366 : least;
    const under = interest < lowest - room ? least - interest : 0;
    const excess = Math.round(over - under);
    // Earlier excess has raised the balance, and so this month's interest as well.
    total -= refund;
    total += excess + Math.round((total * (interest - excess)) / balance);
    return { ...period, agreed: { low, high }, excess };
  });
  const excesses = periods.map((p) => p.excess);
  return {
    periods,
    over: sum(excesses.filter((e) => e > 0)),
    under: 0 - sum(excesses.filter((e) => e < 0)),
    refunded: sum(charged.periods.map((p) => p.refund)) + charged.refund,
    total: total - charged.refund,
  };
}

/** Months in a row at one rate, all of them within what was agreed or all outside it. */
export interface RateRun {
  from: number;
  /** The days on which the first and the last interest of the run was added. */
  first: number;
  to: number;
  months: number;
  ratePct: number;
  /** The highest rate agreed for all of these months or, if the rate was too low, the lowest. */
  limitPct: number;
  interest: Paise;
  excess: Paise;
}

export function rateRuns(periods: readonly CheckedPeriod[]): RateRun[] {
  const round = (value: number): number => Math.round(value * 100) / 100;
  /** What the rate can be off by, because interest is rounded to the rupee. */
  const blur = (p: CheckedPeriod): number => 0.005 + 50 / interestAt1Pct(p);
  const limit = (p: CheckedPeriod): number => (p.excess < 0 ? p.agreed.low : p.agreed.high);
  const groups: [CheckedPeriod, ...CheckedPeriod[]][] = [];
  for (const period of periods) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    const same =
      last?.to === period.from &&
      Math.abs(last.ratePct - period.ratePct) <= blur(last) + blur(period) &&
      Math.sign(last.excess) === Math.sign(period.excess) &&
      (period.excess === 0 || round(limit(last)) === round(limit(period)));
    if (group && same) group.push(period);
    else groups.push([period]);
  }
  return groups.map((group): RateRun => {
    const [start] = group;
    const interest = sum(group.map((p) => p.interest));
    return {
      from: start.from,
      first: start.to,
      to: group.at(-1)?.to ?? start.to,
      months: group.length,
      ratePct: round(interest / sum(group.map(interestAt1Pct))),
      limitPct: Math.min(...group.map((p) => round(limit(p)))),
      interest,
      excess: sum(group.map((p) => p.excess)),
    };
  });
}

/** What a statement says about the loan now, to plan with. */
export function loanNow(
  entries: readonly Entry[],
): { owed: Paise; emi: Paise; nextEmi: string } | null {
  const last = entries.at(-1);
  const payments = entries.filter((e) => e.kind === 'paid').map((e) => e.amount);
  if (!last || payments.length === 0) return null;
  // The usual payment is the one made most often of late.
  const recent = payments.slice(-12).reverse();
  const count = (amount: Paise): number => recent.filter((p) => p === amount).length;
  const emi = recent.reduce((best, next) => (count(next) > count(best) ? next : best));
  return {
    owed: last.balance,
    emi,
    nextEmi: addMonths(dayText(last.day).slice(0, 7), 1),
  };
}
