import {
  catchUpBy,
  dayText,
  plannedLoan,
  rateRuns,
  shiftMonths,
  shortMonths,
  takeBreak,
  type CatchUp,
  type InterestCheck,
  type Paise,
  type RateRun,
  type Schedule,
  type Shortfall,
} from '../engine/index.ts';
import { dayLabel, duration, inr, isZero, monthLabel, pct } from './format.ts';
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

const nothingOr = (amount: Paise, often = ''): string =>
  isZero(amount) ? 'nothing' : `${inr(amount)}${often}`;

/** What can be paid of the EMIs for which money is short. */
function whatIsPaid(shortfall: Shortfall, plan: Schedule): string {
  const months = shortMonths(shortfall, plan);
  const at = months.findIndex(({ behind }) => behind > 0);
  const full = months[at - 1];
  const [first, ...later] = at < 0 ? [] : months.slice(at);
  if (!first) return '';
  const last = later.at(-1);
  const rest = nothingOr(shortfall.pay, ' a month');
  return [
    full && `I can pay it in full until ${dayLabel(full.day)}.`,
    !last
      ? `On ${dayLabel(first.day)} I can pay ${nothingOr(first.paid)}.`
      : first.paid === shortfall.pay
        ? `From ${dayLabel(first.day)} to ${dayLabel(last.day)} I can pay ${rest}.`
        : `On ${dayLabel(first.day)} I can pay ${inr(first.paid)}, and after that ${rest} until ${dayLabel(last.day)}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** A message that asks the lender for a break, and says how the borrower means to catch up. */
export function letterForBreak(shortfall: Shortfall, wanted: CatchUp): string {
  const { firstDue, short, months } = shortfall;
  const plan = plannedLoan(shortfall);
  const taken = takeBreak(shortfall);
  const { way, ...then } = catchUpBy(taken, wanted);
  const later = then.months - months;
  const something = shortMonths(shortfall, plan).some(({ paid, behind }) => paid > 0 && behind > 0);
  const catchUp: Record<CatchUp, string> = {
    once: `let me pay the ${inr(taken.owed - taken.planned)} that I am then behind, with its interest, on ${dayLabel(shiftMonths(firstDue, short))}`,
    year: `let me catch up after that with an EMI of ${inr(then.emi)} for 12 months`,
    end: `raise the EMI to ${inr(then.emi)} after that, so that the loan still ends on time`,
    never: `keep the EMI as it is after that, until the loan is repaid${later > 0 ? `, ${duration(later)} later than planned` : ''}`,
  };
  return `Subject: Request for a break from my EMIs, loan account [number]

Dear Sir or Madam,

My EMI is ${inr(plan.firstEmi)}. From ${dayLabel(firstDue)} I will have less money for ${duration(short)}, because [your reason, such as the loss of your job]. ${whatIsPaid(shortfall, plan)}

I want to repay this loan in full, and I ask you to

1. ${something ? 'take these smaller amounts in place of the EMI' : 'let me skip these EMIs'}, and stop the auto-debit of the full EMI, so that none bounces,
2. ${catchUp[way]},
3. take no charges for late payment in this time,
4. tell me in writing, before I agree, what this costs me, whether the loan will count as restructured, and what you will report to the credit bureaus.

If you can’t agree to this, please tell me why, and what else you can offer. From 1 January 2027 the RBI requires lenders to have a plan for borrowers in difficulty, and to talk to them before a case goes to a recovery agent.

[Name]
[Phone number]`;
}
