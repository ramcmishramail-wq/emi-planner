import { useMemo } from 'react';
import {
  compareLenders,
  toPaise,
  type LendersResult,
  type TransferResult,
} from '../engine/index.ts';
import { duration, inr, inrShort, isZero, pct } from '../state/format.ts';
import { LIMITS, toEngine, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NumberField, Select, Stat, TenureField } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const RATE_RULES = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13149';
const TENURES = [
  ['same', 'The time you have left'],
  ['other', 'A different tenure'],
] as const;

/** When an offer has paid for itself. Empty if it changes nothing. */
const paidBack = ({ breakEvenMonth: month, netSaving }: TransferResult): string => {
  if (month === null) return netSaving === 0 ? '' : 'Never';
  return month === 0 ? 'At once' : duration(month, true);
};

type TransferState = PlannerState['transfer'];

/** The best offer, and what to do with that. */
function Verdict({ t, result }: { t: TransferState; result: LendersResult }) {
  const { months, own, next, best, leadFrom, matchPct, sameTenureSaving } = result;
  const longer = (t.newMonths ?? months) - months;
  const gap = Math.abs(next.netSaving - own.netSaving);
  const difference = inrShort(gap);
  const bothSave = Math.min(own.netSaving, next.netSaving) > 0;
  const [winner, other] =
    best === 'next'
      ? ['The new lender', 'your lender’s offer']
      : ['Your lender’s offer', 'the new lender'];

  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        {best === null ? (
          <Stat hero label="Neither offer saves you anything" value="Stay as you are" />
        ) : isZero(gap) ? (
          <Stat
            hero
            label="Your own lender saves you"
            value={inrShort(own.netSaving)}
            note="as much as moving would"
          />
        ) : best === 'next' ? (
          <Stat
            hero
            label="The new lender saves you most"
            value={inrShort(next.netSaving)}
            note={
              bothSave
                ? `${difference} more than your own lender’s offer`
                : 'after the cost of moving'
            }
          />
        ) : (
          <Stat
            hero
            label="Your own lender saves you most"
            value={inrShort(own.netSaving)}
            note={bothSave ? `${difference} more than moving` : 'after its fee'}
          />
        )}
      </dl>
      {matchPct !== null &&
        (t.ownRatePct > matchPct ? (
          <p>
            <b>Ask your own lender for {pct(matchPct)} or less.</b> Staying then saves you as much
            as moving{longer > 0 && ' would over the same time'}
            {t.ownCost > 0 && `, even after its fee of ${inr(toPaise(t.ownCost))}`}.
          </p>
        ) : (
          <p>Your lender could ask up to {pct(matchPct)} and still match the new one.</p>
        ))}
      {bothSave && leadFrom !== null && leadFrom >= 12 && (
        <p>
          {winner} is ahead of {other} only after {duration(leadFrom)}. If you may sell the home or
          clear the loan before then, {other} is the better choice.
        </p>
      )}
      {longer > 0 && sameTenureSaving > next.netSaving && (
        <p className="warn">
          <b>
            Taking {duration(longer)} longer costs you {inrShort(sameTenureSaving - next.netSaving)}
            .
          </b>{' '}
          The EMI is smaller, but you pay it for more months.
          {sameTenureSaving > 0 &&
            ` Over the ${duration(months)} you have left, moving would save you ${inrShort(sameTenureSaving)}.`}
        </p>
      )}
    </section>
  );
}

function SideBySide({ t, result }: { t: TransferState; result: LendersResult }) {
  const { months, own, next, best, emi, sameEmi } = result;
  const shorter = months < t.monthsLeft;
  const offers = [
    { name: 'Your lender', rate: t.ownRatePct, cost: t.ownCost, result: own },
    { name: 'New lender', rate: t.newRatePct, cost: t.cost, result: next },
  ];
  const row = (label: string, now: string, cell: (offer: (typeof offers)[number]) => string) => (
    <tr>
      <th scope="row">{label}</th>
      <td>{now}</td>
      {offers.map((offer) => (
        <td key={offer.name}>{cell(offer)}</td>
      ))}
    </tr>
  );

  return (
    <section className="card">
      <h2>Side by side</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="The three choices">
        <table className="wrap words">
          <thead>
            <tr>
              <td />
              <th scope="col">{shorter ? 'Today’s rate' : 'As it is now'}</th>
              {offers.map((offer) => (
                <th scope="col" key={offer.name}>
                  {offer.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row('Rate', pct(t.currentRatePct), (o) => pct(o.rate))}
            {row('EMI', inr(own.currentEmi), (o) => inr(o.result.newEmi))}
            {row('Ends in', duration(own.currentMonths, true), (o) =>
              duration(o.result.newMonths, true),
            )}
            {row('Interest saved', '', ({ result: r }) =>
              inrShort(r.currentInterest - r.newInterest),
            )}
            {row('Cost', '', (o) => inrShort(toPaise(o.cost)))}
            {row('You save', '', (o) => inrShort(o.result.netSaving))}
            {row('Pays for itself in', '', (o) => paidBack(o.result))}
          </tbody>
        </table>
      </div>
      {shorter && (
        <p>
          All three are worked out over {duration(months)}. You can repay sooner with any lender by
          paying more each month, so that is not counted as a saving here.
        </p>
      )}
      {sameEmi && !isZero(sameEmi.saving) && (
        <p>
          Go on paying today’s EMI of {inr(emi)} at{' '}
          {best === 'own' ? 'your lender’s new rate' : 'the new lender'}, and the loan ends in{' '}
          {duration(sameEmi.months)}. That saves another {inrShort(sameEmi.saving)}.
        </p>
      )}
      <p className="note">
        If your bank loan still follows the MCLR or the base rate, you can ask to move it to an
        outside benchmark, such as the repo rate. When you may prepay the loan for free, the bank
        can charge <a href={RATE_RULES}>only its paperwork costs</a> for this, and has to give you
        the rate of a new loan.
      </p>
    </section>
  );
}

function HowFarAhead({ result }: { result: LendersResult }) {
  const next = result.next.ahead;
  // Once a loan is over, what it saved stays saved.
  const own = next.map((_, i) => result.own.ahead[i] ?? result.own.netSaving);

  return (
    <section className="card">
      <h2>How far ahead each offer puts you</h2>
      <LineChart
        label="Gain or loss if you clear the loan after each month"
        series={[
          { name: 'Your lender’s offer', slot: 1, values: own },
          { name: 'New lender', slot: 2, values: next },
        ]}
        xLabel={(i) => (i === 0 ? 'On the day you switch' : `After ${duration(i)}`)}
        xTicks={(most) => elapsedTicks(next.length, most)}
      />
      <p className="note">
        What you would have gained by clearing the loan that month: the interest saved so far, less
        the cost. Zero is your loan as it is now.
      </p>
      <details>
        <summary>Show as a table</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label="Gain or loss table">
          <table>
            <thead>
              <tr>
                <th scope="col">After</th>
                <th scope="col">Your lender</th>
                <th scope="col">New lender</th>
              </tr>
            </thead>
            <tbody>
              {next.map((value, i) =>
                i % 12 === 0 || i === next.length - 1 ? (
                  <tr key={i}>
                    <th scope="row">{i === 0 ? 'The switch' : duration(i)}</th>
                    <td>{inr(own[i] ?? 0)}</td>
                    <td>{inr(value)}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

export function TransferTab({ state, update }: TabProps) {
  const t = state.transfer;
  const set = (patch: Partial<TransferState>): void =>
    update((s) => ({ ...s, transfer: { ...s.transfer, ...patch } }));
  const result = useMemo(
    () =>
      compareLenders({
        outstanding: toPaise(t.outstanding),
        currentRatePct: t.currentRatePct,
        monthsLeft: t.monthsLeft,
        own: { ratePct: t.ownRatePct, cost: toPaise(t.ownCost) },
        next: {
          ratePct: t.newRatePct,
          months: t.newMonths ?? t.monthsLeft,
          cost: toPaise(t.cost),
        },
      }),
    [t],
  );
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
          <h2>Your lender’s offer</h2>
          <p className="note">
            Not asked yet? Put in the rate your lender gives new borrowers. A bank may{' '}
            <a href={RATE_RULES}>cut its margin early</a> to keep a customer.
          </p>
          <NumberField
            label="Offered rate"
            kind="percent"
            value={t.ownRatePct}
            {...LIMITS.rate}
            onChange={(ownRatePct) => set({ ownRatePct })}
          />
          <NumberField
            label="Fee for the lower rate"
            kind="money"
            value={t.ownCost}
            {...LIMITS.money}
            hint="Some banks take ₹1,000 to ₹5,000, some lenders 0.5% of the loan. Add 18% GST."
            onChange={(ownCost) => set({ ownCost })}
          />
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
          <NumberField
            label="Cost of moving"
            kind="money"
            value={t.cost}
            {...LIMITS.money}
            hint="Processing, legal, valuation, stamp duty, and your old lender’s charge if the rate is fixed"
            onChange={(cost) => set({ cost })}
          />
          <Select
            label="Repay over"
            value={t.newMonths === null ? 'same' : 'other'}
            options={TENURES}
            onChange={(id) => set({ newMonths: id === 'same' ? null : t.monthsLeft })}
          />
          {t.newMonths !== null && (
            <TenureField
              label="New tenure"
              value={t.newMonths}
              onChange={(value) => set({ newMonths: value })}
            />
          )}
        </section>
      </div>
      <div className="results">
        <Verdict t={t} result={result} />
        <SideBySide t={t} result={result} />
        <HowFarAhead result={result} />
      </div>
    </div>
  );
}
