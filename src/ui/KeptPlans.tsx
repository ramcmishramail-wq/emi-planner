import { useMemo } from 'react';
import { addMonths, buildSchedule } from '../engine/index.ts';
import { describePlan, inr, inrShort, isZero, monthLabel, pct } from '../state/format.ts';
import { MAX_KEPT, openKept, planOf, samePlan, toEngine, type LoanPlan } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { Stat } from './fields.tsx';

function figures(plan: LoanPlan) {
  const { loan, plan: options } = toEngine(plan);
  const { totalInterest, totalCharges, firstEmi, months } = buildSchedule(loan, options);
  return {
    plan,
    cost: totalInterest + totalCharges,
    emi: firstEmi,
    ends: addMonths(loan.firstEmi, months - 1),
  };
}

function gap(cost: number, current: number): string | undefined {
  if (isZero(cost - current)) return undefined;
  return `${inrShort(Math.abs(cost - current))} ${cost > current ? 'more' : 'less'}`;
}

/** Plans put aside, next to the one on screen. */
export function KeptPlans({ state, update }: TabProps) {
  const { kept } = state;
  const rows = useMemo(() => [planOf(state), ...state.kept].map(figures), [state]);
  const current = rows[0]?.cost ?? 0;
  const known = kept.some((plan) => samePlan(plan, state));

  return (
    <section className="card">
      <h2>Compare plans</h2>
      {kept.length === 0 ? (
        <p className="note">
          Keep this plan, then change something. You will see both here, side by side.
        </p>
      ) : (
        <ul className="plans">
          {rows.map(({ plan, cost, emi, ends }, i) => (
            <li key={i}>
              <h3>{i === 0 ? 'On screen now' : `Plan ${i}`}</h3>
              <p className="note">
                {inrShort(plan.loan.amount * 100)} at {pct(plan.loan.ratePct)}. {describePlan(plan)}
                .
              </p>
              <dl>
                <Stat
                  label={plan.loan.fixedRate ? 'Interest and charges' : 'Interest'}
                  value={inrShort(cost)}
                  note={gap(cost, current)}
                />
                <Stat label="Ends" value={monthLabel(ends)} />
                <Stat label="First EMI" value={inr(emi)} />
              </dl>
              {i > 0 && (
                <div className="links">
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => update((s) => openKept(s, i - 1))}
                  >
                    Open plan {i}
                  </button>
                  <button
                    type="button"
                    className="quiet"
                    onClick={() =>
                      update((s) => ({ ...s, kept: s.kept.filter((_, k) => k !== i - 1) }))
                    }
                  >
                    Remove plan {i}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        disabled={known || kept.length >= MAX_KEPT}
        onClick={() => update((s) => ({ ...s, kept: [...s.kept, planOf(s)] }))}
      >
        {known ? 'This plan is kept' : 'Keep this plan'}
      </button>
    </section>
  );
}
