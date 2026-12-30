import { monthlyInterest, percentOf, type Paise } from './money.ts';
import { buildSchedule } from './schedule.ts';

/** What a gram is worth, in thousandths of the price of 24-carat gold. It is the hallmark. */
export const FINENESS = { 24: 1000, 22: 916, 20: 833, 18: 750, 14: 585 } as const;
export type Carats = keyof typeof FINENESS;

export interface Gold {
  /** The gold alone, without stones. Used to a hundredth of a gram. */
  grams: number;
  carats: Carats;
  /** Of one gram of 24-carat gold. */
  price: Paise;
}

/** What a lender may count the gold as. Stones and making charges are worth nothing to it. */
export const goldValue = ({ grams, carats, price }: Gold): Paise =>
  Math.round((Math.round(grams * 100) * FINENESS[carats] * price) / 1e5);

/** The most of the gold's value that the RBI lets a lender lend, by the size of the loan. */
export const GOLD_LIMITS = [
  { upTo: 2_50_000_00, pct: 85 },
  { upTo: 5_00_000_00, pct: 80 },
  { upTo: Infinity, pct: 75 },
] as const;

/** Longest that a loan for personal use may run with nothing to pay until the end. */
export const LONGEST_BULLET = 12;

/** How it is repaid: all at the end, the loan at the end but its interest every month, or by EMI. */
export type GoldWay = 'end' | 'interest' | 'emi';

export interface GoldTerms {
  way: GoldWay;
  annualRatePct: number;
  months: number;
  /** The lender's own limit, if it is lower than the RBI's. */
  limitPct: number;
}

/** What a debt grows to if nothing is paid. Lenders add the interest to it every month. */
export function grown(owed: Paise, annualRatePct: number, months: number): Paise {
  let total = owed;
  for (let i = 0; i < months; i++) total += monthlyInterest(total, annualRatePct);
  return total;
}

/** The least that the gold has to be worth for a loan to stay within the limits. */
export function leastValue(owed: Paise, terms: GoldTerms): Paise {
  const { way, annualRatePct, months, limitPct } = terms;
  // With nothing to pay until the end, everything due then counts from the first day, and its size
  // decides the limit. Otherwise a month's interest is owed on top just before each payment.
  const counted = grown(owed, annualRatePct, way === 'end' ? months : 1);
  const size = way === 'end' ? counted : owed;
  const rbi = Math.max(...GOLD_LIMITS.map(({ upTo, pct }) => (size <= upTo ? pct : 0)));
  // In hundredths of a percent, so that every product is a whole number.
  return Math.ceil((counted * 1e4) / Math.round(Math.min(rbi, limitPct) * 100));
}

/** The most that can be owed on gold of this value, in whole rupees. */
export function mostOn(value: Paise, terms: GoldTerms): Paise {
  // A bigger loan always needs more gold, so half of what is left can be ruled out each time.
  let low = 0;
  let high = Math.floor(value / 100);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (leastValue(middle * 100, terms) <= value) low = middle;
    else high = middle - 1;
  }
  return low * 100;
}

export interface GoldPlan {
  /** Paid at the end of each month. */
  payments: Paise[];
  interest: Paise;
  /** The least that the gold has to be worth in each month. */
  floors: Paise[];
}

export function goldPlan(loan: Paise, terms: GoldTerms): GoldPlan {
  const { way, annualRatePct, months } = terms;
  /** Owed at the start of each month. */
  let owed: Paise[];
  let payments: Paise[];
  if (way === 'emi') {
    const { rows } = buildSchedule({ principal: loan, annualRatePct, months, firstEmi: '2000-01' });
    owed = rows.map((row) => row.opening);
    payments = rows.map((row) => row.emi);
  } else {
    owed = Array.from({ length: months }, (_, i) =>
      way === 'end' ? grown(loan, annualRatePct, i) : loan,
    );
    payments = owed.map((amount, i) => {
      const due = grown(amount, annualRatePct, 1);
      if (i === months - 1) return due;
      return way === 'end' ? 0 : due - loan;
    });
  }
  return {
    payments,
    interest: payments.reduce((a, b) => a + b, 0) - loan,
    floors: owed.map((amount, i) => leastValue(amount, { ...terms, months: months - i })),
  };
}

/** The same gold after a fall in its price, in percent. */
export const cheaper = (gold: Gold, fallPct: number): Gold => ({
  ...gold,
  price: percentOf(gold.price, 100 - fallPct),
});

/** Either of these brings a loan back within the limits: money, or more gold of the same kind. */
export interface GoldCall {
  payBack: Paise;
  addGrams: number;
}

/** What a lender can ask for if the price of gold falls now by some percent, but not all of it. */
export function ifPriceFalls(gold: Gold, loan: Paise, terms: GoldTerms, fallPct: number): GoldCall {
  const after = cheaper(gold, fallPct);
  const value = goldValue(after);
  const missing = Math.max(0, leastValue(loan, terms) - value);
  return {
    payBack: Math.max(0, loan - mostOn(value, terms)),
    // To the next hundredth of a gram.
    addGrams: Math.ceil((missing * 1e5) / (FINENESS[after.carats] * after.price)) / 100,
  };
}
