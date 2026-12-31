/**
 * All engine amounts are whole paise. Integer arithmetic means the principal
 * column of a schedule adds up to the loan exactly, with no drift after 360 rows.
 */
export type Paise = number;

export const toPaise = (rupees: number): Paise => Math.round(rupees * 100);
export const toRupees = (paise: Paise): number => paise / 100;

/** The nearest paisa. A hair below zero would round to minus zero, so this adds zero to it. */
export const nearest = (paise: number): Paise => Math.round(paise) + 0;

/** Round up to a whole rupee, as lenders do for an EMI, so a loan never overruns its tenure. */
export const ceilToRupee = (paise: number): Paise => Math.ceil(paise / 100 - 1e-9) * 100;

/** Percentages are used to four decimals, so that shares can be worked out in whole numbers. */
const SCALE = 10_000;

/**
 * amount x pct / divisor, to the nearest paisa, with an exact half rounded up.
 *
 * A rate such as 37.8 has no exact binary form, so multiplying by it directly can round an exact
 * half paisa the wrong way. Splitting the amount keeps every product small enough to be exact.
 */
function scaled(amount: Paise, pct: number, divisor: number): Paise {
  const rate = Math.round(pct * SCALE);
  const unit = divisor * SCALE;
  const whole = Math.floor(amount / unit);
  return whole * rate + Math.round(((amount - whole * unit) * rate) / unit);
}

export const percentOf = (amount: Paise, pct: number): Paise => scaled(amount, pct, 100);

/** One month's interest on a reducing balance: balance x annual rate / 12. */
export const monthlyInterest = (balance: Paise, annualRatePct: number): Paise =>
  scaled(balance, annualRatePct, 1200);
