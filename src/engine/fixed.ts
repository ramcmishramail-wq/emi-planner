import { addMonths, monthsBetween } from './calendar.ts';
import { ceilToRupee, percentOf, type Paise } from './money.ts';
import { rawEmi } from './emi.ts';
import { REPO_CHANGES, type RepoPeriod } from './repo.ts';

/** One loan, offered at a floating rate and at a fixed one. */
export interface RateOffers {
  principal: Paise;
  months: number;
  /** The floating rate today. */
  floatingPct: number;
  fixedPct: number;
  /** For how many EMIs the rate is fixed. After that, this loan floats like the other one. */
  fixedMonths: number;
  /** What the lender takes if the loan is repaid while its rate is fixed, in percent, with GST. */
  exitPct: number;
  /** The loan ends after this many EMIs. What is still owed is repaid then. */
  endsAfter: number;
}

/** How far the floating rate has moved from where it started, in points, when an EMI is due. */
export type RatePath = (instalment: number) => number;

/** Banks reset a floating rate at least once in three months. */
const RESET = 3;

/** One move, at the first reset. */
export const movesBy =
  (points: number): RatePath =>
  (instalment) =>
    instalment > RESET ? points : 0;

const [FIRST_DAY = '', FIRST_RATE = 0] = REPO_CHANGES[0] ?? [];
const BEFORE = FIRST_DAY.slice(0, 7);
/** The first month in which a loan can start, and still have every change of the repo rate. */
const FIRST_MONTH = addMonths(BEFORE, 1);
/** The repo rate at the end of every month, from the one before that on. */
const REPO: readonly number[] = (() => {
  const rates = [FIRST_RATE];
  for (const [day, ratePct] of REPO_CHANGES) {
    const at = monthsBetween(BEFORE, day.slice(0, 7));
    while (rates.length <= at) rates.push(rates.at(-1) ?? 0);
    rates[at] = ratePct;
  }
  return rates;
})();

/**
 * What the RBI did in a period, with the first EMI in its first month. A move reaches the loan at
 * the first reset after the month it was made in. After the period, the rate stays where it is.
 */
export function repeats({ from, to }: RepoPeriod): RatePath {
  const start = monthsBetween(BEFORE, from) - 1;
  const length = monthsBetween(from, to) + 1;
  return (instalment) => {
    const passed = Math.min(length, instalment - 1 - ((instalment - 1) % RESET));
    return (REPO[start + passed] ?? 0) - (REPO[start] ?? 0);
  };
}

export interface RateCosts {
  /** Interest paid on the floating loan by the time it ends. */
  floating: Paise;
  /** The same for the fixed rate, with what the lender takes for ending it early. */
  fixed: Paise;
  /** The part of it that the lender takes. */
  exitCharge: Paise;
  /** The EMI of the floating loan in its last month. */
  lastEmi: Paise;
}

/**
 * Interest that a loan has cost by the time it ends. Whenever its rate changes, so does its EMI, and
 * the tenure stays. EMIs are not rounded here, so that a small change in the rate always counts.
 */
function run(loan: RateOffers, rateAt: (instalment: number) => number) {
  const { principal, months, endsAfter } = loan;
  let [owed, paid, emi] = [principal, 0, 0];
  for (let month = 1; month <= endsAfter;) {
    const rate = rateAt(month);
    let next = month + 1;
    while (next <= endsAfter && rateAt(next) === rate) next++;
    const left = months - month + 1;
    emi = rawEmi(owed, rate, left);
    paid += emi * (next - month);
    month = next;
    // What is still owed is what the EMIs that are left can repay.
    owed = month > months ? 0 : emi / rawEmi(1, rate, months - month + 1);
  }
  // Without interest, this can come out a hair below zero.
  return { interest: Math.max(0, paid + owed - principal), owed, emi };
}

/** What each rate costs, if the floating one moves along a path. */
export function compareRates(offers: RateOffers, path: RatePath): RateCosts {
  const { floatingPct, fixedPct, fixedMonths, endsAfter } = offers;
  const floats = (instalment: number): number =>
    Math.max(0, Math.round((floatingPct + path(instalment)) * 10_000) / 10_000);
  const floating = run(offers, floats);
  const fixed = run(offers, (instalment) =>
    instalment <= fixedMonths ? fixedPct : floats(instalment),
  );
  const exitCharge =
    endsAfter < fixedMonths ? percentOf(Math.round(fixed.owed), offers.exitPct) : 0;
  return {
    floating: Math.round(floating.interest),
    fixed: Math.round(fixed.interest) + exitCharge,
    exitCharge,
    lastEmi: ceilToRupee(floating.emi),
  };
}

/** What the fixed rate saves, if the floating one moves along a path. */
export function fixedSaves(offers: RateOffers, path: RatePath): Paise {
  const { floating, fixed } = compareRates(offers, path);
  return floating - fixed;
}

/**
 * The smallest rise of the floating rate, in hundredths of a point, with which the fixed rate costs
 * no more. It is below zero if the floating rate has to fall for it to win, -Infinity if the fixed
 * rate wins whatever happens, and Infinity if it never does.
 */
export function winsFrom(offers: RateOffers): number {
  const wins = (hundredths: number): boolean => fixedSaves(offers, movesBy(hundredths / 100)) >= 0;
  let [low, high] = [-Math.ceil(offers.floatingPct * 100), 100_00];
  if (wins(low)) return -Infinity;
  if (!wins(high)) return Infinity;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (wins(middle)) high = middle;
    else low = middle;
  }
  return high / 100;
}

/** What the fixed rate would have saved on a loan that began in some month. */
export interface RateReplay {
  /** Month of the first EMI. */
  from: string;
  /** The repo rate when that month began. */
  repoPct: number;
  saves: Paise;
}

/** The loan, begun in every month since 2004 from which the RBI's moves are known to its end. */
export function everyStart(offers: RateOffers): RateReplay[] {
  const count = Math.max(0, REPO.length - offers.endsAfter);
  return Array.from({ length: count }, (_, i) => {
    const from = addMonths(FIRST_MONTH, i);
    const to = addMonths(from, offers.endsAfter - 1);
    return { from, repoPct: REPO[i] ?? 0, saves: fixedSaves(offers, repeats({ from, to })) };
  });
}
