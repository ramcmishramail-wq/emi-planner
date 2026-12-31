import { rawEmi } from './emi.ts';
import { monthlyIrr, yearlyGrowthPct } from './irr.ts';
import { toPaise, type Paise } from './money.ts';
import { buildSchedule, outflow, type Adjust, type Prepayment, type Schedule } from './schedule.ts';

/** The government's home loan subsidy, as the guidelines of PMAY-U 2.0 set it. */
export const SUBSIDY = {
  /** The most a family may earn in a year, borrow, and pay for the home. */
  income: toPaise(9_00_000),
  principal: toPaise(25_00_000),
  price: toPaise(35_00_000),
  /** The largest carpet area, in square metres. */
  area: 120,
  /** The loan has to run for longer than this. */
  months: 60,
  /** It is paid in so many yearly parts, and this is the most that one can be. */
  payments: 5,
  payment: toPaise(36_000),
  /** What a loan needs to get that much. A bigger or a longer one does not get more. */
  fullLoan: toPaise(8_00_000),
  fullMonths: 144,
  /** A loan that closes before this EMI has to give everything back. */
  lockedFor: 60,
} as const;

/** What decides whether a family can get the subsidy. */
export interface SubsidyClaim {
  /** Of the whole family, in a year. */
  income: Paise;
  principal: Paise;
  price: Paise;
  area: number;
  months: number;
  /** Someone in the family owns a pucca house, anywhere in India. */
  ownsHouse: boolean;
  /** Someone in it got a house from a government scheme in the last 20 years. */
  hadHelp: boolean;
}

const MET: { [Rule in keyof SubsidyClaim]: (value: SubsidyClaim[Rule]) => boolean } = {
  income: (income) => income <= SUBSIDY.income,
  principal: (principal) => principal <= SUBSIDY.principal,
  price: (price) => price <= SUBSIDY.price,
  area: (area) => area <= SUBSIDY.area,
  months: (months) => months > SUBSIDY.months,
  ownsHouse: (owns) => !owns,
  hadHelp: (had) => !had,
};

/** Whether a claim meets one rule of the scheme. */
export const meetsRule = <Rule extends keyof SubsidyClaim>(
  claim: SubsidyClaim,
  rule: Rule,
): boolean => MET[rule](claim[rule]);

export const SUBSIDY_RULES = Object.keys(MET) as (keyof SubsidyClaim)[];

/** Each payment of the government. A smaller or a shorter loan gets less, without the paise. */
export function subsidyPayment(principal: Paise, months: number): Paise {
  const { payment, fullLoan, fullMonths } = SUBSIDY;
  const share = Math.min(principal, fullLoan) * Math.min(months, fullMonths);
  return Math.floor(((payment / 100) * share) / (fullLoan * fullMonths)) * 100;
}

/** What the interest on a loan is worth on its first day, with each month's part discounted. */
export function interestToday(
  principal: Paise,
  ratePct: number,
  months: number,
  discountPct: number,
): number {
  const emi = rawEmi(principal, ratePct, months);
  let [owed, value] = [principal, 0];
  for (let month = 1; month <= months; month++) {
    const interest = (owed * ratePct) / 1200;
    value += interest / (1 + discountPct / 1200) ** month;
    owed += interest - emi;
  }
  return value;
}

/**
 * The whole subsidy, if it were worked out like its ceiling: 4% interest at its value on the first
 * day, and a fifth more because it is paid over five years.
 */
export function subsidyByValue(principal: Paise, months: number): Paise {
  const { payment, payments, fullLoan, fullMonths } = SUBSIDY;
  const [loan, time] = [Math.min(principal, fullLoan), Math.min(months, fullMonths)];
  return Math.min(payment * payments, Math.round(1.2 * interestToday(loan, 4, time, 8.5)));
}

export interface SubsidisedLoan {
  principal: Paise;
  annualRatePct: number;
  months: number;
  /** The government's first payment comes with this EMI, and the others every 12 EMIs after it. */
  firstWith: number;
  /** What the borrower prepays with every 12th EMI, to finish sooner. */
  yearly: Paise;
}

export interface SubsidyPayment {
  /** It comes right after this EMI. */
  month: number;
  /** What is owed just before it. */
  owed: Paise;
  /** Whether that is more than half of the loan. If it is not, the payment is lost. */
  comes: boolean;
}

export interface Payout {
  payments: SubsidyPayment[];
  schedule: Schedule;
  /** What the government pays, unless the loan ends so soon that it takes it back. */
  subsidy: Paise;
  /** What the borrower pays, month by month. What has to be given back is in the last one. */
  spent: Paise[];
}

const ownPrepayments = ({ yearly }: SubsidisedLoan): Prepayment[] => [
  { amount: yearly, month: 12, everyMonths: 12, adjust: 'tenure' },
];

const scheduleOf = (loan: SubsidisedLoan, prepayments: readonly Prepayment[]): Schedule =>
  buildSchedule({ ...loan, firstEmi: '2000-01' }, { prepayments });

/** The same loan without help from the government. */
export const withoutSubsidy = (loan: SubsidisedLoan): Schedule =>
  scheduleOf(loan, ownPrepayments(loan));

/** Runs the loan with the government's payments, each of which lowers the EMI or the tenure. */
export function withSubsidy(loan: SubsidisedLoan, adjust: Adjust): Payout {
  const { principal, months, firstWith } = loan;
  const amount = subsidyPayment(principal, months);
  const prepayments = ownPrepayments(loan);
  const payments = Array.from({ length: SUBSIDY.payments }, (_, i): SubsidyPayment => {
    const month = firstWith + 12 * i;
    const owed = scheduleOf(loan, prepayments).rows[month - 1]?.closing ?? 0;
    const comes = owed * 2 > principal;
    if (comes) prepayments.push({ amount, month, everyMonths: 0, adjust });
    return { month, owed, comes };
  });
  const schedule = scheduleOf(loan, prepayments);
  const helped = new Set(payments.filter(({ comes }) => comes).map(({ month }) => month));
  const came = amount * helped.size;
  const takenBack = schedule.months < SUBSIDY.lockedFor;
  const spent = schedule.rows.map(
    (row) =>
      outflow(row) -
      (helped.has(row.month) ? amount : 0) +
      (takenBack && row.closing === 0 ? came : 0),
  );
  return { payments, schedule, subsidy: takenBack ? 0 : came, spent };
}

const STEP = toPaise(1_000);

/** The most that can be prepaid a year, in steps of ₹1,000, without losing any of the subsidy. */
export function mostToPrepay(loan: SubsidisedLoan, adjust: Adjust): Paise {
  const get = (steps: number): Paise =>
    withSubsidy({ ...loan, yearly: steps * STEP }, adjust).subsidy;
  const all = get(0);
  // Prepaying the whole loan after a year loses all of it.
  let [low, high] = [0, all > 0 ? Math.ceil(loan.principal / STEP) : 0];
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (get(middle) === all) low = middle;
    else high = middle;
  }
  return low * STEP;
}

/** The EMI after which nothing can be lost any more: five years are over, and all payments came. */
export const safeAfter = ({ payments }: Payout): number =>
  Math.max(SUBSIDY.lockedFor, payments.findLast(({ comes }) => comes)?.month ?? 0);

/**
 * Prepaying more than that loses a part of the subsidy. The other way is to prepay only what is
 * safe, to keep the rest in the bank, and to add it to the loan once nothing can be lost any more.
 * This is what savings have to earn in a year for that to do as well, or null if nothing is lost.
 */
export function returnToWait(loan: SubsidisedLoan, adjust: Adjust): number | null {
  const now = withSubsidy(loan, adjust);
  const later = withSubsidy({ ...loan, yearly: mostToPrepay(loan, adjust) }, adjust);
  if (now.subsidy >= later.subsidy) return null;
  const until = safeAfter(later);
  const owed = ({ schedule }: Payout): Paise => schedule.rows[until - 1]?.closing ?? 0;
  const gain = owed(later) - owed(now);
  const extra = Array.from(
    { length: until },
    (_, i) => (now.spent[i] ?? 0) - (later.spent[i] ?? 0),
  );
  // Even money under the mattress does better if more is put in than comes off the loan.
  if (extra.reduce((sum, amount) => sum + amount, 0) >= gain) return 0;
  const monthly = monthlyIrr(extra.map((amount, i) => (i === until - 1 ? gain : 0) - amount));
  return monthly === null ? null : yearlyGrowthPct(monthly);
}
