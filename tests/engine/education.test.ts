import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addMonths,
  educationLoan,
  educationTax,
  equalReleases,
  toPaise,
  waysToFirstEmi,
  type EarlyPayment,
  type EducationLoan,
  type EducationRow,
  type StudyOptions,
} from '../../src/engine/index.ts';

const LAKH = toPaise(1_00_000);
const usual: EducationLoan = {
  releases: equalReleases(12 * LAKH, 48, 12),
  start: '2027-08',
  studyRatePct: 9.5,
  annualRatePct: 9.5,
  courseMonths: 48,
  breakMonths: 12,
  months: 120,
  adds: 'once',
  help: 'none',
};
const options: StudyOptions = { monthly: 0, cutPct: 0, cutLasts: false, savingsPct: 6 };
const ids = (loan: EducationLoan, change: Partial<StudyOptions> = {}): string[] =>
  waysToFirstEmi(loan, { ...options, ...change }).map((way) => way.id);
const total = (rows: readonly EducationRow[], of: 'interest' | 'helped' | 'paid'): number =>
  rows.reduce((t, r) => t + r[of], 0);

const anyLoan: fc.Arbitrary<EducationLoan> = fc
  .record({
    amount: fc.integer({ min: 1_000_00, max: 1_00_00_000_00 }),
    ratePct: fc.integer({ min: 0, max: 2400 }).map((x) => x / 100),
    courseMonths: fc.integer({ min: 1, max: 72 }),
    every: fc.constantFrom(0, 6, 12),
    breakMonths: fc.integer({ min: 0, max: 24 }),
    months: fc.integer({ min: 1, max: 180 }),
    adds: fc.constantFrom('once' as const, 'monthly' as const),
    help: fc.constantFrom('none' as const, 'part' as const, 'all' as const),
  })
  .map(({ amount, ratePct, every, ...rest }) => ({
    ...rest,
    start: '2027-08',
    studyRatePct: ratePct,
    annualRatePct: ratePct,
    releases: equalReleases(amount, rest.courseMonths, every),
  }));
const anyPayment: fc.Arbitrary<EarlyPayment> = fc.oneof(
  fc.constantFrom('interest' as const, 'last' as const),
  fc.integer({ min: 0, max: 50_000_00 }),
);

describe('paying out the loan', () => {
  it('starts each year or half-year of the course, or happens at once', () => {
    expect(equalReleases(12 * LAKH, 48, 12)).toEqual(
      [1, 13, 25, 37].map((month) => ({ month, amount: 3 * LAKH })),
    );
    expect(equalReleases(6 * LAKH, 15, 6).map((r) => r.month)).toEqual([1, 7, 13]);
    expect(equalReleases(6 * LAKH, 48, 0)).toEqual([{ month: 1, amount: 6 * LAKH }]);
  });

  it('puts paise that do not divide into the last part', () => {
    expect(equalReleases(100, 36, 12).map((r) => r.amount)).toEqual([33, 33, 34]);
  });
});

describe('the example in the PM-Vidyalaxmi guidelines', () => {
  // Annexure 2: ₹30 lakh at 8.5% for two years, with ₹16 lakh paid out for the first one.
  const loan: EducationLoan = {
    ...usual,
    releases: [
      { month: 1, amount: 16 * LAKH },
      { month: 13, amount: 14 * LAKH },
    ],
    studyRatePct: 8.5,
    annualRatePct: 8.5,
    courseMonths: 24,
    help: 'part',
  };
  // The guidelines work out a year at once. Twelve months can differ from that by a few paise.
  const rupees = (paise: number): number => Math.round(paise / 100);

  it.each([
    [1, 1_36_000, 30_000, 1_06_000],
    [2, 2_55_000, 30_000, 2_25_000],
    [3, 2_55_000, 30_000, 2_25_000],
  ])('year %i', (year, interest, government, student) => {
    const rows = educationLoan(loan, 'interest').rows.slice((year - 1) * 12, year * 12);
    expect(rupees(total(rows, 'interest'))).toBe(interest);
    expect(rupees(total(rows, 'helped'))).toBe(government);
    expect(rupees(total(rows, 'paid'))).toBe(student);
  });

  it('a year with only ₹5 lakh left', () => {
    const small = { ...loan, releases: [{ month: 1, amount: 5 * LAKH }], courseMonths: 12 };
    const rows = educationLoan(small, 'interest').rows.slice(0, 12);
    expect(rupees(total(rows, 'interest'))).toBe(42_500);
    expect(rupees(total(rows, 'helped'))).toBe(15_000);
    expect(rupees(total(rows, 'paid'))).toBe(27_500);
  });
});

describe('the government’s help', () => {
  it('ends a year after the course, however long the break', () => {
    const { rows } = educationLoan({ ...usual, breakMonths: 24, help: 'all' });
    expect(rows[59]?.helped).toBeGreaterThan(0);
    expect(rows[60]?.helped).toBe(0);
    expect(rows[60]?.interest).toBe(rows[59]?.interest);
  });

  it('pays no more than the interest at a very low rate', () => {
    const plan = educationLoan({ ...usual, studyRatePct: 2, help: 'part' });
    // Of ₹12 lakh, ₹10 lakh is covered.
    expect(plan.unpaidInterest).toBe(24 * (toPaise(2_000) - Math.round(LAKH / 60)));
  });
});

describe('any education loan', () => {
  it('ends at zero, on time, with exact books', async () => {
    await fc.assert(
      fc.property(anyLoan, anyPayment, (loan, early) => {
        const plan = educationLoan(loan, early);
        const before = loan.courseMonths + loan.breakMonths;
        const lent = loan.releases.reduce((t, r) => t + r.amount, 0);
        let balance = 0;
        const wrong = plan.rows.filter((row, i) => {
          const opening = balance;
          balance = row.closing;
          return (
            row.date !== addMonths(loan.start, i + 1) ||
            row.closing !== opening + row.released + row.interest - row.helped - row.paid ||
            row.closing < 0 ||
            row.helped > row.interest ||
            row.interestPaid > row.paid ||
            (i === before - 1 && row.closing !== plan.owed)
          );
        });
        expect(wrong).toEqual([]);
        expect(balance).toBe(0);
        expect(plan.rows.length).toBeLessThanOrEqual(before + loan.months);
        expect(total(plan.rows, 'paid')).toBe(lent + plan.totalInterest);
        expect(plan.totalInterest).toBe(total(plan.rows, 'interest') - plan.helped);
      }),
      { numRuns: 400 },
    );
  });

  it('gains nothing from interest paid before the end, if the lender charges simple interest', async () => {
    await fc.assert(
      fc.property(anyLoan, (loan) => {
        const simple = { ...loan, adds: 'once' as const };
        const monthly = educationLoan(simple, 'interest');
        const last = educationLoan(simple, 'last');
        expect(last.totalInterest).toBe(monthly.totalInterest);
        expect(last.paidBefore).toBe(monthly.paidBefore);
      }),
    );
  });

  it('never costs less where interest is charged on unpaid interest', async () => {
    await fc.assert(
      fc.property(anyLoan, (loan) => {
        const [simple, compound] = (['once', 'monthly'] as const).map((adds) =>
          educationLoan({ ...loan, adds }),
        );
        expect(compound?.owed).toBeGreaterThanOrEqual(simple?.owed ?? NaN);
      }),
    );
  });
});

describe('the ways to the first EMI', () => {
  it('are only those that make sense for the loan', () => {
    expect(ids(usual)).toEqual(['nothing', 'interest', 'last', 'sooner']);
    expect(ids(usual, { monthly: 100 })).toEqual(['nothing', 'some', 'interest', 'last', 'sooner']);
    // Waiting costs more than savings earn.
    expect(ids({ ...usual, adds: 'monthly' })).toEqual(['nothing', 'interest', 'sooner']);
    expect(ids({ ...usual, breakMonths: 0 })).toEqual(['nothing', 'interest', 'last']);
    // The government pays all of it.
    const covered = { ...usual, releases: equalReleases(10 * LAKH, 48, 12), help: 'all' as const };
    expect(ids(covered)).toEqual(['nothing', 'sooner']);
  });

  it('give the lower rate only to the one who pays every month', () => {
    const run = (cutPct: number, cutLasts: boolean) =>
      Object.fromEntries(
        waysToFirstEmi(usual, { ...options, cutPct, cutLasts }).map((way) => [way.id, way]),
      );
    const [none, brief, lasting] = [run(0, false), run(1, false), run(1, true)];
    expect(brief.interest?.plan.emi).toBe(none.interest?.plan.emi);
    expect(brief.interest?.plan.paidBefore).toBe(toPaise(3_57_000));
    expect(lasting.interest?.plan.emi).toBeLessThan(none.interest?.plan.emi ?? 0);
    expect(brief.last).toEqual(none.last);
    expect(lasting.sooner).toEqual(none.sooner);
    // A cut can't bring the rate below zero.
    expect(run(10, true).interest?.plan.totalInterest).toBe(0);
  });

  it('count what savings earn until the interest is paid', () => {
    const last = (savingsPct: number) =>
      waysToFirstEmi(usual, { ...options, savingsPct }).find((way) => way.id === 'last');
    expect(last(0)?.earned).toBe(0);
    expect(last(6)?.earned).toBeGreaterThan(last(3)?.earned ?? Infinity);
    expect((last(6)?.saving ?? 0) - (last(0)?.saving ?? 0)).toBe(last(6)?.earned);
  });
});

describe('the tax deduction', () => {
  it('lasts for eight tax years from the first interest', () => {
    const years = educationTax(educationLoan(usual).rows, 30);
    // The first EMI is in September 2032, and the last in August 2042.
    expect(years.map((y) => y.startYear)).toEqual(Array.from({ length: 11 }, (_, i) => 2032 + i));
    expect(years.filter((y) => y.deduction > 0)).toHaveLength(8);
    for (const y of years.slice(0, 8)) {
      expect(y.deduction).toBe(y.interestPaid);
      expect(y.taxSaved).toBe(Math.round(y.interestPaid * 0.3));
    }
    expect(years[8]?.interestPaid).toBeGreaterThan(0);
    expect(years[8]?.taxSaved).toBe(0);
  });

  it('starts while you study if you pay interest then', () => {
    const years = educationTax(educationLoan(usual, 'interest').rows, 30);
    expect(years[0]?.startYear).toBe(2027);
    expect(years.findLast((y) => y.deduction > 0)?.startYear).toBe(2034);
  });

  it('is nothing without interest', () => {
    const free = { ...usual, studyRatePct: 0, annualRatePct: 0 };
    expect(educationTax(educationLoan(free).rows, 30)).toEqual([]);
  });
});
