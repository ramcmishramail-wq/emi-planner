import { useId, useMemo, useRef, useState } from 'react';
import {
  addMonths,
  chargedRates,
  checkInterest,
  checkToCsv,
  dayText,
  loanNow,
  monthsBetween,
  rateRuns,
  readStatement,
  REPO_CHANGES,
  toRupees,
  type Charged,
  type CheckedPeriod,
  type Entry,
  type InterestCheck,
  type RateRun,
  type StatementProblem,
} from '../engine/index.ts';
import { exampleStatement } from '../state/example-statement.ts';
import { dayLabel, inr, inrShort, monthLabel, pct } from '../state/format.ts';
import { letterToLender, runLabel } from '../state/letter.ts';
import { LIMITS, MAX_LIST, replaceAt, toAgreed, type PlannerState } from '../state/planner.ts';
import type { TabProps, VisitProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { download } from './download.ts';
import { MonthField, NumberField, Select, Stat } from './fields.tsx';
import { readFile } from './read-file.ts';
import { calendarTicks } from './ticks.ts';

const FOLLOWS = [
  ['repo', 'The repo rate plus a margin'],
  ['told', 'What the lender tells me'],
] as const;
const RESETS = [
  [1, 'Every month'],
  [3, 'Every three months'],
] as const;

const PROBLEMS: Record<StatementProblem, string> = {
  'no-dates': 'No entries were found. Each one has to be on a line that starts with its date.',
  'no-balance':
    'There is no running balance to check against. Ask your lender for a statement that shows what you owe after each entry.',
  'no-interest':
    'No interest was found. This may be a list of dues. Ask your lender for the loan account statement, or for the repayment schedule.',
};

const EXAMPLE = exampleStatement();

const [lastChange = '', REPO_NOW = 0] = REPO_CHANGES.at(-1) ?? [];
const LAST_CHANGE = `${Number(lastChange.slice(8))} ${monthLabel(lastChange.slice(0, 7))}`;

/** What the statement says, or why it can't be used. */
function read(text: string): { entries: Entry[]; gaps: number[]; charged: Charged } | string {
  const statement = readStatement(text);
  if (typeof statement === 'string') return PROBLEMS[statement];
  const charged = chargedRates(statement.entries);
  if (charged.periods.length === 0) {
    return 'Only one month of interest was found. The check needs at least two, one after the other.';
  }
  return { ...statement, charged };
}

function StatementInput({ statement, setStatement }: VisitProps) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const change = (text: string | null): void => {
    setError('');
    setStatement(text);
  };
  return (
    <section className="card">
      <h2>Your statement</h2>
      <div className="field">
        <label htmlFor={id}>Text of the loan statement</label>
        <textarea
          id={id}
          rows={7}
          wrap="off"
          spellCheck={false}
          autoComplete="off"
          value={statement ?? EXAMPLE}
          aria-describedby={`${id}-note`}
          // The example is there to be replaced.
          onFocus={(e) => statement === null && e.target.select()}
          onChange={(e) => change(e.target.value)}
        />
        <p id={`${id}-note`} className="note">
          {statement === null
            ? 'This is a made-up example. Open your statement, select everything, copy it and paste it here.'
            : 'It stays in this browser and is forgotten when you close the page.'}
        </p>
      </div>
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      <input
        ref={picker}
        className="hidden"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept=".csv,.tsv,.txt,.xls"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          void readFile(file).then((result) => {
            if ('text' in result) change(result.text);
            else setError(result.error);
          });
        }}
      />
      <button type="button" onClick={() => picker.current?.click()}>
        Open a CSV file
      </button>
      {statement !== null && (
        <button type="button" className="quiet" onClick={() => change(null)}>
          Go back to the example
        </button>
      )}
    </section>
  );
}

function AgreedInput({ state, update, charged }: TabProps & { charged: Charged | null }) {
  const { check } = state;
  const set = (patch: Partial<PlannerState['check']>): void =>
    update((s) => ({ ...s, check: { ...s.check, ...patch } }));
  const { marginPct, ratePct } = toAgreed(
    check,
    charged ?? { basis: 'days', periods: [], refund: 0 },
  );
  const guess = 'Taken from the start of the statement. Check it against your loan agreement.';
  const year = new Date().getFullYear();
  return (
    <section className="card">
      <h2>The rate you agreed</h2>
      <Select
        label="It follows"
        value={check.follows}
        options={FOLLOWS}
        onChange={(follows) => set({ follows })}
      />
      <p className="note">
        Most bank home loans taken since October 2019 follow the repo rate. Older ones, and loans
        from housing finance companies, often do not.
      </p>
      {check.follows === 'repo' ? (
        <>
          <NumberField
            label="Margin over the repo rate"
            kind="percent"
            value={marginPct}
            {...LIMITS.rate}
            hint={check.marginPct === null && charged ? guess : undefined}
            onChange={(margin) => set({ marginPct: margin })}
          />
          <Select
            label="The lender resets it"
            value={check.resetMonths}
            options={RESETS}
            onChange={(resetMonths) => set({ resetMonths })}
          />
          <p className="note">
            This page knows the repo rate up to {LAST_CHANGE}, when it became {pct(REPO_NOW)}.
          </p>
        </>
      ) : (
        <>
          <NumberField
            label="Rate at the start of the statement"
            kind="percent"
            value={ratePct}
            {...LIMITS.rate}
            hint={check.ratePct === null && charged ? guess : undefined}
            onChange={(rate) => set({ ratePct: rate })}
          />
          {check.changes.map((change, i) => (
            <fieldset className="item" key={i}>
              <legend>Rate change {i + 1}</legend>
              <MonthField
                label="From"
                value={change.from}
                fromYear={year - 20}
                toYear={year}
                onChange={(from) => set({ changes: replaceAt(check.changes, i, { from }) })}
              />
              <NumberField
                label="New rate"
                kind="percent"
                value={change.ratePct}
                {...LIMITS.rate}
                onChange={(rate) =>
                  set({ changes: replaceAt(check.changes, i, { ratePct: rate }) })
                }
              />
              <button
                type="button"
                className="quiet"
                onClick={() => set({ changes: check.changes.filter((_, k) => k !== i) })}
              >
                Remove rate change {i + 1}
              </button>
            </fieldset>
          ))}
          <button
            type="button"
            disabled={check.changes.length >= MAX_LIST}
            onClick={() => {
              const last = check.changes.at(-1);
              const from = last ? addMonths(last.from, 3) : `${year}-01`;
              set({ changes: [...check.changes, { from, ratePct: last?.ratePct ?? ratePct }] });
            }}
          >
            Add a rate change
          </button>
        </>
      )}
    </section>
  );
}

function Result(props: {
  check: InterestCheck;
  runs: readonly RateRun[];
  charged: Charged;
  example: boolean;
  /** What the interest was compared with. */
  against: string;
}) {
  const { runs, charged, example, against } = props;
  const { periods, over, under, refunded, total } = props.check;
  const last = periods.at(-1);
  const now = runs.at(-1);
  const above = periods.filter((p) => p.excess > 0).length;
  const wrong = Math.abs(total) >= 100;
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label={`${example ? 'In this example, the lender' : 'Your lender'} charged too ${total <= -100 ? 'little' : 'much'}, by`}
          value={inr(Math.abs(total))}
          note={
            wrong && last
              ? `up to ${dayLabel(last.to)}, with the interest it has drawn`
              : over > 0
                ? 'once the months below the agreed rate and any refund are taken off'
                : `All ${periods.length} months are within the agreed rate`
          }
        />
        {over > 0 && (
          <Stat label="Above the agreed rate" value={inr(over)} note={`in ${months(above)}`} />
        )}
        {under > 0 && (
          <Stat
            label="Below the agreed rate"
            value={inr(under)}
            note={`in ${months(periods.filter((p) => p.excess < 0).length)}`}
          />
        )}
        {refunded > 0 && <Stat label="Interest given back" value={inr(refunded)} />}
        {last && now && (
          <Stat
            label="Rate charged now"
            value={pct(now.ratePct)}
            note={`at most ${pct(last.agreed.high)} agreed`}
          />
        )}
      </dl>
      <p className="note">
        {months(periods.length)} checked against {against}. This lender counts interest by the{' '}
        {charged.basis === 'days' ? 'day' : 'month'}.
      </p>
    </section>
  );
}
const months = (count: number): string => `${count} month${count === 1 ? '' : 's'}`;

/** The rates in every calendar month. A month without interest keeps the ones before it. */
function byMonth(
  periods: readonly CheckedPeriod[],
  runs: readonly RateRun[],
): { first: string; charged: number[]; agreed: number[] } {
  const monthOf = (day = 0): string => dayText(day).slice(0, 7);
  const first = monthOf(periods[0]?.to);
  const count = monthsBetween(first, monthOf(periods.at(-1)?.to)) + 1;
  const all = Array.from({ length: count }, (_, i) => addMonths(first, i));
  return {
    first,
    charged: all.map((m) => runs.findLast((run) => monthOf(run.first) <= m)?.ratePct ?? 0),
    agreed: all.map((m) => periods.findLast((p) => monthOf(p.to) <= m)?.agreed.high ?? 0),
  };
}

function RateChart({ check, runs }: { check: InterestCheck; runs: readonly RateRun[] }) {
  const { first, charged, agreed } = useMemo(() => byMonth(check.periods, runs), [check, runs]);
  return (
    <section className="card">
      <h2>Rate charged and rate agreed</h2>
      <LineChart
        label="Interest rate in each month"
        unit="percent"
        stepped
        series={[
          { name: 'Highest agreed', slot: 2, values: agreed },
          { name: 'Charged', slot: 1, values: charged },
        ]}
        xLabel={(i) => monthLabel(addMonths(first, i))}
        xTicks={(most) => calendarTicks(first, charged.length, most)}
      />
    </section>
  );
}

function RateTable({ check, runs }: { check: InterestCheck; runs: readonly RateRun[] }) {
  return (
    <section className="card">
      <div className="row">
        <h2>Month by month</h2>
        <button type="button" onClick={() => download('interest-check.csv', checkToCsv(check))}>
          Download CSV
        </button>
      </div>
      <div className="scroll" tabIndex={0} role="region" aria-label="Rates charged and agreed">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">Interest added</th>
              <th scope="col">Charged</th>
              <th scope="col">Agreed</th>
              <th scope="col">Too much</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.from}>
                <th scope="row">{runLabel(run)}</th>
                <td>{run.ratePct.toFixed(2)}%</td>
                <td>{run.limitPct.toFixed(2)}%</td>
                <td>{run.excess === 0 ? 'None' : <b>{inr(run.excess)}</b>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AddedCard({ entries }: { entries: readonly Entry[] }) {
  const added = entries.filter((entry) => entry.kind === 'added');
  if (added.length === 0) return null;
  return (
    <section className="card">
      <h2>Other amounts added to the loan</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="Other amounts added">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">Entry</th>
              <th scope="col">Date</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            {added.map((entry, i) => (
              <tr key={i}>
                <th scope="row">{entry.text || 'No description'}</th>
                <td>{dayLabel(entry.day)}</td>
                <td>{inr(entry.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        Ask your lender about any that you do not recognise. Since 2024 it may not{' '}
        <a href="https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12527">
          charge interest on a penalty
        </a>
        .
      </p>
    </section>
  );
}

function LetterCard({ letter }: { letter: string }) {
  const [message, setMessage] = useState('');
  const id = useId();
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(letter);
      setMessage('Copied');
    } catch {
      setMessage('Copying is blocked here. Select the text instead.');
    }
    setTimeout(() => setMessage(''), 6000);
  };
  return (
    <section className="card">
      <h2 id={id}>Message to your lender</h2>
      <textarea readOnly rows={18} aria-labelledby={id} value={letter} />
      <div className="row">
        <button type="button" onClick={() => void copy()}>
          Copy message
        </button>
        <span role="status" className="note">
          {message}
        </span>
      </div>
      <p className="note">
        If a bank has not answered in 30 days, or you do not accept its answer, you can complain to
        the <a href="https://www.rbi.org.in/Scripts/FS_FAQs.aspx?Id=153">RBI Ombudsman</a>, free of
        charge. For a housing finance company, go to the{' '}
        <a href="https://www.nhb.org.in/grievance-redressal-officer/">National Housing Bank</a>.
      </p>
    </section>
  );
}

function PlanCard(
  props: Pick<TabProps, 'update'> &
    Pick<VisitProps, 'openPlan'> & { entries: Entry[]; ratePct: number },
) {
  const { update, openPlan, entries, ratePct } = props;
  const now = loanNow(entries);
  if (!now || now.owed < LIMITS.amount.min * 100) return null;
  const use = (): void => {
    update((s) => ({
      ...s,
      loan: {
        ...s.loan,
        amount: toRupees(now.owed),
        ratePct,
        emi: toRupees(now.emi),
        firstEmi: now.nextEmi,
      },
      prepayments: [],
      rateChanges: [],
      stepUpPct: 0,
    }));
    openPlan();
  };
  return (
    <section className="card">
      <h2>Plan the rest of this loan</h2>
      <p>
        You owe {inrShort(now.owed)} at {pct(ratePct)} and pay {inr(now.emi)} a month.
      </p>
      <button type="button" onClick={use}>
        Use this loan in Plan
      </button>
    </section>
  );
}

export function StatementTab(props: TabProps & VisitProps) {
  const { state, statement } = props;
  const text = statement ?? EXAMPLE;
  const found = useMemo(() => read(text), [text]);
  const usable = typeof found === 'string' ? null : found;
  const terms = useMemo(
    () => usable && toAgreed(state.check, usable.charged),
    [usable, state.check],
  );
  const check = useMemo(
    () => usable && terms && checkInterest(usable.charged, terms.agreed),
    [usable, terms],
  );
  const runs = useMemo(() => (check ? rateRuns(check.periods) : []), [check]);

  return (
    <div className="split">
      <div className="inputs">
        <StatementInput {...props} />
        <AgreedInput {...props} charged={usable?.charged ?? null} />
      </div>
      <div className="results">
        {typeof found === 'string' && (
          <section className="card" aria-label="Result">
            <p className="warn" role="status">
              <b>This text can’t be checked.</b> {found}
            </p>
          </section>
        )}
        {usable && terms && check && (
          <>
            <Result
              check={check}
              runs={runs}
              charged={usable.charged}
              example={statement === null}
              against={
                state.check.follows === 'repo'
                  ? `the repo rate plus ${pct(terms.marginPct)}`
                  : 'the rates you gave'
              }
            />
            {usable.gaps.length > 0 && (
              <p className="warn">
                <b>Something is missing.</b> The balance does not follow from the entry before it on{' '}
                {usable.gaps.slice(0, 5).map(dayLabel).join(', ')}
                {usable.gaps.length > 5 && ` and ${usable.gaps.length - 5} more days`}. The months
                around that are left out.
              </p>
            )}
            <RateChart check={check} runs={runs} />
            <RateTable check={check} runs={runs} />
            <AddedCard entries={usable.entries} />
            {check.total >= 100 && (
              <LetterCard letter={letterToLender(check, state.check, terms.marginPct)} />
            )}
            <PlanCard {...props} entries={usable.entries} ratePct={runs.at(-1)?.ratePct ?? 0} />
          </>
        )}
      </div>
    </div>
  );
}
