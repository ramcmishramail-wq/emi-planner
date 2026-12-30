import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  constructionLoan,
  extraToFinishBy,
  MINIMUMS,
  paymentNow,
  planDebts,
  toPaise,
  type ConstructionLoan,
  type Debt,
  type Loan,
  type PlanOptions,
} from '../../src/engine/index.ts';

const LAKH = toPaise(100_000);
const home: Loan = { principal: 50 * LAKH, annualRatePct: 8.5, months: 240, firstEmi: '2027-01' };

describe('finishing by a date', () => {
  const run = (extra: number, options: PlanOptions = {}) =>
    buildSchedule(home, {
      ...options,
      prepayments: [
        ...(options.prepayments ?? []),
        { amount: extra, month: 1, everyMonths: 1, adjust: 'tenure' },
      ],
    }).months;

  it.each([12, 60, 120, 239])('finds the smallest extra for %i months', (target) => {
    const extra = extraToFinishBy(home, {}, target);
    expect(run(extra)).toBeLessThanOrEqual(target);
    expect(run(extra - 100)).toBeGreaterThan(target);
  });

  it('counts prepayments already planned', () => {
    const options: PlanOptions = {
      prepayments: [{ amount: LAKH, month: 12, everyMonths: 12, adjust: 'tenure' }],
    };
    const extra = extraToFinishBy(home, options, 120);
    expect(extra).toBeLessThan(extraToFinishBy(home, {}, 120));
    expect(run(extra, options)).toBeLessThanOrEqual(120);
  });

  it('needs nothing extra for the original date', () => {
    expect(extraToFinishBy(home, {}, 240)).toBe(0);
    expect(() => extraToFinishBy(home, {}, 0)).toThrow(RangeError);
  });
});

describe('several debts', () => {
  const debts: Debt[] = [
    { balance: 3 * LAKH, annualRatePct: 11, payment: toPaise(8_000) },
    { balance: 80_000_00, annualRatePct: 42, payment: toPaise(4_000) },
    { balance: 50_000_00, annualRatePct: 9, payment: toPaise(2_000) },
  ];

  it('matches a plain loan when there is one debt and no extra', () => {
    const loan = buildSchedule({ ...home, principal: 5 * LAKH, months: 36 });
    const plan = planDebts(
      [{ balance: 5 * LAKH, annualRatePct: 8.5, payment: loan.firstEmi }],
      0,
      'rate',
    );
    expect(plan?.months).toBe(36);
    expect(plan?.totalInterest).toBe(loan.totalInterest);
  });

  it('clears the dearest or the smallest debt first', () => {
    const byRate = planDebts(debts, toPaise(10_000), 'rate');
    const bySize = planDebts(debts, toPaise(10_000), 'balance');
    expect(byRate?.closedIn[1]).toBeLessThan(byRate?.closedIn[2] ?? 0);
    expect(bySize?.closedIn[2]).toBeLessThan(bySize?.closedIn[1] ?? 0);
    expect(byRate?.totalInterest).toBeLessThan(bySize?.totalInterest ?? 0);
  });

  it('beats paying each debt on its own, even with no extra money', () => {
    const alone = planDebts(debts, 0, null);
    const rolled = planDebts(debts, 0, 'rate');
    expect(rolled?.months).toBeLessThan(alone?.months ?? 0);
    expect(rolled?.totalInterest).toBeLessThan(alone?.totalInterest ?? 0);
  });

  it('says when the payments can never clear the debts', () => {
    const card = { balance: LAKH, annualRatePct: 42, payment: toPaise(3_000) };
    expect(planDebts([card], 0, 'rate')).toBeNull();
    expect(planDebts([card], toPaise(2_000), 'rate')?.months).toBeGreaterThan(0);
  });

  it('has nothing to do without debts', () => {
    expect(planDebts([], 100, 'rate')).toMatchObject({ months: 0, totalInterest: 0 });
  });

  it('counts the GST on a card, also when it picks the dearest debt', () => {
    const card = { balance: LAKH, annualRatePct: 36, payment: toPaise(2_00_000), gstPct: 18 };
    // 3% of a lakh, and 18% of that.
    expect(planDebts([card], 0, null)?.totalInterest).toBe(toPaise(3_540));
    const loan = { balance: 80_000_00, annualRatePct: 40, payment: toPaise(3_000) };
    const both = [loan, { ...card, payment: toPaise(4_000) }];
    const closedIn = planDebts(both, toPaise(10_000), 'rate')?.closedIn ?? [];
    expect(closedIn[1]).toBeLessThan(closedIn[0] ?? 0);
  });

  it('keeps the books exact and never spends more than the budget', async () => {
    const debt = fc.record({
      balance: fc.integer({ min: 100, max: 20 * LAKH }),
      annualRatePct: fc.integer({ min: 0, max: 48 }),
      payment: fc.oneof(
        fc.integer({ min: 0, max: toPaise(50_000) }),
        fc.constantFrom(...Object.values(MINIMUMS)),
      ),
      gstPct: fc.constantFrom(0, 18),
    });
    await fc.assert(
      fc.property(
        fc.array(debt, { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 0, max: toPaise(50_000) }),
        fc.constantFrom('rate' as const, 'balance' as const),
        (all, extra, order) => {
          const plan = planDebts(all, extra, order);
          if (!plan) return;
          const start = all.reduce((t, d) => t + d.balance, 0);
          const budget = all.reduce((t, d) => t + paymentNow(d), 0) + extra;
          expect(plan.owed.at(-1)).toBe(0);
          expect(start + plan.totalInterest).toBeLessThanOrEqual(budget * plan.months);
          expect(start + plan.totalInterest).toBeGreaterThan(budget * (plan.months - 1));
          expect(Math.max(...plan.closedIn)).toBe(plan.months);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('paying only the minimum on a card', () => {
  const owes = (rupees: number, annualRatePct: number, payment: Debt['payment']): Debt => ({
    balance: toPaise(rupees),
    annualRatePct,
    payment,
    gstPct: 18,
  });

  it('always covers the interest and the GST, as the RBI requires', () => {
    // Its own illustration: ₹200 of interest on ₹10,000 at 2% a month, and the tax.
    for (const rule of Object.values(MINIMUMS)) {
      expect(paymentNow(owes(10_000, 24, rule))).toBeGreaterThan(toPaise(236));
      // Even at a rate at which 5% of the bill is less than the interest.
      expect(paymentNow(owes(10_000, 72, rule))).toBeGreaterThanOrEqual(toPaise(708));
    }
  });

  it('asks for no more than is owed', () => {
    expect(paymentNow(owes(0, 42, MINIMUMS[2]))).toBe(0);
    expect(paymentNow(owes(100, 42, MINIMUMS[2]))).toBe(toPaise(104.13));
  });

  it('ends years sooner if the first payment is simply kept up', () => {
    const card = owes(80_000, 42, MINIMUMS[2]);
    const kept = planDebts([card], 0, 'rate');
    expect(kept).toEqual(planDebts([{ ...card, payment: paymentNow(card) }], 0, null));
    expect(planDebts([card], 0, null)?.months).toBeGreaterThan(5 * (kept?.months ?? Infinity));
  });
});

describe('a home under construction', () => {
  const loan: ConstructionLoan = {
    principal: 50 * LAKH,
    annualRatePct: 8.5,
    months: 240,
    start: '2027-01',
    possession: 24,
    stages: [
      { month: 1, sharePct: 20 },
      { month: 7, sharePct: 30 },
      { month: 13, sharePct: 30 },
      { month: 19, sharePct: 20 },
    ],
  };

  it('charges only interest, on what is released, until possession', () => {
    const plan = constructionLoan(loan, 'interest');
    expect(plan.rows[0]?.paid).toBe(Math.round((10 * LAKH * 8.5) / 1200));
    expect(plan.rows[23]?.closing).toBe(loan.principal);
    expect(plan.rows).toHaveLength(264);
    expect(plan.rows[24]?.paid).toBe(plan.emi);
  });

  it('costs less interest and ends sooner with full EMIs from the start', () => {
    const interest = constructionLoan(loan, 'interest');
    const full = constructionLoan(loan, 'full');
    expect(full.totalInterest).toBeLessThan(interest.totalInterest);
    expect(full.rows.length).toBeLessThan(interest.rows.length);
    expect(full.paidBeforePossession).toBeGreaterThan(interest.paidBeforePossession);
  });

  it('matches a normal loan when everything is released on day one', () => {
    const plan = constructionLoan(
      { ...loan, possession: 1, stages: [{ month: 1, sharePct: 100 }] },
      'full',
    );
    const normal = buildSchedule(home);
    expect(plan.rows).toHaveLength(240);
    expect(plan.totalInterest).toBe(normal.totalInterest);
  });

  it('waits for the next stage if full EMIs clear the released part', () => {
    const plan = constructionLoan(
      { ...loan, months: 12, stages: [{ month: 1, sharePct: 5 }] },
      'full',
    );
    expect(plan.rows[5]).toMatchObject({ paid: 0, interest: 0, closing: 0 });
    expect(plan.rows[23]?.released).toBe(loan.principal * 0.95);
  });

  it('releases exactly the loan and repays all of it, whatever the stages', async () => {
    const stage = fc.record({
      month: fc.integer({ min: 1, max: 80 }),
      sharePct: fc.integer({ min: 0, max: 100 }),
    });
    await fc.assert(
      fc.property(
        fc.array(stage, { maxLength: 6 }),
        fc.integer({ min: 1, max: 72 }),
        fc.integer({ min: 1, max: 360 }),
        fc.constantFrom('interest' as const, 'full' as const),
        (stages, possession, months, mode) => {
          const plan = constructionLoan({ ...loan, stages, possession, months }, mode);
          const total = (pick: (r: (typeof plan.rows)[number]) => number) =>
            plan.rows.reduce((t, r) => t + pick(r), 0);
          expect(total((r) => r.released)).toBe(loan.principal);
          expect(total((r) => r.principal)).toBe(loan.principal);
          expect(plan.rows.at(-1)?.closing).toBe(0);
          expect(plan.rows.length).toBeLessThanOrEqual(possession + months);
        },
      ),
      { numRuns: 200 },
    );
  });
});
