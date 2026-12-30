import { useMemo } from 'react';
import {
  addMonths,
  buildSchedule,
  emiFor,
  financialYear,
  financialYearLabel,
  scheduleToCsv,
  toPaise,
  toRupees,
  type Adjust,
  type RateAdjust,
  type Schedule,
} from '../engine/index.ts';
import { duration, inr, inrShort, monthLabel } from '../state/format.ts';
import {
  LIMITS,
  MAX_LIST,
  replaceAt,
  smallestEmi,
  toEngine,
  type PlannerState,
} from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart, StackedBars } from './charts.tsx';
import { MonthField, NumberField, Select, Stat, TenureField } from './fields.tsx';
import { KeptPlans } from './KeptPlans.tsx';
import {
  GoalCard,
  highestEmi,
  InvestCard,
  RATE_ADJUST,
  ReplayCard,
  ShockCard,
} from './PlanCards.tsx';
import { ScheduleTable } from './ScheduleTable.tsx';
import { TaxCard } from './TaxCard.tsx';
import { calendarTicks, yearTicks } from './ticks.ts';

const REPEAT = [
  [0, 'Once'],
  [1, 'Every month'],
  [12, 'Every year'],
] as const;
const KNOWN = [
  ['time', 'How long is left'],
  ['emi', 'The EMI I pay'],
] as const;
const PREPAY_ADJUST = [
  ['tenure', 'Finish sooner'],
  ['emi', 'Lower the EMI'],
] as const;

/** The loan's size and either its tenure or its EMI, whichever the user knows. */
function LoanTerms({ state, update }: TabProps) {
  const { loan } = state;
  const setLoan = (patch: Partial<PlannerState['loan']>): void =>
    update((s) => ({ ...s, loan: { ...s.loan, ...patch } }));
  const used = toEngine(state).loan;
  const least = smallestEmi(loan);

  return (
    <>
      <NumberField
        label="Loan amount, or what you still owe"
        kind="money"
        value={loan.amount}
        {...LIMITS.amount}
        onChange={(amount) => setLoan({ amount })}
      />
      <NumberField
        label="Interest rate a year"
        kind="percent"
        value={loan.ratePct}
        {...LIMITS.rate}
        onChange={(ratePct) => setLoan({ ratePct })}
      />
      <Select
        label="What I know about it"
        value={loan.emi === null ? 'time' : 'emi'}
        options={KNOWN}
        // Switching keeps the loan as it is, so nothing on the page jumps.
        onChange={(known) =>
          setLoan(
            known === 'emi'
              ? { emi: toRupees(emiFor(used.principal, loan.ratePct, used.months)) }
              : { emi: null, months: used.months },
          )
        }
      />
      {loan.emi === null ? (
        <TenureField
          label="Time left to repay"
          value={loan.months}
          onChange={(months) => setLoan({ months })}
        />
      ) : (
        <>
          <NumberField
            label="EMI you pay now"
            kind="money"
            value={loan.emi}
            min={toRupees(least)}
            max={LIMITS.money.max}
            hint={`Closes the loan in ${duration(used.months)}`}
            onChange={(emi) => setLoan({ emi })}
          />
          {toPaise(loan.emi) < least && (
            <p className="warn">
              <b>This EMI is too small for the loan.</b> It would take more than{' '}
              {duration(LIMITS.months.max)}, so {inr(least)} is used instead.
            </p>
          )}
        </>
      )}
    </>
  );
}

function Inputs({ state, update }: TabProps) {
  const { loan } = state;
  const firstYear = Number(loan.firstEmi.slice(0, 4));
  const setLoan = (patch: Partial<PlannerState['loan']>): void =>
    update((s) => ({ ...s, loan: { ...s.loan, ...patch } }));
  const setPrepay = (i: number, patch: Partial<PlannerState['prepayments'][number]>): void =>
    update((s) => ({ ...s, prepayments: replaceAt(s.prepayments, i, patch) }));
  const setRate = (i: number, patch: Partial<PlannerState['rateChanges'][number]>): void =>
    update((s) => ({ ...s, rateChanges: replaceAt(s.rateChanges, i, patch) }));
  const inAYear = addMonths(loan.firstEmi, 11);

  return (
    <div className="inputs">
      <section className="card">
        <h2>Your loan</h2>
        <LoanTerms state={state} update={update} />
        <MonthField
          label="Next EMI"
          value={loan.firstEmi}
          fromYear={firstYear - 5}
          toYear={firstYear + 5}
          onChange={(firstEmi) => setLoan({ firstEmi })}
        />
        <Select
          label="Rate type"
          value={loan.fixedRate ? 'fixed' : 'floating'}
          options={[
            ['floating', 'Floating'],
            ['fixed', 'Fixed'],
          ]}
          onChange={(v) => setLoan({ fixedRate: v === 'fixed' })}
        />
        {loan.fixedRate ? (
          <NumberField
            label="Prepayment charge, with GST"
            kind="percent"
            value={state.chargePct}
            {...LIMITS.chargePct}
            onChange={(chargePct) => update((s) => ({ ...s, chargePct }))}
          />
        ) : (
          <p className="note">
            No prepayment charge is counted. For floating-rate loans to individuals, other than for
            business,{' '}
            <a href="https://www.rbi.org.in/scripts/bs_circularindexdisplay.aspx?Id=12878">
              RBI bars it
            </a>{' '}
            if the loan was sanctioned or renewed from 1 January 2026.
          </p>
        )}
      </section>

      <section className="card">
        <h2>Pay extra</h2>
        {state.prepayments.map((p, i) => (
          <fieldset className="item" key={i}>
            <legend>Prepayment {i + 1}</legend>
            <NumberField
              label="Amount"
              kind="money"
              value={p.amount}
              {...LIMITS.money}
              onChange={(amount) => setPrepay(i, { amount })}
            />
            <Select
              label="How often"
              value={p.everyMonths}
              options={REPEAT}
              onChange={(everyMonths) => setPrepay(i, { everyMonths })}
            />
            <MonthField
              label={p.everyMonths ? 'Starting' : 'When'}
              value={p.from}
              fromYear={firstYear}
              toYear={firstYear + 30}
              onChange={(from) => setPrepay(i, { from })}
            />
            <Select<Adjust>
              label="Use it to"
              value={p.adjust}
              options={PREPAY_ADJUST}
              onChange={(adjust) => setPrepay(i, { adjust })}
            />
            <button
              type="button"
              className="quiet"
              onClick={() =>
                update((s) => ({ ...s, prepayments: s.prepayments.filter((_, k) => k !== i) }))
              }
            >
              Remove prepayment {i + 1}
            </button>
          </fieldset>
        ))}
        <button
          type="button"
          disabled={state.prepayments.length >= MAX_LIST}
          onClick={() =>
            update((s) => ({
              ...s,
              prepayments: [
                ...s.prepayments,
                { amount: 1_00_000, from: inAYear, everyMonths: 0, adjust: 'tenure' },
              ],
            }))
          }
        >
          Add a prepayment
        </button>
        <NumberField
          label="Raise the EMI every year by"
          kind="percent"
          value={state.stepUpPct}
          {...LIMITS.stepUpPct}
          hint="For example, in line with your salary"
          onChange={(stepUpPct) => update((s) => ({ ...s, stepUpPct }))}
        />
      </section>

      <section className="card">
        <h2>Rate changes</h2>
        {state.rateChanges.map((c, i) => (
          <fieldset className="item" key={i}>
            <legend>Rate change {i + 1}</legend>
            <NumberField
              label="New rate"
              kind="percent"
              value={c.ratePct}
              {...LIMITS.rate}
              onChange={(ratePct) => setRate(i, { ratePct })}
            />
            <MonthField
              label="From"
              value={c.from}
              fromYear={firstYear}
              toYear={firstYear + 30}
              onChange={(from) => setRate(i, { from })}
            />
            <Select<RateAdjust>
              label="What changes"
              value={c.adjust}
              options={RATE_ADJUST}
              onChange={(adjust) => setRate(i, { adjust })}
            />
            <button
              type="button"
              className="quiet"
              onClick={() =>
                update((s) => ({ ...s, rateChanges: s.rateChanges.filter((_, k) => k !== i) }))
              }
            >
              Remove rate change {i + 1}
            </button>
          </fieldset>
        ))}
        <button
          type="button"
          disabled={state.rateChanges.length >= MAX_LIST}
          onClick={() =>
            update((s) => ({
              ...s,
              rateChanges: [
                ...s.rateChanges,
                {
                  from: inAYear,
                  ratePct: Math.min(60, s.loan.ratePct + 0.5),
                  adjust: 'tenure',
                },
              ],
            }))
          }
        >
          Add a rate change
        </button>
        <p className="note">
          At a reset your lender must let you choose a higher EMI, a longer tenure or a mix (
          <a href="https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=12529&Mode=0">
            RBI rules
          </a>
          ).
        </p>
      </section>
    </div>
  );
}

function download(schedule: Schedule): void {
  const url = URL.createObjectURL(new Blob([scheduleToCsv(schedule)], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'loan-schedule.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PlanTab({ state, update }: TabProps) {
  const { loan, options, baseline, plan } = useMemo(() => {
    const engine = toEngine(state);
    return {
      loan: engine.loan,
      options: engine.plan,
      baseline: buildSchedule(engine.loan, engine.baseline),
      plan: buildSchedule(engine.loan, engine.plan),
    };
  }, [state]);

  const extra = plan.totalPrepaid > 0 || state.stepUpPct > 0;
  const saved = baseline.totalPaid - plan.totalPaid;
  const sooner = baseline.months - plan.months;
  const ends = (s: Schedule): string => monthLabel(addMonths(loan.firstEmi, s.months - 1));
  const top = highestEmi(plan);
  const points = Math.max(plan.months, extra ? baseline.months : 0) + 1;

  const years = useMemo(() => {
    const start = financialYear(loan.firstEmi);
    const count = financialYear(plan.rows.at(-1)?.date ?? loan.firstEmi) - start + 1;
    const principal = Array<number>(count).fill(0);
    const interest = Array<number>(count).fill(0);
    for (const row of plan.rows) {
      const i = financialYear(row.date) - start;
      principal[i] = (principal[i] ?? 0) + row.principal + row.prepayment;
      interest[i] = (interest[i] ?? 0) + row.interest;
    }
    return { start, principal, interest };
  }, [loan.firstEmi, plan]);

  const balances = (s: Schedule): number[] => [loan.principal, ...s.rows.map((r) => r.closing)];
  const balanceAt = (i: number): string =>
    i === 0 ? 'Before the first EMI' : `After ${monthLabel(addMonths(loan.firstEmi, i - 1))}`;

  return (
    <div className="split">
      <Inputs state={state} update={update} />
      <div className="results">
        <section className="card" aria-label="Result">
          <dl className="stats" aria-live="polite">
            {extra ? (
              <Stat
                hero
                label={saved >= 0 ? 'You save' : 'You lose'}
                value={inrShort(Math.abs(saved))}
                note={
                  sooner > 0
                    ? `and finish ${duration(sooner)} sooner, in ${ends(plan)}`
                    : `and finish in ${ends(plan)}`
                }
              />
            ) : (
              <Stat hero label="EMI" value={inr(plan.firstEmi)} note={`until ${ends(plan)}`} />
            )}
            {extra && <Stat label="EMI at the start" value={inr(plan.firstEmi)} />}
            <Stat
              label="Total interest"
              value={inrShort(plan.totalInterest)}
              note={extra ? `${inrShort(baseline.totalInterest)} without paying extra` : undefined}
            />
            <Stat label="Total you pay" value={inrShort(plan.totalPaid)} />
            {top > plan.firstEmi && <Stat label="Highest EMI" value={inr(top)} />}
            {plan.totalCharges > 0 && (
              <Stat label="Prepayment charges" value={inr(plan.totalCharges)} />
            )}
          </dl>
          {plan.notices.map((n) => (
            <p className="warn" key={n.month}>
              <b>EMI has to rise.</b> From {monthLabel(addMonths(loan.firstEmi, n.month - 1))} your
              old EMI could not close the loan within {duration(Math.max(360, loan.months))}, so it
              goes up to {inr(n.emi)}.
            </p>
          ))}
        </section>

        <section className="card">
          <h2>What you still owe</h2>
          <LineChart
            label="Loan balance after each month"
            series={
              extra
                ? [
                    { name: 'With your plan', slot: 1, values: balances(plan) },
                    { name: 'Without paying extra', slot: 2, values: balances(baseline) },
                  ]
                : [{ name: 'Balance', slot: 1, values: balances(plan) }]
            }
            xLabel={balanceAt}
            xTicks={(most) => calendarTicks(addMonths(loan.firstEmi, -1), points, most)}
          />
        </section>

        <section className="card">
          <h2>Where your money goes each year</h2>
          <StackedBars
            label="Principal and interest paid in each financial year"
            series={[
              { name: 'Principal', slot: 1, values: years.principal },
              { name: 'Interest', slot: 2, values: years.interest },
            ]}
            xLabel={(i) => `April to March ${financialYearLabel(years.start + i)}`}
            xTicks={(most) => yearTicks(years.start, years.principal.length, most)}
          />
        </section>

        <KeptPlans state={state} update={update} />
        <GoalCard state={state} update={update} loan={loan} options={options} plan={plan} />
        <ShockCard loan={loan} />
        {!state.loan.fixedRate && (
          <ReplayCard state={state} update={update} loan={loan} options={options} />
        )}
        {extra && (
          <InvestCard state={state} update={update} loan={loan} baseline={baseline} plan={plan} />
        )}
        <TaxCard state={state} update={update} rows={plan.rows} completed={null} />

        <section className="card">
          <div className="row">
            <h2>Month by month</h2>
            <button type="button" onClick={() => download(plan)}>
              Download CSV
            </button>
          </div>
          <ScheduleTable schedule={plan} />
        </section>
      </div>
    </div>
  );
}
