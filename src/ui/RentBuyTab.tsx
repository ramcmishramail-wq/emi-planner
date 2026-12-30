import { useMemo } from 'react';
import {
  emiFor,
  maxHomeLoan,
  rentOrBuy,
  toPaise,
  whenBuyingWins,
  yearBuyingWins,
  type RentBuyInput,
  type RentBuyLimits,
} from '../engine/index.ts';
import { duration, inr, inrShort, pct } from '../state/format.ts';
import { LIMITS, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NumberField, Stat, TenureField } from './fields.tsx';
import { wholeYearTicks } from './ticks.ts';

const STAYS = [5, 10, 15, 20];

type Home = PlannerState['rentBuy'];

function Inputs({ home, set }: { home: Home; set: (patch: Partial<Home>) => void }) {
  return (
    <div className="inputs">
      <section className="card">
        <h2>The home</h2>
        <NumberField
          label="Price if you buy it"
          kind="money"
          value={home.price}
          {...LIMITS.amount}
          onChange={(price) => set({ price })}
        />
        <NumberField
          label="Your down payment"
          kind="money"
          value={home.downPayment}
          {...LIMITS.money}
          onChange={(downPayment) => set({ downPayment })}
        />
        <NumberField
          label="Rent a month for a home like it"
          kind="money"
          value={home.rent}
          {...LIMITS.money}
          hint={`${pct((home.rent * 1200) / home.price, 1)} of the price a year`}
          onChange={(rent) => set({ rent })}
        />
        <NumberField
          label="Years you would stay"
          kind="count"
          value={home.years}
          {...LIMITS.years}
          onChange={(years) => set({ years })}
        />
      </section>
      <section className="card">
        <h2>Costs of owning</h2>
        <NumberField
          label="Loan rate a year"
          kind="percent"
          value={home.ratePct}
          {...LIMITS.rate}
          onChange={(ratePct) => set({ ratePct })}
        />
        <TenureField
          label="Loan tenure"
          value={home.months}
          onChange={(months) => set({ months })}
        />
        <NumberField
          label="Upkeep a month"
          kind="money"
          value={home.upkeep}
          {...LIMITS.money}
          hint="Society charges, repairs and property tax"
          onChange={(upkeep) => set({ upkeep })}
        />
        <NumberField
          label="Stamp duty and other costs of buying"
          kind="percent"
          value={home.dutyPct}
          {...LIMITS.dutyPct}
          hint="Varies by state. Add brokerage if you pay it."
          onChange={(dutyPct) => set({ dutyPct })}
        />
        <NumberField
          label="Cost of selling"
          kind="percent"
          value={home.sellingPct}
          {...LIMITS.dutyPct}
          onChange={(sellingPct) => set({ sellingPct })}
        />
        <NumberField
          label="Tax on the profit from selling"
          kind="percent"
          value={home.gainsTaxPct}
          {...LIMITS.pct}
          hint="12.5% plus cess on a home held over two years. Enter 0 if you would put the profit into another home."
          onChange={(gainsTaxPct) => set({ gainsTaxPct })}
        />
      </section>
      <section className="card">
        <h2>What you expect</h2>
        <NumberField
          label="Home prices rise a year by"
          kind="percent"
          value={home.priceGrowthPct}
          {...LIMITS.growthPct}
          hint={
            <>
              The RBI&rsquo;s{' '}
              <a href="https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=64079">
                all-India index
              </a>{' '}
              rose about 5% a year from 2022 to 2026.
            </>
          }
          onChange={(priceGrowthPct) => set({ priceGrowthPct })}
        />
        <NumberField
          label="Rent and upkeep rise a year by"
          kind="percent"
          value={home.costGrowthPct}
          {...LIMITS.growthPct}
          onChange={(costGrowthPct) => set({ costGrowthPct })}
        />
        <NumberField
          label="Your savings grow a year by, after tax"
          kind="percent"
          value={home.returnPct}
          {...LIMITS.returnPct}
          onChange={(returnPct) => set({ returnPct })}
        />
      </section>
    </div>
  );
}

const after = (year: number): string => duration(year * 12);

/** The figure to beat, in words. Limits at the edge of the search are no real limits. */
const growthText = ({ priceGrowthPct: x }: RentBuyLimits): string =>
  x === null ? 'Never' : x <= -50 ? 'Any change' : pct(x, 1);
const rentText = ({ rent }: RentBuyLimits): string =>
  rent === null ? 'Never' : rent <= 0 ? 'Any rent' : inr(rent);

export function RentBuyTab({ state, update }: TabProps) {
  const home = state.rentBuy;
  const set = (patch: Partial<Home>): void =>
    update((s) => ({ ...s, rentBuy: { ...s.rentBuy, ...patch } }));

  const { input, years, stays } = useMemo(() => {
    const { price, downPayment, upkeep, rent, ...rest } = home;
    const engine: RentBuyInput = {
      ...rest,
      price: toPaise(price),
      downPayment: toPaise(Math.min(downPayment, price)),
      upkeep: toPaise(upkeep),
      rent: toPaise(rent),
    };
    return {
      input: engine,
      // The chart runs to the end of the loan, or to the end of the stay if that is later.
      years: rentOrBuy({ ...engine, years: Math.max(home.years, Math.ceil(home.months / 12)) }),
      stays: [...new Set([...STAYS, home.years])]
        .sort((a, b) => a - b)
        .map((stay) => ({ stay, limits: whenBuyingWins({ ...engine, years: stay }) })),
    };
  }, [home]);

  const end = years[home.years] ?? years.at(-1);
  if (!end) return null;
  const lead = end.buy - end.rent;
  const wins = yearBuyingWins(years);
  const loan = input.price - input.downPayment;
  const most = maxHomeLoan(input.price);
  const stay = after(home.years);
  const last = years.length - 1;
  const pullsAhead =
    wins === null ? `Not in ${last} years` : wins === 0 ? 'From day one' : `After ${after(wins)}`;
  const ledger: [string, number, number][] = [
    ['Home price rise', end.homeGain, 0],
    ['Growth on savings', end.buyerGrowth, end.renterGrowth],
    ['Loan interest', -end.interest, 0],
    ['Upkeep', -end.upkeep, 0],
    ['Duty, sale costs, tax', -(end.duty + end.selling + end.tax), 0],
    ['Rent', 0, -end.rentPaid],
  ];
  const sum = (column: 1 | 2): number => ledger.reduce((t, row) => t + row[column], 0);

  return (
    <div className="split">
      <Inputs home={home} set={set} />
      <div className="results">
        <section className="card" aria-label="Result">
          <dl className="stats" aria-live="polite">
            <Stat
              hero
              label={`${lead >= 0 ? 'Buying' : 'Renting'} leaves you ahead by`}
              value={inrShort(Math.abs(lead))}
              note={`if you sell and move after ${stay}`}
            />
            <Stat label="If you buy, you have" value={inrShort(end.buy)} />
            <Stat label="If you rent, you have" value={inrShort(end.rent)} />
            <Stat label="Buying pulls ahead" value={pullsAhead} />
            <Stat
              label="EMI"
              value={loan > 0 ? inr(emiFor(loan, home.ratePct, home.months)) : 'No loan'}
              note={`${inr(input.rent)} rent`}
            />
          </dl>
          {loan > most && (
            <p className="warn">
              <b>A bank can&rsquo;t lend this much.</b> The most it can lend on this price is{' '}
              {inrShort(most)}, so you need {inrShort(input.price - most)} as down payment.
            </p>
          )}
          <p className="note">
            Both start with the same money and spend the same every month. Whoever has the smaller
            bill invests the difference, so renting only wins if you really do save it.
          </p>
        </section>

        <section className="card">
          <h2>How far ahead buying puts you, by the year you leave</h2>
          <p className="note">Below zero, renting is ahead.</p>
          <LineChart
            label="Lead of buying over renting after each year"
            series={[
              {
                name: 'lead of buying',
                slot: 1,
                values: years.map((y) => y.buy - y.rent),
              },
            ]}
            xLabel={(i) => (i === 0 ? 'On the day you buy' : `After ${after(i)}`)}
            xTicks={(count) => wholeYearTicks(years.length, count)}
          />
          <details>
            <summary>Show as a table</summary>
            <div
              className="scroll"
              tabIndex={0}
              role="region"
              aria-label="Buying and renting table"
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">After</th>
                    <th scope="col">Buy</th>
                    <th scope="col">Rent</th>
                    <th scope="col">Lead of buying</th>
                  </tr>
                </thead>
                <tbody>
                  {years.map((y, i) => (
                    <tr key={i}>
                      <th scope="row">{i === 0 ? 'The first day' : after(i)}</th>
                      <td>{inrShort(y.buy)}</td>
                      <td>{inrShort(y.rent)}</td>
                      <td>{inrShort(y.buy - y.rent)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        <section className="card">
          <h2>What it takes for buying to win</h2>
          <p className="note">
            Buying wins if either figure is at least this high, with everything else as you entered
            it.
          </p>
          <div className="scroll" tabIndex={0} role="region" aria-label="Break-even table">
            <table className="wrap">
              <thead>
                <tr>
                  <th scope="col">If you stay</th>
                  <th scope="col">Prices rise a year by</th>
                  <th scope="col">Rent today</th>
                </tr>
              </thead>
              <tbody>
                {stays.map(({ stay: length, limits }) => (
                  <tr key={length}>
                    <th scope="row">{after(length).replace(' ', '\u00a0')}</th>
                    <td>{growthText(limits)}</td>
                    <td>{rentText(limits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <h2>Where the difference comes from</h2>
          <div className="scroll" tabIndex={0} role="region" aria-label="Gains and costs table">
            <table className="wrap">
              <thead>
                <tr>
                  <th scope="col">Over {stay}</th>
                  <th scope="col">Buy</th>
                  <th scope="col">Rent</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map(([name, buy, rent]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>{buy ? inrShort(buy) : ''}</td>
                    <td>{rent ? inrShort(rent) : ''}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">
                    <b>Gain or loss</b>
                  </th>
                  <td>
                    <b>{inrShort(sum(1))}</b>
                  </td>
                  <td>
                    <b>{inrShort(sum(2))}</b>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="note">
            Left out: the rent deposit, and the tax breaks on home loans and rent, which only the
            old tax regime gives for a home you live in.
          </p>
        </section>
      </div>
    </div>
  );
}
