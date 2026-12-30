import { emiFor, rawEmi } from './emi.ts';
import { aprPct } from './irr.ts';
import { ceilToRupee, percentOf, type Paise } from './money.ts';
import { buildSchedule } from './schedule.ts';

/**
 * 'reducing' charges interest on what is still owed. 'flat' charges it on the
 * original loan for the whole tenure, so the quoted number looks far lower.
 */
export type RateBasis = 'reducing' | 'flat';

export interface Offer {
  ratePct: number;
  basis: RateBasis;
  months: number;
  /** Percent of the loan. */
  feePct: number;
  /** Fixed fees: legal, valuation, documentation, compulsory insurance. */
  feeFlat: Paise;
  /** GST on `feePct`, in percent. */
  gstPct: number;
}

export interface OfferResult {
  emi: Paise;
  totalInterest: Paise;
  fees: Paise;
  /** Interest and fees together: the full price of borrowing. */
  totalCost: Paise;
  /** Cost of the loan as one yearly rate, fees included. Null if it can't be computed. */
  aprPct: number | null;
}

export function evaluateOffer(principal: Paise, offer: Offer): OfferResult {
  const processing = percentOf(principal, offer.feePct);
  const fees = processing + percentOf(processing, offer.gstPct) + offer.feeFlat;
  let emi: Paise;
  let instalments: number[];
  if (offer.basis === 'flat') {
    const interest = (principal * offer.ratePct * offer.months) / 1200;
    emi = ceilToRupee((principal + interest) / offer.months);
    instalments = Array.from({ length: offer.months }, () => emi);
  } else {
    const schedule = buildSchedule({
      principal,
      annualRatePct: offer.ratePct,
      months: offer.months,
      firstEmi: '2000-01',
    });
    emi = emiFor(principal, offer.ratePct, offer.months);
    instalments = schedule.rows.map((row) => row.emi);
  }
  const totalInterest = instalments.reduce((a, b) => a + b, 0) - principal;
  return {
    emi,
    totalInterest,
    fees,
    totalCost: totalInterest + fees,
    aprPct: fees < principal ? aprPct(principal - fees, instalments) : null,
  };
}

/** Reducing-balance rate that produces the same instalment as a flat rate. */
export function flatToReducingPct(flatPct: number, months: number): number {
  if (flatPct <= 0) return 0;
  const emi = (1 + (flatPct * months) / 1200) / months;
  let low = 0;
  let high = 1200;
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2;
    if (rawEmi(1, mid, months) < emi) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
