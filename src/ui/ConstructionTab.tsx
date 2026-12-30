import { useMemo, useState } from 'react';
import {
  addMonths,
  constructionLoan,
  type ConstructionMode,
  type ConstructionPlan,
} from '../engine/index.ts';
import { duration, inr, inrShort, monthLabel, pct } from '../state/format.ts';
import {
  LIMITS,
  MAX_LIST,
  replaceAt,
  toConstruction,
  type PlannerState,
} from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { MonthField, NumberField, Select, Stat, TenureField } from './fields.tsx';
import { TaxCard } from './TaxCard.tsx';
import { calendarTicks } from './ticks.ts';

export function ConstructionTab({ state, update }: TabProps) {
  const { build } = state;
  const [mode, setMode] = useState<ConstructionMode>('interest');
  const set = (patch: Partial<PlannerState['build']>): void =>
    update((s) => ({ ...s, build: { ...s.build, ...patch } }));
  const setStage = (i: number, patch: Partial<(typeof build.stages)[number]>): void =>
    set({ stages: replaceAt(build.stages, i, patch) });

  const { loan, interest, full } = useMemo(() => {
    const input = toConstruction(build);
    return {
      loan: input,
      interest: constructionLoan(input, 'interest'),
      full: constructionLoan(input, 'full'),
    };
  }, [build]);

  const year = Number(build.start.slice(0, 4));
  const ready = addMonths(build.start, loan.possession - 1);
  const saved = interest.totalInterest - full.totalInterest;
  // Rounded, because shares with decimals can add up to a hair under or over 100.
  const shares = Number(build.stages.reduce((t, s) => t + s.sharePct, 0).toFixed(2));
  const ends = (p: ConstructionPlan): string => monthLabel(p.rows.at(-1)?.date ?? build.start);
  const rows: [string, (p: ConstructionPlan) => string][] = [
    ['First payment', (p) => inr(p.rows[0]?.paid ?? 0)],
    ['Paid before you get the home', (p) => inrShort(p.paidBeforePossession)],
    ['EMI', (p) => inr(p.emi)],
    ['Total interest', (p) => inrShort(p.totalInterest)],
    ['Loan ends', ends],
  ];

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>Loan for a home being built</h2>
          <NumberField
            label="Loan amount"
            kind="money"
            value={build.amount}
            {...LIMITS.amount}
            onChange={(amount) => set({ amount })}
          />
          <NumberField
            label="Interest rate a year"
            kind="percent"
            value={build.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          <TenureField
            label="EMI tenure"
            value={build.months}
            onChange={(months) => set({ months })}
          />
          <MonthField
            label="First payment"
            value={build.start}
            fromYear={year - 5}
            toYear={year + 5}
            onChange={(start) => set({ start })}
          />
          <MonthField
            label="You get the home in"
            value={build.possession}
            fromYear={year}
            toYear={year + 9}
            onChange={(possession) => set({ possession })}
          />
        </section>
        <section className="card">
          <h2>When the bank pays the builder</h2>
          {build.stages.map((stage, i) => (
            <fieldset className="item" key={i}>
              <legend>Stage {i + 1}</legend>
              <NumberField
                label="Share of the loan"
                kind="percent"
                value={stage.sharePct}
                {...LIMITS.pct}
                onChange={(sharePct) => setStage(i, { sharePct })}
              />
              <MonthField
                label="Paid in"
                value={stage.from}
                fromYear={year}
                toYear={year + 9}
                onChange={(from) => setStage(i, { from })}
              />
              <button
                type="button"
                className="quiet"
                onClick={() => set({ stages: build.stages.filter((_, k) => k !== i) })}
              >
                Remove stage {i + 1}
              </button>
            </fieldset>
          ))}
          <button
            type="button"
            disabled={build.stages.length >= MAX_LIST}
            onClick={() =>
              set({
                stages: [
                  ...build.stages,
                  {
                    from: addMonths(build.stages.at(-1)?.from ?? build.start, 3),
                    sharePct: Math.max(0, 100 - shares),
                  },
                ],
              })
            }
          >
            Add a stage
          </button>
          <p className={shares > 100 ? 'note error' : 'note'}>
            {shares > 100
              ? `The stages add up to ${pct(shares)}. Anything over 100% is ignored.`
              : shares < 100
                ? `The other ${pct(100 - shares)} is paid when you get the home.`
                : 'The stages add up to 100%.'}
          </p>
        </section>
      </div>

      <div className="results">
        <section className="card" aria-label="Result">
          <dl className="stats" aria-live="polite">
            <Stat
              hero
              label="Paying full EMIs from the start saves"
              value={inrShort(saved)}
              note={`in interest, and ends the loan ${duration(interest.rows.length - full.rows.length)} sooner`}
            />
          </dl>
          <div className="scroll" tabIndex={0} role="region" aria-label="Two ways to pay">
            <table className="wrap">
              <thead>
                <tr>
                  <td />
                  <th scope="col">Interest only until you get the home</th>
                  <th scope="col">Full EMI from the start</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, show]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{show(interest)}</td>
                    <td>{show(full)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Interest-only payments (pre-EMI) are easier while you also pay rent. If the builder is
            late, you keep paying them without reducing the loan. Not every lender offers both.
          </p>
        </section>
        <section className="card">
          <h2>What you owe</h2>
          <LineChart
            label="Loan balance after each month"
            series={[
              {
                name: 'Interest only at first',
                slot: 1,
                values: interest.rows.map((r) => r.closing),
              },
              { name: 'Full EMI', slot: 2, values: full.rows.map((r) => r.closing) },
            ]}
            xLabel={(i) => `After ${monthLabel(addMonths(build.start, i))}`}
            xTicks={(most) => calendarTicks(build.start, interest.rows.length, most)}
          />
        </section>
        <TaxCard
          state={state}
          update={update}
          rows={(mode === 'interest' ? interest : full).rows}
          completed={ready}
        >
          <Select
            label="How you pay"
            value={mode}
            options={[
              ['interest', 'Interest only until you get the home'],
              ['full', 'Full EMI from the start'],
            ]}
            onChange={setMode}
          />
        </TaxCard>
      </div>
    </div>
  );
}
