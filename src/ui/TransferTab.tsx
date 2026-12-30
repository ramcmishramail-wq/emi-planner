import { useMemo } from 'react';
import { evaluateTransfer, toPaise } from '../engine/index.ts';
import { duration, inr, inrShort } from '../state/format.ts';
import { LIMITS, toEngine, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NumberField, Stat, TenureField } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const paysOff = (month: number | null): string | undefined => {
  if (month === null) return undefined;
  return month === 0
    ? 'and you are ahead from day one'
    : `and pays for itself after ${duration(month)}`;
};

export function TransferTab({ state, update }: TabProps) {
  const t = state.transfer;
  const set = (patch: Partial<PlannerState['transfer']>): void =>
    update((s) => ({ ...s, transfer: { ...s.transfer, ...patch } }));
  const result = useMemo(
    () => evaluateTransfer({ ...t, outstanding: toPaise(t.outstanding), cost: toPaise(t.cost) }),
    [t],
  );
  const { netSaving } = result;
  const worth = netSaving > 0;
  const { amount, ratePct } = state.loan;
  const mine = {
    outstanding: amount,
    currentRatePct: ratePct,
    monthsLeft: toEngine(state).loan.months,
  };
  const copied =
    t.outstanding === mine.outstanding &&
    t.currentRatePct === mine.currentRatePct &&
    t.monthsLeft === mine.monthsLeft;
  const emiChange = result.currentEmi - result.newEmi;

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>Loan you have now</h2>
          <NumberField
            label="Amount you still owe"
            kind="money"
            value={t.outstanding}
            {...LIMITS.amount}
            onChange={(outstanding) => set({ outstanding })}
          />
          <NumberField
            label="Current rate"
            kind="percent"
            value={t.currentRatePct}
            {...LIMITS.rate}
            onChange={(currentRatePct) => set({ currentRatePct })}
          />
          <TenureField
            label="Time left"
            value={t.monthsLeft}
            onChange={(monthsLeft) => set({ monthsLeft })}
          />
          {!copied && (
            <button type="button" onClick={() => set(mine)}>
              Copy my loan from Plan
            </button>
          )}
        </section>
        <section className="card">
          <h2>New lender</h2>
          <NumberField
            label="New rate"
            kind="percent"
            value={t.newRatePct}
            {...LIMITS.rate}
            onChange={(newRatePct) => set({ newRatePct })}
          />
          <TenureField
            label="New tenure"
            value={t.newMonths}
            onChange={(newMonths) => set({ newMonths })}
          />
          <NumberField
            label="Cost of moving"
            kind="money"
            value={t.cost}
            {...LIMITS.money}
            hint="Processing, legal, valuation, stamp duty on the new mortgage"
            onChange={(cost) => set({ cost })}
          />
        </section>
      </div>
      <div className="results">
        <section className="card" aria-label="Result">
          <dl className="stats" aria-live="polite">
            {netSaving === 0 ? (
              <Stat hero label="Switching makes" value="No difference" />
            ) : (
              <Stat
                hero
                label={worth ? 'Switching saves' : 'Switching costs you'}
                value={inrShort(Math.abs(netSaving))}
                note={
                  worth ? paysOff(result.breakEvenMonth) : 'more than staying, over the whole loan'
                }
              />
            )}
            <Stat label="EMI now" value={inr(result.currentEmi)} />
            <Stat
              label="New EMI"
              value={inr(result.newEmi)}
              note={
                emiChange === 0
                  ? undefined
                  : `${inr(Math.abs(emiChange))} ${emiChange > 0 ? 'less' : 'more'} a month`
              }
            />
            <Stat label="Interest if you stay" value={inrShort(result.currentInterest)} />
            <Stat label="Interest if you switch" value={inrShort(result.newInterest)} />
          </dl>
          {!worth && emiChange > 0 && t.newMonths > t.monthsLeft && (
            <p className="warn">
              <b>A smaller EMI is not a saving here.</b> You would pay it for{' '}
              {duration(t.newMonths - t.monthsLeft)} longer. Try the tenure you have left now.
            </p>
          )}
          <p className="note">
            Ask your current lender for a lower rate first. That often costs much less than moving.
          </p>
        </section>
        <section className="card">
          <h2>How far ahead you are if you switch</h2>
          <LineChart
            label="Running gain or loss from switching"
            series={[
              { name: 'Ahead, or behind if below zero', slot: 1, values: result.cumulative },
            ]}
            xLabel={(i) => (i === 0 ? 'On the day you switch' : `After ${duration(i)}`)}
            xTicks={(most) => elapsedTicks(result.cumulative.length, most)}
          />
          <details>
            <summary>Show as a table</summary>
            <div className="scroll" tabIndex={0} role="region" aria-label="Gain or loss table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">After</th>
                    <th scope="col">Gain or loss</th>
                  </tr>
                </thead>
                <tbody>
                  {result.cumulative.map((value, i) =>
                    i % 12 === 0 || i === result.cumulative.length - 1 ? (
                      <tr key={i}>
                        <th scope="row">{i === 0 ? 'The switch' : duration(i)}</th>
                        <td>{inr(value)}</td>
                      </tr>
                    ) : null,
                  )}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      </div>
    </div>
  );
}
