/**
 * All engine amounts are whole paise. Integer arithmetic means the principal
 * column of a schedule adds up to the loan exactly, with no drift after 360 rows.
 */
export type Paise = number;

export const toPaise = (rupees: number): Paise => Math.round(rupees * 100);
export const toRupees = (paise: Paise): number => paise / 100;

/** Round up to a whole rupee, as lenders do for an EMI, so a loan never overruns its tenure. */
export const ceilToRupee = (paise: number): Paise => Math.ceil(paise / 100 - 1e-9) * 100;

/** One month's interest on a reducing balance: balance x annual rate / 12. */
export const monthlyInterest = (balance: Paise, annualRatePct: number): Paise =>
  Math.round((balance * annualRatePct) / 1200);
