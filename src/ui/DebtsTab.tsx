import { useMemo } from 'react';
import {
  costPct,
  emiFor,
  paymentNow,
  planDebts,
  toPaise,
  toRupees,
  type MinimumId,
} from '../engine/index.ts';
import { duration, inr, inrShort, isZero, pct } from '../state/format.ts';
import { LIMITS, MAX_LIST, replaceAt, toDebt, toEngine, type DebtState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NameField, NumberField, Select, Stat } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const KINDS = [
  ['loan', 'Loan'],
  ['card', 'Credit card'],
] as const;
/** 0 stands for a fixed amount. */
const CARD_PAYMENTS = [
  [0, 'A fixed amount'],
  [5, 'The minimum: 5% of the bill'],
  [2, 'The minimum: interest and 2%'],
  [1, 'The minimum: interest and 1%'],
] as const;
const ASKED_BY: Record<MinimumId, string> = {
  5: 'HDFC Bank and ICICI Bank do this',
  2: 'SBI Card, Axis Bank and IndusInd Bank do this',
  1: 'Kotak and HSBC do this',
};
const CARD_RULES = 'https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13155';

const closing = (month = 0): string => (month === 0 ? 'Nothing owed' : duration(month, true));
const nameOf = (debt: DebtState, i: number): string => debt.name || `Debt ${i + 1}`;
const allOf = new Intl.ListFormat('en-IN');

/** The rate and the payment of a credit card. */
function CardFields(props: { debt: DebtState; patch: (value: Partial<DebtState>) => void }) {
  const { debt, patch } = props;
  const card = toDebt(debt);
  const due = paymentNow(card);
  return (
    <>
      <NumberField
        label="Rate a year"
        kind="percent"
        value={debt.ratePct}
        {...LIMITS.rate}
        hint={`${pct(debt.ratePct / 12)} a month, or ${pct(costPct(card))} a year with GST`}
        onChange={(ratePct) => patch({ ratePct })}
      />
      <Select
        label="What you pay"
        value={debt.minimum ?? 0}
        options={CARD_PAYMENTS}
        onChange={(id) => patch({ minimum: id === 0 ? null : id })}
      />
      {debt.minimum === null ? (
        <NumberField
          label="Payment a month"
          kind="money"
          value={debt.payment}
          {...LIMITS.money}
          onChange={(payment) => patch({ payment })}
        />
      ) : (
        <p className="note">
          {ASKED_BY[debt.minimum]}, with GST on top.
          {!isZero(due) && ` It comes to ${inr(due)} this month, and less as the debt shrinks.`}
        </p>
      )}
    </>
  );
}

export function DebtsTab({ state, update }: TabProps) {
  const { extra, list } = state.debts;
  const setList = (change: (list: DebtState[]) => DebtState[]): void =>
    update((s) => ({ ...s, debts: { ...s.debts, list: change(s.debts.list) } }));
  const patch = (i: number, value: Partial<DebtState>): void =>
    setList((all) => replaceAt(all, i, value));

  const { byRate, bySize, alone, stuck, budget } = useMemo(() => {
    const debts = list.map(toDebt);
    return {
      byRate: planDebts(debts, toPaise(extra), 'rate'),
      bySize: planDebts(debts, toPaise(extra), 'balance'),
      alone: planDebts(debts, 0, null),
      // The debts that their own payments don't clear.
      stuck: list.map(nameOf).filter((_, i) => !planDebts(debts.slice(i, i + 1), 0, null)),
      budget: debts.reduce((t, d) => t + paymentNow(d), toPaise(extra)),
    };
  }, [list, extra]);

  const { loan } = toEngine(state);
  const mine: DebtState = {
    name: 'My loan',
    card: false,
    balance: state.loan.amount,
    ratePct: state.loan.ratePct,
    payment: toRupees(loan.emi ?? emiFor(loan.principal, loan.annualRatePct, loan.months)),
    minimum: null,
  };
  const owing = list.some((d) => d.balance > 0);
  const card = list.some((d) => d.card && d.balance > 0);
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
              <Select
                label="What it is"
                value={debt.card ? 'card' : 'loan'}
                options={KINDS}
                onChange={(kind) => patch(i, { card: kind === 'card' })}
              />
              <NumberField
                label="Amount owed"
                kind="money"
                value={debt.balance}
                {...LIMITS.money}
                onChange={(balance) => patch(i, { balance })}
              />
              {debt.card ? (
                <CardFields debt={debt} patch={(value) => patch(i, value)} />
              ) : (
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
              )}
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
                {
                  name: `Debt ${all.length + 1}`,
                  card: false,
                  balance: 50_000,
                  ratePct: 12,
                  payment: 3_000,
                  minimum: null,
                },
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
          {card && (
            <p className="note">
              This counts on you not using the card until it is paid off. While you owe anything on
              it, new purchases draw interest <a href={CARD_RULES}>from the day you make them</a>.
            </p>
          )}
        </section>
      </div>

      <div className="results">
        <section className="card" aria-label="Result">
          {!owing ? (
            <p>Add a debt to see how fast you can clear it.</p>
          ) : byRate === null ? (
            <p className="warn" aria-live="polite">
              <b>These payments would not clear your debts in 50 years.</b> You pay too little on{' '}
              {allOf.format(stuck)}. Raise the extra amount, or ask the lender for a lower rate.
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
                <Stat
                  label="Interest you will pay"
                  value={inrShort(byRate.totalInterest)}
                  note={card ? 'with GST on what the card charges' : undefined}
                />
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
                  <Stat label="With only your usual payments" value="Not in 50 years" />
                )}
              </dl>
              <p>
                Pay {inr(budget)} every month until nothing is left: the usual amount on every debt,
                and all the rest on the one with the highest rate.
                {!isZero(difference) &&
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
                      {alone && <th scope="col">Usual payments</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((debt, i) => (
                      <tr key={i}>
                        <th scope="row">{nameOf(debt, i)}</th>
                        <td>{closing(byRate.closedIn[i])}</td>
                        <td>{closing(bySize.closedIn[i])}</td>
                        {alone && <td>{closing(alone.closedIn[i])}</td>}
                      </tr>
                    ))}
                    <tr>
                      <th scope="row">Total interest</th>
                      <td>{inrShort(byRate.totalInterest)}</td>
                      <td>{inrShort(bySize.totalInterest)}</td>
                      {alone && <td>{inrShort(alone.totalInterest)}</td>}
                    </tr>
                  </tbody>
                </table>
              </div>
              {card && (
                <p className="note">
                  Once a card is paid off, the company has{' '}
                  <a href={CARD_RULES}>seven working days</a> to close it if you ask. After that it
                  owes you ₹500 a day.
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
