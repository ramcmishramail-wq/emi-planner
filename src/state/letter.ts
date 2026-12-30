import { dayText, rateRuns, type InterestCheck, type RateRun } from '../engine/index.ts';
import { dayLabel, inr, monthLabel, pct } from './format.ts';
import type { PlannerState } from './planner.ts';

const monthOf = (day: number): string => monthLabel(dayText(day).slice(0, 7));

/** The months of a run, by the day on which interest was added: "Oct 2025 to Jan 2026". */
export const runLabel = ({ first, to, months }: RateRun): string =>
  months === 1 ? monthOf(to) : `${monthOf(first)} to ${monthOf(to)}`;

/** A message that asks the lender to correct the interest. */
export function letterToLender(
  check: InterestCheck,
  { follows, resetMonths }: PlannerState['check'],
  marginPct: number,
): string {
  const terms =
    follows === 'told'
      ? 'I have compared my loan statement with the rates you told me.'
      : `The rate of my loan is the RBI repo rate plus ${pct(marginPct)}, reset at least every ${resetMonths === 1 ? 'month' : 'three months'}.`;
  const over = rateRuns(check.periods).filter((run) => run.excess > 0);
  const last = check.periods.at(-1)?.to ?? 0;
  const lines = over.map(
    (run) =>
      `${runLabel(run)}: ${pct(run.ratePct)} charged, at most ${pct(run.limitPct)} agreed, ${inr(run.excess)} too much`,
  );
  const taken = [
    `Together that is ${inr(check.over)}.`,
    check.under > 0 &&
      `In other months I was charged ${inr(check.under)} less than agreed, and I have taken that off.`,
    check.refunded > 0 && `I have taken off the ${inr(check.refunded)} of interest you gave back.`,
    `With the interest it has drawn since, my balance on ${dayLabel(last)} is ${inr(check.total)} higher than it should be.`,
  ];
  return `Subject: Interest charged above the agreed rate, loan account [number]

Dear Sir or Madam,

${terms} The interest added to my account in these months works out to more than that:

${lines.join('\n')}

${taken.filter(Boolean).join(' ')}

Please correct the balance, and send me the rate and the reset date you used for each of these months.

[Name]
[Phone number]`;
}
