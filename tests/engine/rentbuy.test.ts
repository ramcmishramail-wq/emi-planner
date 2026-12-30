import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  maxHomeLoan,
  rentOrBuy,
  toPaise,
  whenBuyingWins,
  yearBuyingWins,
  type RentBuyInput,
} from '../../src/engine/index.ts';

const LAKH = toPaise(100_000);
const home: RentBuyInput = {
  price: 80 * LAKH,
  downPayment: 20 * LAKH,
  dutyPct: 7,
  ratePct: 8.5,
  months: 240,
  upkeep: toPaise(4_000),
  rent: toPaise(25_000),
  costGrowthPct: 5,
  priceGrowthPct: 5,
  sellingPct: 2,
  gainsTaxPct: 13,
  returnPct: 7,
  years: 10,
};
/** Nothing grows and nothing costs extra, and the home is bought without a loan. */
const still: RentBuyInput = {
  ...home,
  downPayment: home.price,
  dutyPct: 0,
  upkeep: 0,
  costGrowthPct: 0,
  priceGrowthPct: 0,
  sellingPct: 0,
  gainsTaxPct: 0,
  returnPct: 0,
};
const lead = (input: RentBuyInput): number => {
  const end = rentOrBuy(input).at(-1);
  if (!end) throw new Error('no years');
  return end.buy - end.rent;
};

const inputs = fc.record({
  price: fc.integer({ min: 5 * LAKH, max: 500 * LAKH }),
  downPayment: fc.integer({ min: 0, max: 500 * LAKH }),
  dutyPct: fc.integer({ min: 0, max: 12 }),
  ratePct: fc.integer({ min: 0, max: 20 }),
  months: fc.integer({ min: 1, max: 360 }),
  upkeep: fc.integer({ min: 0, max: LAKH }),
  rent: fc.integer({ min: 0, max: 2 * LAKH }),
  costGrowthPct: fc.integer({ min: 0, max: 12 }),
  priceGrowthPct: fc.integer({ min: -10, max: 15 }),
  sellingPct: fc.integer({ min: 0, max: 5 }),
  gainsTaxPct: fc.integer({ min: 0, max: 30 }),
  returnPct: fc.integer({ min: 0, max: 15 }),
  years: fc.integer({ min: 1, max: 30 }),
});

describe('rent or buy', () => {
  it('leaves the buyer ahead by exactly the rent when nothing grows or costs extra', () => {
    expect(lead(still)).toBe(still.rent * 120);
  });

  it('starts the buyer behind by the cost of buying and selling', () => {
    const [first] = rentOrBuy(home);
    // 7% duty on 80 lakh is 5.6 lakh, and selling at once costs 2%, or 1.6 lakh.
    expect(first).toMatchObject({ buy: 18.4 * LAKH, rent: 25.6 * LAKH, tax: 0 });
  });

  it('taxes only the profit left after the costs of buying and selling', () => {
    const [, year] = rentOrBuy({ ...still, priceGrowthPct: 20, dutyPct: 5, gainsTaxPct: 10 });
    // Sold for 96 lakh, bought for 80 lakh plus 4 lakh duty: a profit of 12 lakh.
    expect(year?.tax).toBe(1.2 * LAKH);
  });

  it('accounts for every rupee of the difference', () =>
    fc.assert(
      fc.asyncProperty(inputs, async (input) => {
        for (const y of rentOrBuy(input)) {
          const buyer =
            y.homeGain + y.buyerGrowth - y.interest - y.upkeep - y.duty - y.selling - y.tax;
          const renter = y.renterGrowth - y.rentPaid;
          expect(Math.abs(y.buy - y.rent - (buyer - renter))).toBeLessThanOrEqual(10);
        }
      }),
    ));

  it('favours buying more as prices or rents rise', () =>
    fc.assert(
      fc.asyncProperty(inputs, async (input) => {
        const now = lead(input);
        expect(lead({ ...input, rent: input.rent + 100_000 })).toBeGreaterThan(now);
        expect(lead({ ...input, priceGrowthPct: input.priceGrowthPct + 1 })).toBeGreaterThan(now);
      }),
    ));

  it('finds the price growth and the rent at which the two tie', () => {
    const limits = whenBuyingWins(home);
    expect(limits.priceGrowthPct).toBeCloseTo(6.36, 2);
    // At either limit the gap is under 1,000 rupees on an 80 lakh home.
    const { priceGrowthPct, rent } = limits;
    if (priceGrowthPct === null || rent === null) throw new Error('no limit');
    expect(Math.abs(lead({ ...home, priceGrowthPct }))).toBeLessThan(toPaise(1_000));
    expect(Math.abs(lead({ ...home, rent }))).toBeLessThan(toPaise(1_000));
  });

  it('says so when no price rise or no rent is needed or enough', () => {
    // When selling eats the whole price, it does not matter how far prices rise.
    expect(whenBuyingWins({ ...still, sellingPct: 100 }).priceGrowthPct).toBeNull();
    // Upkeep of twice the price a month is more than any rent the search allows.
    expect(whenBuyingWins({ ...still, upkeep: 2 * still.price }).rent).toBeNull();
    expect(whenBuyingWins({ ...still, priceGrowthPct: 20 }).rent).toBe(0);
  });

  it('counts a lead only if it lasts', () => {
    const years = rentOrBuy({ ...home, years: 30 });
    const first = yearBuyingWins(years);
    expect(first).toBe(26);
    expect(yearBuyingWins(years.slice(0, 26))).toBeNull();
    expect(yearBuyingWins(rentOrBuy(still))).toBe(0);
  });
});

describe('largest home loan for a price', () => {
  it.each([
    [30, 27], // 90%
    [36, 30], // 90% would pass 30 lakh, where the share drops to 80%
    [80, 64], // 80%
    [96, 75],
    [200, 150], // 75%
  ])('%i lakh home: %i lakh', (price, loan) => expect(maxHomeLoan(price * LAKH)).toBe(loan * LAKH));
});
