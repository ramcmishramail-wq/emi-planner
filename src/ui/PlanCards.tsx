import { useMemo } from 'react';
import {
  addMonths,
  extraToFinishBy,
  monthsBetween,
  prepayOrInvest,
  rateShocks,
  type Loan,
  type PlanOptions,
  type Schedule,
} from '../engine/index.ts';
import { duration, inr, inrShort, monthLabel, pct } from '../state/format.ts';
import { LIMITS, MAX_LIST } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { MonthField, NumberField, Stat } from './fields.tsx';

export function ShockCard({ loan }: { loan: Loan }) {
  const shocks = rateShocks(loan, [-1, -0.5, -0.25, 0.25, 0.5, 1, 2]);
  return (
    <section className="card">
      <h2>If your rate changed today</h2>
      <p className="note">You can take the change in your EMI or in your tenure.</p>
      <div className="scroll" tabIndex={0} role="region" aria-label="Rate change table">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">New rate</th>
              <th scope="col">EMI, same tenure</th>
              <th scope="col">Tenure, same EMI</th>
            </tr>
          </thead>
          <tbody>
            {shocks.map((s) => (
              <tr key={s.deltaPct}>
                <th scope="row">
                  {pct(s.ratePct)}{' '}
                  <span className="note">
                    {s.deltaPct > 0 ? '+' : '−'}
                    {Math.abs(s.deltaPct)}
                  </span>
                </th>
                <td>{inr(s.emi)}</td>
                <td>{s.months === null ? 'Never repaid' : duration(s.months)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function InvestCard(props: TabProps & { baseline: Schedule; plan: Schedule }) {
  const { state, update, baseline, plan } = props;
  const result = prepayOrInvest(baseline, plan, state.returnPct);
  const gap = result.prepayThenInvest - result.investInstead;
  return (
    <section className="card">
      <h2>Prepay or invest?</h2>
      <NumberField
        label="Return you expect a year, after tax"
        kind="percent"
        value={state.returnPct}
        {...LIMITS.returnPct}
        onChange={(returnPct) => update((s) => ({ ...s, returnPct }))}
      />
      <dl className="stats">
        <Stat
          label="Prepay, then invest the freed-up EMIs"
          value={inrShort(result.prepayThenInvest)}
        />
        <Stat label="Invest the extra money instead" value={inrShort(result.investInstead)} />
      </dl>
      <p>
        {gap === 0
          ? 'Both leave you with the same amount'
          : `${gap > 0 ? 'Prepaying' : 'Investing'} leaves you ${inrShort(Math.abs(gap))} better off`}{' '}
        when the original loan would have closed.
        {result.breakEvenPct !== null &&
          ` Investing wins only if it earns more than ${pct(result.breakEvenPct)} a year after tax.`}
      </p>
      <p className="note">
        The saving from prepaying is certain. Market returns are not. This leaves out any home loan
        tax deduction you would lose.
      </p>
    </section>
  );
}

export function GoalCard(props: TabProps & { loan: Loan; options: PlanOptions; plan: Schedule }) {
  const { state, update, loan, options, plan } = props;
  const target = Math.max(1, monthsBetween(loan.firstEmi, state.goal) + 1);
  const extra = useMemo(() => extraToFinishBy(loan, options, target), [loan, options, target]);
  const firstYear = Number(loan.firstEmi.slice(0, 4));
  return (
    <section className="card">
      <h2>Finish by a date</h2>
      <MonthField
        label="I want the loan gone by"
        value={state.goal}
        fromYear={firstYear}
        toYear={firstYear + 40}
        onChange={(goal) => update((s) => ({ ...s, goal }))}
      />
      {extra === 0 ? (
        <p aria-live="polite">
          Your plan already does this. It ends in{' '}
          {monthLabel(addMonths(loan.firstEmi, plan.months - 1))}.
        </p>
      ) : (
        <>
          <p aria-live="polite">
            Pay <b>{inr(extra)}</b> more every month, on top of your plan.
          </p>
          <button
            type="button"
            disabled={state.prepayments.length >= MAX_LIST}
            onClick={() =>
              update((s) => ({
                ...s,
                prepayments: [
                  ...s.prepayments,
                  { amount: extra / 100, from: loan.firstEmi, everyMonths: 1, adjust: 'tenure' },
                ],
              }))
            }
          >
            Add this to my plan
          </button>
        </>
      )}
    </section>
  );
}
