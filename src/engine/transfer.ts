import { monthsFor } from './emi.ts';
import type { Paise } from './money.ts';
import { buildSchedule, type Schedule } from './schedule.ts';

export interface TransferInput {
  outstanding: Paise;
  currentRatePct: number;
  monthsLeft: number;
  newRatePct: number;
  newMonths: number;
  /** Everything paid to get the new rate: processing, legal, valuation, stamp duty. */
  cost: Paise;
}

export interface TransferResult {
  currentEmi: Paise;
  newEmi: Paise;
  /** Payments still to make. On a very small loan, whole-rupee EMIs can end it early. */
  currentMonths: number;
  newMonths: number;
  currentInterest: Paise;
  newInterest: Paise;
  /** Interest saved less the cost. Negative means the new rate loses money. */
  netSaving: Paise;
  /**
   * How much better off you would be if you cleared the loan after each month: the interest saved
   * so far, less the cost. Starts at month 0, with the cost alone.
   */
  ahead: Paise[];
  /** First month from which the borrower stays ahead for good, or null if never. */
  breakEvenMonth: number | null;
}

const repay = (principal: Paise, annualRatePct: number, months: number, emi?: Paise): Schedule =>
  buildSchedule({
    principal,
    annualRatePct,
    months,
    firstEmi: '2000-01',
    ...(emi === undefined ? {} : { emi }),
  });

/**
 * First month from which `a` never falls behind `b` again. Null if it ends behind, or if there is
 * no difference between them. Past its end, a list stays at its last value.
 */
export function leadsFrom(a: readonly Paise[], b: readonly Paise[] = []): number | null {
  const at = (list: readonly Paise[], i: number): Paise => list[i] ?? list.at(-1) ?? 0;
  const lead = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => at(a, i) - at(b, i));
  if (lead.every((x) => x === 0)) return null;
  // An offer with a longer tenure can lead for years and still end in a loss,
  // so only a lead that lasts to the end counts.
  const behind = lead.findLastIndex((x) => x < 0);
  return behind === lead.length - 1 ? null : behind + 1;
}

/** One offer of a new rate, against keeping the loan as it is. */
export function evaluateTransfer(input: TransferInput): TransferResult {
  const now = repay(input.outstanding, input.currentRatePct, input.monthsLeft);
  const next = repay(input.outstanding, input.newRatePct, input.newMonths);
  const ahead = [-input.cost];
  let running = -input.cost;
  for (let i = 0; i < Math.max(now.months, next.months); i++) {
    running += (now.rows[i]?.interest ?? 0) - (next.rows[i]?.interest ?? 0);
    ahead.push(running);
  }
  return {
    currentEmi: now.firstEmi,
    newEmi: next.firstEmi,
    currentMonths: now.months,
    newMonths: next.months,
    currentInterest: now.totalInterest,
    newInterest: next.totalInterest,
    netSaving: running,
    ahead,
    breakEvenMonth: leadsFrom(ahead),
  };
}

/**
 * The highest rate, to two decimals, at which your own lender saves you at least `target` after its
 * fee, with the time left unchanged. Null if even a loan without interest would not.
 */
export function rateToMatch(
  input: Pick<TransferInput, 'outstanding' | 'currentRatePct' | 'monthsLeft' | 'cost'>,
  target: Paise,
): number | null {
  const interest = (ratePct: number): Paise =>
    repay(input.outstanding, ratePct, input.monthsLeft).totalInterest;
  const most = interest(input.currentRatePct) - input.cost - target;
  if (most < 0) return null;
  // Both are in hundredths of a percent. No one asks for more than the rate they pay now.
  let enough = 0;
  let tooHigh = Math.floor(input.currentRatePct * 100 + 1e-6) + 1;
  while (tooHigh - enough > 1) {
    const middle = Math.floor((enough + tooHigh) / 2);
    if (interest(middle / 100) <= most) enough = middle;
    else tooHigh = middle;
  }
  return enough / 100;
}

export interface LendersInput {
  outstanding: Paise;
  currentRatePct: number;
  monthsLeft: number;
  /** A lower rate from the lender you have now. The time left stays as it is. */
  own: { ratePct: number; cost: Paise };
  /** A new lender takes the loan over. */
  next: { ratePct: number; months: number; cost: Paise };
}

export interface LendersResult {
  /** Today's EMI. */
  emi: Paise;
  /** The time over which staying is worked out: what is left, or a shorter new tenure. */
  months: number;
  own: TransferResult;
  next: TransferResult;
  /** The offer that saves the most, or null if neither saves anything. */
  best: 'own' | 'next' | null;
  /** First month from which the best offer stays ahead of the other one. Null without a best one. */
  leadFrom: number | null;
  /** What moving would save over `months`. The same as next.netSaving unless the tenure is longer. */
  sameTenureSaving: Paise;
  /** The rate at which your own lender saves as much as that. Null if moving saves nothing. */
  matchPct: number | null;
  /**
   * What the best offer does if you go on paying today's EMI: the loan ends after `months`, and
   * `saving` is what that saves on top. Null if the best offer does not lower the EMI.
   */
  sameEmi: { months: number; saving: Paise } | null;
}

/** Going on with today's EMI at a new rate, against the `usual` way to repay at that rate. */
function keepEmi(emi: Paise, usual: Schedule): LendersResult['sameEmi'] {
  const [first] = usual.rows;
  if (!first || emi <= usual.firstEmi) return null;
  const { opening, annualRatePct } = first;
  const kept = repay(opening, annualRatePct, monthsFor(opening, annualRatePct, emi), emi);
  return { months: kept.months, saving: usual.totalInterest - kept.totalInterest };
}

/** Staying as you are, a lower rate from your own lender, and a new lender, side by side. */
export function compareLenders(input: LendersInput): LendersResult {
  const { outstanding, currentRatePct, own, next } = input;
  // Repaying sooner saves interest with any lender, so it does not count as a gain from an offer.
  const months = Math.min(input.monthsLeft, next.months);
  const evaluate = (newRatePct: number, newMonths: number, cost: Paise): TransferResult =>
    evaluateTransfer({
      outstanding,
      currentRatePct,
      monthsLeft: months,
      newRatePct,
      newMonths,
      cost,
    });
  const stay = evaluate(own.ratePct, months, own.cost);
  const move = evaluate(next.ratePct, next.months, next.cost);
  const { netSaving: sameTenureSaving } =
    next.months === months ? move : evaluate(next.ratePct, months, next.cost);
  const best =
    move.netSaving > Math.max(0, stay.netSaving) ? 'next' : stay.netSaving > 0 ? 'own' : null;
  const usual =
    best === 'next'
      ? repay(outstanding, next.ratePct, next.months)
      : repay(outstanding, own.ratePct, months);
  const emi = repay(outstanding, currentRatePct, input.monthsLeft).firstEmi;
  return {
    emi,
    months,
    own: stay,
    next: move,
    best,
    leadFrom:
      best &&
      (best === 'own' ? leadsFrom(stay.ahead, move.ahead) : leadsFrom(move.ahead, stay.ahead)),
    sameTenureSaving,
    matchPct:
      sameTenureSaving > 0
        ? rateToMatch(
            { outstanding, currentRatePct, monthsLeft: months, cost: own.cost },
            sameTenureSaving,
          )
        : null,
    sameEmi: best && keepEmi(emi, usual),
  };
}
