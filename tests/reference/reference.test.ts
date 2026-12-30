import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  constructionLoan,
  evaluateOffer,
  planDebts,
  type Adjust,
  type ConstructionMode,
  type DebtOrder,
  type RateAdjust,
  type RateBasis,
} from '../../src/engine/index.ts';
import reference from './reference.json' with { type: 'json' };

/** Every expected value comes from reference.py, a separate implementation in exact decimals. */
describe('the engine agrees with a separate implementation', () => {
  it.each(reference.schedules.map((c, i) => [i, c] as const))('schedule %i', (_, c) => {
    const { input, expect: want } = c;
    const s = buildSchedule(
      {
        principal: input.principal,
        annualRatePct: input.rate,
        months: input.months,
        firstEmi: '2027-01',
      },
      {
        rateChanges: input.changes.map((r) => ({
          month: r.month,
          annualRatePct: r.rate,
          adjust: r.adjust as RateAdjust,
        })),
        prepayments: input.extras.map((e) => ({
          amount: e.amount,
          month: e.month,
          everyMonths: e.every,
          adjust: e.adjust as Adjust,
        })),
        annualStepUpPct: input.stepUp,
        prepaymentChargePct: input.charge,
      },
    );
    expect({
      months: s.months,
      interest: s.totalInterest,
      charges: s.totalCharges,
      highest: Math.max(...s.rows.map((r) => r.emi)),
      sample: s.rows.filter((_, i) => i % 12 === 0).map((r) => r.emi),
    }).toEqual(want);
  });

  it.each(reference.offers.map((c, i) => [i, c] as const))('offer %i', (_, c) => {
    const { input, expect: want } = c;
    const o = evaluateOffer(input.principal, {
      ratePct: input.rate,
      basis: input.basis as RateBasis,
      months: input.months,
      feePct: input.feePct,
      feeFlat: input.feeFlat,
      gstPct: 18,
    });
    expect({ emi: o.emi, fees: o.fees, interest: o.totalInterest }).toEqual({
      emi: want.emi,
      fees: want.fees,
      interest: want.interest,
    });
    expect(o.aprPct).toBeCloseTo(want.apr, 6);
  });

  it.each(reference.debts.map((c, i) => [i, c] as const))('debts %i', (_, c) => {
    const { input, expect: want } = c;
    const plan = planDebts(
      input.debts.map((d) => ({ balance: d.balance, annualRatePct: d.rate, payment: d.payment })),
      input.extra,
      input.order as DebtOrder,
    );
    expect(
      plan && { months: plan.months, interest: plan.totalInterest, closed: plan.closedIn },
    ).toEqual(want);
  });

  it.each(reference.constructions.map((c, i) => [i, c] as const))('construction %i', (_, c) => {
    const { input, expect: want } = c;
    const plan = constructionLoan(
      {
        principal: input.principal,
        annualRatePct: input.rate,
        months: input.months,
        start: '2027-01',
        possession: input.possession,
        stages: input.stages.map((s) => ({ month: s.month, sharePct: s.share })),
      },
      input.mode as ConstructionMode,
    );
    expect({
      months: plan.rows.length,
      interest: plan.totalInterest,
      before: plan.paidBeforePossession,
    }).toEqual(want);
  });
});
