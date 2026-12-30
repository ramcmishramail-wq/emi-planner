import { principalFor } from './emi.ts';
import { percentOf, type Paise } from './money.ts';

export interface LtvSlab {
  /** Largest loan in the slab. */
  upTo: Paise;
  maxLtvPct: number;
}

const LAKH = 100_000_00;

/** RBI ceilings on a housing loan as a share of the property's value, by loan size. */
export const HOME_LOAN_LTV: readonly LtvSlab[] = [
  { upTo: 30 * LAKH, maxLtvPct: 90 },
  { upTo: 75 * LAKH, maxLtvPct: 80 },
  { upTo: Infinity, maxLtvPct: 75 },
];

/** Largest home loan a bank may give on a property of this value. */
export const maxHomeLoan = (price: Paise): Paise =>
  Math.max(...HOME_LOAN_LTV.map((slab) => Math.min(slab.upTo, percentOf(price, slab.maxLtvPct))));

export interface AffordInput {
  monthlyIncome: Paise;
  existingEmis: Paise;
  /** Share of income a lender lets all EMIs take, in percent (FOIR). */
  foirPct: number;
  ratePct: number;
  months: number;
  savings: Paise;
  /** Stamp duty and registration as a percent of price. Paid from savings, not the loan. */
  dutyPct: number;
}

export type Limit = 'income' | 'savings';

export interface AffordResult {
  maxEmi: Paise;
  /** Loan the income supports, before looking at savings. */
  incomeLoan: Paise;
  loan: Paise;
  price: Paise;
  downPayment: Paise;
  duty: Paise;
  limitedBy: Limit;
}

/**
 * Highest price reachable from both ends: the loan is capped by income and by
 * the LTV slab, and savings must cover the down payment and the duty.
 *
 * With price = (savings + loan) / (1 + duty) and loan <= ltv x price, each slab gives
 * loan <= ltv x savings / (1 + duty - ltv). A slab only counts if its answer falls inside it.
 */
export function affordability(
  input: AffordInput,
  slabs: readonly LtvSlab[] = HOME_LOAN_LTV,
): AffordResult {
  const maxEmi = Math.max(
    0,
    Math.floor((input.monthlyIncome * input.foirPct) / 100) - input.existingEmis,
  );
  const incomeLoan = principalFor(maxEmi, input.ratePct, input.months);
  const duty = input.dutyPct / 100;

  let loan = 0;
  let floor = 0;
  for (const slab of slabs) {
    const ltv = slab.maxLtvPct / 100;
    const bySavings = Math.floor((ltv * input.savings) / (1 + duty - ltv));
    const best = Math.min(slab.upTo, incomeLoan, bySavings);
    if (best > floor) loan = best;
    floor = slab.upTo;
  }
  const price = Math.floor((input.savings + loan) / (1 + duty));
  return {
    maxEmi,
    incomeLoan,
    loan,
    price,
    downPayment: price - loan,
    duty: input.savings + loan - price,
    limitedBy: loan < incomeLoan ? 'savings' : 'income',
  };
}
