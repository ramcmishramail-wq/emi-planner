import { useMemo } from 'react';
import {
  addMonths,
  educationLoan,
  educationTax,
  STUDY_HELP,
  STUDY_TAX_YEARS,
  toPaise,
  waysToFirstEmi,
  type StudyWay,
} from '../engine/index.ts';
import { duration, inr, inrShort, monthLabel, pct } from '../state/format.ts';
import { LIMITS, toEducation, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart, type Series } from './charts.tsx';
import { MonthField, NumberField, Select, Stat, TenureField } from './fields.tsx';
import { calendarTicks } from './ticks.ts';

const SCHEME =
  'https://www.dohe-education.gov.in/offerings/schemes_and_services/details/pm-vidyalaxmi-scheme-guidelines-gjM3AjMtQWa';

type EducationState = PlannerState['education'];
type Ways = Partial<Record<StudyWay['id'], StudyWay>>;

/** What each way pays before the EMIs. */
const describe = (way: StudyWay, e: EducationState): string =>
  ({
    nothing: 'Nothing',
    some: `${inr(toPaise(e.monthly))} a month`,
    interest: 'The interest, every month',
    last: 'The interest, all at the end',
    sooner: 'Nothing, but no break after the course',
  })[way.id];

function Result({ e, way }: { e: EducationState; way: StudyWay }) {
  const { owed, unpaidInterest, emi, helped, totalInterest, rows } = way.plan;
  const lent = toPaise(e.amount);
  const first = addMonths(e.start, e.courseMonths + e.breakMonths + 1);
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label="You owe when the EMIs start"
          value={inrShort(owed)}
          note={
            unpaidInterest > 0
              ? `${inrShort(owed - unpaidInterest)} of loan and ${inrShort(unpaidInterest)} of unpaid interest`
              : owed === lent
                ? 'the loan itself, without any interest added'
                : `out of the ${inrShort(lent)} you were lent`
          }
        />
        {owed > 0 && (
          <Stat
            label={`EMI from ${monthLabel(first)}`}
            value={inr(emi)}
            note={`for ${duration(e.months)}`}
          />
        )}
        <Stat
          label="Interest in all"
          value={inrShort(totalInterest)}
          note={owed > 0 ? `by ${monthLabel(rows.at(-1)?.date ?? e.start)}` : undefined}
        />
        {helped > 0 && (
          <Stat label="Government pays" value={inrShort(helped)} note="of the interest" />
        )}
      </dl>
    </section>
  );
}

/** Whether to pay the interest as it falls due, or to save up for it. */
function PayNowOrLater({ e, ways }: { e: EducationState; ways: Ways }) {
  const { interest, last } = ways;
  if (!interest) return null;
  if (!last)
    return (
      <p>
        This lender charges interest on unpaid interest, so whatever you pay early saves you money
        from that month on.
      </p>
    );
  /** What the lower rate is worth. Without one, both ways save the same interest. */
  const cut = interest.saving - (last.saving - last.earned);
  const kept = `at ${pct(e.savingsPct)} a year and before tax`;
  if (cut > last.earned)
    return (
      <p>
        <b>Paying every month is worth it here.</b> The lower rate saves you {inrShort(cut)}. If you
        saved the money and paid all the interest just before the first EMI, your savings would earn{' '}
        {inrShort(last.earned)}, {kept}.
      </p>
    );
  return (
    <p>
      <b>Save first, pay later.</b> Your bank charges no interest on unpaid interest until the EMIs
      start, so it is enough to pay all of it just before the first EMI. Until then your savings
      earn {inrShort(last.earned)} on that money, {kept}. The table counts that too.
      {cut > 0 && ` The lower rate for paying every month is worth only ${inrShort(cut)}.`}
    </p>
  );
}

function WaysToPay({
  e,
  ways,
  list,
}: {
  e: EducationState;
  ways: Ways;
  list: readonly StudyWay[];
}) {
  return (
    <section className="card">
      <h2>Ways to pay less</h2>
      {list.every((way) => way.saving === 0) ? (
        <p>
          No interest is added to the loan before the EMIs start, so paying earlier saves you
          nothing.
        </p>
      ) : (
        <>
          <div className="scroll" tabIndex={0} role="region" aria-label="Ways to pay less">
            <table className="wrap">
              <thead>
                <tr>
                  <th scope="col">You pay before the EMIs</th>
                  <th scope="col">EMI</th>
                  <th scope="col">You save</th>
                </tr>
              </thead>
              <tbody>
                {list.map((way) => (
                  <tr key={way.id}>
                    <th scope="row">
                      {describe(way, e)}
                      {way.plan.paidBefore > 0 && (
                        <span className="note">
                          {' '}
                          {inrShort(way.plan.paidBefore)}
                          {'\u00a0in\u00a0all'}
                        </span>
                      )}
                    </th>
                    <td>{inr(way.plan.emi)}</td>
                    <td>{way.id === 'nothing' ? '' : inrShort(way.saving)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PayNowOrLater e={e} ways={ways} />
        </>
      )}
    </section>
  );
}

function TaxSaving({
  e,
  list,
  set,
}: {
  e: EducationState;
  list: readonly StudyWay[];
  set: (patch: Partial<EducationState>) => void;
}) {
  const rows = useMemo(
    () =>
      list.map((way) => {
        const years = educationTax(way.plan.rows, e.taxPct);
        return { way, taxSaved: years.reduce((t, y) => t + y.taxSaved, 0) };
      }),
    [list, e.taxPct],
  );
  const usual = rows[0]?.taxSaved ?? 0;
  const withTax = ({ way, taxSaved }: (typeof rows)[number]): number =>
    way.saving + taxSaved - usual;
  const best = (value: (row: (typeof rows)[number]) => number): StudyWay['id'] | undefined =>
    rows.toSorted((a, b) => value(b) - value(a))[0]?.way.id;

  return (
    <section className="card">
      <h2>Tax saving</h2>
      <div className="grid2">
        <Select
          label="Tax regime of whoever pays"
          value={e.regime}
          options={[
            ['new', 'New regime'],
            ['old', 'Old regime'],
          ]}
          onChange={(regime) => set({ regime })}
        />
        {e.regime === 'old' && (
          <NumberField
            label="Top tax rate, with cess"
            kind="percent"
            value={e.taxPct}
            {...LIMITS.pct}
            onChange={(taxPct) => set({ taxPct })}
          />
        )}
      </div>
      {e.regime === 'new' ? (
        <p>The new regime gives no deduction for the interest on an education loan.</p>
      ) : (
        <>
          <p>
            All the interest you pay comes off your income, without an upper limit, but only for{' '}
            {STUDY_TAX_YEARS} tax years. They start with the first one in which you pay any, even if
            you are still studying.
          </p>
          <div className="scroll" tabIndex={0} role="region" aria-label="Tax saving">
            <table className="wrap">
              <thead>
                <tr>
                  <th scope="col">You pay before the EMIs</th>
                  <th scope="col">Tax saved</th>
                  <th scope="col">You save with tax</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.way.id}>
                    <th scope="row">{describe(row.way, e)}</th>
                    <td>{inrShort(row.taxSaved)}</td>
                    <td>{row.way.id === 'nothing' ? '' : inrShort(withTax(row))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {best(withTax) === 'last' && best(({ way }) => way.saving) !== 'last' && (
            <p>
              <b>With the tax counted, paying the interest all at the end saves you the most.</b>{' '}
              Your {STUDY_TAX_YEARS} tax years then start later, and cover more of the EMIs.
            </p>
          )}
          <details>
            <summary>Rules used</summary>
            <ul className="rules">
              <li>
                One person takes the loan and pays all of it out of taxable income, for their own
                studies or those of their husband, wife or child. If a parent who also signed for
                the loan pays while you study, and you pay the EMIs, each of you has{' '}
                {STUDY_TAX_YEARS} tax years of your own.
              </li>
              <li>
                Interest that has joined the loan is repaid as part of it, so it is not counted
                here.
              </li>
              <li>
                The lender has to be a bank, an approved charity or a finance company that the
                government has listed for this.
              </li>
              <li>Section 129 of the Income-tax Act, 2025, earlier 80E.</li>
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

export function EducationTab({ state, update }: TabProps) {
  const e = state.education;
  const set = (patch: Partial<EducationState>): void =>
    update((s) => ({ ...s, education: { ...s.education, ...patch } }));

  const { list, due } = useMemo(() => {
    const { loan, options } = toEducation(e);
    const paid = educationLoan(loan, 'interest').rows.slice(0, e.courseMonths + e.breakMonths);
    return {
      list: waysToFirstEmi(loan, options),
      /** The interest of the first and of the last month before the EMIs. */
      due: { first: paid[0]?.paid ?? 0, last: paid.at(-1)?.paid ?? 0 },
    };
  }, [e]);
  const ways: Ways = Object.fromEntries(list.map((way) => [way.id, way]));
  const { nothing, some, interest } = ways;
  const year = Number(e.start.slice(0, 4));

  const lines: Series[] = [];
  if (nothing)
    lines.push({
      name: 'Paying nothing',
      slot: 1,
      values: nothing.plan.rows.map((r) => r.closing),
    });
  const other = some ?? interest;
  if (other)
    lines.push({
      name: other === some ? `Paying ${describe(other, e)}` : 'Paying the interest every month',
      slot: 2,
      values: other.plan.rows.map((r) => r.closing),
    });
  const firstDue = addMonths(e.start, 1);
  const longest = Math.max(...lines.map((l) => l.values.length));

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>Education loan</h2>
          <NumberField
            label="Loan amount"
            kind="money"
            value={e.amount}
            {...LIMITS.amount}
            onChange={(amount) => set({ amount })}
          />
          <NumberField
            label="Interest rate a year"
            kind="percent"
            value={e.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          <MonthField
            label="The course starts in"
            value={e.start}
            fromYear={year - 6}
            toYear={year + 4}
            onChange={(start) => set({ start })}
          />
          <TenureField
            label="Length of the course"
            value={e.courseMonths}
            maxYears={LIMITS.courseMonths.max / 12}
            onChange={(courseMonths) => set({ courseMonths })}
          />
          <Select
            label="The lender pays the college"
            value={e.payEvery}
            options={[
              [12, 'An equal part every year'],
              [6, 'An equal part every six months'],
              [0, 'Everything at the start'],
            ]}
            onChange={(payEvery) => set({ payEvery })}
          />
          <NumberField
            label="Break after the course, in months"
            kind="count"
            value={e.breakMonths}
            {...LIMITS.breakMonths}
            hint="Most banks give you 12 before the EMIs start"
            onChange={(breakMonths) => set({ breakMonths })}
          />
          <TenureField
            label="Time to repay"
            value={e.months}
            onChange={(months) => set({ months })}
          />
        </section>
        <section className="card">
          <h2>Until the EMIs start</h2>
          <NumberField
            label="You pay a month"
            kind="money"
            value={e.monthly}
            {...LIMITS.money}
            hint={
              due.last === 0
                ? undefined
                : due.first === due.last
                  ? `The interest is ${inr(due.first)} a month`
                  : `The interest is ${inr(due.first)} a month at first, and ${inr(due.last)} at the end`
            }
            onChange={(monthly) => set({ monthly })}
          />
          <Select
            label="Interest you don’t pay joins the loan"
            value={e.adds}
            options={[
              ['once', 'When the EMIs start: most banks'],
              ['monthly', 'Every month: some lenders'],
            ]}
            onChange={(adds) => set({ adds })}
          />
          <Select
            label="The government pays"
            value={e.help}
            options={[
              ['none', 'None of the interest'],
              ['part', `${STUDY_HELP.partPct}% a year: PM-Vidyalaxmi`],
              ['all', 'All the interest: PM-USP CSIS'],
            ]}
            onChange={(help) => set({ help })}
          />
          {e.help !== 'none' && (
            <p className="note">
              {e.help === 'part'
                ? 'For colleges on the ministry’s list, if your family earns up to ₹8 lakh a year. One lakh new students can get it each year, and you have to complete the course.'
                : 'For technical and professional courses in India, if your family earns up to ₹4.5 lakh a year.'}{' '}
              It covers up to {inrShort(STUDY_HELP.most)} of a bank loan, until a year after the
              course. <a href={SCHEME}>See the rules</a>.
            </p>
          )}
          <NumberField
            label="Rate cut for paying all the interest"
            kind="percent"
            value={e.cutPct}
            {...LIMITS.chargePct}
            hint="Some banks take up to 1% off if you pay it every month"
            onChange={(cutPct) => set({ cutPct })}
          />
          {e.cutPct > 0 && (
            <Select
              label="The cut lasts"
              value={e.cutLasts ? 'always' : 'before'}
              options={[
                ['before', 'Until the EMIs start'],
                ['always', 'For the whole loan'],
              ]}
              onChange={(lasts) => set({ cutLasts: lasts === 'always' })}
            />
          )}
          {e.adds === 'once' && (
            <NumberField
              label="Your savings earn a year"
              kind="percent"
              value={e.savingsPct}
              {...LIMITS.returnPct}
              onChange={(savingsPct) => set({ savingsPct })}
            />
          )}
        </section>
      </div>

      <div className="results">
        {nothing && <Result e={e} way={some ?? nothing} />}
        <WaysToPay e={e} ways={ways} list={list} />
        <section className="card">
          <h2>What you owe</h2>
          <LineChart
            label="What you owe after each month"
            series={lines}
            xLabel={(i) => `After ${monthLabel(addMonths(firstDue, i))}`}
            xTicks={(most) => calendarTicks(firstDue, longest, most)}
          />
        </section>
        <TaxSaving e={e} list={list} set={set} />
      </div>
    </div>
  );
}
