import { describe, expect, it } from 'vitest';
import {
  addMonths,
  affordability,
  aprPct,
  buildSchedule,
  compareLenders,
  emiFor,
  evaluateOffer,
  evaluateTransfer,
  financialYear,
  financialYearLabel,
  flatToReducingPct,
  isMonth,
  leadsFrom,
  monthlyGrowth,
  monthlyInterest,
  monthlyIrr,
  monthsBetween,
  monthsFor,
  percentOf,
  prepayOrInvest,
  principalFor,
  rateShocks,
  rateToMatch,
  rawEmi,
  scheduleToCsv,
  toPaise,
  yearlyGrowthPct,
  type Loan,
  type PlanOptions,
  type Schedule,
} from '../../src/engine/index.ts';

const LAKH = toPaise(100_000);
const home: Loan = { principal: 50 * LAKH, annualRatePct: 8.5, months: 240, firstEmi: '2027-01' };

describe('RBI Key Facts Statement illustration', () => {
  // Circular of 15 April 2024, Annex B: Rs 20,000 at 15% for 24 months with Rs 400 of fees.
  const result = evaluateOffer(toPaise(20_000), {
    ratePct: 15,
    basis: 'reducing',
    months: 24,
    feePct: 0,
    feeFlat: toPaise(400),
    gstPct: 0,
  });

  it('gives the published instalment', () => {
    expect(rawEmi(20_000, 15, 24)).toBeCloseTo(969.73, 2);
    expect(result.emi).toBe(toPaise(970));
  });

  it('gives the published APR of 17.07%', () => {
    expect(aprPct(19_600, Array(24).fill(rawEmi(20_000, 15, 24)))).toBeCloseTo(17.07, 2);
    expect(result.aprPct).toBeCloseTo(17.07, 1);
  });

  it('gives the published total interest to within the rounding of the EMI', () => {
    expect(Math.abs(result.totalInterest - toPaise(3_274))).toBeLessThan(toPaise(6));
  });
});

describe('EMI formula', () => {
  it('handles a zero rate', () => {
    expect(emiFor(toPaise(12_000), 0, 12)).toBe(toPaise(1_000));
    expect(monthsFor(toPaise(12_000), 0, toPaise(1_000))).toBe(12);
    expect(principalFor(toPaise(1_000), 0, 12)).toBe(toPaise(12_000));
  });

  it('reports negative amortisation as an infinite tenure', () => {
    expect(monthsFor(50 * LAKH, 12, toPaise(50_000))).toBe(Infinity);
    expect(monthsFor(50 * LAKH, 12, 0)).toBe(Infinity);
    expect(monthsFor(0, 12, 100)).toBe(0);
  });

  it('rejects impossible input', () => {
    expect(() => rawEmi(100, 8, 0)).toThrow(RangeError);
    expect(() => rawEmi(100, -1, 12)).toThrow(RangeError);
    expect(() => buildSchedule({ ...home, principal: 0 })).toThrow(RangeError);
    expect(() => buildSchedule({ ...home, months: 1.5 })).toThrow(RangeError);
  });
});

describe('schedule', () => {
  it('repays a plain loan on time', () => {
    const s = buildSchedule(home);
    expect(s.months).toBe(240);
    expect(s.firstEmi).toBe(toPaise(43_392));
    expect(s.rows.at(-1)?.closing).toBe(0);
    expect(s.rows.at(-1)?.date).toBe('2046-12');
  });

  it('shortens the loan when a prepayment keeps the EMI', () => {
    const base = buildSchedule(home);
    const s = buildSchedule(home, {
      prepayments: [{ amount: 5 * LAKH, month: 12, everyMonths: 0, adjust: 'tenure' }],
    });
    expect(s.months).toBeLessThan(base.months);
    expect(s.rows[20]?.emi).toBe(base.rows[20]?.emi);
    expect(s.totalInterest).toBeLessThan(base.totalInterest);
  });

  it('lowers the EMI when a prepayment keeps the tenure', () => {
    const s = buildSchedule(home, {
      prepayments: [{ amount: 5 * LAKH, month: 12, everyMonths: 0, adjust: 'emi' }],
    });
    expect(s.months).toBe(240);
    expect(s.rows[12]?.emi).toBeLessThan(s.firstEmi);
  });

  it('saves more interest by cutting tenure than by cutting the EMI', () => {
    const run = (adjust: 'tenure' | 'emi') =>
      buildSchedule(home, {
        prepayments: [{ amount: 5 * LAKH, month: 12, everyMonths: 0, adjust }],
      }).totalInterest;
    expect(run('tenure')).toBeLessThan(run('emi'));
  });

  it('repeats yearly prepayments on the right instalments', () => {
    const s = buildSchedule(home, {
      prepayments: [{ amount: LAKH, month: 3, everyMonths: 12, adjust: 'tenure' }],
    });
    const paidIn = s.rows.filter((r) => r.prepayment > 0).map((r) => r.month);
    expect(paidIn.slice(0, 3)).toEqual([3, 15, 27]);
  });

  it('never prepays more than is owed', () => {
    const s = buildSchedule(home, {
      prepayments: [{ amount: 90 * LAKH, month: 1, everyMonths: 0, adjust: 'tenure' }],
      prepaymentChargePct: 2,
    });
    expect(s.months).toBe(1);
    expect(s.totalCharges).toBe(Math.round(s.totalPrepaid * 0.02));
    expect(s.totalPaid).toBe(home.principal + s.totalInterest + s.totalCharges);
  });

  it('stretches or raises the EMI on a rate rise, as chosen', () => {
    const change = { month: 13, annualRatePct: 9 } as const;
    const longer = buildSchedule(home, { rateChanges: [{ ...change, adjust: 'tenure' }] });
    const dearer = buildSchedule(home, { rateChanges: [{ ...change, adjust: 'emi' }] });
    expect(longer.months).toBeGreaterThan(240);
    expect(longer.rows[12]?.emi).toBe(longer.firstEmi);
    expect(dearer.months).toBe(240);
    expect(dearer.rows[12]?.emi).toBeGreaterThan(dearer.firstEmi);
  });

  it('splits a rate rise between EMI and tenure', () => {
    const at = (adjust: 'tenure' | 'emi' | 'both') =>
      buildSchedule(home, { rateChanges: [{ month: 13, annualRatePct: 9, adjust }] });
    const [longer, dearer, both] = [at('tenure'), at('emi'), at('both')];
    expect(both.months).toBeGreaterThan(dearer.months);
    expect(both.months).toBeLessThan(longer.months);
    const middle = ((longer.rows[12]?.emi ?? 0) + (dearer.rows[12]?.emi ?? 0)) / 2;
    expect(Math.abs((both.rows[12]?.emi ?? 0) - middle)).toBeLessThanOrEqual(100);
  });

  it('raises the EMI instead of letting the balance grow', () => {
    const s = buildSchedule(home, {
      rateChanges: [{ month: 2, annualRatePct: 14, adjust: 'tenure' }],
    });
    expect(s.notices).toHaveLength(1);
    expect(s.months).toBeLessThanOrEqual(360);
    for (const row of s.rows) expect(row.closing).toBeLessThan(row.opening);
  });

  it('steps the EMI up once a year', () => {
    const s = buildSchedule(home, { annualStepUpPct: 5 });
    expect(s.rows[11]?.emi).toBe(s.firstEmi);
    expect(s.rows[12]?.emi).toBeGreaterThanOrEqual(s.firstEmi * 1.05);
    expect(s.months).toBeLessThan(170);
  });

  it('exports every row as CSV', () => {
    const lines = scheduleToCsv(buildSchedule(home)).trimEnd().split('\r\n');
    expect(lines).toHaveLength(241);
    expect(lines[1]).toBe(
      '1,2027-01,8.5,5000000.00,43392.00,35416.67,7975.33,0.00,0.00,4992024.67',
    );
  });
});

describe('offers', () => {
  it('exposes the real cost of a flat rate', () => {
    const reducing = flatToReducingPct(10, 36);
    expect(reducing).toBeGreaterThan(17.5);
    expect(reducing).toBeLessThan(18.5);
    expect(flatToReducingPct(0, 36)).toBe(0);
    const flat = evaluateOffer(5 * LAKH, {
      ratePct: 10,
      basis: 'flat',
      months: 36,
      feePct: 0,
      feeFlat: 0,
      gstPct: 18,
    });
    expect(flat.aprPct).toBeCloseTo(reducing, 1);
  });

  it('has an APR equal to the rate when there are no fees, and above it with fees', () => {
    const offer = { ratePct: 9, basis: 'reducing', months: 120, feeFlat: 0, gstPct: 18 } as const;
    expect(evaluateOffer(20 * LAKH, { ...offer, feePct: 0 }).aprPct).toBeCloseTo(9, 2);
    const withFee = evaluateOffer(20 * LAKH, { ...offer, feePct: 1 });
    expect(withFee.fees).toBe(toPaise(23_600));
    expect(withFee.aprPct).toBeGreaterThan(9.2);
  });

  it('has no APR when fees swallow the loan', () => {
    const offer = { ratePct: 9, basis: 'reducing', months: 12, feePct: 0, gstPct: 0 } as const;
    expect(evaluateOffer(LAKH, { ...offer, feeFlat: LAKH }).aprPct).toBeNull();
  });
});

describe('IRR', () => {
  it.each([1, 12, 300, 360, 480])('finds the APR of a loan over %i months', (months) => {
    const offer = { ratePct: 8.5, basis: 'reducing', feePct: 0, feeFlat: 0, gstPct: 0 } as const;
    expect(evaluateOffer(50 * LAKH, { ...offer, months }).aprPct).toBeCloseTo(8.5, 2);
  });

  it('copes with a fee that takes most of a short loan', () => {
    // Receive 200, repay 1,000 a month later: 400% a month.
    expect(aprPct(200, [1_000])).toBeCloseTo(4_800, 6);
  });

  it('returns null when the flows never change sign', () => {
    expect(monthlyIrr([1, 2, 3])).toBeNull();
    expect(monthlyIrr([])).toBeNull();
  });
});

const loan = (lakhs: number, annualRatePct: number, months: number): Loan => ({
  principal: lakhs * LAKH,
  annualRatePct,
  months,
  firstEmi: '2027-01',
});

describe('transfer', () => {
  const base = { outstanding: 40 * LAKH, currentRatePct: 9.5, monthsLeft: 180, cost: 40_000_00 };

  it('breaks even when the interest saved has covered the cost', () => {
    const t = evaluateTransfer({ ...base, newRatePct: 8.5, newMonths: 180 });
    expect(t.netSaving).toBe(t.currentInterest - t.newInterest - base.cost);
    const m = t.breakEvenMonth;
    expect(m).not.toBeNull();
    expect(t.ahead[m ?? 0]).toBeGreaterThanOrEqual(0);
    expect(t.ahead[(m ?? 1) - 1]).toBeLessThan(0);
  });

  it('counts what is still owed, so a small EMI does not look like a gain', () => {
    const t = evaluateTransfer({ ...base, newRatePct: 9.25, newMonths: 300 });
    const now = buildSchedule(loan(40, 9.5, 180));
    const next = buildSchedule(loan(40, 9.25, 300));
    const spent = (s: Schedule, month: number): number =>
      s.rows.slice(0, month).reduce((sum, row) => sum + row.emi, 0) +
      (s.rows[month - 1]?.closing ?? 0);
    for (const month of [1, 12, 60, 180, 240, 300]) {
      expect(t.ahead[month]).toBe(spent(now, month) - spent(next, month) - base.cost);
    }
    expect(t.newEmi).toBeLessThan(t.currentEmi);
    expect(Math.max(...t.ahead)).toBeLessThan(0);
    expect(t.breakEvenMonth).toBeNull();
  });

  it('has no break-even when nothing changes', () => {
    const t = evaluateTransfer({ ...base, cost: 0, newRatePct: 9.5, newMonths: 180 });
    expect(t.netSaving).toBe(0);
    expect(t.breakEvenMonth).toBeNull();
  });

  it('a lead counts only from the month after which it lasts', () => {
    expect(leadsFrom([-1, 2, -3, 4, 5])).toBe(3);
    expect(leadsFrom([5, 4, -1])).toBeNull();
    // A list that has ended stays at its last value.
    expect(leadsFrom([-5, 0, 5], [-1])).toBe(1);
    expect(leadsFrom([0], [1, 1, -1])).toBe(2);
    expect(leadsFrom([3, 3], [3])).toBeNull();
  });
});

describe('asking your own lender first', () => {
  const input = {
    outstanding: 40 * LAKH,
    currentRatePct: 9.25,
    monthsLeft: 180,
    own: { ratePct: 8.75, cost: 5_900_00 },
    next: { ratePct: 8.5, months: 180, cost: 35_000_00 },
  };

  it('finds the best offer, and how long it takes to get ahead of the other', () => {
    const r = compareLenders(input);
    expect(r.best).toBe('next');
    const lead = (month: number): number => (r.next.ahead[month] ?? 0) - (r.own.ahead[month] ?? 0);
    expect(r.leadFrom).toBe(36);
    expect(lead(35)).toBeLessThan(0);
    expect(lead(36)).toBeGreaterThanOrEqual(0);
  });

  it('gives the highest rate at which your own lender saves as much as moving', () => {
    const { matchPct, sameTenureSaving } = compareLenders(input);
    const saves = (ratePct: number): number =>
      compareLenders({ ...input, own: { ...input.own, ratePct } }).own.netSaving;
    expect(matchPct).toBe(8.56);
    expect(saves(8.56)).toBeGreaterThanOrEqual(sameTenureSaving);
    expect(saves(8.57)).toBeLessThan(sameTenureSaving);
    // At that rate there is no reason to move.
    expect(compareLenders({ ...input, own: { ...input.own, ratePct: 8.56 } }).best).toBe('own');
  });

  it('does not credit a new lender with what repaying sooner saves', () => {
    const sooner = compareLenders({ ...input, next: { ...input.next, months: 120 } });
    expect(sooner.months).toBe(120);
    expect(sooner.own).toEqual(compareLenders({ ...input, monthsLeft: 120 }).own);
    expect(sooner.next.netSaving).toBeLessThan(compareLenders(input).next.netSaving);
    // The EMI is higher than today's, so there is nothing to go on paying.
    expect(sooner.sameEmi).toBeNull();
    expect(sooner.emi).toBe(41_168_00);
  });

  it('keeps the time left with your own lender when the new tenure is longer', () => {
    const longer = compareLenders({ ...input, next: { ...input.next, months: 240 } });
    const usual = compareLenders(input);
    expect(longer.own).toEqual(usual.own);
    expect(longer.best).toBe('own');
    expect(longer.next.netSaving).toBeLessThan(0);
    expect(longer.sameTenureSaving).toBe(usual.next.netSaving);
    expect(longer.matchPct).toBe(usual.matchPct);
  });

  it('shows what going on with the old EMI saves', () => {
    const { emi, sameEmi } = compareLenders(input);
    const plan = buildSchedule(loan(40, 8.5, 180), {
      prepayments: [{ amount: emi - 39_390_00, month: 1, everyMonths: 1, adjust: 'tenure' }],
    });
    // Paying the difference as a prepayment every month comes to the same thing.
    expect(sameEmi?.months).toBe(plan.months);
    expect(sameEmi?.saving).toBe(
      buildSchedule(loan(40, 8.5, 180)).totalInterest - plan.totalInterest,
    );
  });

  it('says so when neither offer is worth its cost', () => {
    const r = compareLenders({
      ...input,
      own: { ratePct: 9.24, cost: 5_900_00 },
      next: { ratePct: 9.2, months: 180, cost: 35_000_00 },
    });
    expect(r).toMatchObject({ best: null, leadFrom: null, matchPct: null, sameEmi: null });
  });

  it('gives no rate when the fee alone is more than all the interest', () => {
    const ask = { outstanding: LAKH, currentRatePct: 9, monthsLeft: 12, cost: 0 };
    expect(rateToMatch(ask, 0)).toBe(9);
    // 8.2 x 100 is 819.9999999999999 in binary.
    expect(rateToMatch({ ...ask, currentRatePct: 8.2 }, 0)).toBe(8.2);
    expect(rateToMatch(ask, 10_000_00)).toBeNull();
  });
});

describe('affordability', () => {
  const input = {
    monthlyIncome: toPaise(150_000),
    existingEmis: toPaise(10_000),
    foirPct: 50,
    ratePct: 8.5,
    months: 240,
    savings: 30 * LAKH,
    dutyPct: 7,
  };

  it('spends exactly the savings and stays inside the LTV ceiling', () => {
    const a = affordability(input);
    expect(a.maxEmi).toBe(toPaise(65_000));
    expect(a.downPayment + a.duty).toBe(input.savings);
    expect(a.loan / a.price).toBeLessThanOrEqual(0.8);
    expect(a.limitedBy).toBe('income');
  });

  it('says when savings are the limit', () => {
    const a = affordability({ ...input, savings: 5 * LAKH });
    expect(a.limitedBy).toBe('savings');
    expect(a.loan).toBeLessThanOrEqual(0.9 * a.price + 2);
  });

  it('offers no loan when existing EMIs use up the income', () => {
    expect(affordability({ ...input, existingEmis: toPaise(90_000) }).loan).toBe(0);
  });
});

describe('prepay or invest', () => {
  const baseline = buildSchedule(home);
  const plan = buildSchedule(home, {
    prepayments: [{ amount: 5 * LAKH, month: 12, everyMonths: 0, adjust: 'tenure' }],
  });

  it('breaks even at the yearly growth that a loan charged monthly at 8.5% costs', () => {
    expect(yearlyGrowthPct(8.5 / 1200)).toBeCloseTo(8.84, 2);
    expect(prepayOrInvest(baseline, plan, 8).breakEvenPct).toBeCloseTo(8.84, 1);
  });

  it('grows money by the stated rate over a year', () => {
    expect((1 + monthlyGrowth(7)) ** 12).toBeCloseTo(1.07, 12);
    expect(yearlyGrowthPct(monthlyGrowth(7))).toBeCloseTo(7, 10);
  });

  it('breaks even at the same rate on a 30-year loan', () => {
    const long = { ...home, months: 360 };
    const extra: PlanOptions = {
      prepayments: [{ amount: 5 * LAKH, month: 12, everyMonths: 0, adjust: 'emi' }],
    };
    const result = prepayOrInvest(buildSchedule(long), buildSchedule(long, extra), 8);
    expect(result.breakEvenPct).toBeCloseTo(8.84, 1);
  });

  it('favours whichever side of that rate the return falls on', () => {
    const low = prepayOrInvest(baseline, plan, 6);
    const high = prepayOrInvest(baseline, plan, 11);
    expect(low.prepayThenInvest).toBeGreaterThan(low.investInstead);
    expect(high.prepayThenInvest).toBeLessThan(high.investInstead);
  });

  it('has no break-even without a prepayment', () => {
    expect(prepayOrInvest(baseline, baseline, 8).breakEvenPct).toBeNull();
  });
});

describe('rate shocks', () => {
  it('shows both ways to absorb a change', () => {
    const [down, same, up, extreme] = rateShocks(home, [-1, 0, 1, 6]);
    expect(down?.months).toBeLessThan(240);
    expect(same).toMatchObject({ emi: emiFor(home.principal, 8.5, 240), months: 240 });
    expect(up?.emi).toBeGreaterThan(same?.emi ?? Infinity);
    expect(extreme?.months).toBeNull();
  });
  it('drops rates below zero', () => {
    expect(rateShocks({ ...home, annualRatePct: 0.5 }, [-1, 0])).toHaveLength(1);
  });
});

describe('calendar', () => {
  it('adds, subtracts and labels months', () => {
    expect(addMonths('2026-11', 3)).toBe('2027-02');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(monthsBetween('2026-12', '2027-02')).toBe(2);
    expect(financialYear('2027-03')).toBe(2026);
    expect(financialYear('2027-04')).toBe(2027);
    expect(financialYearLabel(2099)).toBe('2099-00');
    expect(isMonth('2027-13')).toBe(false);
    expect(() => addMonths('nope', 1)).toThrow(RangeError);
  });
});

describe('percentages of an amount', () => {
  it('rounds an exact half paisa up, even for rates with no exact binary form', () => {
    // 8,80,350 rupees at 37.8% is 27,731.025 rupees a month.
    expect(monthlyInterest(88_035_000, 37.8)).toBe(2_773_103);
    expect(monthlyInterest(58_326_000, 20.5)).toBe(996_403);
    // 2.3% of 2,250 rupees, with 18% GST, is 61.065 rupees.
    expect(percentOf(225_000, 2.3 * 1.18)).toBe(6_107);
  });

  it('stays exact for very large loans', () => {
    expect(monthlyInterest(10_000 * 100 * LAKH, 12)).toBe(100 * 100 * LAKH);
    expect(percentOf(10_000 * 100 * LAKH, 33.33)).toBe(3_333 * 100 * LAKH);
  });
});
