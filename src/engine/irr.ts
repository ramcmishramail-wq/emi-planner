/**
 * Search range for a monthly rate, as a fraction. The lower end must not be much closer to -1:
 * cash flows are divided by (1 + r) once a month, and over 40 years that would overflow.
 */
const LOWEST = -0.5;
const HIGHEST = 10;

/**
 * Monthly internal rate of return by bisection: slower than Newton's method,
 * but it cannot diverge. Returns null when no rate in the range fits.
 */
export function monthlyIrr(flows: readonly number[]): number | null {
  const npv = (r: number): number => {
    let total = 0;
    for (let i = flows.length - 1; i >= 0; i--) total = total / (1 + r) + (flows[i] ?? 0);
    return total;
  };
  let low = LOWEST;
  let high = HIGHEST;
  const atLow = npv(low);
  const atHigh = npv(high);
  if (!Number.isFinite(atLow) || atLow === 0 || Math.sign(atLow) === Math.sign(atHigh)) return null;
  for (let i = 0; i < 200 && high - low > 1e-13; i++) {
    const mid = (low + high) / 2;
    if (Math.sign(npv(mid)) === Math.sign(atLow)) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/**
 * Annual percentage rate as the RBI's Key Facts Statement works it out: the
 * reducing-balance rate at which the instalments repay the amount received
 * after fees. It is the monthly rate x 12, not compounded.
 */
export function aprPct(netDisbursed: number, instalments: readonly number[]): number | null {
  const monthly = monthlyIrr([netDisbursed, ...instalments.map((x) => -x)]);
  return monthly === null ? null : monthly * 1200;
}

/** Monthly rate that makes money grow by `annualPct` in a year, as funds quote their returns. */
export const monthlyGrowth = (annualPct: number): number => (1 + annualPct / 100) ** (1 / 12) - 1;

/** The growth in a year that a monthly rate adds up to. A loan at 8.5% costs 8.84% this way. */
export const yearlyGrowthPct = (monthly: number): number => ((1 + monthly) ** 12 - 1) * 100;
