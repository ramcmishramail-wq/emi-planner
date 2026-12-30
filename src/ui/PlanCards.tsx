import { useMemo } from 'react';
import {
  addMonths,
  buildSchedule,
  extraToFinishBy,
  longestTenure,
  monthsBetween,
  prepayOrInvest,
  rateShocks,
  replayRepo,
  repoMoves,
  yearlyGrowthPct,
  type Loan,
  type Paise,
  type PlanOptions,
  type RateAdjust,
  type Schedule,
} from '../engine/index.ts';
import { duration, inr, inrShort, isZero, monthLabel, pct } from '../state/format.ts';
import { LIMITS, MAX_LIST, REPLAYS, type PlannerState, type ReplayId } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { MonthField, NumberField, Select, Stat } from './fields.tsx';
import { calendarTicks } from './ticks.ts';

export const RATE_ADJUST = [
  ['tenure', 'Tenure'],
  ['emi', 'EMI'],
  ['both', 'Half in each'],
] as const;

/** The last instalment settles the balance and can be a few rupees over the EMI, so it is left out. */
export const highestEmi = (s: Schedule): Paise =>
  Math.max(s.firstEmi, ...s.rows.slice(0, -1).map((row) => row.emi));

export function ShockCard({ loan }: { loan: Loan }) {
  const shocks = rateShocks(loan, [-1, -0.5, -0.25, 0.25, 0.5, 1, 2]);
  const longest = longestTenure(loan);
  const tooLong = shocks.some(({ months }) => months === null || months > longest);
  const tenure = (months: number | null): string => {
    if (months === null) return 'Never repaid';
    return months > longest ? `Over ${duration(longest)}` : duration(months);
  };
  return (
    <section className="card">
      <h2>If your rate changed today</h2>
      <p className="note">You can take the change in your EMI or in your tenure.</p>
      <div className="scroll" tabIndex={0} role="region" aria-label="Rate change table">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">New rate</th>
              <th scope="col">EMI, same tenure</th>
              <th scope="col">Tenure, same EMI</th>
            </tr>
          </thead>
          <tbody>
            {shocks.map((s) => (
              <tr key={s.deltaPct}>
                <th scope="row">
                  {pct(s.ratePct)}{' '}
                  <span className="note">
                    {s.deltaPct > 0 ? '+' : '−'}
                    {Math.abs(s.deltaPct)}
                  </span>
                </th>
                <td>{inr(s.emi)}</td>
                <td>{tenure(s.months)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tooLong && (
        <p className="note">
          Where the tenure would pass {duration(longest)}, or never end, the EMI has to rise as
          well.
        </p>
      )}
    </section>
  );
}

function replayName(id: ReplayId): string {
  const { from, to } = REPLAYS[id];
  const { count, points } = repoMoves(REPLAYS[id]);
  const years = [...new Set([from.slice(0, 4), to.slice(0, 4)])].join(' to ');
  if (id === 'all') return `${years}: all ${count} changes`;
  return `${years}: ${count} ${points > 0 ? 'rises, up' : 'cuts, down'} ${Math.abs(points)} points`;
}
const REPLAY_OPTIONS = (Object.keys(REPLAYS) as ReplayId[]).map(
  (id) => [id, replayName(id)] as const,
);

export function ReplayCard(props: TabProps & { loan: Loan; options: PlanOptions }) {
  const { state, update, loan, options } = props;
  const { period, adjust, resetEvery } = state.replay;
  const set = (patch: Partial<PlannerState['replay']>): void =>
    update((s) => ({ ...s, replay: { ...s.replay, ...patch } }));
  const { steady, replayed, lastChange } = useMemo(() => {
    const rateChanges = replayRepo(loan.annualRatePct, REPLAYS[period], resetEvery, adjust);
    const after = buildSchedule(loan, { ...options, rateChanges });
    return {
      steady: buildSchedule(loan, { ...options, rateChanges: [] }),
      replayed: after,
      // A short loan can close before the period ends.
      lastChange: rateChanges.findLast((c) => c.month <= after.months)?.month ?? 1,
    };
  }, [loan, options, period, adjust, resetEvery]);

  const rises = highestEmi(replayed) > highestEmi(steady);
  /** The EMI to show: at its highest if it goes up, or once the last change is through. */
  const emi = (s: Schedule): string =>
    inr(rises ? highestEmi(s) : (s.rows[lastChange - 1]?.emi ?? 0));
  // A few months past the last change, so that the chart ends on the new level.
  const rates = replayed.rows.slice(0, lastChange + 6).map((row) => row.annualRatePct);
  const later = replayed.months - steady.months;
  const dearer = replayed.totalInterest - steady.totalInterest;
  const notice = replayed.notices[0];
  const at = (instalment: number): string => monthLabel(addMonths(loan.firstEmi, instalment - 1));

  return (
    <section className="card">
      <h2>Replay past RBI rate changes</h2>
      <p className="note">
        What the RBI really did to its repo rate, repeated on this loan from your next EMI.
        {state.rateChanges.length > 0 && ' The rate changes you entered are left out here.'}
      </p>
      <Select
        label="What to replay"
        value={period}
        options={REPLAY_OPTIONS}
        onChange={(id) => set({ period: id })}
      />
      <div className="grid2">
        <Select<RateAdjust>
          label="What changes"
          value={adjust}
          options={RATE_ADJUST}
          onChange={(value) => set({ adjust: value })}
        />
        <Select
          label="Your lender resets the rate"
          value={resetEvery}
          options={[
            [3, 'Every three months'],
            [1, 'Every month'],
          ]}
          onChange={(value) => set({ resetEvery: value })}
        />
      </div>
      <dl className="stats" aria-live="polite">
        <Stat
          label={rises ? 'Highest EMI' : 'EMI after the last change'}
          value={emi(replayed)}
          note={`${emi(steady)} without the changes`}
        />
        <Stat
          label="Loan ends"
          value={at(replayed.months)}
          note={
            later === 0
              ? 'the same month as without the changes'
              : `${duration(Math.abs(later))} ${later > 0 ? 'later' : 'sooner'}`
          }
        />
        <Stat
          label="Total interest"
          value={inrShort(replayed.totalInterest)}
          note={
            isZero(dearer)
              ? 'the same as without the changes'
              : `${inrShort(Math.abs(dearer))} ${dearer > 0 ? 'more' : 'less'}`
          }
        />
      </dl>
      {notice && (
        <p className="warn">
          <b>A longer tenure is not enough here.</b> The loan reaches its limit of{' '}
          {duration(longestTenure(loan))}, so from {at(notice.month)} the EMI has to rise as well.
        </p>
      )}
      <h3>Your interest rate</h3>
      <LineChart
        label="Interest rate in each month"
        unit="percent"
        stepped
        series={[{ name: 'a year', slot: 1, values: rates }]}
        xLabel={(i) => at(i + 1)}
        xTicks={(most) => calendarTicks(loan.firstEmi, rates.length, most)}
      />
      <p className="note">
        New floating-rate home loans from banks have had to follow an outside benchmark since
        October 2019, usually the repo rate, with a reset{' '}
        <a href="https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13149">
          at least every three months
        </a>
        . Other loans may move later or by less. This shows what has happened, not what will.
      </p>
    </section>
  );
}

export function InvestCard(props: TabProps & { loan: Loan; baseline: Schedule; plan: Schedule }) {
  const { state, update, loan, baseline, plan } = props;
  const result = prepayOrInvest(baseline, plan, state.returnPct);
  const gap = result.prepayThenInvest - result.investInstead;
  return (
    <section className="card">
      <h2>Prepay or invest?</h2>
      <NumberField
        label="Growth you expect a year, after tax"
        kind="percent"
        value={state.returnPct}
        {...LIMITS.returnPct}
        onChange={(returnPct) => update((s) => ({ ...s, returnPct }))}
      />
      <dl className="stats">
        <Stat
          label="Prepay, then invest the freed-up EMIs"
          value={inrShort(result.prepayThenInvest)}
        />
        <Stat label="Invest the extra money instead" value={inrShort(result.investInstead)} />
      </dl>
      <p>
        {isZero(gap)
          ? 'Both leave you with the same amount'
          : `${gap > 0 ? 'Prepaying' : 'Investing'} leaves you ${inrShort(Math.abs(gap))} better off`}{' '}
        when the original loan would have closed.
        {result.breakEvenPct !== null &&
          ` Investing wins only if it grows by more than ${pct(result.breakEvenPct)} a year after tax.`}
      </p>
      <p className="note">
        A loan charges interest every month, so {pct(loan.annualRatePct)} on it costs as much as{' '}
        {pct(yearlyGrowthPct(loan.annualRatePct / 1200))} growth a year. The saving from prepaying
        is certain. Market returns are not. This leaves out any home loan tax deduction you would
        lose.
      </p>
    </section>
  );
}

export function GoalCard(props: TabProps & { loan: Loan; options: PlanOptions; plan: Schedule }) {
  const { state, update, loan, options, plan } = props;
  const target = Math.max(1, monthsBetween(loan.firstEmi, state.goal) + 1);
  const extra = useMemo(() => extraToFinishBy(loan, options, target), [loan, options, target]);
  const firstYear = Number(loan.firstEmi.slice(0, 4));
  return (
    <section className="card">
      <h2>Finish by a date</h2>
      <MonthField
        label="I want the loan gone by"
        value={state.goal}
        fromYear={firstYear}
        toYear={firstYear + 40}
        onChange={(goal) => update((s) => ({ ...s, goal }))}
      />
      {extra === 0 ? (
        <p aria-live="polite">
          Your plan already does this. It ends in{' '}
          {monthLabel(addMonths(loan.firstEmi, plan.months - 1))}.
        </p>
      ) : (
        <>
          <p aria-live="polite">
            Pay <b>{inr(extra)}</b> more every month, on top of your plan.
          </p>
          <button
            type="button"
            disabled={state.prepayments.length >= MAX_LIST}
            onClick={() =>
              update((s) => ({
                ...s,
                prepayments: [
                  ...s.prepayments,
                  { amount: extra / 100, from: loan.firstEmi, everyMonths: 1, adjust: 'tenure' },
                ],
              }))
            }
          >
            Add this to my plan
          </button>
        </>
      )}
      <p className="note">
        Once a home loan is fully repaid, the lender has{' '}
        <a href="https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12535">30 days</a> to
        return your property papers. After that it owes you ₹5,000 for each day of its delay.
      </p>
    </section>
  );
}
