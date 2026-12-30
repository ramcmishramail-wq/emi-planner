import { useMemo } from 'react';
import {
  aprPct,
  cheaper,
  GOLD_LIMITS,
  goldPlan,
  goldValue,
  ifPriceFalls,
  LONGEST_BULLET,
  mostOn,
  type GoldPlan,
  type GoldWay,
  type Paise,
} from '../engine/index.ts';
import { duration, inr, inrShort, pct } from '../state/format.ts';
import { GST_PCT, LIMITS, longestGold, toGold, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart, type Series } from './charts.tsx';
import { NumberField, Select, Stat } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const RBI = 'https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=';

const NAMES: Record<GoldWay, string> = {
  end: 'All at the end',
  interest: 'Interest every month',
  emi: 'EMIs',
};
const CARATS = [24, 22, 20, 18, 14] as const;
const [small, medium, large] = GOLD_LIMITS;
const FALLS = [10, 20, 30, 40] as const;
/** Gold fell by about this much from January to December 2026. */
const FALL_OF_2026 = 30;

type GoldState = PlannerState['gold'];

interface Way {
  id: GoldWay;
  plan: GoldPlan;
  /** The most that a lender can give on this gold. */
  most: Paise;
  /** Interest and fees. */
  cost: Paise;
  apr: number | null;
  /** How far the price of gold can fall in each month before the loan is over the limit, in percent. */
  room: number[];
}

/** What is paid, in a few words for the table. */
function pays({ id, plan: { payments } }: Way): string {
  if (id === 'end' || payments.length === 1) return inr(payments.at(-1) ?? 0);
  return `${inr(payments[0] ?? 0)}${id === 'emi' ? ' a month' : ', then the loan'}`;
}

/** To a tenth of a percent, and never more than it is. */
const fall = (percent: number): string => pct(Math.floor(percent * 10) / 10, 1);
const grams = (weight: number): string => `${weight.toLocaleString('en-IN')} g`;

function Result({ g, way }: { g: GoldState; way: Way }) {
  const { gold, loan, terms } = toGold(g);
  const { payments } = way.plan;
  const time = duration(payments.length);
  const over = ifPriceFalls(gold, loan, terms(g.way), 0);
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label="The most a lender can give you"
          value={inr(way.most)}
          note={`${inr(way.most / g.weight)} a gram, on gold worth ${inrShort(goldValue(gold))}`}
        />
        {way.id === 'end' || payments.length === 1 ? (
          <Stat label="You pay back" value={inr(payments.at(-1) ?? 0)} note={`after ${time}`} />
        ) : way.id === 'emi' ? (
          <Stat label="EMI" value={inr(payments[0] ?? 0)} note={`for ${time}`} />
        ) : (
          <Stat
            label="You pay a month"
            value={inr(payments[0] ?? 0)}
            note={`and ${inrShort(loan)} after ${time}`}
          />
        )}
        <Stat
          label="It costs you"
          value={inr(way.cost)}
          note={way.apr === null ? 'with fees' : `with fees, an APR of ${pct(way.apr)}`}
        />
        {over.payBack === 0 && (
          <Stat
            label="The price can fall by"
            value={fall(way.room[0] ?? 0)}
            note="before the lender can ask for more"
          />
        )}
      </dl>
      {over.payBack > 0 && (
        <p className="warn">
          <b>A loan of {inrShort(loan)} is over the limit for this gold.</b> If you already have it,
          your lender can ask you to pay back {inr(over.payBack)}, or to pledge{' '}
          {grams(over.addGrams)} more of the same gold.
        </p>
      )}
    </section>
  );
}

function WaysToRepay({ ways }: { ways: readonly Way[] }) {
  const end = ways.find(({ id }) => id === 'end');
  const more = (ways.find(({ id }) => id === 'interest')?.most ?? 0) - (end?.most ?? 0);
  return (
    <section className="card">
      <h2>Ways to repay</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="Ways to repay">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">You pay</th>
              <th scope="col">Cost</th>
              <th scope="col">Price can fall</th>
            </tr>
          </thead>
          <tbody>
            {ways.map((way) => (
              <tr key={way.id}>
                <th scope="row">
                  {NAMES[way.id]} <span className="note">{pays(way)}</span>
                </th>
                <td>{inrShort(way.cost)}</td>
                <td>{(way.room[0] ?? 0) < 0 ? 'Over the limit' : fall(way.room[0] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!end ? (
        <p>
          A loan with nothing to pay until the end can run for at most {LONGEST_BULLET} months, so
          that way is left out.
        </p>
      ) : (
        more > 0 && (
          <p>
            <b>Pay the interest every month, and you can get {inr(more)} more on the same gold.</b>{' '}
            With nothing to pay until the end, all of it counts towards the limit from the first
            day.
          </p>
        )
      )}
      <details>
        <summary>Rules used</summary>
        <ul className="rules">
          <li>
            Lenders add the interest every month. If you don’t pay it, the next month’s interest is
            charged on it too.
          </li>
          <li>
            The limit is held against what you owe, with the interest of the month that is running.
            With nothing to pay until the end, it is held against everything due then.
          </li>
          <li>
            The RBI’s limit goes by the size of all your gold loans for personal use together. If
            you have more than one, put in the total of the gold and of the loans.
          </li>
          <li>Loans for business or farming have no RBI limit. The lender sets its own.</li>
        </ul>
      </details>
    </section>
  );
}

function PriceFalls({ g, ways }: { g: GoldState; ways: readonly Way[] }) {
  const { gold, loan, terms } = toGold(g);
  const chosen = terms(g.way);
  const safe = mostOn(goldValue(cheaper(gold, FALL_OF_2026)), chosen);
  // EMIs are always drawn, and always in the second colour.
  const beside = g.way === 'emi' ? ways[0]?.id : g.way;
  const lines = ways
    .filter(({ id }) => id === 'emi' || id === beside)
    .map(({ id, room }): Series => ({
      name: NAMES[id],
      slot: id === 'emi' ? 2 : 1,
      values: room.map((percent) => Math.max(0, percent)),
    }));
  return (
    <section className="card">
      <h2>If the price of gold falls</h2>
      <p>
        A loan has to stay within the limit on every day it runs. If gold gets cheaper, your lender
        can ask you to pay part of it back early, or to pledge more gold.
      </p>
      <div className="scroll" tabIndex={0} role="region" aria-label="If the price of gold falls">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">Price falls by</th>
              <th scope="col">You pay back</th>
              <th scope="col">Or pledge</th>
            </tr>
          </thead>
          <tbody>
            {FALLS.map((percent) => {
              const { payBack, addGrams } = ifPriceFalls(gold, loan, chosen, percent);
              return (
                <tr key={percent}>
                  <th scope="row">{percent}%</th>
                  <td>{payBack > 0 ? inr(payBack) : 'Nothing'}</td>
                  <td>{payBack > 0 ? `${grams(addGrams)} more` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        <b>
          Borrow {inr(safe)} or less, and a fall of {FALL_OF_2026}% changes nothing.
        </b>{' '}
        Gold fell about that much from its peak in January 2026 to December.
      </p>
      {g.months > 1 && lines.some(({ values }) => values.some((percent) => percent > 0)) && (
        <>
          <h3>How far the price can fall in each month</h3>
          <LineChart
            label="How far the price of gold can fall in each month"
            unit="percent"
            series={lines}
            xLabel={(i) => (i === 0 ? 'Now' : `After ${duration(i)}`)}
            xTicks={(most) => elapsedTicks(g.months, most)}
          />
          <p className="note">
            With EMIs you owe less every month, so a fall in the price matters less and less.
          </p>
        </>
      )}
    </section>
  );
}

function Rights() {
  return (
    <section className="card">
      <h2>Your rights</h2>
      <ul className="rules">
        <li>
          The lender tests and weighs the gold in front of you. You get a certificate with its
          weight, purity, photo and value.
        </li>
        <li>
          Once you have repaid everything, the gold comes back the same day, or within seven working
          days at most. After that the lender owes you ₹5,000 for each day of its delay.
        </li>
        <li>
          Your loan agreement says how long you have to pay if the lender asks for more. Before an
          auction it has to give you notice, and then advertise it in two newspapers.
        </li>
        <li>
          The lowest price at an auction is 90% of what the gold is worth that day, or 85% once two
          auctions have failed. What is left after your loan is yours, within seven working days. If
          the gold brings too little, you still owe the rest.
        </li>
        <li>
          A loan with nothing to pay until the end can be renewed only after you have paid its
          interest.
        </li>
      </ul>
      <p className="note">
        From the RBI’s rules on conduct, for <a href={`${RBI}13140`}>banks</a> and for{' '}
        <a href={`${RBI}12942`}>finance companies</a>. The limits on a loan are in its rules on
        lending, for <a href={`${RBI}13156`}>banks</a> and for{' '}
        <a href={`${RBI}12957`}>finance companies</a>. Loans from before April 2026 can still follow
        older rules.
      </p>
    </section>
  );
}

export function GoldTab({ state, update }: TabProps) {
  const g = state.gold;
  const set = (patch: Partial<GoldState>): void =>
    update((s) => ({ ...s, gold: { ...s.gold, ...patch } }));

  const ways = useMemo(() => {
    const { gold, loan, fees, terms } = toGold(g);
    const value = goldValue(gold);
    return (['end', 'interest', 'emi'] as const)
      .filter((id) => g.months <= longestGold(id))
      .map((id): Way => {
        const plan = goldPlan(loan, terms(id));
        return {
          id,
          plan,
          most: mostOn(value, terms(id)),
          cost: plan.interest + fees,
          apr: fees < loan ? aprPct(loan - fees, plan.payments) : null,
          room: plan.floors.map((floor) => (1 - floor / value) * 100),
        };
      });
  }, [g]);
  const way = ways.find(({ id }) => id === g.way);

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>Your gold loan</h2>
          <NumberField
            label="Weight of the gold, in grams"
            value={g.weight}
            {...LIMITS.grams}
            hint="Without stones, pearls or enamel"
            onChange={(weight) => set({ weight })}
          />
          <Select
            label="Purity"
            value={g.carats}
            options={CARATS.map((carats) => [carats, `${carats} carat`])}
            onChange={(carats) => set({ carats })}
          />
          <NumberField
            label="Price of 24-carat gold, a gram"
            kind="money"
            value={g.price}
            {...LIMITS.goldPrice}
            hint={
              <>
                Put in the latest closing rate of <a href="https://ibjarates.com/">IBJA</a>. Lenders
                use yesterday’s, or the average of 30 days if that is lower
              </>
            }
            onChange={(price) => set({ price })}
          />
          <NumberField
            label="Loan amount, or what you still owe"
            kind="money"
            value={g.amount}
            {...LIMITS.amount}
            onChange={(amount) => set({ amount })}
          />
          <Select
            label="How you repay"
            value={g.way}
            options={[
              ['end', 'All at the end'],
              ['interest', 'Interest every month, the loan at the end'],
              ['emi', 'EMIs'],
            ]}
            onChange={(id) => set({ way: id, months: Math.min(g.months, longestGold(id)) })}
          />
        </section>
        <section className="card">
          <h2>The lender’s terms</h2>
          <NumberField
            label="Months until it is repaid"
            kind="count"
            value={g.months}
            min={1}
            max={longestGold(g.way)}
            hint={
              g.way === 'end' ? `At most ${LONGEST_BULLET} if you repay all at the end` : undefined
            }
            onChange={(months) => set({ months })}
          />
          <NumberField
            label="Rate a year, if you pay every month"
            kind="percent"
            value={g.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          <NumberField
            label="Rate a year, if you pay at the end"
            kind="percent"
            value={g.endRatePct}
            {...LIMITS.rate}
            hint="Often far higher at finance companies. One charges 9.9% if you pay every month, and 24% if you don’t"
            onChange={(endRatePct) => set({ endRatePct })}
          />
          <NumberField
            label="Fees, before GST"
            kind="money"
            value={g.fee}
            {...LIMITS.money}
            hint={`For processing, and for valuing the gold. ${GST_PCT}% GST is added`}
            onChange={(fee) => set({ fee })}
          />
          <NumberField
            label="Most this lender allows, of the gold’s value"
            kind="percent"
            value={g.limitPct}
            {...LIMITS.goldLimitPct}
            hint={`The RBI allows ${small.pct}%, or ${medium.pct}% above ${inrShort(small.upTo)} and ${large.pct}% above ${inrShort(medium.upTo)}. For a loan from before April 2026, it can be 75%`}
            onChange={(limitPct) => set({ limitPct })}
          />
        </section>
      </div>

      <div className="results">
        {way && <Result g={g} way={way} />}
        <WaysToRepay ways={ways} />
        <PriceFalls g={g} ways={ways} />
        <Rights />
      </div>
    </div>
  );
}
