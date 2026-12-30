import { ceilToRupee, type Paise } from './money.ts';

/** Exact, unrounded instalment that repays `principal` over `months`. */
export function rawEmi(principal: number, annualRatePct: number, months: number): number {
  if (!(months >= 1)) throw new RangeError('months must be at least 1');
  if (annualRatePct < 0) throw new RangeError('rate cannot be negative');
  const r = annualRatePct / 1200;
  if (r === 0) return principal / months;
  // expm1/log1p keep precision when the rate is close to zero.
  return (principal * r) / -Math.expm1(-months * Math.log1p(r));
}

/** Instalment as a lender quotes it: rounded up to the next rupee. */
export const emiFor = (principal: Paise, annualRatePct: number, months: number): Paise =>
  ceilToRupee(rawEmi(principal, annualRatePct, months));

/** Largest loan that `emi` can repay over `months`. */
export function principalFor(emi: Paise, annualRatePct: number, months: number): Paise {
  const r = annualRatePct / 1200;
  if (r === 0) return Math.floor(emi * months);
  return Math.floor((emi * -Math.expm1(-months * Math.log1p(r))) / r);
}

/**
 * Whole months needed to repay `principal` at `emi`.
 * Infinity means the EMI does not even cover the interest (negative amortisation).
 */
export function monthsFor(principal: Paise, annualRatePct: number, emi: Paise): number {
  if (principal <= 0) return 0;
  if (emi <= 0) return Infinity;
  const r = annualRatePct / 1200;
  if (r === 0) return Math.ceil(principal / emi - 1e-9);
  const share = (principal * r) / emi;
  if (share >= 1) return Infinity;
  // The tolerance stops a few paise of rounding from adding a whole extra month.
  return Math.max(1, Math.ceil(-Math.log1p(-share) / Math.log1p(r) - 1e-4));
}
