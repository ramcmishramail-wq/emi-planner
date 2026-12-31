import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  interestToday,
  meetsRule,
  monthlyGrowth,
  mostToPrepay,
  returnToWait,
  safeAfter,
  SUBSIDY,
  SUBSIDY_RULES,
  subsidyByValue,
  subsidyPayment,
  toPaise,
  withoutSubsidy,
  withSubsidy,
  type Adjust,
  type Payout,
  type SubsidisedLoan,
  type SubsidyClaim,
} from '../../src/engine/index.ts';

const LAKH = toPaise(1_00_000);
const WAYS: readonly Adjust[] = ['emi', 'tenure'];

/** ₹20 lakh at 8.5% for 20 years, with the first payment after half a year. */
const usual: SubsidisedLoan = {
  principal: 20 * LAKH,
  annualRatePct: 8.5,
  months: 240,
  firstWith: 6,
  yearly: 0,
};
/** With a payment after every year, as finance sites count it. */
const yearByYear = { ...usual, firstWith: 12 };

const anyLoan: fc.Arbitrary<SubsidisedLoan> = fc.record({
  principal: fc.integer({ min: 1_000, max: 25_00_000 }).map(toPaise),
  annualRatePct: fc.integer({ min: 0, max: 20_00 }).map((x) => x / 100),
  months: fc.integer({ min: 61, max: 480 }),
  firstWith: fc.integer({ min: 1, max: 24 }),
  yearly: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 5_00_000 }).map(toPaise)),
});
const anyWay = fc.constantFrom(...WAYS);

const sum = (amounts: readonly number[]): number => amounts.reduce((total, x) => total + x, 0);
const came = ({ payments }: Payout): number => payments.filter(({ comes }) => comes).length;
const interest = (payout: Payout): number => payout.schedule.totalInterest;
/** Up to a rupee for every EMI, which is what rounding them up can move. */
const near = (got: number, want: number, rupees: number): void =>
  expect(Math.abs(got - want)).toBeLessThanOrEqual(toPaise(rupees));

describe('who can get it', () => {
  const most: SubsidyClaim = {
    income: 9 * LAKH,
    principal: 25 * LAKH,
    price: 35 * LAKH,
    area: 120,
    months: 61,
    ownsHouse: false,
    hadHelp: false,
  };

  it('allows a family that is right at every limit', () => {
    expect(SUBSIDY_RULES.filter((rule) => !meetsRule(most, rule))).toEqual([]);
  });

  it.each([
    ['income', { income: 9 * LAKH + 1 }],
    ['principal', { principal: 25 * LAKH + 1 }],
    ['price', { price: 35 * LAKH + 1 }],
    ['area', { area: 120.01 }],
    ['months', { months: 60 }],
    ['ownsHouse', { ownsHouse: true }],
    ['hadHelp', { hadHelp: true }],
  ])('stops one that breaks the rule on %s, and only that', (rule, patch) => {
    const claim = { ...most, ...patch };
    expect(SUBSIDY_RULES.filter((one) => !meetsRule(claim, one))).toEqual([rule]);
  });
});

describe('how much each payment is', () => {
  const payment = (rupees: number, months: number): number =>
    subsidyPayment(toPaise(rupees), months) / 100;

  it('is ₹36,000 at most, whatever is borrowed beyond ₹8 lakh and 12 years', () => {
    expect(payment(8_00_000, 144)).toBe(36_000);
    expect(payment(25_00_000, 360)).toBe(36_000);
    expect(5 * payment(20_00_000, 240)).toBe(1_80_000);
  });

  it('is less by as much as the loan or its time is less', () => {
    expect(payment(4_00_000, 240)).toBe(18_000);
    expect(payment(20_00_000, 72)).toBe(18_000);
    expect(payment(4_00_000, 72)).toBe(9_000);
    expect(payment(7_99_999, 144)).toBe(35_999);
    expect(payment(1_000, 61)).toBe(19);
  });
});

describe('the sum behind the ceiling', () => {
  const today = (lakhs: number, ratePct: number, months: number, discountPct: number): number =>
    Math.round(interestToday(lakhs * LAKH, ratePct, months, discountPct) / 100);

  it('gives the most that the older scheme paid, as IDBI Bank lists it', () => {
    expect(today(6, 6.5, 240, 9)).toBe(2_67_280);
    expect(today(9, 4, 240, 9)).toBe(2_35_068);
    expect(today(12, 3, 240, 9)).toBe(2_30_156);
    // Until 2016 it counted 15 years at most. The bank says that this is about ₹2.20 lakh.
    expect(today(6, 6.5, 180, 9)).toBe(2_20_187);
  });

  it('gives the ₹1.5 lakh of the new one, which it pays as ₹1.8 lakh', () => {
    expect(today(8, 4, 144, 8.5)).toBe(1_50_240);
    expect(subsidyByValue(8 * LAKH, 144)).toBe(toPaise(1_80_000));
    expect(subsidyByValue(25 * LAKH, 360)).toBe(toPaise(1_80_000));
  });

  it('is never less than counting by the months', async () => {
    await fc.assert(
      fc.property(anyLoan, ({ principal, months }) => {
        const byMonths = SUBSIDY.payments * subsidyPayment(principal, months);
        expect(subsidyByValue(principal, months)).toBeGreaterThanOrEqual(byMonths);
      }),
    );
  });
});

describe('published examples', () => {
  it('emiformula: ₹20 lakh at 8.5%, with an EMI that stays', () => {
    const payout = withSubsidy(yearByYear, 'tenure');
    expect(payout.schedule.months).toBe(202);
    const before = withoutSubsidy(yearByYear);
    near(before.totalInterest, toPaise(21_65_552), 240);
    near(before.totalInterest - interest(payout), toPaise(4_88_200), 240);
  });

  it('Can Fin Homes: ₹20 lakh at 9.05%, both ways', () => {
    const loan = { ...yearByYear, annualRatePct: 9.05 };
    const before = withoutSubsidy(loan);
    const [lower, same] = [withSubsidy(loan, 'emi'), withSubsidy(loan, 'tenure')];
    expect(before.firstEmi).toBe(toPaise(18_059));
    near(lower.schedule.rows[60]?.emi ?? 0, toPaise(16_321), 1);
    // They round to thousands: ₹1.73 lakh, and ₹5.43 lakh with the loan over in 16 years 8 months.
    near(before.totalInterest - interest(lower), toPaise(1_73_000), 600);
    near(before.totalInterest - interest(same), toPaise(5_43_000), 600);
    expect(same.schedule.months).toBe(200);
  });
});

describe('when the payments come', () => {
  it('every 12 EMIs, while more than half of the loan is owed', () => {
    const { payments, subsidy } = withSubsidy(usual, 'emi');
    expect(payments.map(({ month }) => month)).toEqual([6, 18, 30, 42, 54]);
    expect(payments.every(({ comes }) => comes)).toBe(true);
    expect(subsidy).toBe(toPaise(1_80_000));
  });

  it('three times only on a loan of six years', () => {
    const { payments, subsidy } = withSubsidy({ ...usual, principal: 8 * LAKH, months: 72 }, 'emi');
    expect(payments.map(({ comes }) => comes)).toEqual([true, true, true, false, false]);
    expect(subsidy).toBe(3 * toPaise(18_000));
  });

  it('not if exactly half is owed', () => {
    // Without interest, ₹1,00,000 over 100 months is down to half after 50.
    const loan = { ...usual, principal: LAKH, annualRatePct: 0, months: 100, firstWith: 2 };
    const each = subsidyPayment(LAKH, 100);
    expect(each).toBe(toPaise(3_125));
    // Before the 5th payment, 50 EMIs of ₹1,000 and four payments have come off.
    const last = withSubsidy(loan, 'tenure').payments.at(-1);
    expect(last).toEqual({ month: 50, owed: LAKH - toPaise(50_000) - 4 * each, comes: false });
    // A loan of which exactly half is owed when the first payment would come.
    const half = { ...loan, months: 62, principal: toPaise(62_000), yearly: toPaise(19_000) };
    const [first] = withSubsidy({ ...half, firstWith: 12 }, 'emi').payments;
    expect(first).toEqual({ month: 12, owed: toPaise(31_000), comes: false });
  });

  it('after what the borrower prepays with the same EMI', () => {
    const loan = { ...yearByYear, yearly: toPaise(50_000) };
    const plain = withoutSubsidy(loan).rows[11];
    const [first] = withSubsidy(loan, 'emi').payments;
    expect(plain?.prepayment).toBe(toPaise(50_000));
    expect(first?.owed).toBe(plain?.closing);
  });

  it('never again once one is lost, and no less often if the EMI goes down', async () => {
    await fc.assert(
      fc.property(anyLoan, (loan) => {
        const [lower, same] = [withSubsidy(loan, 'emi'), withSubsidy(loan, 'tenure')];
        for (const { payments } of [lower, same]) {
          for (const { owed, comes } of payments) expect(comes).toBe(owed * 2 > loan.principal);
          const lost = payments.findIndex(({ comes }) => !comes);
          if (lost >= 0) expect(payments.slice(lost).some(({ comes }) => comes)).toBe(false);
        }
        expect(came(lower)).toBeGreaterThanOrEqual(came(same));
      }),
    );
  });
});

describe('what the borrower pays', () => {
  it('is all that the lender gets, less the subsidy', async () => {
    await fc.assert(
      fc.property(anyLoan, anyWay, (loan, adjust) => {
        const { schedule, spent, subsidy } = withSubsidy(loan, adjust);
        expect(spent).toHaveLength(schedule.months);
        expect(sum(spent) + subsidy).toBe(loan.principal + schedule.totalInterest);
        expect(Math.min(...spent)).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it('is less by the subsidy at least, because it saves interest too', async () => {
    const less = (loan: SubsidisedLoan, { spent }: Payout): number =>
      withoutSubsidy(loan).totalPaid - sum(spent);
    await fc.assert(
      fc.property(anyLoan, (loan) => {
        const same = withSubsidy(loan, 'tenure');
        expect(less(loan, same)).toBeGreaterThanOrEqual(same.subsidy);
        // A lower EMI repays a loan more slowly, which matters if it is also prepaid.
        const alone = { ...loan, yearly: 0 };
        const lower = withSubsidy(alone, 'emi');
        // An EMI that is up to ₹1 higher repays a loan sooner. That can save as much as this.
        const [r, n] = [loan.annualRatePct / 1200, loan.months];
        const rounding = r > 0 ? ((1 + r) ** n - 1) / r - n : 0;
        expect(less(alone, lower)).toBeGreaterThan(lower.subsidy - toPaise(rounding + n));
      }),
    );
  });

  it('counts nothing from the government if the loan closes within five years', () => {
    // With an EMI that stays, the payments themselves end this loan after 58 months.
    const loan = { ...usual, principal: 8 * LAKH, months: 61 };
    const same = withSubsidy(loan, 'tenure');
    expect([same.schedule.months, came(same), same.subsidy]).toEqual([58, 3, 0]);
    expect(sum(same.spent)).toBe(same.schedule.totalPaid);
    // What it has to give back is paid with the last EMI.
    const last = same.schedule.rows.at(-1);
    expect(same.spent.at(-1)).toBe((last?.emi ?? 0) + 3 * toPaise(15_250));
    const lower = withSubsidy(loan, 'emi');
    expect([lower.schedule.months, came(lower)]).toEqual([61, 3]);
    expect(lower.subsidy).toBe(3 * subsidyPayment(8 * LAKH, 61));
    // Five years are over with the 60th EMI.
    expect(withSubsidy({ ...usual, months: 61 }, 'tenure')).toMatchObject({
      schedule: { months: 60 },
      subsidy: toPaise(45_750),
    });
  });
});

describe('the most that can be prepaid', () => {
  it('is more if the EMI goes down, and little on a small loan', () => {
    expect(WAYS.map((way) => mostToPrepay(usual, way) / 100)).toEqual([1_39_000, 1_28_000]);
    const small = { ...usual, principal: 8 * LAKH, months: 144 };
    expect(WAYS.map((way) => mostToPrepay(small, way) / 100)).toEqual([15_000, 2_000]);
  });

  it('keeps all of the subsidy, and ₹1,000 more does not', async () => {
    await fc.assert(
      fc.property(anyLoan, anyWay, (loan, adjust) => {
        const get = (yearly: number): number => withSubsidy({ ...loan, yearly }, adjust).subsidy;
        const most = mostToPrepay(loan, adjust);
        expect(get(most)).toBe(get(0));
        if (get(0) > 0) expect(get(most + toPaise(1_000))).toBeLessThan(get(0));
        else expect(most).toBe(0);
      }),
    );
  });
});

describe('waiting with a prepayment', () => {
  /** How much better off someone who waits is than someone who prepays it all at once. */
  function ahead(loan: SubsidisedLoan, adjust: Adjust, returnPct: number): number {
    const now = withSubsidy(loan, adjust);
    const later = withSubsidy({ ...loan, yearly: mostToPrepay(loan, adjust) }, adjust);
    const until = safeAfter(later);
    let savings = 0;
    for (let i = 0; i < until; i++) {
      savings *= 1 + monthlyGrowth(returnPct);
      savings += (now.spent[i] ?? 0) - (later.spent[i] ?? 0);
    }
    const owed = ({ schedule }: Payout): number => schedule.rows[until - 1]?.closing ?? 0;
    return savings + owed(now) - owed(later);
  }

  it('is not needed for a prepayment that loses nothing', () => {
    for (const way of WAYS) {
      expect(returnToWait(usual, way)).toBeNull();
      expect(returnToWait({ ...usual, yearly: mostToPrepay(usual, way) }, way)).toBeNull();
    }
  });

  it('pays off once savings earn a few percent, on a yearly prepayment of ₹2 lakh', () => {
    const loan = { ...usual, yearly: 2 * LAKH };
    expect(returnToWait(loan, 'emi')).toBeCloseTo(3.37, 2);
    expect(returnToWait(loan, 'tenure')).toBeCloseTo(4.25, 2);
    expect(ahead(loan, 'emi', 3)).toBeLessThan(0);
    expect(ahead(loan, 'emi', 4)).toBeGreaterThan(0);
  });

  it('pays off without any return if little is held back', () => {
    const loan = { ...usual, yearly: toPaise(1_40_000) };
    expect(withSubsidy(loan, 'emi').subsidy).toBeLessThan(withSubsidy(usual, 'emi').subsidy);
    expect(returnToWait(loan, 'emi')).toBe(0);
    expect(ahead(loan, 'emi', 0)).toBeGreaterThan(0);
  });

  it('runs until the last payment has come, if that is after five years', () => {
    expect(safeAfter(withSubsidy(usual, 'emi'))).toBe(60);
    expect(safeAfter(withSubsidy({ ...usual, firstWith: 18 }, 'emi'))).toBe(66);
  });

  it('leaves both equally well off at the return it names, and never needs more than the loan costs', async () => {
    await fc.assert(
      fc.property(anyLoan, anyWay, (loan, adjust) => {
        const ties = returnToWait(loan, adjust);
        const most = mostToPrepay(loan, adjust);
        const get = (yearly: number): number => withSubsidy({ ...loan, yearly }, adjust).subsidy;
        if (ties === null) {
          expect(get(loan.yearly)).toBe(get(most));
          return;
        }
        expect(get(loan.yearly)).toBeLessThan(get(most));
        if (ties === 0) expect(ahead(loan, adjust, 0)).toBeGreaterThanOrEqual(0);
        else expect(Math.abs(ahead(loan, adjust, ties))).toBeLessThan(100);
        const costs = ((1 + loan.annualRatePct / 1200) ** 12 - 1) * 100;
        expect(ties).toBeLessThanOrEqual(costs);
      }),
    );
  });
});
