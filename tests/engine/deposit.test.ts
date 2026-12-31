import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  aheadBy,
  borrowUpTo,
  brokenFor,
  buildSchedule,
  cheapestBreak,
  costsByLength,
  growth,
  ifKept,
  ifMoved,
  rateToMove,
  rateToRepay,
  repayWith,
  toPaise,
  waysToRaise,
  worthAfter,
  type Deposit,
  type Need,
  type OtherLoans,
  type OwnLoan,
} from '../../src/engine/index.ts';

/** ₹5 lakh at SBI for three years, a year ago. It takes 0.5 points off its rate for one year, 6.25%. */
const sbi: Deposit = {
  amount: toPaise(5_00_000),
  annualRatePct: 6.3,
  months: 36,
  held: 12,
  brokenPct: 5.75,
  newPct: 6.4,
  taxPct: 0,
};
const rupees = (paise: number): number => Math.round(paise / 100);
const gainFromMoving = (deposit: Deposit): number => aheadBy(ifMoved(deposit), ifKept(deposit));

describe('a deposit that is broken', () => {
  it('pays what caakhilesh.in works out', () => {
    // https://caakhilesh.in/blog/fd-premature-withdrawal-penalty-calculator-break-and-rebook/
    expect(rupees(brokenFor(sbi))).toBe(5_29_376);
    expect(rupees(worthAfter(sbi, 12))).toBe(5_32_252);
    expect(rupees(worthAfter(sbi))).toBe(6_03_131);
    expect(rupees(gainFromMoving(sbi))).toBe(-2_077);
    expect(rupees(gainFromMoving({ ...sbi, newPct: 6.8 }))).toBe(2_672);
    expect(rupees(gainFromMoving({ ...sbi, newPct: 7 }))).toBe(5_059);
  });

  it.each([
    [3, 4.9, 6.47, 6.52],
    [6, 5.65, 6.54, 6.64],
    [12, 6.25, 6.58, 6.83],
    [18, 6.25, 6.85, 7.35],
    [24, 6.4, 7.1, 8.11],
    [30, 6.4, 8.39, 10.98],
  ])('after %i months has to earn what caakhilesh.in works out', (held, card, small, large) => {
    // A penalty of 0.5 points up to ₹5 lakh, and of 1 point above that.
    expect(rateToMove({ ...sbi, held, brokenPct: card - 0.5 })).toBeCloseTo(small, 2);
    expect(rateToMove({ ...sbi, held, brokenPct: card - 1 })).toBeCloseTo(large, 2);
  });
});

const LAKH = toPaise(1_00_000);
/** ₹8 lakh at 6.3% for three years, half of which are over. SBI takes a point off 6.25% for that. */
const large: Deposit = {
  amount: 8 * LAKH,
  annualRatePct: 6.3,
  months: 36,
  held: 18,
  brokenPct: 5.25,
  newPct: 6.5,
  taxPct: 31.2,
};
const monthly: Need = { amount: 3 * LAKH, months: 12, way: 'monthly' };
const loans: OtherLoans = {
  borrow: { annualRatePct: 7.3, fee: 0 },
  personal: { annualRatePct: 12, fee: toPaise(7_080) },
};
const home: OwnLoan = { principal: 50 * LAKH, annualRatePct: 8.5, months: 240, chargePct: 0 };

const percent = (max: number) => fc.integer({ min: 0, max: 100 * max }).map((x) => x / 100);
const anyDeposit = fc
  .record({
    amount: fc.integer({ min: 10_000, max: 1_00_00_000 }).map(toPaise),
    annualRatePct: percent(10),
    months: fc.integer({ min: 1, max: 60 }),
    over: fc.double({ min: 0, max: 0.999, noNaN: true }),
    brokenPct: percent(9),
    newPct: percent(10),
    taxPct: fc.constantFrom(0, 20.8, 31.2),
  })
  .map(({ over, ...rest }): Deposit => ({ ...rest, held: Math.floor(over * rest.months) }));
const anyNeed = fc.record({
  /** Of the deposit, and of the time it still runs. */
  share: fc.double({ min: 0.01, max: 1.2, noNaN: true }),
  time: fc.double({ min: 0, max: 1, noNaN: true }),
  way: fc.constantFrom('monthly' as const, 'once' as const),
});
const needOf = (deposit: Deposit, x: { share: number; time: number; way: Need['way'] }): Need => ({
  amount: Math.max(1, Math.round(deposit.amount * x.share)),
  months: Math.max(1, Math.round(x.time * (deposit.months - deposit.held))),
  way: x.way,
});

describe('what a deposit grows to', () => {
  it('has simple interest for six months, and quarterly interest after that', () => {
    const lakh = { ...large, amount: LAKH, annualRatePct: 6, held: 0, brokenPct: 0 };
    expect(worthAfter({ ...lakh, months: 6 })).toBe(toPaise(1_03_000));
    // Two quarters of 1.5%, and a month of 0.5%.
    expect(worthAfter({ ...lakh, months: 7 })).toBe(toPaise(1_03_537.61));
    // In a longer one, the first two quarters are compounded too.
    expect(worthAfter({ ...lakh, months: 7 }, 6)).toBe(toPaise(1_03_022.5));
    expect(brokenFor({ ...lakh, months: 12, held: 6, brokenPct: 6 })).toBe(toPaise(1_03_000));
    expect(growth(6, 12)).toBeCloseTo(1.015 ** 4, 14);
  });

  it('is what was put in, before the first month is over', () => {
    expect(brokenFor({ ...large, held: 0 })).toBe(large.amount);
    expect(worthAfter(large, 0)).toBe(large.amount);
  });
});

describe('moving a deposit', () => {
  it('changes nothing at the rate it has to earn', async () => {
    await fc.assert(
      fc.property(anyDeposit, (deposit) => {
        const newPct = rateToMove(deposit);
        fc.pre(newPct >= 0 && newPct < 60);
        const moved = aheadBy(ifMoved({ ...deposit, newPct }), ifKept(deposit));
        // Interest is rounded to the paisa every quarter, and rates to four decimals.
        expect(Math.abs(moved)).toBeLessThanOrEqual(100 + deposit.amount / 1e6);
      }),
      { numRuns: 300 },
    );
  });
});

describe('money for some months', () => {
  it('costs less the shorter it is needed, whichever way it comes', async () => {
    await fc.assert(
      fc.property(anyDeposit, anyNeed, (deposit, x) => {
        const all = costsByLength(deposit, needOf(deposit, x), {
          borrow: { ...loans.borrow, annualRatePct: 12 },
          personal: loans.personal,
        });
        for (const from of ['borrow', 'part', 'all'] as const) {
          const costs = all.map((ways) => ways[from]?.cost ?? 0);
          // An EMI that is rounded up to a rupee can end a small loan a little sooner.
          const off = all.length * (from === 'borrow' ? 100 : 1);
          costs.forEach((cost, i) =>
            expect(cost).toBeGreaterThanOrEqual((costs[i - 1] ?? -Infinity) - off),
          );
        }
      }),
      { numRuns: 200 },
    );
  });

  it('costs in proportion, if a part of the deposit is broken for it', async () => {
    await fc.assert(
      fc.property(anyDeposit, anyNeed, (deposit, x) => {
        const need = needOf(deposit, { ...x, share: x.share / 2.5 });
        const cost = (times: number): number =>
          waysToRaise(deposit, { ...need, amount: times * need.amount }, loans).part?.cost ?? NaN;
        expect(Math.abs(cost(2) - 2 * cost(1))).toBeLessThanOrEqual(2);
      }),
      { numRuns: 300 },
    );
  });

  it('costs nothing if the loan is free, or if the deposit earns nothing and has no penalty', () => {
    const free = { annualRatePct: 0, fee: 0 };
    const idle = { ...large, annualRatePct: 0, brokenPct: 0, newPct: 0 };
    for (const way of ['monthly', 'once'] as const) {
      const need = { ...monthly, way };
      const ways = waysToRaise(idle, need, { borrow: free, personal: free });
      expect(Object.values(ways).map((x) => x?.cost)).toEqual([0, 0, 0, 0]);
      expect(waysToRaise(large, need, { ...loans, borrow: free }).borrow?.cost).toBe(0);
    }
  });

  it('is only the lost interest, if nothing is taxed and there is no penalty', () => {
    const plain = { ...large, annualRatePct: 6, brokenPct: 6, newPct: 6, taxPct: 0 };
    // Money that is out for the last twelve months earns 6% less for that long, by quarters.
    const need: Need = { amount: LAKH, months: 12, way: 'once' };
    const { part, all } = waysToRaise({ ...plain, held: 24 }, need, loans);
    const lost = Math.round(LAKH * (1.015 ** 4 - 1));
    expect(Math.abs((part?.cost ?? 0) - lost)).toBeLessThanOrEqual(1);
    expect(Math.abs((all?.cost ?? 0) - lost)).toBeLessThanOrEqual(5);
  });

  it('can be borrowed up to 90% of what was put in, and broken off up to what the bank pays', () => {
    const ways = (amount: number) => waysToRaise(large, { ...monthly, amount }, loans);
    expect(ways(7.2 * LAKH).borrow).not.toBeNull();
    expect(ways(7.2 * LAKH + 1).borrow).toBeNull();
    const broken = brokenFor(large);
    expect(ways(broken).part?.cost).toBe(ways(broken).all?.cost);
    expect(ways(broken + 1)).toMatchObject({ part: null, all: null });
    expect(ways(100 * LAKH).personal).not.toBeNull();
  });

  it('says for how long a loan is no dearer', async () => {
    expect(borrowUpTo(costsByLength(large, monthly, loans), true)).toBe(6);
    expect(borrowUpTo(costsByLength(large, monthly, loans), false)).toBe(18);
    await fc.assert(
      fc.property(anyDeposit, anyNeed, fc.boolean(), (deposit, x, partly) => {
        const all = costsByLength(deposit, needOf(deposit, x), loans);
        const upTo = borrowUpTo(all, partly);
        const dearer = all.map((ways) => {
          const from = cheapestBreak(ways, partly);
          return ways.borrow === null || (from && (ways[from]?.cost ?? 0) < ways.borrow.cost);
        });
        expect(dearer.slice(0, upTo)).not.toContain(true);
        expect(upTo === all.length || dearer[upTo]).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});

describe('repaying a loan with a deposit', () => {
  it('leaves the loan where a prepayment of the same money would', () => {
    // The first prepayment can be made right after an EMI, so this loan is a month older.
    const loan = { ...home, months: 241, firstEmi: '2027-01' };
    const older = buildSchedule(loan);
    const owed = older.rows[0]?.closing ?? 0;
    const { repaid, kept, then, sooner } = repayWith(large, { ...home, principal: owed }, true);
    const plan = buildSchedule(loan, {
      prepayments: [{ amount: repaid, month: 1, everyMonths: 0, adjust: 'tenure' }],
    });
    expect(repaid).toBe(brokenFor(large));
    // The EMI of the shorter loan is worked out again, and may be a rupee off.
    const near = (got: number, want: number | undefined): void =>
      expect(Math.abs(got - (want ?? NaN))).toBeLessThan(20 * 100);
    near(kept.owed, older.rows[18]?.closing);
    near(then.owed, plan.rows[18]?.closing);
    expect(Math.abs(sooner - (older.months - plan.months))).toBeLessThanOrEqual(1);
  });

  it('pays from the rate that it names', async () => {
    const anyLoan = fc.record({
      share: fc.double({ min: 0.05, max: 8, noNaN: true }),
      months: fc.integer({ min: 1, max: 240 }),
      chargePct: fc.constantFrom(0, 2.36, 4.72),
    });
    await fc.assert(
      fc.property(anyDeposit, anyLoan, fc.boolean(), (deposit, { share, ...x }, partly) => {
        const principal = Math.max(100, Math.round(deposit.amount * share));
        const gain = (annualRatePct: number): number => {
          const { kept, then } = repayWith(deposit, { ...x, principal, annualRatePct }, partly);
          return aheadBy(then, kept);
        };
        const from = rateToRepay(deposit, { ...x, principal, annualRatePct: 0 }, partly, 40);
        if (from === null) {
          expect(gain(40)).toBeLessThan(0);
          return;
        }
        expect(gain(from)).toBeGreaterThanOrEqual(0);
        if (from > 0) expect(gain(Math.round(from * 100 - 1) / 100)).toBeLessThan(0);
        expect(gain(Math.min(40, from + 2))).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 100 },
    );
  });

  it('takes no more than the loan needs', () => {
    const small = { ...home, principal: LAKH, months: 24, chargePct: 4.72 };
    const part = repayWith(large, small, true);
    expect([part.repaid, part.charge]).toEqual([LAKH, toPaise(4_720)]);
    expect(part.taken).toBe(Math.round((large.amount * toPaise(1_04_720)) / brokenFor(large)));
    expect(part.sooner).toBe(24);
    expect(part.then.owed).toBe(0);
    // The bank that breaks only all of it leaves the rest for a new deposit.
    const whole = repayWith(large, small, false);
    expect(whole.taken).toBe(large.amount);
    expect(whole.then.worth).toBeLessThan(part.then.worth);
    expect(whole.then.saved).toBe(part.then.saved);
  });

  it('takes the lender’s charge out of the same money', () => {
    const { repaid, charge } = repayWith(large, { ...home, chargePct: 4.72 }, true);
    expect(repaid + charge).toBe(brokenFor(large));
    expect(charge / repaid).toBeCloseTo(0.0472, 8);
  });
});
