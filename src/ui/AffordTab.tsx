import { affordability, HOME_LOAN_LTV, toPaise } from '../engine/index.ts';
import { inr, inrShort, pct } from '../state/format.ts';
import { LIMITS, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { NumberField, Stat, TenureField } from './fields.tsx';

export function AffordTab({ state, update }: TabProps) {
  const a = state.afford;
  const set = (patch: Partial<PlannerState['afford']>): void =>
    update((s) => ({ ...s, afford: { ...s.afford, ...patch } }));
  const result = affordability({
    monthlyIncome: toPaise(a.income),
    existingEmis: toPaise(a.existingEmis),
    foirPct: a.foirPct,
    ratePct: a.ratePct,
    months: a.months,
    savings: toPaise(a.savings),
    dutyPct: a.dutyPct,
  });

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>Your money</h2>
          <NumberField
            label="Take-home income a month"
            kind="money"
            value={a.income}
            {...LIMITS.money}
            onChange={(income) => set({ income })}
          />
          <NumberField
            label="EMIs you already pay"
            kind="money"
            value={a.existingEmis}
            {...LIMITS.money}
            onChange={(existingEmis) => set({ existingEmis })}
          />
          <NumberField
            label="Savings for the home"
            kind="money"
            value={a.savings}
            {...LIMITS.money}
            onChange={(savings) => set({ savings })}
          />
          <NumberField
            label="Share of income for all EMIs"
            kind="percent"
            value={a.foirPct}
            {...LIMITS.pct}
            hint="Each lender sets its own limit. 50% is an assumption."
            onChange={(foirPct) => set({ foirPct })}
          />
        </section>
        <section className="card">
          <h2>The loan</h2>
          <NumberField
            label="Interest rate a year"
            kind="percent"
            value={a.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          <TenureField label="Tenure" value={a.months} onChange={(months) => set({ months })} />
          <NumberField
            label="Stamp duty and registration"
            kind="percent"
            value={a.dutyPct}
            {...LIMITS.dutyPct}
            hint="Varies by state. Paid from your savings here."
            onChange={(dutyPct) => set({ dutyPct })}
          />
        </section>
      </div>
      <div className="results">
        <section className="card" aria-label="Result">
          <dl className="stats" aria-live="polite">
            <Stat
              hero
              label="Highest price you can reach"
              value={inrShort(result.price)}
              note={
                result.limitedBy === 'savings'
                  ? 'Your savings set this limit, not your income'
                  : 'Your income sets this limit'
              }
            />
            <Stat
              label="Loan"
              value={inrShort(result.loan)}
              note={
                result.price > 0
                  ? `${pct((result.loan / result.price) * 100, 1)} of the price`
                  : undefined
              }
            />
            <Stat label="Down payment" value={inrShort(result.downPayment)} />
            <Stat label="Stamp duty and registration" value={inrShort(result.duty)} />
            <Stat label="Most you can pay as EMI" value={inr(result.maxEmi)} />
            <Stat label="Loan your income supports" value={inrShort(result.incomeLoan)} />
          </dl>
          <p className="note">
            This uses all your savings. Keep some aside for moving, repairs and emergencies.
          </p>
        </section>
        <section className="card">
          <h2>How much of the price a bank can lend</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Loan size</th>
                <th scope="col">Largest share</th>
              </tr>
            </thead>
            <tbody>
              {HOME_LOAN_LTV.map((slab, i) => (
                <tr key={slab.maxLtvPct}>
                  <th scope="row">
                    {Number.isFinite(slab.upTo)
                      ? `Up to ${inrShort(slab.upTo)}`
                      : `Above ${inrShort(HOME_LOAN_LTV[i - 1]?.upTo ?? 0)}`}
                  </th>
                  <td>{slab.maxLtvPct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            Usual RBI ceilings for banks. Some lenders have other slabs: for regional rural banks
            the 90% share ends at ₹20 lakh.
          </p>
        </section>
      </div>
    </div>
  );
}
