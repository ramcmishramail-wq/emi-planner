import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  cheaper,
  goldPlan,
  goldValue,
  grown,
  ifPriceFalls,
  leastValue,
  mostOn,
  toPaise,
  type Carats,
  type Gold,
  type GoldTerms,
} from '../../src/engine/index.ts';

const LAKH = toPaise(1_00_000);
const gold: Gold = { grams: 25, carats: 22, price: toPaise(12_500) };
const atEnd: GoldTerms = { way: 'end', annualRatePct: 10, months: 12, limitPct: 85 };
const monthly: GoldTerms = { ...atEnd, way: 'interest' };
const free: GoldTerms = { ...atEnd, annualRatePct: 0 };

const anyGold: fc.Arbitrary<Gold> = fc.record({
  grams: fc.integer({ min: 10, max: 5_000_00 }).map((x) => x / 100),
  carats: fc.constantFrom<Carats>(24, 22, 20, 18, 14),
  price: fc.integer({ min: 100_00, max: 1_00_000_00 }),
});
const anyTerms: fc.Arbitrary<GoldTerms> = fc
  .record({
    way: fc.constantFrom('end' as const, 'interest' as const, 'emi' as const),
    annualRatePct: fc.integer({ min: 0, max: 6000 }).map((x) => x / 100),
    months: fc.integer({ min: 1, max: 60 }),
    limitPct: fc.integer({ min: 1000, max: 8500 }).map((x) => x / 100),
  })
  .map((terms) => (terms.way === 'end' ? { ...terms, months: Math.min(terms.months, 12) } : terms));
const anyLoan = fc.integer({ min: 1_000, max: 10_00_00_000 }).map(toPaise);

describe('what the gold is worth', () => {
  it.each<[Carats, number]>([
    [24, 1_25_000],
    [22, 1_14_500],
    [20, 1_04_125],
    [18, 93_750],
    [14, 73_125],
  ])('ten grams of %i carat', (carats, rupees) =>
    expect(goldValue({ ...gold, grams: 10, carats })).toBe(toPaise(rupees)),
  );

  it('goes by a hundredth of a gram', () => {
    expect(goldValue({ ...gold, grams: 10.004 })).toBe(goldValue({ ...gold, grams: 10 }));
    expect(goldValue({ ...gold, grams: 10.006 })).toBe(goldValue({ ...gold, grams: 10.01 }));
  });
});

describe('published examples', () => {
  // Vinod Kothari Consultants, December 2026: 14% a year, added monthly, on gold worth ₹10 lakh.
  // Above ₹5 lakh the limit is 75%. They round to the nearest rupee, and the planner rounds down.
  const theirs = (months: number): GoldTerms => ({ ...atEnd, annualRatePct: 14, months });

  it.each([
    [3, 7_24_351],
    [6, 6_99_579],
    [12, 6_52_547],
  ])('the most for %i months', (months, rupees) => {
    const most = mostOn(10 * LAKH, theirs(months)) / 100;
    expect(most).toBeGreaterThanOrEqual(rupees - 1);
    expect(most).toBeLessThanOrEqual(rupees);
  });

  it('a fall of 10% after six months', () => {
    const owed = grown(toPaise(6_52_547), 14, 6);
    const pure: Gold = { grams: 100, carats: 24, price: toPaise(10_000) };
    expect(goldValue(pure)).toBe(10 * LAKH);
    const { payBack, addGrams } = ifPriceFalls(pure, owed, theirs(6), 10);
    expect(Math.round(payBack / 100)).toBe(69_958);
    // Gold worth ₹1 lakh more, at ₹9,000 a gram.
    expect(addGrams).toBe(11.12);
  });

  it('a fall of 15% on a loan of ₹2 lakh', () => {
    // S&A Law Offices leave interest out: gold worth ₹2.6 lakh is then worth ₹2.21 lakh.
    const pure: Gold = { grams: 26, carats: 24, price: toPaise(10_000) };
    const { payBack } = ifPriceFalls(pure, 2 * LAKH, free, 15);
    expect(payBack).toBe(toPaise(12_150));
    expect(Math.round((leastValue(2 * LAKH, free) - 2.21 * LAKH) / 1e4) * 100).toBe(14_300);
  });
});

describe('the limits', () => {
  const lent = (rupees: number, terms: GoldTerms): number =>
    Math.round((toPaise(rupees) / leastValue(toPaise(rupees), terms)) * 1e4) / 100;

  it('fall as the loan grows', () => {
    expect([2_50_000, 2_50_001, 5_00_000, 5_00_001].map((loan) => lent(loan, free))).toEqual([
      85, 80, 80, 75,
    ]);
  });

  it('count the interest towards the size of the loan only if it is all paid at the end', () => {
    // ₹2.4 lakh becomes ₹2.65 lakh in a year.
    const loan = 2.4 * LAKH;
    const due = grown(loan, 10, 12);
    expect(leastValue(loan, atEnd)).toBe(Math.ceil(due / 0.8));
    expect(leastValue(loan, monthly)).toBe(Math.ceil((loan + 2_000_00) / 0.85));
  });

  it('stop a loan from growing until the gold can carry it at the next one', () => {
    expect(mostOn(2.9 * LAKH, free)).toBe(toPaise(2_46_500));
    expect(mostOn(3 * LAKH, free)).toBe(2.5 * LAKH);
    expect(mostOn(3.125 * LAKH, free)).toBe(2.5 * LAKH);
    expect(mostOn(3.2 * LAKH, free)).toBe(2.56 * LAKH);
    expect(mostOn(6.5 * LAKH, free)).toBe(5 * LAKH);
    expect(mostOn(8 * LAKH, free)).toBe(6 * LAKH);
  });

  it('give way to a lower limit of the lender’s own', () => {
    expect(mostOn(2 * LAKH, { ...free, limitPct: 65.5 })).toBe(1.31 * LAKH);
    expect(mostOn(20 * LAKH, { ...free, limitPct: 82 })).toBe(15 * LAKH);
  });
});

describe('any gold loan', () => {
  it('can be as large as the most, and not a rupee larger', async () => {
    await fc.assert(
      fc.property(anyGold, anyTerms, (some, terms) => {
        const value = goldValue(some);
        const most = mostOn(value, terms);
        expect(leastValue(most, terms)).toBeLessThanOrEqual(value);
        expect(leastValue(most + 100, terms)).toBeGreaterThan(value);
      }),
      { numRuns: 500 },
    );
  });

  it('is repaid in full, with exact books', async () => {
    await fc.assert(
      fc.property(anyLoan, anyTerms, (loan, terms) => {
        const { payments, interest, floors } = goldPlan(loan, terms);
        const { way, annualRatePct, months } = terms;
        let owed = loan;
        payments.forEach((payment, i) => {
          expect(floors[i]).toBe(leastValue(owed, { ...terms, months: months - i }));
          owed = grown(owed, annualRatePct, 1) - payment;
          if (way === 'interest' && i < months - 1) expect(owed).toBe(loan);
          if (way === 'end' && i < months - 1) expect(payment).toBe(0);
        });
        expect(owed).toBe(0);
        expect(payments.reduce((a, b) => a + b, 0)).toBe(loan + interest);
        if (way !== 'emi') expect(payments).toHaveLength(months);
      }),
      { numRuns: 300 },
    );
  });

  it('needs the same gold until the end, or less and less with EMIs', async () => {
    await fc.assert(
      fc.property(anyLoan, anyTerms, (loan, terms) => {
        const { floors } = goldPlan(loan, terms);
        floors.slice(1).forEach((floor, i) => {
          const before = floors[i] ?? NaN;
          if (terms.way === 'emi') expect(floor).toBeLessThan(before);
          else expect(floor).toBe(before);
        });
      }),
    );
  });

  it('gets as much or more, and costs as little or less, if the interest is paid every month', async () => {
    await fc.assert(
      fc.property(anyGold, anyLoan, anyTerms, (some, loan, terms) => {
        const months = Math.min(terms.months, 12);
        const [end, interest] = (['end', 'interest'] as const).map((way) => {
          const same = { ...terms, months, way };
          return { most: mostOn(goldValue(some), same), cost: goldPlan(loan, same).interest };
        });
        expect(interest?.most).toBeGreaterThanOrEqual(end?.most ?? NaN);
        // Twelve roundings against one can differ by a few paise.
        expect(interest?.cost).toBeLessThanOrEqual((end?.cost ?? NaN) + months);
      }),
    );
  });
});

describe('after any fall in the price', () => {
  it('either thing that the lender asks for is enough, and no more than it takes', async () => {
    await fc.assert(
      fc.property(
        anyGold,
        anyLoan,
        anyTerms,
        fc.integer({ min: 0, max: 99 }),
        (some, loan, terms, fallPct) => {
          const { payBack, addGrams } = ifPriceFalls(some, loan, terms, fallPct);
          const worth = (more: number): number =>
            goldValue({ ...cheaper(some, fallPct), grams: some.grams + more });
          const fits = leastValue(loan, terms) <= worth(0);
          expect([payBack, addGrams].every((ask) => (ask === 0) === fits)).toBe(true);
          if (fits) return;
          expect(leastValue(loan - payBack, terms)).toBeLessThanOrEqual(worth(0));
          expect(leastValue(loan - payBack + 100, terms)).toBeGreaterThan(worth(0));
          // The value of the gold is itself rounded to a paisa, with and without the new gold.
          expect(worth(addGrams)).toBeGreaterThanOrEqual(leastValue(loan, terms) - 1);
          expect(worth(addGrams - 0.01)).toBeLessThanOrEqual(leastValue(loan, terms) + 1);
        },
      ),
      { numRuns: 500 },
    );
  });
});
