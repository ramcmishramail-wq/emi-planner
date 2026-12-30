import { useMemo } from 'react';
import {
  monthClear,
  monthlyGrowth,
  parkSavings,
  reserveToPark,
  shareToPark,
  worth,
  type Paise,
  type Parking,
  type ParkingPlan,
  type SavingsWay,
  type Standing,
} from '../engine/index.ts';
import { duration, inr, inrShort, isZero, pct } from '../state/format.ts';
import { LIMITS, toEngine, toParking, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NumberField, Stat, TenureField } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const BARODA =
  'https://bankofbaroda.bank.in/loans/home-loan/baroda-max-savings-home-loan-overdraft-dropline-od';
const PNB = 'https://pnb.bank.in/max-saver-housing-loan.html';

type OverdraftState = PlannerState['overdraft'];

interface Outcome {
  parking: Parking;
  plan: ParkingPlan;
  /** The month at which the ways are compared. */
  at: number;
  /** How far each way is ahead of leaving the savings in the bank, month by month. */
  leads: Record<SavingsWay, Paise[]>;
}

function outcome(o: OverdraftState): Outcome {
  const parking = toParking(o);
  const at = o.years * 12;
  // The chart runs to the end of the loan, or to the chosen year if that is later.
  const plan = parkSavings(parking, Math.max(at, o.months));
  const lead = (path: readonly Standing[]): Paise[] =>
    path.map((standing, i) => worth(standing) - worth(plan.ways.bank[i] ?? standing));
  const { bank, overdraft, prepay } = plan.ways;
  return {
    parking,
    plan,
    at,
    leads: { bank: lead(bank), overdraft: lead(overdraft), prepay: lead(prepay) },
  };
}

/** When a way gets ahead of the bank for good. */
function pullsAhead(lead: readonly Paise[]): string {
  const last = lead.length - 1;
  if ((lead[last] ?? 0) <= 0) return `Not in ${duration(last)}`;
  const behind = lead.findLastIndex((amount) => amount < 0);
  return behind < 0 ? 'At once' : `After ${duration(behind + 1)}`;
}

/** When a household could clear its loan. */
function debtFree(path: readonly Standing[]): string {
  const month = monthClear(path);
  return month === 0 ? 'At once' : duration(month, true);
}

/** Whether prepaying an ordinary loan would do better, and what decides that. */
function Prepaying({ parking, at, leads }: Outcome) {
  const { savings, annualRatePct, returnPct } = parking;
  const reserve = Math.min(parking.reserve, savings);
  const gap = (leads.prepay[at] ?? 0) - (leads.overdraft[at] ?? 0);
  const limit = reserveToPark(parking, at);
  if (monthlyGrowth(returnPct) * 1200 >= annualRatePct) {
    return (
      <p>
        <b>Your savings earn at least as much in the bank as an ordinary loan costs.</b> Leave them
        there, and take the cheaper loan.
      </p>
    );
  }
  if (gap > 0 && !isZero(gap)) {
    return (
      <p>
        <b>Prepaying an ordinary loan leaves you {inrShort(gap)} better off than that</b>
        {reserve > 0
          ? `, even with ${inrShort(reserve)} kept in the bank.`
          : ', but you can’t take the money out again.'}{' '}
        {limit !== null
          ? `The overdraft loan does better only if you want to keep more than ${inrShort(limit)} within reach.`
          : savings > 0 && 'That holds even if you keep all of today’s savings in the bank.'}
      </p>
    );
  }
  return (
    <p>
      <b>It is also better than prepaying an ordinary loan</b>
      {limit
        ? `, because you want to keep ${inrShort(reserve)} in the bank. Keep less than ${inrShort(limit)} there, and prepaying wins.`
        : ': it costs no more, and you can take your money out again.'}
    </p>
  );
}

function Result(result: Outcome) {
  const { parking, plan, at, leads } = result;
  const lead = leads.overdraft[at] ?? 0;
  const share = shareToPark(parking);
  const extra = plan.overdraftEmi - plan.emi;
  const same = isZero(lead);
  const direction = lead > 0 ? 'better' : 'worse';
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label={`After ${duration(at)}, the overdraft loan leaves you`}
          value={same ? 'Just as well off' : `${inrShort(Math.abs(lead))} ${direction}\u00a0off`}
          note={`${same ? 'as' : 'than'} an ordinary loan with your savings in the bank`}
        />
        <Stat
          label="To pay for itself, it has to hold"
          value={
            share === null
              ? 'More than you owe'
              : share === 0
                ? 'Nothing'
                : inrShort(share * parking.principal)
          }
          note={share ? `${pct(share * 100, 1)} of what you owe` : undefined}
        />
        <Stat label="It pulls ahead" value={pullsAhead(leads.overdraft)} />
        <Stat
          label="EMI"
          value={inr(plan.overdraftEmi)}
          note={
            extra === 0
              ? 'the same as the ordinary loan’s'
              : `${inr(Math.abs(extra))} ${extra > 0 ? 'more' : 'less'} than the ordinary loan’s`
          }
        />
        <Stat
          label="You can take out"
          value={inrShort(plan.ways.overdraft[at]?.money ?? 0)}
          note={`after ${duration(at)}`}
        />
      </dl>
      <Prepaying {...result} />
    </section>
  );
}

const WAYS: readonly SavingsWay[] = ['bank', 'overdraft', 'prepay'];

function SideBySide({ o, result }: { o: OverdraftState; result: Outcome }) {
  const { parking, plan, at, leads } = result;
  const row = (label: string, cell: (way: SavingsWay) => string) => (
    <tr>
      <th scope="row">{label}</th>
      {WAYS.map((way) => (
        <td key={way}>{cell(way)}</td>
      ))}
    </tr>
  );
  const standing = (way: SavingsWay): Standing => plan.ways[way][at] ?? { owed: 0, money: 0 };
  const spend = Math.max(plan.emi, plan.overdraftEmi) + parking.monthly;
  return (
    <section className="card">
      <h2>Three ways, after {duration(at)}</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="The three ways">
        <table className="wrap words">
          <thead>
            <tr>
              <td />
              <th scope="col">Savings in the bank</th>
              <th scope="col">Overdraft loan</th>
              <th scope="col">Prepay</th>
            </tr>
          </thead>
          <tbody>
            {row('Rate', (way) => pct(way === 'overdraft' ? o.overdraftPct : o.ratePct))}
            {row('EMI', (way) => inr(way === 'overdraft' ? plan.overdraftEmi : plan.emi))}
            {row('You owe', (way) => inrShort(standing(way).owed))}
            {row('You can take out', (way) => inrShort(standing(way).money))}
            {row('Better off by', (way) => (way === 'bank' ? '' : inrShort(leads[way][at] ?? 0)))}
            {row('Debt-free in', (way) => debtFree(plan.ways[way]))}
          </tbody>
        </table>
      </div>
      <p className="note">
        All three spend {inr(spend)} a month: the higher of the two EMIs, and what you add. With an
        ordinary loan, what its EMI leaves over goes to the bank too, or prepays the loan. Prepaying
        a floating-rate loan is free. You are debt-free once what you can take out covers what you
        owe.
      </p>
    </section>
  );
}

function HowFarAhead({ leads }: Outcome) {
  const { overdraft, prepay } = leads;
  if ([...overdraft, ...prepay].every((amount) => amount === 0)) return null;
  return (
    <section className="card">
      <h2>How far ahead each way puts you</h2>
      <LineChart
        label="Gain or loss after each month"
        series={[
          { name: 'Overdraft loan', slot: 1, values: overdraft },
          { name: 'Prepaying', slot: 2, values: prepay },
        ]}
        xLabel={(i) => (i === 0 ? 'On the first day' : `After ${duration(i)}`)}
        xTicks={(most) => elapsedTicks(overdraft.length, most)}
      />
      <p className="note">Zero is an ordinary loan with your savings in the bank.</p>
      <details>
        <summary>Show as a table</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label="Gain or loss table">
          <table>
            <thead>
              <tr>
                <th scope="col">After</th>
                <th scope="col">Overdraft loan</th>
                <th scope="col">Prepaying</th>
              </tr>
            </thead>
            <tbody>
              {overdraft.map((value, i) =>
                i % 12 === 0 || i === overdraft.length - 1 ? (
                  <tr key={i}>
                    <th scope="row">{i === 0 ? 'The first day' : duration(i)}</th>
                    <td>{inr(value)}</td>
                    <td>{inr(prepay[i] ?? 0)}</td>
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

function HowItWorks() {
  return (
    <section className="card">
      <h2>How an overdraft loan works</h2>
      <ul className="rules">
        <li>
          The bank charges interest every day on what you owe less what is parked. Money that is
          there for a few days saves interest for those days.
        </li>
        <li>The EMI stays the same. The interest you save is added to what you can take out.</li>
        <li>
          What your EMIs have repaid can’t be taken out again. You can take out what you parked, and
          the interest it saved you.
        </li>
        <li>Money parked beyond what you owe saves nothing. Here it goes to the bank instead.</li>
        <li>
          Parking is not repaying, so the old tax regime gives no deduction for it. Nor can you
          claim interest that you saved.
        </li>
      </ul>
      <h3>Ask before you sign</h3>
      <ul className="rules">
        <li>
          Does the home have to be finished? Bank of Baroda lends this way only on a finished home.
          Others may not let you take money out before you get the keys.
        </li>
        <li>
          How big does the loan have to be? At least ₹10 lakh at PNB, ₹20 lakh at SBI and ₹30 lakh
          at Bank of Baroda.
        </li>
        <li>Can a running loan be changed into one? PNB does that, and Bank of Baroda does not.</li>
        <li>What does the account itself cost a year? Fees are not counted here.</li>
      </ul>
      <p className="note">
        From the pages of <a href={BARODA}>Bank of Baroda</a> and <a href={PNB}>PNB</a> in December
        2026. SBI’s loan of this kind is called MaxGain.
      </p>
    </section>
  );
}

export function OverdraftTab({ state, update }: TabProps) {
  const o = state.overdraft;
  const set = (patch: Partial<OverdraftState>): void =>
    update((s) => ({ ...s, overdraft: { ...s.overdraft, ...patch } }));
  const result = useMemo(() => outcome(o), [o]);
  const { amount, ratePct } = state.loan;
  const { months } = toEngine(state).loan;
  const copied = o.amount === amount && o.ratePct === ratePct && o.months === months;
  const copy = (): void => {
    // An overdraft loan is the dearer one, so its rate moves too if it would not be.
    const dearer = Math.min(LIMITS.rate.max, Math.round(ratePct * 100 + 50) / 100);
    const overdraftPct = o.overdraftPct > ratePct ? o.overdraftPct : dearer;
    set({ amount, ratePct, months, overdraftPct });
  };

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>The two loans</h2>
          <NumberField
            label="Loan amount, or what you still owe"
            kind="money"
            value={o.amount}
            {...LIMITS.amount}
            onChange={(amount) => set({ amount })}
          />
          <TenureField
            label="Time left to repay"
            value={o.months}
            onChange={(months) => set({ months })}
          />
          <NumberField
            label="Rate of an ordinary home loan"
            kind="percent"
            value={o.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          <NumberField
            label="Rate of the overdraft loan"
            kind="percent"
            value={o.overdraftPct}
            {...LIMITS.rate}
            hint="0.5 points more at SBI. At Bank of Baroda the same up to ₹75 lakh, and 0.25 more above"
            onChange={(overdraftPct) => set({ overdraftPct })}
          />
          {!copied && (
            <button type="button" onClick={copy}>
              Copy my loan from Plan
            </button>
          )}
        </section>
        <section className="card">
          <h2>Your savings</h2>
          <NumberField
            label="Savings you could park now"
            kind="money"
            value={o.savings}
            {...LIMITS.money}
            hint="If the money comes and goes, put in what is there on an average day"
            onChange={(savings) => set({ savings })}
          />
          <NumberField
            label="What you can add a month"
            kind="money"
            value={o.monthly}
            {...LIMITS.money}
            hint="On top of the EMI"
            onChange={(monthly) => set({ monthly })}
          />
          <NumberField
            label="Your savings earn a year, after tax"
            kind="percent"
            value={o.returnPct}
            {...LIMITS.returnPct}
            hint="A deposit at 6.5% leaves about 4.5% if you pay 31.2% tax"
            onChange={(returnPct) => set({ returnPct })}
          />
          <NumberField
            label="Keep in the bank if you prepay"
            kind="money"
            value={o.reserve}
            {...LIMITS.money}
            hint="For emergencies. What you prepay can’t be taken out again"
            onChange={(reserve) => set({ reserve })}
          />
          <NumberField
            label="Years to look ahead"
            kind="count"
            value={o.years}
            {...LIMITS.years}
            onChange={(years) => set({ years })}
          />
        </section>
      </div>
      <div className="results">
        <Result {...result} />
        <SideBySide o={o} result={result} />
        <HowFarAhead {...result} />
        <HowItWorks />
      </div>
    </div>
  );
}
