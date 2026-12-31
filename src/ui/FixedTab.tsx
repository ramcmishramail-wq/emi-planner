import { useMemo } from 'react';
import {
  compareRates,
  emiFor,
  everyStart,
  movesBy,
  REPO_CHANGES,
  repeats,
  repoMoves,
  winsFrom,
  type Paise,
  type RateOffers,
  type RatePath,
  type RateReplay,
} from '../engine/index.ts';
import { duration, inr, inrShort, isZero, monthLabel, pct } from '../state/format.ts';
import {
  LIMITS,
  REPLAYS,
  toEngine,
  toRateOffers,
  type PlannerState,
  type ReplayId,
} from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NumberField, Select, Stat, TenureField } from './fields.tsx';
import { calendarTicks } from './ticks.ts';

const CONDUCT = 'https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13140';
const INTEREST = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13149';
const SWITCHING = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12902';
const ICICI = 'https://www.icici.bank.in/personal-banking/loans/home-loan';
const HDFC = 'https://www.hdfc.bank.in/home-loan/fees-and-charges';

const SPANS = [
  ['loan', 'As long as the loan runs'],
  ['less', 'A shorter time'],
] as const;

const REPO_RATES = REPO_CHANGES.map(([, ratePct]) => ratePct);
const REPO_NOW = REPO_RATES.at(-1) ?? 0;

type FixedState = PlannerState['fixed'];

const points = (count: number): string => `${count} point${count === 1 ? '' : 's'}`;

/** The floating rate can't move before its first reset, so a shorter loan has nothing to compare. */
const canMove = (offers: RateOffers): boolean => offers.endsAfter > 3;

/** The loan begun in every month since 2004, unless it runs too long to show at least a year of them. */
function replays(offers: RateOffers): readonly RateReplay[] {
  const starts = canMove(offers) ? everyStart(offers) : [];
  return starts.length < 12 ? [] : starts;
}

const timesWon = (starts: readonly RateReplay[]): string =>
  `${starts.filter(({ saves }) => saves > 0 && !isZero(saves)).length} of ${starts.length}`;

function Result({ offers, starts }: { offers: RateOffers; starts: readonly RateReplay[] }) {
  const { principal, months, floatingPct, fixedPct, fixedMonths, endsAfter } = offers;
  const from = winsFrom(offers);
  const now = compareRates(offers, movesBy(0));
  const saves = now.floating - now.fixed;
  const emis = {
    fixed: emiFor(principal, fixedPct, months),
    now: emiFor(principal, floatingPct, months),
  };
  const dearer = emis.fixed - emis.now;
  const ends =
    endsAfter === months
      ? 'by the end of the loan'
      : `if the loan ends after ${duration(endsAfter)}`;
  const hero = ((): [label: string, value: string, note: string | undefined] => {
    if (!Number.isFinite(from)) {
      const why = canMove(offers) ? undefined : 'the loan ends before a floating rate can move';
      if (isZero(saves)) return ['Either way, you pay', 'Just as much', why];
      return ['You pay less with', from > 0 ? 'The floating rate' : 'The fixed rate', why];
    }
    const note = 'or more at the first reset, and stays there';
    if (from > 0) return ['The fixed rate wins if the floating rate rises by', points(from), note];
    const fall = Math.round((0.01 - from) * 100) / 100;
    return ['The floating rate wins only if it falls by', points(fall), note];
  })();
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat hero label={hero[0]} value={hero[1]} note={hero[2]} />
        <Stat
          label="If it stays as it is, the fixed rate costs you"
          value={
            isZero(saves)
              ? 'Just as much'
              : `${inrShort(Math.abs(saves))} ${saves > 0 ? 'less' : 'more'}`
          }
          note={ends}
        />
        <Stat
          label="EMI at the fixed rate"
          value={inr(emis.fixed)}
          note={
            dearer === 0
              ? 'the same as at the floating rate'
              : `${inr(Math.abs(dearer))} ${dearer > 0 ? 'more' : 'less'} than at the floating rate today`
          }
        />
        {starts.length > 0 && (
          <Stat
            label="Since 2004, the fixed rate would have won"
            value={`${timesWon(starts)} times`}
            note="if a loan like this had begun every month"
          />
        )}
      </dl>
      {now.exitCharge > 0 && (
        <p>
          <b>This counts {inr(now.exitCharge)} for ending the loan early.</b> The lender can take
          it, because your rate is still fixed then.
        </p>
      )}
      <p className="note">
        What a loan costs here is the interest you pay until it ends
        {now.exitCharge > 0 && ', plus this charge'}.
        {fixedMonths < endsAfter &&
          ` After ${duration(fixedMonths)} your rate is no longer fixed, and both loans have the same one.`}
      </p>
    </section>
  );
}

const REPEATED: readonly ReplayId[] = ['rise2010', 'rise2022', 'cut2008', 'cut2019'];

function repeatedMoves(id: ReplayId): string {
  const period = REPLAYS[id];
  const { points: moved } = repoMoves(period);
  const [from, to] = [period.from.slice(0, 4), period.to.slice(0, 4)];
  return `repeats ${from} to ${to}: ${moved > 0 ? 'up' : 'down'} ${Math.abs(moved)} points`;
}

const MOVES: readonly (readonly [text: string, path: RatePath])[] = [
  ['stays as it is', movesBy(0)],
  ['rises by 1 point', movesBy(1)],
  ['rises by 2 points', movesBy(2)],
  ['falls by 1 point', movesBy(-1)],
  ...REPEATED.map((id) => [repeatedMoves(id), repeats(REPLAYS[id])] as const),
];

function IfItMoves({ offers }: { offers: RateOffers }) {
  return (
    <section className="card">
      <h2>What the floating rate could do</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="If the floating rate moves">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">If it…</th>
              <th scope="col">Its EMI goes to</th>
              <th scope="col">Fixed rate saves you</th>
            </tr>
          </thead>
          <tbody>
            {MOVES.map(([text, path]) => {
              const { floating, fixed, lastEmi } = compareRates(offers, path);
              return (
                <tr key={text}>
                  <th scope="row">{text}</th>
                  <td>{inr(lastEmi)}</td>
                  <td>{inr(floating - fixed)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note">
        The rate is reset every three months, and your EMI changes with it. The last four rows do
        what the RBI did in those years, month by month.
      </p>
    </section>
  );
}

/** What the fixed rate would have done, in words. */
function did(saves: Paise): string {
  if (isZero(saves)) return 'cost you just as much';
  return saves < 0 ? `cost you ${inrShort(-saves)} more` : `saved you ${inrShort(saves)}`;
}

const NEAR = 0.5;
const BANDS: readonly (readonly [name: string, holds: (repoPct: number) => boolean])[] = [
  [`Under ${pct(REPO_NOW - NEAR)}`, (repoPct) => repoPct < REPO_NOW - NEAR],
  [
    `${pct(REPO_NOW - NEAR)} to ${pct(REPO_NOW + NEAR)}, like now`,
    (repoPct) => Math.abs(repoPct - REPO_NOW) <= NEAR,
  ],
  [`Over ${pct(REPO_NOW + NEAR)}`, (repoPct) => repoPct > REPO_NOW + NEAR],
];

/** The same loans, sorted by the RBI's rate at their start. */
function ByRepoRate({ starts }: { starts: readonly RateReplay[] }) {
  return (
    <>
      <h3>By the RBI’s rate at the start</h3>
      <div className="scroll" tabIndex={0} role="region" aria-label="By the repo rate at the start">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">Repo rate when it began</th>
              <th scope="col">Fixed rate won</th>
              <th scope="col">Saved you, on average</th>
            </tr>
          </thead>
          <tbody>
            {BANDS.map(([name, holds]) => {
              const some = starts.filter(({ repoPct }) => holds(repoPct));
              const total = some.reduce((sum, { saves }) => sum + saves, 0);
              return some.length === 0 ? null : (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{timesWon(some)}</td>
                  <td>{inr(total / some.length)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function EveryStart({ offers, starts }: { offers: RateOffers; starts: readonly RateReplay[] }) {
  const sorted = [...starts].sort((a, b) => b.saves - a.saves);
  const [best, worst] = [sorted[0], sorted.at(-1)];
  const [first, last] = [starts[0], starts.at(-1)];
  const heading = <h2>If it had begun in another month</h2>;
  if (!best || !worst || !first || !last) {
    return (
      <section className="card">
        {heading}
        <p>
          The RBI has set its repo rate since 2004. That is too short a time to look back at a loan
          that runs for {duration(offers.endsAfter)}.
        </p>
      </section>
    );
  }
  return (
    <section className="card">
      {heading}
      <p>
        What the fixed rate would have saved you if this loan had begun in any month from{' '}
        {monthLabel(first.from)} to {monthLabel(last.from)}, and run for{' '}
        {duration(offers.endsAfter)}. Below zero, the floating rate was cheaper.
      </p>
      <LineChart
        label="What the fixed rate would have saved, by the month in which the loan began"
        series={[
          {
            name: 'saved by the fixed rate',
            slot: 1,
            values: starts.map((start) => start.saves),
          },
        ]}
        xLabel={(i) => `Begun in ${monthLabel(starts[i]?.from ?? first.from)}`}
        xTicks={(most) => calendarTicks(first.from, starts.length, most)}
      />
      <p>
        At best, on a loan begun in {monthLabel(best.from)}, it would have {did(best.saves)}. At
        worst, on one begun in {monthLabel(worst.from)}, it would have {did(worst.saves)}.
      </p>
      <details>
        <summary>Show as a table</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label="Saved by the fixed rate">
          <table>
            <thead>
              <tr>
                <th scope="col">Begun in</th>
                <th scope="col">Fixed rate saves you</th>
              </tr>
            </thead>
            <tbody>
              {starts
                .filter((_, i) => i % 6 === 0 || i === starts.length - 1)
                .map(({ from, saves }) => (
                  <tr key={from}>
                    <th scope="row">{monthLabel(from)}</th>
                    <td>{inr(saves)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
      <ByRepoRate starts={starts} />
      <p className="note">
        This sets the two rates you typed against what the RBI did to its repo rate. Lenders asked
        for other rates in those years, and months that follow each other share most of their
        history, so it is a picture and not a forecast. Since 2004 the repo rate has been between{' '}
        {pct(Math.min(...REPO_RATES))} and {pct(Math.max(...REPO_RATES))}. It is {pct(REPO_NOW)}{' '}
        now.
      </p>
    </section>
  );
}

function Rules() {
  return (
    <section className="card">
      <h2>Before you choose</h2>
      <ul className="rules">
        <li>
          Ask for how long the rate is fixed. Many are fixed for two to ten years, and float after
          that. Get the margin that you will pay then in writing.
        </li>
        <li>
          You can repay a floating-rate home loan at any time, for free. While your rate is fixed,
          the lender can charge you for it.
        </li>
        <li>
          A bank resets a floating rate at least every three months. It can’t raise its margin for
          three years, unless you become a bigger risk.
        </li>
        <li>
          If the rate goes up, you can choose a longer tenure instead of a higher EMI. That costs
          more interest.
        </li>
        <li>
          When it is reset, your lender may let you change to a fixed rate, but it doesn’t have to.
          ICICI Bank takes ₹3,000 for that, and 2% of the loan for the way back.
        </li>
      </ul>
      <p className="note">
        From the RBI’s rules on <a href={CONDUCT}>fair conduct</a>,{' '}
        <a href={INTEREST}>interest rates</a> and <a href={SWITCHING}>changing to a fixed rate</a>,
        and the charges of <a href={`${ICICI}/service-charges`}>ICICI Bank</a> and{' '}
        <a href={HDFC}>HDFC Bank</a>.
      </p>
    </section>
  );
}

export function FixedTab({ state, update }: TabProps) {
  const f = state.fixed;
  const set = (patch: Partial<FixedState>): void =>
    update((s) => ({ ...s, fixed: { ...s.fixed, ...patch } }));
  const offers = useMemo(() => toRateOffers(f), [f]);
  const starts = useMemo(() => replays(offers), [offers]);
  const { amount, ratePct } = state.loan;
  const { months } = toEngine(state).loan;
  const copied = f.amount === amount && f.floatingPct === ratePct && f.months === months;

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>The loan</h2>
          <NumberField
            label="Loan amount"
            kind="money"
            value={f.amount}
            {...LIMITS.amount}
            onChange={(amount) => set({ amount })}
          />
          <TenureField
            label="Time to repay"
            value={f.months}
            onChange={(months) => set({ months })}
          />
          {!copied && (
            <button type="button" onClick={() => set({ amount, floatingPct: ratePct, months })}>
              Copy my loan from Plan
            </button>
          )}
        </section>
        <section className="card">
          <h2>The two rates</h2>
          <NumberField
            label="Floating rate today"
            kind="percent"
            value={f.floatingPct}
            {...LIMITS.rate}
            onChange={(floatingPct) => set({ floatingPct })}
          />
          <NumberField
            label="Fixed rate"
            kind="percent"
            value={f.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          <Select
            label="It is fixed for"
            value={f.fixedMonths === null ? 'loan' : 'less'}
            options={SPANS}
            onChange={(id) => set({ fixedMonths: id === 'loan' ? null : Math.min(60, f.months) })}
          />
          {f.fixedMonths !== null && (
            <TenureField
              label="The rate is fixed for"
              value={f.fixedMonths}
              onChange={(fixedMonths) => set({ fixedMonths })}
            />
          )}
          <p className="note">
            In December 2026, <a href={`${ICICI}/interest-rates`}>ICICI Bank</a> asked 9.25% or more
            floating, 9.15% or more fixed for five years, and 11.65% or more fixed for the whole
            loan.
          </p>
        </section>
        <section className="card">
          <h2>When the loan ends</h2>
          <TenureField
            label="After"
            value={f.endsAfter}
            onChange={(endsAfter) => set({ endsAfter })}
          />
          <p className="note">
            It ends early if you prepay it, sell the home, or move to another lender.
          </p>
          <NumberField
            label="Charge for ending it while the rate is fixed"
            kind="percent"
            value={f.exitPct}
            {...LIMITS.chargePct}
            hint="Of what you repay. GST is added. ICICI Bank and HDFC Bank take 2%"
            onChange={(exitPct) => set({ exitPct })}
          />
        </section>
      </div>
      <div className="results">
        <Result offers={offers} starts={starts} />
        {canMove(offers) && (
          <>
            <IfItMoves offers={offers} />
            <EveryStart offers={offers} starts={starts} />
          </>
        )}
        <Rules />
      </div>
    </div>
  );
}
