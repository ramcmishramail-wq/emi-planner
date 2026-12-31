import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addMonths,
  announcedRates,
  chargedRates,
  checkInterest,
  dayNumber,
  dayText,
  firstMargin,
  likelyRate,
  loanNow,
  rateRuns,
  readStatement,
  repoLinked,
  repoRange,
  type AgreedRate,
  type Entry,
} from '../../src/engine/index.ts';
import { exampleStatement } from '../../src/state/example-statement.ts';
import { ledger, type Account } from '../ledger.ts';

const on = (text: string): number => {
  const [year = 0, month = 0, day = 0] = text.split('-').map(Number);
  return dayNumber(year, month, day) ?? NaN;
};
const entriesOf = (text: string): Entry[] => {
  const statement = readStatement(text);
  if (typeof statement === 'string') throw new Error(statement);
  return statement.entries;
};
const accountEntries = (account: Account): Entry[] =>
  ledger(account).map((line) => ({ ...line, text: '' }));
const fixed = (ratePct: number): AgreedRate => announcedRates(ratePct, []);
const check = (text: string, agreed: AgreedRate) =>
  checkInterest(chargedRates(entriesOf(text)), agreed);

/** Rates that stay put for a few months at a time, as real ones do. */
const rates = (from: number, to: number) =>
  fc
    .array(
      fc.record({
        rate: fc.integer({ min: from, max: to }),
        months: fc.integer({ min: 4, max: 12 }),
      }),
      {
        minLength: 1,
        maxLength: 4,
      },
    )
    .map((runs) => runs.flatMap((run) => Array.from({ length: run.months }, () => run.rate / 100)));

const account = (charged: fc.Arbitrary<number[]>): fc.Arbitrary<Account> =>
  fc
    .record({
      lent: fc.integer({ min: 5_00_000, max: 2_00_00_000 }),
      share: fc.double({ min: 0.009, max: 0.015, noNaN: true }),
      rates: charged,
      basis: fc.constantFrom('days' as const, 'months' as const),
      payDay: fc.integer({ min: 1, max: 27 }),
    })
    .map(({ lent, share, ...rest }) => ({
      ...rest,
      lent: lent * 100,
      emi: Math.round(lent * share) * 100,
      extra: [],
    }));

describe('the rate behind the interest', () => {
  it('is found to within a few thousandths, however the lender counts', async () => {
    await fc.assert(
      fc.property(account(rates(600, 1800)), (a) => {
        const { basis, periods } = chargedRates(accountEntries(a));
        expect(basis).toBe(a.basis);
        expect(periods).toHaveLength(a.rates.length);
        periods.forEach((period, i) => {
          expect(Math.abs(period.ratePct - (a.rates[i] ?? 0))).toBeLessThan(0.005);
        });
      }),
      { numRuns: 200 },
    );
  });

  it('can be worked out by a method the user picks', () => {
    const lines = accountEntries({
      lent: 40_00_000_00,
      emi: 40_000_00,
      rates: [9, 9, 9, 9],
      basis: 'days',
      payDay: 5,
      extra: [],
    });
    expect(chargedRates(lines, 'days').periods.map((p) => p.ratePct.toFixed(2))).toEqual([
      '9.00',
      '9.00',
      '9.00',
      '9.00',
    ]);
    // February has 28 days, which looks like a lower rate to anyone counting in months.
    const months = chargedRates(lines, 'months');
    expect(months.basis).toBe('months');
    expect(months.periods.map((p) => p.ratePct.toFixed(1))).toEqual(['8.2', '9.1', '8.8', '9.1']);
  });

  it('is read as the roundest rate that fits, for whoever does not know it', async () => {
    const first = (a: Account): number => {
      const { basis, periods } = chargedRates(accountEntries(a), a.basis);
      return periods[0] ? likelyRate(periods[0], basis) : NaN;
    };
    await fc.assert(
      fc.property(account(rates(600, 1800)), (a) => {
        expect(first(a)).toBe(a.rates[0]);
      }),
      { numRuns: 200 },
    );
    const loan = { emi: 5_400_00, payDay: 5, extra: [], basis: 'months' as const };
    // Rounded to the rupee, the interest on 60,000 is 14.26% a year.
    expect(first({ ...loan, lent: 60_000_00, rates: [14.25] })).toBe(14.25);
    expect(first({ ...loan, lent: 50_00_000_00, rates: [8.375] })).toBe(8.375);
    expect(first({ ...loan, lent: 50_00_000_00, rates: [8.3333] })).toBe(8.333);
    // Divided by 366 days, 9% comes to 8.975%.
    const [leap] = chargedRates(
      entriesOf(`
        31/01/2028 INTEREST 70,000.00 1,00,00,000.00
        29/02/2028 INTEREST 71,311.48 1,00,71,311.48`),
    ).periods;
    expect(leap?.ratePct.toFixed(3)).toBe('8.975');
    expect(leap && likelyRate(leap, 'days')).toBe(9);
  });

  it('adds up interest that was split over two entries on one day', () => {
    const { periods } = chargedRates(
      entriesOf(`
        31/03/2026 INTEREST 7,000.00 10,00,000.00
        30/04/2026 PART PERIOD INTEREST 3,000.00 10,03,000.00
        30/04/2026 INTEREST 4,397.26 10,07,397.26
        31/05/2026 INTEREST 7,700.38 10,15,097.64`),
    );
    expect(periods.map((p) => p.ratePct.toFixed(2))).toEqual(['9.00', '9.00']);
  });
});

describe('comparing with the agreed rate', () => {
  it('finds nothing when the lender kept to it', async () => {
    await fc.assert(
      fc.property(account(rates(600, 1800)), (a) => {
        // The first interest is for February 2023.
        const changes = a.rates
          .map((ratePct, i) => ({ from: addMonths('2023-02', i), ratePct }))
          .filter((c, i) => i > 0 && c.ratePct !== a.rates[i - 1]);
        const agreed = announcedRates(a.rates[0] ?? 0, changes);
        const result = checkInterest(chargedRates(accountEntries(a)), agreed);
        expect(result).toMatchObject({ over: 0, under: 0, total: 0 });
      }),
      { numRuns: 200 },
    );
  });

  it('gives the same answer as running the loan again at the agreed rate', async () => {
    await fc.assert(
      fc.property(
        account(rates(0, 0)),
        fc.integer({ min: 600, max: 1500 }),
        fc.array(fc.constantFrom(-0.5, -0.25, 0, 0, 0.25, 0.5, 1), { minLength: 4, maxLength: 48 }),
        (a, agreed, errors) => {
          const rate = agreed / 100;
          const real = accountEntries({ ...a, rates: errors.map((e) => rate + e) });
          const fair = accountEntries({ ...a, rates: errors.map(() => rate) });
          const charged = chargedRates(real, a.basis);
          const { over, under, total } = checkInterest(charged, fixed(rate));
          expect(over > 0).toBe(errors.some((e) => e > 0));
          expect(under > 0).toBe(errors.some((e) => e < 0));
          const difference = (real.at(-1)?.balance ?? 0) - (fair.at(-1)?.balance ?? 0);
          // Both loans round each month's interest to the rupee.
          expect(Math.abs(total - difference)).toBeLessThan(errors.length * 200);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('is not misled by a lender that divides by 366 days in a leap year', () => {
    const { over, under } = check(
      `
      31/01/2028 INTEREST 7,000.00 10,00,000.00
      29/02/2028 INTEREST 7,131.15 10,07,131.15
      31/03/2028 INTEREST 7,677.31 10,14,808.46`,
      fixed(9),
    );
    expect([over, under]).toEqual([0, 0]);
  });

  it('takes interest that was given back off the total', () => {
    const statement = (refund: string): string => `
      31/03/2026 INTEREST 7,000.00 10,00,000.00
      30/04/2026 INTEREST 8,219.18 10,08,219.18
      ${refund}`;
    const before = check(statement(''), fixed(9));
    // 10% was charged instead of 9%: one hundredth of 10 lakh, for 30 days.
    expect(before.over).toBe(821_92);
    expect(before.total).toBe(821_92);
    const after = check(
      statement('10/05/2026 EXCESS INTEREST REFUND 821.92 10,07,397.26'),
      fixed(9),
    );
    expect(after).toMatchObject({ refunded: 821_92, total: 0 });
    const later = check(
      statement(`10/05/2026 EXCESS INTEREST REFUND 821.92 10,07,397.26
      31/05/2026 INTEREST 7,702.33 10,15,099.59`),
      fixed(9),
    );
    expect(later).toMatchObject({ over: 821_92, refunded: 821_92, total: 0 });
  });

  it('finds a full month charged on a loan paid out in the middle of one', () => {
    const { periods } = check(
      `
      21/04/2026 LOAN DISBURSED 10,00,000.00 10,00,000.00
      30/04/2026 INTEREST 7,397.00 10,07,397.00
      31/05/2026 INTEREST 7,700.00 10,15,097.00`,
      fixed(9),
    );
    // Nine days of interest is Rs 2,219.
    expect(periods.map((p) => Math.round(p.excess / 100))).toEqual([5178, 0]);
  });

  it('finds a prepayment that did not lower the interest from the day it was made', () => {
    const lines = (april: string, balance: string): string => `
      31/01/2026 INTEREST 7,000.00 10,00,000.00
      28/02/2026 INTEREST 6,904.11 10,06,904.11
      31/03/2026 INTEREST 7,696.61 10,14,600.72
      10/04/2026 PREPAYMENT 5,00,000.00 5,14,600.72
      30/04/2026 INTEREST ${april} ${balance}`;
    expect(check(lines('5,039.51', '5,19,640.23'), fixed(9)).over).toBe(0);
    expect(check(lines('7,505.26', '5,22,105.98'), fixed(9)).over).toBe(2_465_75);
  });

  it('does not guess across a missing page', () => {
    const { periods } = check(
      `
      31/03/2026 INTEREST 7,000.00 10,00,000.00
      30/04/2026 INTEREST 7,397.26 10,07,397.26
      05/07/2026 EMI 10,000.00 10,02,600.00
      31/07/2026 INTEREST 7,663.72 10,10,263.72
      31/08/2026 INTEREST 7,722.29 10,17,986.01`,
      fixed(9),
    );
    expect(periods.map((p) => dayText(p.to))).toEqual(['2026-04-30', '2026-08-31']);
  });
});

describe('months at one rate', () => {
  it('stay together on a small loan, where the rupee blurs the rate', () => {
    const loan = { lent: 60_000_00, emi: 5_400_00, payDay: 5, extra: [], basis: 'months' as const };
    const runs = (charged: number[]) => {
      const entries = accountEntries({ ...loan, rates: charged });
      const { periods } = checkInterest(chargedRates(entries, 'months'), fixed(14.25));
      return rateRuns(periods).map((run) => [run.months, run.ratePct, run.excess > 0]);
    };
    expect(runs(Array.from({ length: 13 }, () => 14.25))).toEqual([[13, 14.26, false]]);
    // A real change still shows.
    expect(runs([14.25, 14.25, 14.75, 14.75])).toEqual([
      [2, 14.26, false],
      [2, 14.76, true],
    ]);
  });
});

describe('a rate that follows the repo rate', () => {
  it('may lag behind by the time between resets, and no longer', () => {
    // Cut from 6 to 5.5 on 6 June 2025.
    expect(repoRange(on('2025-06-05'), 3)).toEqual({ low: 6, high: 6.25 });
    expect(repoRange(on('2025-06-06'), 3)).toEqual({ low: 5.5, high: 6.25 });
    expect(repoRange(on('2025-09-05'), 3)).toEqual({ low: 5.5, high: 6 });
    expect(repoRange(on('2025-09-06'), 3)).toEqual({ low: 5.5, high: 5.5 });
    expect(repoRange(on('2025-07-06'), 1)).toEqual({ low: 5.5, high: 5.5 });
    // Before the first change on record.
    expect(repoRange(on('2004-03-30'), 3)).toEqual({ low: 7, high: 7 });
    expect(repoRange(on('2004-03-31'), 3)).toEqual({ low: 6, high: 7 });
  });

  it('shows the cut that the example lender passed on late', () => {
    const entries = entriesOf(exampleStatement());
    const charged = chargedRates(entries);
    expect(charged.basis).toBe('days');
    expect(firstMargin(charged, 3)).toBe(2.65);
    const result = checkInterest(charged, repoLinked(2.65, 3));
    expect(result.under).toBe(0);
    const runs = rateRuns(result.periods).map((run) => [
      dayText(run.to).slice(0, 7),
      run.months,
      run.ratePct,
      run.limitPct,
      Math.round(run.excess / 100),
    ]);
    expect(runs).toEqual([
      ['2025-04', 13, 9.15, 9.15, 0],
      ['2025-06', 2, 8.9, 8.9, 0],
      ['2025-08', 2, 8.65, 8.65, 0],
      ['2025-09', 1, 8.65, 8.25, 1225],
      ['2026-01', 4, 8.65, 8.15, 6249],
      ['2026-02', 1, 8.15, 8.15, 0],
      ['2026-10', 8, 7.9, 7.9, 0],
      ['2026-11', 1, 8.15, 8.15, 0],
    ]);
    // The excess has drawn interest of its own since.
    expect(result.over).toBe(7_473_91);
    expect(result.total).toBeGreaterThan(result.over * 1.07);
  });

  it('works out the margin from a month when the repo rate had been still', () => {
    // The first months follow a rise, so the rate may or may not include it yet.
    const charged = chargedRates(
      accountEntries({
        lent: 40_00_000_00,
        emi: 40_000_00,
        rates: [9.15, 9.15, 9.15, 9.4, 9.4, 9.4],
        basis: 'months',
        payDay: 5,
        extra: [],
      }),
    );
    expect(firstMargin(charged, 3)).toBe(2.9);
    expect(firstMargin({ ...charged, periods: charged.periods.slice(0, 1) }, 3)).toBe(2.9);
    expect(firstMargin({ ...charged, periods: [] }, 3)).toBeNull();
  });
});

describe('announced rates', () => {
  it('allow the old and the new rate in the month of a change', () => {
    const agreed = announcedRates(9, [
      { from: '2026-06', ratePct: 8.5 },
      { from: '2026-04', ratePct: 9.5 },
    ]);
    const at = (day: string): number[] => Object.values(agreed(on(day)));
    expect(at('2026-03-31')).toEqual([9, 9]);
    expect(at('2026-04-01')).toEqual([9, 9.5]);
    expect(at('2026-05-15')).toEqual([9.5, 9.5]);
    expect(at('2026-06-30')).toEqual([8.5, 9.5]);
    expect(at('2026-07-01')).toEqual([8.5, 8.5]);
  });
});

describe('the loan as it stands', () => {
  it('has the last balance and the usual payment', () => {
    expect(loanNow(entriesOf(exampleStatement()))).toEqual({
      owed: 35_90_992_00,
      emi: 36_400_00,
      nextEmi: '2026-12',
    });
    expect(loanNow([])).toBeNull();
  });
});
