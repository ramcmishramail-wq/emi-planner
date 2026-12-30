import {
  addMonths,
  isMonth,
  monthsBetween,
  toPaise,
  type Adjust,
  type Loan,
  type PlanOptions,
  type RateBasis,
} from '../engine/index.ts';

/** Everything the user can type, in rupees, percent and 'YYYY-MM'. */
export interface PlannerState {
  loan: { amount: number; ratePct: number; months: number; firstEmi: string; fixedRate: boolean };
  chargePct: number;
  stepUpPct: number;
  prepayments: { amount: number; from: string; everyMonths: number; adjust: Adjust }[];
  rateChanges: { from: string; ratePct: number; adjust: Adjust }[];
  returnPct: number;
  tax: { regime: 'old' | 'new'; ratePct: number; other: number };
  compare: { amount: number; offers: OfferState[] };
  transfer: {
    outstanding: number;
    currentRatePct: number;
    monthsLeft: number;
    newRatePct: number;
    newMonths: number;
    cost: number;
  };
  afford: {
    income: number;
    existingEmis: number;
    foirPct: number;
    ratePct: number;
    months: number;
    savings: number;
    dutyPct: number;
  };
}

export interface OfferState {
  name: string;
  ratePct: number;
  basis: RateBasis;
  months: number;
  feePct: number;
  feeFlat: number;
}

/** GST on lenders' processing fees. */
export const GST_PCT = 18;

export const LIMITS = {
  amount: { min: 1_000, max: 100_00_00_000 },
  money: { min: 0, max: 100_00_00_000 },
  rate: { min: 0, max: 60 },
  months: { min: 1, max: 480 },
  pct: { min: 0, max: 100 },
  chargePct: { min: 0, max: 10 },
  stepUpPct: { min: 0, max: 50 },
  dutyPct: { min: 0, max: 20 },
  returnPct: { min: 0, max: 40 },
} as const;

const MAX_LIST = 12;
export const MAX_OFFERS = 4;

/** `today` is passed in so that tests don't depend on the date. */
export function defaultState(today: Date): PlannerState {
  const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const firstEmi = addMonths(thisMonth, 1);
  return {
    loan: { amount: 50_00_000, ratePct: 8.5, months: 240, firstEmi, fixedRate: false },
    chargePct: 0,
    stepUpPct: 0,
    prepayments: [
      { amount: 1_00_000, from: addMonths(firstEmi, 11), everyMonths: 12, adjust: 'tenure' },
    ],
    rateChanges: [],
    returnPct: 7,
    tax: { regime: 'new', ratePct: 31.2, other: 50_000 },
    compare: {
      amount: 5_00_000,
      offers: [
        { name: 'Bank', ratePct: 11.5, basis: 'reducing', months: 48, feePct: 1, feeFlat: 0 },
        { name: 'Dealer', ratePct: 7.5, basis: 'flat', months: 48, feePct: 0, feeFlat: 2_500 },
      ],
    },
    transfer: {
      outstanding: 40_00_000,
      currentRatePct: 9.25,
      monthsLeft: 180,
      newRatePct: 8.5,
      newMonths: 180,
      cost: 35_000,
    },
    afford: {
      income: 1_20_000,
      existingEmis: 0,
      foirPct: 50,
      ratePct: 8.5,
      months: 240,
      savings: 20_00_000,
      dutyPct: 7,
    },
  };
}

type Bounds = { min: number; max: number };
type Bag = Record<string, unknown>;

const bag = (value: unknown): Bag =>
  typeof value === 'object' && value !== null ? (value as Bag) : {};
const num = (value: unknown, { min, max }: Bounds, fallback: number): number =>
  typeof value === 'number' && value >= min && value <= max ? value : fallback;
const int = (value: unknown, bounds: Bounds, fallback: number): number =>
  Number.isInteger(value) ? num(value, bounds, fallback) : fallback;
const month = (value: unknown, fallback: string): string =>
  typeof value === 'string' && isMonth(value) ? value : fallback;
const adjust = (value: unknown): Adjust => (value === 'emi' ? 'emi' : 'tenure');
const list = (value: unknown, max: number): Bag[] | null =>
  Array.isArray(value) ? value.slice(0, max).map(bag) : null;

/**
 * Rebuilds a state from untrusted data: a shared link, or storage written by an
 * older version. Any field that is missing or out of range falls back to its default.
 */
export function sanitize(value: unknown, defaults: PlannerState): PlannerState {
  const s = bag(value);
  const loan = bag(s.loan);
  const tax = bag(s.tax);
  const compare = bag(s.compare);
  const transfer = bag(s.transfer);
  const afford = bag(s.afford);
  const d = defaults;
  const firstEmi = month(loan.firstEmi, d.loan.firstEmi);
  const offers = list(compare.offers, MAX_OFFERS)?.map((o, i) => ({
    name: typeof o.name === 'string' ? o.name.slice(0, 40) : `Offer ${i + 1}`,
    ratePct: num(o.ratePct, LIMITS.rate, 10),
    basis: o.basis === 'flat' ? ('flat' as const) : ('reducing' as const),
    months: int(o.months, LIMITS.months, 48),
    feePct: num(o.feePct, LIMITS.chargePct, 0),
    feeFlat: num(o.feeFlat, LIMITS.money, 0),
  }));
  return {
    loan: {
      amount: num(loan.amount, LIMITS.amount, d.loan.amount),
      ratePct: num(loan.ratePct, LIMITS.rate, d.loan.ratePct),
      months: int(loan.months, LIMITS.months, d.loan.months),
      firstEmi,
      fixedRate: loan.fixedRate === true,
    },
    chargePct: num(s.chargePct, LIMITS.chargePct, d.chargePct),
    stepUpPct: num(s.stepUpPct, LIMITS.stepUpPct, d.stepUpPct),
    prepayments:
      list(s.prepayments, MAX_LIST)?.map((p) => ({
        amount: num(p.amount, LIMITS.money, 0),
        from: month(p.from, firstEmi),
        everyMonths: p.everyMonths === 1 || p.everyMonths === 12 ? p.everyMonths : 0,
        adjust: adjust(p.adjust),
      })) ?? d.prepayments,
    rateChanges:
      list(s.rateChanges, MAX_LIST)?.map((c) => ({
        from: month(c.from, firstEmi),
        ratePct: num(c.ratePct, LIMITS.rate, d.loan.ratePct),
        adjust: adjust(c.adjust),
      })) ?? d.rateChanges,
    returnPct: num(s.returnPct, LIMITS.returnPct, d.returnPct),
    tax: {
      regime: tax.regime === 'old' ? 'old' : 'new',
      ratePct: num(tax.ratePct, LIMITS.pct, d.tax.ratePct),
      other: num(tax.other, LIMITS.money, d.tax.other),
    },
    compare: {
      amount: num(compare.amount, LIMITS.amount, d.compare.amount),
      offers: offers?.length ? offers : d.compare.offers,
    },
    transfer: {
      outstanding: num(transfer.outstanding, LIMITS.amount, d.transfer.outstanding),
      currentRatePct: num(transfer.currentRatePct, LIMITS.rate, d.transfer.currentRatePct),
      monthsLeft: int(transfer.monthsLeft, LIMITS.months, d.transfer.monthsLeft),
      newRatePct: num(transfer.newRatePct, LIMITS.rate, d.transfer.newRatePct),
      newMonths: int(transfer.newMonths, LIMITS.months, d.transfer.newMonths),
      cost: num(transfer.cost, LIMITS.money, d.transfer.cost),
    },
    afford: {
      income: num(afford.income, LIMITS.money, d.afford.income),
      existingEmis: num(afford.existingEmis, LIMITS.money, d.afford.existingEmis),
      foirPct: num(afford.foirPct, LIMITS.pct, d.afford.foirPct),
      ratePct: num(afford.ratePct, LIMITS.rate, d.afford.ratePct),
      months: int(afford.months, LIMITS.months, d.afford.months),
      savings: num(afford.savings, LIMITS.money, d.afford.savings),
      dutyPct: num(afford.dutyPct, LIMITS.dutyPct, d.afford.dutyPct),
    },
  };
}

/** The state as URL-safe text. It goes after the #, which browsers never send to a server. */
export function encodeState(state: PlannerState): string {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export function decodeState(text: string, defaults: PlannerState): PlannerState | null {
  try {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return sanitize(JSON.parse(new TextDecoder().decode(bytes)), defaults);
  } catch {
    return null;
  }
}

/** Turns the typed values into engine input. `baseline` is the same loan with nothing extra paid. */
export function toEngine(state: PlannerState): {
  loan: Loan;
  baseline: PlanOptions;
  plan: PlanOptions;
} {
  const { loan } = state;
  // A date before the first EMI counts as the first EMI.
  const at = (from: string): number => Math.max(1, monthsBetween(loan.firstEmi, from) + 1);
  const baseline: PlanOptions = {
    rateChanges: state.rateChanges
      .map((c) => ({ month: at(c.from), annualRatePct: c.ratePct, adjust: c.adjust }))
      .sort((a, b) => a.month - b.month),
  };
  return {
    loan: {
      principal: toPaise(loan.amount),
      annualRatePct: loan.ratePct,
      months: loan.months,
      firstEmi: loan.firstEmi,
    },
    baseline,
    plan: {
      ...baseline,
      prepayments: state.prepayments.map((p) => ({
        amount: toPaise(p.amount),
        month: at(p.from),
        everyMonths: p.everyMonths,
        adjust: p.adjust,
      })),
      annualStepUpPct: state.stepUpPct,
      prepaymentChargePct: loan.fixedRate ? state.chargePct : 0,
    },
  };
}
