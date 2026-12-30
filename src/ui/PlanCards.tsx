import { useMemo } from 'react';
import {
  financialYearLabel,
  prepayOrInvest,
  rateShocks,
  TAX_LIMITS,
  taxByYear,
  toPaise,
  type Loan,
  type Schedule,
} from '../engine/index.ts';
import { duration, inr, inrShort, pct } from '../state/format.ts';
import { LIMITS } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { NumberField, Select, Stat } from './fields.tsx';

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

export function TaxCard({ state, update, plan }: TabProps & { plan: Schedule }) {
  const { tax } = state;
  const setTax = (patch: Partial<typeof tax>): void =>
    update((s) => ({ ...s, tax: { ...s.tax, ...patch } }));
  const years = useMemo(
    () => taxByYear(plan, { marginalRatePct: tax.ratePct, otherSection123: toPaise(tax.other) }),
    [plan, tax.ratePct, tax.other],
  );
  const total = years.reduce((t, y) => t + y.taxSaved, 0);
  return (
    <section className="card">
      <h2>Tax saving on a home loan</h2>
      <Select
        label="Tax regime"
        value={tax.regime}
        options={[
          ['new', 'New regime'],
          ['old', 'Old regime'],
        ]}
        onChange={(regime) => setTax({ regime })}
      />
      {tax.regime === 'new' ? (
        <p>
          The new regime gives no deduction for a home you live in, so there is nothing to add here.
        </p>
      ) : (
        <>
          <div className="grid2">
            <NumberField
              label="Your top tax rate, with cess"
              kind="percent"
              value={tax.ratePct}
              {...LIMITS.pct}
              onChange={(ratePct) => setTax({ ratePct })}
            />
            <NumberField
              label="Other 80C savings a year"
              kind="money"
              value={tax.other}
              {...LIMITS.money}
              hint="EPF, PPF, ELSS, life insurance"
              onChange={(other) => setTax({ other })}
            />
          </div>
          <dl className="stats">
            <Stat label="Tax saved over the loan" value={inrShort(total)} />
          </dl>
          <details>
            <summary>Year by year</summary>
            <div className="scroll" tabIndex={0} role="region" aria-label="Tax table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Year</th>
                    <th scope="col">Interest deducted</th>
                    <th scope="col">Principal deducted</th>
                    <th scope="col">Tax saved</th>
                  </tr>
                </thead>
                <tbody>
                  {years.map((y) => (
                    <tr key={y.startYear}>
                      <th scope="row">{financialYearLabel(y.startYear)}</th>
                      <td>{inr(y.interestDeduction)}</td>
                      <td>{inr(y.principalDeduction)}</td>
                      <td>{inr(y.taxSaved)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <p className="note">
            For a finished home you live in. Up to {inrShort(TAX_LIMITS.interest)} of interest
            (section 22 of the Income-tax Act, 2025, earlier 24(b)) and{' '}
            {inrShort(TAX_LIMITS.principal)} of principal (section 123, earlier 80C) a year.
          </p>
        </>
      )}
    </section>
  );
}
