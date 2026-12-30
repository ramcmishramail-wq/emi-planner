import { emiFor } from './emi.ts';
import { monthlyGrowth } from './irr.ts';
import { monthlyInterest, type Paise } from './money.ts';

/**
 * Savings, and a home loan they could be parked in. Such a loan is an overdraft: the bank charges
 * interest on what is owed less what is parked, and what is parked can be taken out again.
 */
export interface Parking {
  /** Borrowed now, or still owed. */
  principal: Paise;
  months: number;
  /** Rate of an ordinary home loan. */
  annualRatePct: number;
  /** Rate of the overdraft loan. */
  overdraftPct: number;
  savings: Paise;
  /** What can be saved every month on top of the EMI. */
  monthly: Paise;
  /** What savings earn in the bank in a year, after tax. */
  returnPct: number;
  /** Savings that stay in the bank if an ordinary loan is prepaid with the rest. */
  reserve: Paise;
}

/**
 * What to do with the savings: leave them in the bank beside an ordinary loan, park them in an
 * overdraft loan, or prepay an ordinary loan with them.
 */
export type SavingsWay = 'bank' | 'overdraft' | 'prepay';

/** Where a household stands at the end of a month. */
export interface Standing {
  /** Still owed, without counting what is parked. */
  owed: Paise;
  /** What it can take out: its savings in the bank, and what is parked in the loan. */
  money: Paise;
}

/** What a household would have left after clearing its loan. Negative if it can't yet. */
export const worth = ({ owed, money }: Standing): Paise => money - owed;

export interface ParkingPlan {
  /** Of the ordinary loan. */
  emi: Paise;
  overdraftEmi: Paise;
  /** Month by month. Index 0 is the first day. */
  ways: Record<SavingsWay, Standing[]>;
}

/** Three households with the same loan and savings, which spend the same every month. */
export function parkSavings(parking: Parking, until: number): ParkingPlan {
  const { principal, months, annualRatePct, overdraftPct, savings } = parking;
  const emi = emiFor(principal, annualRatePct, months);
  const overdraftEmi = emiFor(principal, overdraftPct, months);
  const budget = Math.max(emi, overdraftEmi) + parking.monthly;
  const growth = 1 + monthlyGrowth(parking.returnPct);

  /** Pays `first` at once and then up to `most` a month. The rest of the money is saved. */
  const follow = (ratePct: number, first: Paise, most: Paise): Standing[] => {
    let owed = principal - first;
    let saved = savings - first;
    const path = [{ owed, money: saved }];
    for (let month = 1; month <= until; month++) {
      const due = owed + monthlyInterest(owed, ratePct);
      const payment = month < months ? Math.min(most, due) : due;
      owed = due - payment;
      saved = saved * growth + budget - payment;
      path.push({ owed, money: Math.round(saved) });
    }
    return path;
  };

  // What can be drawn on the overdraft shrinks as if nothing had ever been parked in it.
  const limit = follow(overdraftPct, 0, overdraftEmi);
  const parked = follow(overdraftPct, Math.min(principal, savings), budget);
  const prepaid = Math.min(principal, Math.max(0, savings - parking.reserve));
  return {
    emi,
    overdraftEmi,
    ways: {
      bank: follow(annualRatePct, 0, emi),
      overdraft: limit.map(({ owed }, i) => {
        const now = parked[i] ?? { owed, money: 0 };
        return { owed, money: owed - now.owed + now.money };
      }),
      prepay: follow(annualRatePct, prepaid, budget),
    },
  };
}

/**
 * How much of what is owed an overdraft loan has to hold to cost no more than an ordinary loan
 * with the same savings in the bank, from 0 to 1. Null if no amount is enough.
 */
export function shareToPark({ annualRatePct, overdraftPct, returnPct }: Parking): number | null {
  // Everything owed costs `extra` more. What is parked saves the loan's rate and earns nothing.
  const extra = overdraftPct - annualRatePct;
  const gain = overdraftPct - monthlyGrowth(returnPct) * 1200;
  return gain > 0 && extra <= gain ? Math.max(0, extra / gain) : null;
}

/**
 * The least that has to stay in the bank for the overdraft loan to do as well as prepaying an
 * ordinary loan with the rest. Null if prepaying does better even with all the savings left there.
 */
export function reserveToPark(parking: Parking, after: number): Paise | null {
  const parkingWins = (rupees: number): boolean => {
    const { ways } = parkSavings({ ...parking, reserve: rupees * 100 }, after);
    const [parked, prepaid] = [ways.overdraft[after], ways.prepay[after]];
    return parked !== undefined && prepaid !== undefined && worth(parked) >= worth(prepaid);
  };
  let low = 0;
  let high = Math.ceil(parking.savings / 100);
  if (!parkingWins(high)) return null;
  // Savings earn less than the loan costs, so whoever keeps more of them in the bank falls behind.
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (parkingWins(middle)) high = middle;
    else low = middle + 1;
  }
  return high * 100;
}

/** First month at the end of which a household could clear its loan. */
export const monthClear = (path: readonly Standing[]): number =>
  path.findIndex((standing) => worth(standing) >= 0);
