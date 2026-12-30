import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  affordability,
  buildSchedule,
  emiFor,
  HOME_LOAN_LTV,
  monthsFor,
  type Loan,
  type PlanOptions,
} from '../../src/engine/index.ts';

const loan: fc.Arbitrary<Loan> = fc.record({
  principal: fc.integer({ min: 10_000_00, max: 10_00_00_000_00 }),
  annualRatePct: fc.integer({ min: 0, max: 3600 }).map((x) => x / 100),
  months: fc.integer({ min: 1, max: 360 }),
  firstEmi: fc.constant('2027-01'),
});
const adjust = fc.constantFrom('tenure' as const, 'emi' as const);
const options: fc.Arbitrary<PlanOptions> = fc.record({
  rateChanges: fc.array(
    fc.record({
      month: fc.integer({ min: 1, max: 200 }),
      annualRatePct: fc.integer({ min: 0, max: 3600 }).map((x) => x / 100),
      adjust: fc.constantFrom('tenure' as const, 'emi' as const, 'both' as const),
    }),
    { maxLength: 4 },
  ),
  prepayments: fc.array(
    fc.record({
      amount: fc.integer({ min: 0, max: 50_00_000_00 }),
      month: fc.integer({ min: 1, max: 200 }),
      everyMonths: fc.constantFrom(0, 1, 12),
      adjust,
    }),
    { maxLength: 3 },
  ),
  annualStepUpPct: fc.integer({ min: 0, max: 15 }),
  prepaymentChargePct: fc.integer({ min: 0, max: 5 }),
});

describe('any schedule', () => {
  it('closes at zero, on time, with exact books', async () => {
    await fc.assert(
      fc.property(loan, options, (l, o) => {
        const s = buildSchedule(l, o);
        expect(s.months).toBeLessThanOrEqual(360);
        let balance = l.principal;
        let repaid = 0;
        let paid = 0;
        const wrong = s.rows.filter((row) => {
          const opening = balance;
          balance = row.closing;
          repaid += row.principal + row.prepayment;
          paid += row.emi + row.prepayment + row.charge;
          return (
            row.opening !== opening ||
            row.closing !== row.opening - row.principal - row.prepayment ||
            row.emi !== row.interest + row.principal ||
            // The balance never grows: no negative amortisation.
            row.principal <= 0
          );
        });
        expect(wrong).toEqual([]);
        expect(balance).toBe(0);
        expect(repaid).toBe(l.principal);
        expect(paid).toBe(s.totalPaid);
      }),
      { numRuns: 500 },
    );
  });

  // Only for a kept EMI. A recalculated EMI is rounded up to the rupee afresh, and on a
  // tiny loan that rounding can outweigh a tiny prepayment.
  it('never costs more interest because of a prepayment that cuts the tenure', async () => {
    await fc.assert(
      fc.property(
        loan,
        fc.integer({ min: 100_00, max: 10_00_000_00 }),
        fc.integer({ min: 1, max: 120 }),
        (l, amount, month) => {
          const prepaid = buildSchedule(l, {
            prepayments: [{ amount, month, everyMonths: 0, adjust: 'tenure' }],
          });
          expect(prepaid.totalInterest).toBeLessThanOrEqual(buildSchedule(l).totalInterest);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('EMI and tenure', () => {
  it('are inverses, up to the EMI being rounded up', async () => {
    await fc.assert(
      fc.property(loan, (l) => {
        const emi = emiFor(l.principal, l.annualRatePct, l.months);
        expect(monthsFor(l.principal, l.annualRatePct, emi)).toBeLessThanOrEqual(l.months);
      }),
    );
  });
});

describe('affordability', () => {
  it('always respects income, savings and the LTV slab', async () => {
    const amount = (max: number) => fc.integer({ min: 0, max });
    await fc.assert(
      fc.property(
        amount(20_00_000_00),
        amount(5_00_00_000_00),
        fc.integer({ min: 0, max: 12 }),
        (monthlyIncome, savings, dutyPct) => {
          const a = affordability({
            monthlyIncome,
            existingEmis: 0,
            foirPct: 50,
            ratePct: 8.5,
            months: 240,
            savings,
            dutyPct,
          });
          const slab = HOME_LOAN_LTV.find((s) => a.loan <= s.upTo);
          expect(a.loan).toBeLessThanOrEqual(a.incomeLoan);
          expect(a.loan).toBeLessThanOrEqual(((slab?.maxLtvPct ?? 0) / 100) * a.price + 2);
          expect(a.downPayment + a.duty).toBe(savings);
        },
      ),
    );
  });
});
