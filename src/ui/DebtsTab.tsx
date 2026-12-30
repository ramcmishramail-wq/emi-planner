import { useMemo } from 'react';
import { emiFor, planDebts, toPaise, toRupees } from '../engine/index.ts';
import { duration, inrShort } from '../state/format.ts';
import { LIMITS, MAX_LIST, replaceAt, toEngine, type DebtState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NameField, NumberField, Stat } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const closing = (month = 0): string => (month === 0 ? 'Nothing owed' : duration(month));

export function DebtsTab({ state, update }: TabProps) {
  const { extra, list } = state.debts;
  const setList = (change: (list: DebtState[]) => DebtState[]): void =>
    update((s) => ({ ...s, debts: { ...s.debts, list: change(s.debts.list) } }));
  const patch = (i: number, value: Partial<DebtState>): void =>
    setList((all) => replaceAt(all, i, value));

  const { byRate, bySize, alone } = useMemo(() => {
    const debts = list.map((d) => ({
      balance: toPaise(d.balance),
      annualRatePct: d.ratePct,
      payment: toPaise(d.payment),
    }));
    return {
      byRate: planDebts(debts, toPaise(extra), 'rate'),
      bySize: planDebts(debts, toPaise(extra), 'balance'),
      alone: planDebts(debts, 0, null),
    };
  }, [list, extra]);

  const { loan } = toEngine(state);
  const mine: DebtState = {
    name: 'My loan',
    balance: state.loan.amount,
    ratePct: state.loan.ratePct,
    payment: toRupees(loan.emi ?? emiFor(loan.principal, loan.annualRatePct, loan.months)),
  };
  const owing = list.some((d) => d.balance > 0);
  const difference = byRate && bySize ? bySize.totalInterest - byRate.totalInterest : 0;

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>What you can pay</h2>
          <NumberField
            label="Extra a month, over your usual payments"
            kind="money"
            value={extra}
            {...LIMITS.money}
            onChange={(value) => update((s) => ({ ...s, debts: { ...s.debts, extra: value } }))}
          />
        </section>
        <section className="card">
          <h2>Your debts</h2>
          {list.map((debt, i) => (
            <fieldset className="item" key={i}>
              <legend className="hidden">{debt.name || `Debt ${i + 1}`}</legend>
              <NameField label="Name" value={debt.name} onChange={(name) => patch(i, { name })} />
              <NumberField
                label="Amount owed"
                kind="money"
                value={debt.balance}
                {...LIMITS.money}
                onChange={(balance) => patch(i, { balance })}
              />
              <div className="two">
                <NumberField
                  label="Rate a year"
                  kind="percent"
                  value={debt.ratePct}
                  {...LIMITS.rate}
                  onChange={(ratePct) => patch(i, { ratePct })}
                />
                <NumberField
                  label="Payment a month"
                  kind="money"
                  value={debt.payment}
                  {...LIMITS.money}
                  onChange={(payment) => patch(i, { payment })}
                />
              </div>
              <button
                type="button"
                className="quiet"
                onClick={() => setList((all) => all.filter((_, k) => k !== i))}
              >
                Remove {debt.name || `debt ${i + 1}`}
              </button>
            </fieldset>
          ))}
          <button
            type="button"
            disabled={list.length >= MAX_LIST}
            onClick={() =>
              setList((all) => [
                ...all,
                { name: `Debt ${all.length + 1}`, balance: 50_000, ratePct: 12, payment: 3_000 },
              ])
            }
          >
            Add a debt
          </button>
          {!list.some((d) => d.balance === mine.balance && d.ratePct === mine.ratePct) && (
            <button
              type="button"
              disabled={list.length >= MAX_LIST}
              onClick={() => setList((all) => [...all, mine])}
            >
              Add my loan from Plan
            </button>
          )}
          <p className="note">
            For a credit card, stop new spending on it and enter a fixed payment. Tax on card
            interest is not included.
          </p>
        </section>
      </div>

      <div className="results">
        <section className="card" aria-label="Result">
          {!owing ? (
            <p>Add a debt to see how fast you can clear it.</p>
          ) : byRate === null ? (
            <p className="warn" aria-live="polite">
              <b>These payments never clear your debts.</b> The interest grows faster than you pay.
              Raise the extra amount, or ask the lender for a lower rate.
            </p>
          ) : (
            <>
              <dl className="stats" aria-live="polite">
                <Stat
                  hero
                  label="Free of debt in"
                  value={duration(byRate.months)}
                  note="by paying the debt with the highest rate first"
                />
                <Stat label="Interest you will pay" value={inrShort(byRate.totalInterest)} />
                {alone ? (
                  <>
                    <Stat
                      label="Interest saved"
                      value={inrShort(alone.totalInterest - byRate.totalInterest)}
                      note="against only your usual payments"
                    />
                    <Stat label="Time saved" value={duration(alone.months - byRate.months)} />
                  </>
                ) : (
                  <Stat
                    label="With only your usual payments"
                    value="Never cleared"
                    note="at least one debt keeps growing"
                  />
                )}
              </dl>
              <p>
                Pay every debt its usual amount, then put the extra on the one with the highest
                rate. When a debt closes, move its payment to the next one.
                {difference > 0 &&
                  ` Starting with the smallest debt instead costs ${inrShort(difference)} more, but the first one may close sooner.`}
              </p>
            </>
          )}
        </section>
        {owing && byRate && bySize && (
          <>
            <section className="card">
              <h2>What you still owe in all</h2>
              <LineChart
                label="Total owed after each month"
                series={[
                  { name: 'With this plan', slot: 1, values: byRate.owed },
                  ...(alone
                    ? [{ name: 'Only your usual payments', slot: 2, values: alone.owed } as const]
                    : []),
                ]}
                xLabel={(i) => (i === 0 ? 'Today' : `After ${duration(i)}`)}
                xTicks={(most) => elapsedTicks((alone ?? byRate).owed.length, most)}
              />
            </section>
            <section className="card">
              <h2>When each debt closes</h2>
              <div className="scroll" tabIndex={0} role="region" aria-label="Closing dates">
                <table className="wrap words">
                  <thead>
                    <tr>
                      <th scope="col">Debt</th>
                      <th scope="col">Highest rate first</th>
                      <th scope="col">Smallest debt first</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((debt, i) => (
                      <tr key={i}>
                        <th scope="row">{debt.name || `Debt ${i + 1}`}</th>
                        <td>{closing(byRate.closedIn[i])}</td>
                        <td>{closing(bySize.closedIn[i])}</td>
                      </tr>
                    ))}
                    <tr>
                      <th scope="row">Total interest</th>
                      <td>{inrShort(byRate.totalInterest)}</td>
                      <td>{inrShort(bySize.totalInterest)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
