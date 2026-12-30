import { financialYear } from './calendar.ts';
import type { Paise } from './money.ts';

/** Yearly limits per owner. Sections are from the Income-tax Act, 2025, with the 1961 Act's in brackets. */
export const TAX_LIMITS = {
  /** Interest on a home you live in. Section 22(2) (24(b)). */
  interest: 2_00_000_00,
  /** The same, if the home took more than five years to complete. */
  interestLate: 30_000_00,
  /** Principal. Section 123 (80C). Shared with EPF, PPF, ELSS and life insurance. */
  principal: 1_50_000_00,
  /** Loss from a rented-out home that can reduce other income. Section 109 (71(3A)). */
  lossSetOff: 2_00_000_00,
  /** Years for which the rest of that loss can be used against rent. Section 110 (71B). */
  lossYears: 8,
  /** Flat deduction from rent for repairs, in percent. Section 22(1)(a) (24(a)). */
  repairsPct: 30,
} as const;

export interface TaxOwner {
  /** Share of the home and of the loan, in percent. */
  sharePct: number;
  regime: 'old' | 'new';
  /** Marginal rate including cess, such as 31.2. */
  marginalRatePct: number;
  /** Part of the section 123 limit already used by other savings. */
  otherSection123: Paise;
}

export interface TaxHome {
  /** Monthly rent, or null for a home you live in. */
  rent: Paise | null;
  /** Municipal tax a year, paid by the owner. Matters only if the home is rented out. */
  municipalTax: Paise;
  /** Month the home was completed, 'YYYY-MM', or null if it was ready before the loan began. */
  completed: string | null;
}

export interface TaxRow {
  date: string;
  interest: Paise;
  principal: Paise;
  prepayment: Paise;
}

export interface TaxYear {
  startYear: number;
  interestPaid: Paise;
  principalPaid: Paise;
  /** Interest that reduces taxable income this year, over all owners, with any loss brought forward. */
  interestDeduction: Paise;
  principalDeduction: Paise;
  taxSaved: Paise;
}

interface YearTotals {
  interest: Paise;
  principal: Paise;
  /** Months with an instalment in which the home was complete. */
  readyMonths: number;
}

function totalsByYear(rows: readonly TaxRow[], completed: string | null): Map<number, YearTotals> {
  const years = new Map<number, YearTotals>();
  for (const row of rows) {
    const year = financialYear(row.date);
    const entry = years.get(year) ?? { interest: 0, principal: 0, readyMonths: 0 };
    entry.interest += row.interest;
    // A prepayment repays principal, so it counts towards the same limit.
    entry.principal += row.principal + row.prepayment;
    if (completed === null || row.date >= completed) entry.readyMonths += 1;
    years.set(year, entry);
  }
  return years;
}

/**
 * Tax the loan saves in each financial year: the tax due with no loan less the tax due with it.
 *
 * - Interest paid in the years before the year of completion is claimed in five equal parts,
 *   starting in that year. Principal repaid before that year gets no deduction.
 * - Under the new regime, a home you live in gets nothing, and interest on a rented home can
 *   cancel its rent but no other income. Any loss beyond that is treated as lost.
 */
export function taxByYear(
  rows: readonly TaxRow[],
  owners: readonly TaxOwner[],
  home: TaxHome,
): TaxYear[] {
  const years = [...totalsByYear(rows, home.completed)].sort(([a], [b]) => a - b);
  const firstYear = years[0]?.[0] ?? 0;
  const readyYear = home.completed === null ? firstYear : financialYear(home.completed);
  const earlierInterest = years
    .filter(([year]) => year < readyYear)
    .reduce((t, [, y]) => t + y.interest, 0);
  const interestCap = readyYear - firstYear > 5 ? TAX_LIMITS.interestLate : TAX_LIMITS.interest;

  const result: TaxYear[] = years.map(([startYear, y]) => ({
    startYear,
    interestPaid: y.interest,
    principalPaid: y.principal,
    interestDeduction: 0,
    principalDeduction: 0,
    taxSaved: 0,
  }));

  for (const owner of owners) {
    const share = owner.sharePct / 100;
    const old = owner.regime === 'old';
    const room = old ? Math.max(0, TAX_LIMITS.principal - owner.otherSection123) : 0;
    let losses: { year: number; amount: Paise }[] = [];

    years.forEach(([year, y], i) => {
      const out = result[i];
      if (!out || year < readyYear) return;
      const fifth = year < readyYear + 5 ? earlierInterest / 5 : 0;
      const interest = (y.interest + fifth) * share;
      let deduction = 0;

      if (home.rent === null) {
        deduction = old ? Math.min(interest, interestCap) : 0;
      } else {
        const netRent =
          Math.max(0, home.rent * y.readyMonths - (home.municipalTax * y.readyMonths) / 12) * share;
        const taxableRent = netRent * (1 - TAX_LIMITS.repairsPct / 100);
        deduction = Math.min(interest, taxableRent);
        if (old) {
          let rentLeft = taxableRent - deduction;
          losses = losses.filter((l) => year - l.year <= TAX_LIMITS.lossYears);
          for (const loss of losses) {
            const used = Math.min(loss.amount, rentLeft);
            loss.amount -= used;
            rentLeft -= used;
            deduction += used;
          }
          const loss = interest - Math.min(interest, taxableRent);
          const setOff = Math.min(loss, TAX_LIMITS.lossSetOff);
          deduction += setOff;
          if (loss > setOff) losses.push({ year, amount: loss - setOff });
        }
      }

      const principalDeduction = Math.min(y.principal * share, room);
      out.interestDeduction += Math.round(deduction);
      out.principalDeduction += Math.round(principalDeduction);
      out.taxSaved += Math.round(((deduction + principalDeduction) * owner.marginalRatePct) / 100);
    });
  }
  return result;
}
