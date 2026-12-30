import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  taxByYear,
  toPaise,
  type TaxHome,
  type TaxOwner,
  type TaxRow,
} from '../../src/engine/index.ts';

const LAKH = toPaise(100_000);
const schedule = buildSchedule({
  principal: 50 * LAKH,
  annualRatePct: 8.5,
  months: 240,
  firstEmi: '2027-01',
});
const owner: TaxOwner = {
  sharePct: 100,
  regime: 'old',
  marginalRatePct: 30,
  otherSection123: toPaise(50_000),
};
const ownHome: TaxHome = { rent: null, municipalTax: 0, completed: null };

/** Twelve equal months, April to March, for each amount of yearly interest. */
const yearly = (interest: number[], principal = 0): TaxRow[] =>
  interest.flatMap((total, y) =>
    Array.from({ length: 12 }, (_, m) => ({
      date: `${m < 9 ? 2027 + y : 2028 + y}-${String(((m + 3) % 12) + 1).padStart(2, '0')}`,
      interest: total / 12,
      principal: principal / 12,
      prepayment: 0,
    })),
  );

describe('a home you live in', () => {
  it('caps both deductions and splits years in April', () => {
    const years = taxByYear(schedule.rows, [owner], ownHome);
    expect(years[0]?.startYear).toBe(2026);
    expect(years[0]?.interestDeduction).toBe(years[0]?.interestPaid);
    expect(years[1]?.interestDeduction).toBe(toPaise(200_000));
    expect(years[1]?.principalDeduction).toBe(toPaise(100_000));
    expect(years[1]?.taxSaved).toBe(toPaise(90_000));
    expect(years.reduce((t, y) => t + y.principalPaid, 0)).toBe(50 * LAKH);
  });

  it('saves nothing under the new regime', () => {
    const years = taxByYear(schedule.rows, [{ ...owner, regime: 'new' }], ownHome);
    expect(years.every((y) => y.taxSaved === 0)).toBe(true);
  });

  it('gives each co-owner their own limits', () => {
    const half = { ...owner, sharePct: 50 };
    const years = taxByYear(schedule.rows, [half, half], ownHome);
    const interest = years[1]?.interestPaid ?? 0;
    expect(interest).toBeGreaterThan(toPaise(400_000));
    expect(years[1]?.interestDeduction).toBe(toPaise(400_000));
  });
});

describe('a home under construction', () => {
  const rows = yearly(
    [1 * LAKH, 1 * LAKH, 1 * LAKH, 1 * LAKH, 1 * LAKH, 1 * LAKH, 1 * LAKH, 1 * LAKH],
    LAKH,
  );

  it('spreads earlier interest over five years from completion', () => {
    const years = taxByYear(rows, [owner], { ...ownHome, completed: '2029-06' });
    expect(years.map((y) => y.interestDeduction / LAKH)).toEqual([
      0, 0, 1.4, 1.4, 1.4, 1.4, 1.4, 1,
    ]);
    expect(years.map((y) => y.principalDeduction / LAKH)).toEqual([0, 0, 1, 1, 1, 1, 1, 1]);
  });

  it('cuts the limit to ₹30,000 if it takes more than five years', () => {
    const years = taxByYear(rows, [owner], { ...ownHome, completed: '2033-06' });
    expect(years[6]?.interestDeduction).toBe(toPaise(30_000));
    const inTime = taxByYear(rows, [owner], { ...ownHome, completed: '2032-06' });
    expect(inTime[5]?.interestDeduction).toBe(toPaise(200_000));
  });
});

describe('a rented-out home', () => {
  // Rent of ₹25,000 a month less ₹12,000 municipal tax, less 30%, leaves ₹2,01,600.
  const rented: TaxHome = { rent: toPaise(25_000), municipalTax: toPaise(12_000), completed: null };
  const noSavings = { ...owner, otherSection123: toPaise(150_000) };

  it('sets off a loss of up to ₹2 lakh and carries the rest forward', () => {
    // Published example: interest of ₹5,40,000 gives a loss of ₹3,38,400, so ₹1,38,400 carries on.
    const years = taxByYear(yearly([toPaise(540_000), 0]), [noSavings], rented);
    expect(years[0]?.interestDeduction).toBe(toPaise(201_600 + 200_000));
    expect(years[1]?.interestDeduction).toBe(toPaise(138_400));
  });

  it('lets a carried loss lapse after eight years', () => {
    const big = toPaise(540_000 + 201_600 * 20);
    const years = taxByYear(yearly([big, ...Array<number>(10).fill(0)]), [noSavings], rented);
    expect(years[8]?.interestDeduction).toBe(toPaise(201_600));
    expect(years[9]?.interestDeduction).toBe(0);
  });

  it('only cancels rent under the new regime', () => {
    const years = taxByYear(yearly([toPaise(540_000), 0]), [{ ...owner, regime: 'new' }], rented);
    expect(years[0]?.interestDeduction).toBe(toPaise(201_600));
    expect(years[0]?.principalDeduction).toBe(0);
    expect(years[1]?.taxSaved).toBe(0);
  });
});
