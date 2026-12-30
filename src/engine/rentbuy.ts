import { monthlyGrowth } from './irr.ts';
import type { Paise } from './money.ts';
import { buildSchedule, type Row } from './schedule.ts';

export interface RentBuyInput {
  price: Paise;
  downPayment: Paise;
  /** Stamp duty and registration, in percent of the price. Paid with the down payment. */
  dutyPct: number;
  ratePct: number;
  months: number;
  /** Maintenance, repairs and property tax in the first year, a month. */
  upkeep: Paise;
  /** Rent for a home like this one in the first year, a month. */
  rent: Paise;
  /** Yearly rise in both the rent and the upkeep. */
  costGrowthPct: number;
  priceGrowthPct: number;
  /** Brokerage and other costs of a sale, in percent of the sale price. */
  sellingPct: number;
  /** Tax on the profit from a sale, in percent. */
  gainsTaxPct: number;
  /** Yearly growth of invested money, after tax. */
  returnPct: number;
  years: number;
}

/** Where both households stand if the home is sold after this many years. */
export interface RentBuyYear {
  /** Money the buyer has once the loan, the sale and the tax are settled. */
  buy: Paise;
  /** Money the renter has. */
  rent: Paise;
  homeGain: Paise;
  interest: Paise;
  upkeep: Paise;
  duty: Paise;
  selling: Paise;
  tax: Paise;
  rentPaid: Paise;
  buyerGrowth: Paise;
  renterGrowth: Paise;
}

const share = (pct: number): number => pct / 100;

function loanRows(input: RentBuyInput): readonly Row[] {
  const principal = input.price - input.downPayment;
  if (principal <= 0) return [];
  const { ratePct: annualRatePct, months } = input;
  return buildSchedule({ principal, annualRatePct, months, firstEmi: '2000-01' }).rows;
}

function simulate(input: RentBuyInput, rows: readonly Row[]): RentBuyYear[] {
  const { price } = input;
  const loan = rows[0]?.opening ?? 0;
  const downPayment = price - loan;
  const duty = price * share(input.dutyPct);
  const monthly = monthlyGrowth(input.returnPct);

  const paid = { interest: 0, upkeep: 0, rent: 0 };
  const buyer = { pot: 0, added: 0 };
  const renter = { pot: downPayment + duty, added: downPayment + duty };
  const invest = (side: typeof buyer, amount: number): void => {
    side.pot = side.pot * (1 + monthly) + amount;
    side.added += amount;
  };

  const years: RentBuyYear[] = [];
  for (let year = 0; ; year++) {
    const value = price * (1 + share(input.priceGrowthPct)) ** year;
    const selling = value * share(input.sellingPct);
    const tax = Math.max(0, value - selling - price - duty) * share(input.gainsTaxPct);
    const owed = year === 0 ? loan : (rows[year * 12 - 1]?.closing ?? 0);
    years.push({
      buy: Math.round(value - selling - tax - owed + buyer.pot),
      rent: Math.round(renter.pot),
      homeGain: Math.round(value - price),
      interest: paid.interest,
      upkeep: Math.round(paid.upkeep),
      duty: Math.round(duty),
      selling: Math.round(selling),
      tax: Math.round(tax),
      rentPaid: Math.round(paid.rent),
      buyerGrowth: Math.round(buyer.pot - buyer.added),
      renterGrowth: Math.round(renter.pot - renter.added),
    });
    if (year >= input.years) return years;

    const costs = (1 + share(input.costGrowthPct)) ** year;
    const upkeep = input.upkeep * costs;
    const rent = input.rent * costs;
    for (let month = year * 12; month < (year + 1) * 12; month++) {
      const row = rows[month];
      const spare = (row?.emi ?? 0) + upkeep - rent;
      invest(renter, Math.max(spare, 0));
      invest(buyer, Math.max(-spare, 0));
      paid.interest += row?.interest ?? 0;
      paid.upkeep += upkeep;
      paid.rent += rent;
    }
  }
}

/**
 * Two households with the same money: one buys the home, one rents one like it.
 *
 * The renter invests what the buyer spends on the first day. After that both spend the same every
 * month: whoever has the smaller bill invests the difference. Index 0 is the day of purchase.
 */
export const rentOrBuy = (input: RentBuyInput): RentBuyYear[] => simulate(input, loanRows(input));

/** First year from which buying stays ahead to the end, or null if it never does. */
export function yearBuyingWins(years: readonly RentBuyYear[]): number | null {
  const behind = years.findLastIndex((year) => year.buy < year.rent);
  return behind === years.length - 1 ? null : behind + 1;
}

/** Halves the range until it is narrower than `width`. Null if `wins` is false even at the high end. */
function turningPoint(
  low: number,
  high: number,
  width: number,
  wins: (x: number) => boolean,
): number | null {
  if (!wins(high)) return null;
  if (wins(low)) return low;
  while (high - low > width) {
    const middle = (low + high) / 2;
    if (wins(middle)) high = middle;
    else low = middle;
  }
  return high;
}

export interface RentBuyLimits {
  /** Yearly rise in home prices above which buying wins. Null if even 50% is too little. */
  priceGrowthPct: number | null;
  /** First-year monthly rent above which buying wins. Null if even the full price is too little. */
  rent: Paise | null;
}

/** What would have to be true for buying to win after `input.years`, changing one figure at a time. */
export function whenBuyingWins(input: RentBuyInput): RentBuyLimits {
  const rows = loanRows(input);
  const wins = (change: Partial<RentBuyInput>): boolean => {
    const end = simulate({ ...input, ...change }, rows).at(-1);
    return end !== undefined && end.buy >= end.rent;
  };
  const rent = turningPoint(0, input.price, 50, (x) => wins({ rent: x }));
  return {
    priceGrowthPct: turningPoint(-50, 50, 0.001, (x) => wins({ priceGrowthPct: x })),
    rent: rent === null ? null : Math.round(rent),
  };
}
