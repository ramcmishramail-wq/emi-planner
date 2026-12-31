import {
  addMonths,
  announcedRates,
  dayNumber,
  emiFor,
  equalReleases,
  FINENESS,
  firstMargin,
  isMonth,
  likelyRate,
  LONGEST_BULLET,
  MINIMUMS,
  monthsBetween,
  monthsFor,
  percentOf,
  repoLinked,
  REPO_CHANGES,
  toPaise,
  type Adjust,
  type AgreedRate,
  type Carats,
  type CatchUp,
  type Charged,
  type ConstructionLoan,
  type Debt,
  type Deposit,
  type EducationLoan,
  type Gold,
  type GoldTerms,
  type GoldWay,
  type InsuredLoan,
  type LateCharges,
  type Loan,
  type MinimumId,
  type Need,
  type OtherLoans,
  type OwnLoan,
  type Paise,
  type Parking,
  type PlanOptions,
  type RateAdjust,
  type RateBasis,
  type RateOffers,
  type RefundRule,
  type RepoPeriod,
  type Shortfall,
  type SubsidisedLoan,
  type SubsidyClaim,
  type TaxHome,
  type TaxOwner,
  type StudyOptions,
} from '../engine/index.ts';

/** A loan and what the user means to do with it, in rupees, percent and 'YYYY-MM'. */
export interface LoanPlan {
  loan: {
    amount: number;
    ratePct: number;
    /** Time left. Not used while `emi` is set. */
    months: number;
    /** The EMI being paid, for a user who knows that and not the time left. */
    emi: number | null;
    firstEmi: string;
    fixedRate: boolean;
  };
  chargePct: number;
  stepUpPct: number;
  prepayments: { amount: number; from: string; everyMonths: number; adjust: Adjust }[];
  rateChanges: { from: string; ratePct: number; adjust: RateAdjust }[];
}

/** Everything the user can type. The plan on screen is spread over the top level. */
export interface PlannerState extends LoanPlan {
  /** Plans put aside to compare with the one on screen. */
  kept: LoanPlan[];
  /** Which stretch of RBI history to replay on the loan, and how it reaches the loan. */
  replay: { period: ReplayId; adjust: RateAdjust; resetEvery: number };
  /** Month by which the user wants to be debt-free. */
  goal: string;
  returnPct: number;
  tax: {
    rentedOut: boolean;
    rent: number;
    municipalTax: number;
    /** The first owner's share. A second owner has the rest. */
    sharePct: number;
    owners: OwnerState[];
  };
  debts: { extra: number; list: DebtState[] };
  build: {
    amount: number;
    ratePct: number;
    months: number;
    start: string;
    possession: string;
    stages: { from: string; sharePct: number }[];
  };
  /** The rate agreed for the loan whose bank statement is checked. The statement is never kept. */
  check: {
    follows: 'repo' | 'told';
    /** Margin over the repo rate. Null: as at the start of the statement. */
    marginPct: number | null;
    resetMonths: number;
    /** The first rate the lender told the user. Null: as at the start of the statement. */
    ratePct: number | null;
    changes: { from: string; ratePct: number }[];
  };
  compare: { amount: number; offers: OfferState[] };
  noCost: { price: number; cashPrice: number; months: number; ratePct: number; fee: number };
  education: {
    amount: number;
    ratePct: number;
    /** The month the course starts, and the lender first pays. */
    start: string;
    courseMonths: number;
    /** Months of the course between two payments by the lender. 0: it pays everything at the start. */
    payEvery: 0 | 6 | 12;
    /** Months after the course before the EMIs start. */
    breakMonths: number;
    months: number;
    adds: EducationLoan['adds'];
    help: EducationLoan['help'];
    /** What the borrower pays every month until the EMIs start. */
    monthly: number;
    /** Points off the rate for paying all interest until the EMIs, and whether the EMIs get it too. */
    cutPct: number;
    cutLasts: boolean;
    savingsPct: number;
    regime: 'old' | 'new';
    taxPct: number;
  };
  gold: {
    /** Of gold alone, in grams. */
    weight: number;
    carats: Carats;
    /** Of a gram of 24-carat gold. */
    price: number;
    amount: number;
    way: GoldWay;
    months: number;
    /** With interest or an EMI paid every month, and with nothing to pay until the end. */
    ratePct: number;
    endRatePct: number;
    fee: number;
    /** The lender's own limit, as a share of the value. */
    limitPct: number;
  };
  deposit: {
    /** Why the user thinks of breaking it. */
    goal: DepositGoal;
    amount: number;
    ratePct: number;
    /** How long it runs, and how many whole months of that are over. */
    months: number;
    held: number;
    /** The bank's rate for the months that are over, as it was on the day the deposit began. */
    heldPct: number;
    /** Whether the bank takes the lower of its two rates, or that one even if it is higher. */
    takes: 'lower' | 'held';
    penaltyPct: number;
    taxPct: number;
    /** What a new deposit pays for the months that are left. */
    newPct: number;
    /** The money needed, for how many months, and how it is paid back. */
    need: number;
    back: number;
    way: DepositWay;
    /** Whether the bank pays out a part of a deposit, and lets the rest go on. */
    partly: boolean;
    /** What the bank adds to the rate of the deposit for a loan on it. */
    overPct: number;
    /** A personal loan, and its fee before GST. */
    personalPct: number;
    feePct: number;
    /** The loan that could be repaid, and what the lender takes for that, with GST. */
    owed: number;
    loanPct: number;
    loanMonths: number;
    chargePct: number;
  };
  insurance: {
    amount: number;
    months: number;
    /** With the insurance that the bank sells. */
    ratePct: number;
    /** What the bank asks for it, once, with GST. */
    premium: number;
    /** How long it lasts. Null: as long as the loan. */
    coverMonths: number | null;
    refund: RefundRule;
    /** Points that the rate goes up by without the bank's insurance. */
    extraPct: number;
    /** What a term plan of the user's own costs a year. */
    yearly: number;
    /** The month after which the loan ends. */
    endsAfter: number;
  };
  fixed: {
    amount: number;
    months: number;
    /** The floating rate today, and the fixed one that is offered. */
    floatingPct: number;
    ratePct: number;
    /** For how long that rate is fixed. Null: as long as the loan runs. */
    fixedMonths: number | null;
    /** What the lender takes if the loan ends while its rate is fixed, before GST. */
    exitPct: number;
    /** The month after which the loan ends. */
    endsAfter: number;
  };
  transfer: {
    outstanding: number;
    currentRatePct: number;
    monthsLeft: number;
    /** A lower rate from the lender you have now, and what it charges for that. */
    ownRatePct: number;
    ownCost: number;
    newRatePct: number;
    /** Null: the time left on the loan you have. */
    newMonths: number | null;
    cost: number;
  };
  overdraft: {
    amount: number;
    months: number;
    /** Of an ordinary home loan, and of the one that savings can be parked in. */
    ratePct: number;
    overdraftPct: number;
    savings: number;
    /** What is added to the savings every month. */
    monthly: number;
    /** What savings earn in the bank, after tax. */
    returnPct: number;
    /** Savings to keep in the bank if an ordinary loan is prepaid with the rest. */
    reserve: number;
    /** After how long the ways are compared. */
    years: number;
  };
  subsidy: {
    /** What the whole family earns in a year. */
    income: number;
    price: number;
    /** Carpet area of the home, in square metres. */
    area: number;
    ownsHouse: boolean;
    hadHelp: boolean;
    amount: number;
    ratePct: number;
    months: number;
    /** The EMI with which the government's first payment comes. */
    firstWith: number;
    /** What its payments lower. */
    adjust: Adjust;
    /** What the user means to prepay every year. */
    yearly: number;
  };
  shortfall: {
    /** What the lender can take if the loan is not repaid. */
    security: Security;
    amount: number;
    ratePct: number;
    /** EMIs left. */
    months: number;
    /** Month of the first EMI for which money is short, and the day of the month it is due. */
    from: string;
    dueDay: number;
    /** For how many EMIs. */
    short: number;
    /** What can be paid a month meanwhile. */
    pay: number;
    savings: number;
    /** How the user means to catch up after a break. */
    catchUp: CatchUp;
    /** What the lender takes a year on what is overdue, and for every EMI that bounces. */
    latePct: number;
    bounce: number;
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
  rentBuy: {
    price: number;
    downPayment: number;
    dutyPct: number;
    ratePct: number;
    months: number;
    upkeep: number;
    rent: number;
    years: number;
    priceGrowthPct: number;
    costGrowthPct: number;
    returnPct: number;
    sellingPct: number;
    gainsTaxPct: number;
  };
}

export type Security = 'home' | 'vehicle' | 'nothing';
export type DepositGoal = 'money' | 'rate' | 'repay';
/** By the month, all at once, or out of the deposit when it ends. */
export type DepositWay = 'monthly' | 'once' | 'never';

export interface OwnerState {
  regime: 'old' | 'new';
  ratePct: number;
  other: number;
}

export interface DebtState {
  name: string;
  /** A credit card, not a loan. */
  card: boolean;
  balance: number;
  ratePct: number;
  payment: number;
  /** For a card on which only the minimum is paid: how that is worked out. */
  minimum: MinimumId | null;
}

export interface OfferState {
  name: string;
  ratePct: number;
  basis: RateBasis;
  months: number;
  feePct: number;
  feeFlat: number;
}

/** Stretches of RBI history that can be replayed on a loan. */
export const REPLAYS = {
  rise2005: { from: '2005-10', to: '2008-07' },
  rise2010: { from: '2010-03', to: '2011-10' },
  rise2022: { from: '2022-05', to: '2023-02' },
  cut2008: { from: '2008-10', to: '2009-04' },
  cut2019: { from: '2019-02', to: '2020-05' },
  cut2025: { from: '2025-02', to: '2025-12' },
  all: { from: '2004-04', to: REPO_CHANGES.at(-1)?.[0].slice(0, 7) ?? '2004-04' },
} satisfies Record<string, RepoPeriod>;
export type ReplayId = keyof typeof REPLAYS;
const isReplay = (value: unknown): value is ReplayId =>
  typeof value === 'string' && Object.hasOwn(REPLAYS, value);

/** GST on processing fees, and on the interest of a credit card. */
export const GST_PCT = 18;

const isMinimum = (value: unknown): value is MinimumId =>
  typeof value === 'number' && Object.hasOwn(MINIMUMS, value);
const isCarats = (value: unknown): value is Carats =>
  typeof value === 'number' && Object.hasOwn(FINENESS, value);

export const LIMITS = {
  amount: { min: 1_000, max: 100_00_00_000 },
  money: { min: 0, max: 100_00_00_000 },
  rate: { min: 0, max: 60 },
  months: { min: 1, max: 480 },
  instalments: { min: 1, max: 60 },
  pct: { min: 0, max: 100 },
  chargePct: { min: 0, max: 10 },
  extraPct: { min: 0, max: 10 },
  stepUpPct: { min: 0, max: 50 },
  dutyPct: { min: 0, max: 20 },
  returnPct: { min: 0, max: 40 },
  growthPct: { min: -20, max: 40 },
  years: { min: 1, max: 40 },
  courseMonths: { min: 1, max: 120 },
  breakMonths: { min: 0, max: 24 },
  grams: { min: 0.1, max: 5_000 },
  goldPrice: { min: 100, max: 1e5 },
  goldMonths: { min: 1, max: 60 },
  goldLimitPct: { min: 10, max: 85 },
  depositMonths: { min: 1, max: 120 },
  heldMonths: { min: 0, max: 119 },
  area: { min: 1, max: 10_000 },
  firstWith: { min: 1, max: 24 },
  dueDay: { min: 1, max: 28 },
  short: { min: 1, max: 24 },
} as const;

export const MAX_LIST = 12;
export const MAX_KEPT = 4;
/** Longest construction the planner models, in months. */
const MAX_BUILD = 120;
export const MAX_OFFERS = 4;

/** `today` is passed in so that tests don't depend on the date. */
export function defaultState(today: Date): PlannerState {
  const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const firstEmi = addMonths(thisMonth, 1);
  // Most courses in India start in July or August.
  const nextAugust = `${today.getFullYear() + (today.getMonth() > 7 ? 1 : 0)}-08`;
  return {
    loan: { amount: 50_00_000, ratePct: 8.5, months: 240, emi: null, firstEmi, fixedRate: false },
    chargePct: 0,
    stepUpPct: 0,
    prepayments: [
      { amount: 1_00_000, from: addMonths(firstEmi, 11), everyMonths: 12, adjust: 'tenure' },
    ],
    rateChanges: [],
    kept: [],
    replay: { period: 'rise2010', adjust: 'emi', resetEvery: 3 },
    goal: addMonths(firstEmi, 119),
    returnPct: 7,
    tax: {
      rentedOut: false,
      rent: 20_000,
      municipalTax: 5_000,
      sharePct: 50,
      owners: [{ regime: 'new', ratePct: 31.2, other: 50_000 }],
    },
    debts: {
      extra: 5_000,
      list: [
        {
          name: 'Credit card',
          card: true,
          balance: 80_000,
          ratePct: 42,
          payment: 5_000,
          minimum: 2,
        },
        {
          name: 'Personal loan',
          card: false,
          balance: 3_00_000,
          ratePct: 13,
          payment: 10_000,
          minimum: null,
        },
        {
          name: 'Bike loan',
          card: false,
          balance: 50_000,
          ratePct: 10,
          payment: 3_000,
          minimum: null,
        },
      ],
    },
    build: {
      amount: 50_00_000,
      ratePct: 8.5,
      months: 240,
      start: firstEmi,
      possession: addMonths(firstEmi, 29),
      stages: [
        { from: firstEmi, sharePct: 20 },
        { from: addMonths(firstEmi, 6), sharePct: 30 },
        { from: addMonths(firstEmi, 14), sharePct: 30 },
        { from: addMonths(firstEmi, 22), sharePct: 15 },
      ],
    },
    check: { follows: 'repo', marginPct: null, resetMonths: 3, ratePct: null, changes: [] },
    compare: {
      amount: 5_00_000,
      offers: [
        { name: 'Bank', ratePct: 11.5, basis: 'reducing', months: 48, feePct: 1, feeFlat: 0 },
        { name: 'Dealer', ratePct: 7.5, basis: 'flat', months: 48, feePct: 0, feeFlat: 2_500 },
      ],
    },
    noCost: { price: 60_000, cashPrice: 57_000, months: 6, ratePct: 15, fee: 199 },
    education: {
      amount: 12_00_000,
      ratePct: 9.5,
      start: nextAugust,
      courseMonths: 48,
      payEvery: 12,
      breakMonths: 12,
      months: 120,
      adds: 'once',
      help: 'none',
      monthly: 0,
      cutPct: 0,
      cutLasts: false,
      savingsPct: 6,
      regime: 'new',
      taxPct: 31.2,
    },
    gold: {
      weight: 25,
      carats: 22,
      price: 12_500,
      amount: 2_00_000,
      way: 'end',
      months: 12,
      ratePct: 10,
      endRatePct: 10,
      fee: 500,
      limitPct: 85,
    },
    deposit: {
      goal: 'money',
      amount: 8_00_000,
      ratePct: 6.3,
      months: 36,
      held: 18,
      heldPct: 6.25,
      takes: 'lower',
      penaltyPct: 1,
      taxPct: 31.2,
      newPct: 6.5,
      need: 3_00_000,
      back: 12,
      way: 'monthly',
      partly: true,
      overPct: 1,
      personalPct: 12,
      feePct: 2,
      owed: 50_00_000,
      loanPct: 8.5,
      loanMonths: 240,
      chargePct: 0,
    },
    insurance: {
      amount: 50_00_000,
      months: 240,
      ratePct: 8.5,
      premium: 1_50_000,
      coverMonths: null,
      refund: 'seventy',
      extraPct: 0,
      yearly: 9_400,
      endsAfter: 120,
    },
    fixed: {
      amount: 50_00_000,
      months: 240,
      floatingPct: 8.5,
      ratePct: 9.25,
      fixedMonths: 60,
      exitPct: 2,
      endsAfter: 60,
    },
    transfer: {
      outstanding: 40_00_000,
      currentRatePct: 9.25,
      monthsLeft: 180,
      ownRatePct: 8.75,
      ownCost: 5_900,
      newRatePct: 8.5,
      newMonths: null,
      cost: 35_000,
    },
    overdraft: {
      amount: 50_00_000,
      months: 240,
      ratePct: 8,
      overdraftPct: 8.5,
      savings: 5_00_000,
      monthly: 10_000,
      returnPct: 4.5,
      reserve: 2_00_000,
      years: 10,
    },
    subsidy: {
      income: 7_20_000,
      price: 30_00_000,
      area: 60,
      ownsHouse: false,
      hadHelp: false,
      amount: 20_00_000,
      ratePct: 8.5,
      months: 240,
      firstWith: 6,
      adjust: 'emi',
      yearly: 0,
    },
    shortfall: {
      security: 'home',
      amount: 50_00_000,
      ratePct: 8.5,
      months: 240,
      from: firstEmi,
      dueDay: 5,
      short: 6,
      pay: 20_000,
      savings: 50_000,
      catchUp: 'year',
      latePct: 5,
      bounce: 500,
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
    rentBuy: {
      price: 80_00_000,
      downPayment: 20_00_000,
      dutyPct: 7,
      ratePct: 8.5,
      months: 240,
      upkeep: 4_000,
      rent: 25_000,
      years: 10,
      priceGrowthPct: 5,
      costGrowthPct: 5,
      returnPct: 7,
      sellingPct: 2,
      gainsTaxPct: 13,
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
const rateAdjust = (value: unknown): RateAdjust => (value === 'both' ? 'both' : adjust(value));
const text = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value.slice(0, 40) : fallback;
const list = (value: unknown, max: number): Bag[] | null =>
  Array.isArray(value) ? value.slice(0, max).map(bag) : null;

function sanitizePlan(s: Bag, d: LoanPlan): LoanPlan {
  const loan = bag(s.loan);
  const firstEmi = month(loan.firstEmi, d.loan.firstEmi);
  return {
    loan: {
      amount: num(loan.amount, LIMITS.amount, d.loan.amount),
      ratePct: num(loan.ratePct, LIMITS.rate, d.loan.ratePct),
      months: int(loan.months, LIMITS.months, d.loan.months),
      emi: typeof loan.emi === 'number' ? num(loan.emi, LIMITS.money, 0) : null,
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
        adjust: rateAdjust(c.adjust),
      })) ?? d.rateChanges,
  };
}

function sanitizeTransfer(t: Bag, d: PlannerState['transfer']): PlannerState['transfer'] {
  const currentRatePct = num(t.currentRatePct, LIMITS.rate, d.currentRatePct);
  const monthsLeft = int(t.monthsLeft, LIMITS.months, d.monthsLeft);
  // Versions before 1.8 did not ask what your own lender offers, and no offer is made up here.
  // They also kept the new tenure apart from the time left when the two were the same.
  const old = typeof t.currentRatePct === 'number' && t.ownRatePct === undefined;
  const sameTenure = typeof t.newMonths !== 'number' || (old && t.newMonths === monthsLeft);
  return {
    outstanding: num(t.outstanding, LIMITS.amount, d.outstanding),
    currentRatePct,
    monthsLeft,
    ownRatePct: old ? currentRatePct : num(t.ownRatePct, LIMITS.rate, d.ownRatePct),
    ownCost: old ? 0 : num(t.ownCost, LIMITS.money, d.ownCost),
    newRatePct: num(t.newRatePct, LIMITS.rate, d.newRatePct),
    newMonths: sameTenure ? null : int(t.newMonths, LIMITS.months, monthsLeft),
    cost: num(t.cost, LIMITS.money, d.cost),
  };
}

function sanitizeEducation(e: Bag, d: PlannerState['education']): PlannerState['education'] {
  return {
    amount: num(e.amount, LIMITS.amount, d.amount),
    ratePct: num(e.ratePct, LIMITS.rate, d.ratePct),
    start: month(e.start, d.start),
    courseMonths: int(e.courseMonths, LIMITS.courseMonths, d.courseMonths),
    payEvery: e.payEvery === 0 || e.payEvery === 6 ? e.payEvery : 12,
    breakMonths: int(e.breakMonths, LIMITS.breakMonths, d.breakMonths),
    months: int(e.months, LIMITS.months, d.months),
    adds: e.adds === 'monthly' ? 'monthly' : 'once',
    help: e.help === 'part' || e.help === 'all' ? e.help : 'none',
    monthly: num(e.monthly, LIMITS.money, d.monthly),
    cutPct: num(e.cutPct, LIMITS.chargePct, d.cutPct),
    cutLasts: e.cutLasts === true,
    savingsPct: num(e.savingsPct, LIMITS.returnPct, d.savingsPct),
    regime: e.regime === 'old' ? 'old' : 'new',
    taxPct: num(e.taxPct, LIMITS.pct, d.taxPct),
  };
}

/** Longest that a gold loan can run, if it is repaid in this way. */
export const longestGold = (way: GoldWay): number =>
  way === 'end' ? LONGEST_BULLET : LIMITS.goldMonths.max;

function sanitizeGold(g: Bag, d: PlannerState['gold']): PlannerState['gold'] {
  const way = g.way === 'interest' || g.way === 'emi' ? g.way : 'end';
  return {
    weight: num(g.weight, LIMITS.grams, d.weight),
    carats: isCarats(g.carats) ? g.carats : d.carats,
    price: num(g.price, LIMITS.goldPrice, d.price),
    amount: num(g.amount, LIMITS.amount, d.amount),
    way,
    months: int(g.months, { min: 1, max: longestGold(way) }, d.months),
    ratePct: num(g.ratePct, LIMITS.rate, d.ratePct),
    endRatePct: num(g.endRatePct, LIMITS.rate, d.endRatePct),
    fee: num(g.fee, LIMITS.money, d.fee),
    limitPct: num(g.limitPct, LIMITS.goldLimitPct, d.limitPct),
  };
}

function sanitizeDeposit(f: Bag, d: PlannerState['deposit']): PlannerState['deposit'] {
  return {
    goal: f.goal === 'rate' || f.goal === 'repay' ? f.goal : d.goal,
    amount: num(f.amount, LIMITS.amount, d.amount),
    ratePct: num(f.ratePct, LIMITS.returnPct, d.ratePct),
    months: int(f.months, LIMITS.depositMonths, d.months),
    held: int(f.held, LIMITS.heldMonths, d.held),
    heldPct: num(f.heldPct, LIMITS.returnPct, d.heldPct),
    takes: f.takes === 'held' ? 'held' : 'lower',
    penaltyPct: num(f.penaltyPct, LIMITS.extraPct, d.penaltyPct),
    taxPct: num(f.taxPct, LIMITS.pct, d.taxPct),
    newPct: num(f.newPct, LIMITS.returnPct, d.newPct),
    need: num(f.need, LIMITS.amount, d.need),
    back: int(f.back, LIMITS.depositMonths, d.back),
    way: f.way === 'once' || f.way === 'never' ? f.way : d.way,
    partly: f.partly !== false,
    overPct: num(f.overPct, LIMITS.extraPct, d.overPct),
    personalPct: num(f.personalPct, LIMITS.rate, d.personalPct),
    feePct: num(f.feePct, LIMITS.chargePct, d.feePct),
    owed: num(f.owed, LIMITS.amount, d.owed),
    loanPct: num(f.loanPct, LIMITS.rate, d.loanPct),
    loanMonths: int(f.loanMonths, LIMITS.months, d.loanMonths),
    chargePct: num(f.chargePct, LIMITS.chargePct, d.chargePct),
  };
}

function sanitizeInsurance(i: Bag, d: PlannerState['insurance']): PlannerState['insurance'] {
  const months = int(i.months, LIMITS.months, d.months);
  return {
    amount: num(i.amount, LIMITS.amount, d.amount),
    months,
    ratePct: num(i.ratePct, LIMITS.rate, d.ratePct),
    premium: num(i.premium, LIMITS.money, d.premium),
    coverMonths:
      typeof i.coverMonths === 'number' ? int(i.coverMonths, LIMITS.months, months) : null,
    refund:
      i.refund === 'sixty' || i.refund === 'half' || i.refund === 'none' ? i.refund : d.refund,
    extraPct: num(i.extraPct, LIMITS.extraPct, d.extraPct),
    yearly: num(i.yearly, LIMITS.money, d.yearly),
    endsAfter: int(i.endsAfter, LIMITS.months, d.endsAfter),
  };
}

function sanitizeFixed(f: Bag, d: PlannerState['fixed']): PlannerState['fixed'] {
  return {
    amount: num(f.amount, LIMITS.amount, d.amount),
    months: int(f.months, LIMITS.months, d.months),
    floatingPct: num(f.floatingPct, LIMITS.rate, d.floatingPct),
    ratePct: num(f.ratePct, LIMITS.rate, d.ratePct),
    fixedMonths:
      f.fixedMonths === null ? null : int(f.fixedMonths, LIMITS.months, d.fixedMonths ?? 60),
    exitPct: num(f.exitPct, LIMITS.chargePct, d.exitPct),
    endsAfter: int(f.endsAfter, LIMITS.months, d.endsAfter),
  };
}

function sanitizeOverdraft(o: Bag, d: PlannerState['overdraft']): PlannerState['overdraft'] {
  return {
    amount: num(o.amount, LIMITS.amount, d.amount),
    months: int(o.months, LIMITS.months, d.months),
    ratePct: num(o.ratePct, LIMITS.rate, d.ratePct),
    overdraftPct: num(o.overdraftPct, LIMITS.rate, d.overdraftPct),
    savings: num(o.savings, LIMITS.money, d.savings),
    monthly: num(o.monthly, LIMITS.money, d.monthly),
    returnPct: num(o.returnPct, LIMITS.returnPct, d.returnPct),
    reserve: num(o.reserve, LIMITS.money, d.reserve),
    years: int(o.years, LIMITS.years, d.years),
  };
}

function sanitizeSubsidy(u: Bag, d: PlannerState['subsidy']): PlannerState['subsidy'] {
  return {
    income: num(u.income, LIMITS.money, d.income),
    price: num(u.price, LIMITS.money, d.price),
    area: num(u.area, LIMITS.area, d.area),
    ownsHouse: u.ownsHouse === true,
    hadHelp: u.hadHelp === true,
    amount: num(u.amount, LIMITS.amount, d.amount),
    ratePct: num(u.ratePct, LIMITS.rate, d.ratePct),
    months: int(u.months, LIMITS.months, d.months),
    firstWith: int(u.firstWith, LIMITS.firstWith, d.firstWith),
    adjust: u.adjust === 'tenure' ? 'tenure' : 'emi',
    yearly: num(u.yearly, LIMITS.money, d.yearly),
  };
}

function sanitizeShortfall(x: Bag, d: PlannerState['shortfall']): PlannerState['shortfall'] {
  return {
    security: x.security === 'vehicle' || x.security === 'nothing' ? x.security : d.security,
    amount: num(x.amount, LIMITS.amount, d.amount),
    ratePct: num(x.ratePct, LIMITS.rate, d.ratePct),
    months: int(x.months, LIMITS.months, d.months),
    from: month(x.from, d.from),
    dueDay: int(x.dueDay, LIMITS.dueDay, d.dueDay),
    short: int(x.short, LIMITS.short, d.short),
    pay: num(x.pay, LIMITS.money, d.pay),
    savings: num(x.savings, LIMITS.money, d.savings),
    catchUp:
      x.catchUp === 'once' || x.catchUp === 'end' || x.catchUp === 'never' ? x.catchUp : d.catchUp,
    latePct: num(x.latePct, LIMITS.rate, d.latePct),
    bounce: num(x.bounce, LIMITS.money, d.bounce),
  };
}

/**
 * Rebuilds a state from untrusted data: a shared link, or storage written by an
 * older version. Any field that is missing or out of range falls back to its default.
 */
export function sanitize(value: unknown, defaults: PlannerState): PlannerState {
  const s = bag(value);
  const replay = bag(s.replay);
  const tax = bag(s.tax);
  const compare = bag(s.compare);
  const debts = bag(s.debts);
  const build = bag(s.build);
  const check = bag(s.check);
  const noCost = bag(s.noCost);
  const afford = bag(s.afford);
  const home = bag(s.rentBuy);
  const d = defaults;
  const plan = sanitizePlan(s, d);
  const offers = list(compare.offers, MAX_OFFERS)?.map((o, i) => ({
    name: text(o.name, `Offer ${i + 1}`),
    ratePct: num(o.ratePct, LIMITS.rate, 10),
    basis: o.basis === 'flat' ? ('flat' as const) : ('reducing' as const),
    months: int(o.months, LIMITS.months, 48),
    feePct: num(o.feePct, LIMITS.chargePct, 0),
    feeFlat: num(o.feeFlat, LIMITS.money, 0),
  }));
  const owners = list(tax.owners, 2)?.map((o) => ({
    regime: o.regime === 'old' ? ('old' as const) : ('new' as const),
    ratePct: num(o.ratePct, LIMITS.pct, 31.2),
    other: num(o.other, LIMITS.money, 0),
  }));
  const buildStart = month(build.start, d.build.start);
  return {
    ...plan,
    kept: list(s.kept, MAX_KEPT)?.map((p) => sanitizePlan(p, d)) ?? [],
    replay: {
      period: isReplay(replay.period) ? replay.period : d.replay.period,
      adjust: replay.adjust === undefined ? d.replay.adjust : rateAdjust(replay.adjust),
      resetEvery: replay.resetEvery === 1 ? 1 : 3,
    },
    returnPct: num(s.returnPct, LIMITS.returnPct, d.returnPct),
    goal: month(s.goal, addMonths(plan.loan.firstEmi, 119)),
    tax: {
      rentedOut: tax.rentedOut === true,
      rent: num(tax.rent, LIMITS.money, d.tax.rent),
      municipalTax: num(tax.municipalTax, LIMITS.money, d.tax.municipalTax),
      sharePct: num(tax.sharePct, LIMITS.pct, d.tax.sharePct),
      owners: owners?.length ? owners : d.tax.owners,
    },
    debts: {
      extra: num(debts.extra, LIMITS.money, d.debts.extra),
      list:
        list(debts.list, MAX_LIST)?.map((x, i) => {
          const name = text(x.name, `Debt ${i + 1}`);
          return {
            name,
            // Versions before 1.7 did not ask, so go by the name.
            card: typeof x.card === 'boolean' ? x.card : /\bcard\b/i.test(name),
            balance: num(x.balance, LIMITS.money, 0),
            ratePct: num(x.ratePct, LIMITS.rate, 0),
            payment: num(x.payment, LIMITS.money, 0),
            minimum: isMinimum(x.minimum) ? x.minimum : null,
          };
        }) ?? d.debts.list,
    },
    build: {
      amount: num(build.amount, LIMITS.amount, d.build.amount),
      ratePct: num(build.ratePct, LIMITS.rate, d.build.ratePct),
      months: int(build.months, LIMITS.months, d.build.months),
      start: buildStart,
      possession: month(build.possession, addMonths(buildStart, 29)),
      stages:
        list(build.stages, MAX_LIST)?.map((x) => ({
          from: month(x.from, buildStart),
          sharePct: num(x.sharePct, LIMITS.pct, 0),
        })) ?? d.build.stages,
    },
    check: {
      follows: check.follows === 'told' ? 'told' : 'repo',
      marginPct: typeof check.marginPct === 'number' ? num(check.marginPct, LIMITS.rate, 0) : null,
      resetMonths: check.resetMonths === 1 ? 1 : 3,
      ratePct: typeof check.ratePct === 'number' ? num(check.ratePct, LIMITS.rate, 0) : null,
      changes:
        list(check.changes, MAX_LIST)?.map((c) => ({
          from: month(c.from, d.loan.firstEmi),
          ratePct: num(c.ratePct, LIMITS.rate, 0),
        })) ?? d.check.changes,
    },
    compare: {
      amount: num(compare.amount, LIMITS.amount, d.compare.amount),
      offers: offers?.length ? offers : d.compare.offers,
    },
    noCost: {
      price: num(noCost.price, LIMITS.amount, d.noCost.price),
      cashPrice: num(noCost.cashPrice, LIMITS.amount, d.noCost.cashPrice),
      months: int(noCost.months, LIMITS.instalments, d.noCost.months),
      ratePct: num(noCost.ratePct, LIMITS.rate, d.noCost.ratePct),
      fee: num(noCost.fee, LIMITS.money, d.noCost.fee),
    },
    education: sanitizeEducation(bag(s.education), d.education),
    gold: sanitizeGold(bag(s.gold), d.gold),
    deposit: sanitizeDeposit(bag(s.deposit), d.deposit),
    insurance: sanitizeInsurance(bag(s.insurance), d.insurance),
    fixed: sanitizeFixed(bag(s.fixed), d.fixed),
    transfer: sanitizeTransfer(bag(s.transfer), d.transfer),
    overdraft: sanitizeOverdraft(bag(s.overdraft), d.overdraft),
    subsidy: sanitizeSubsidy(bag(s.subsidy), d.subsidy),
    shortfall: sanitizeShortfall(bag(s.shortfall), d.shortfall),
    afford: {
      income: num(afford.income, LIMITS.money, d.afford.income),
      existingEmis: num(afford.existingEmis, LIMITS.money, d.afford.existingEmis),
      foirPct: num(afford.foirPct, LIMITS.pct, d.afford.foirPct),
      ratePct: num(afford.ratePct, LIMITS.rate, d.afford.ratePct),
      months: int(afford.months, LIMITS.months, d.afford.months),
      savings: num(afford.savings, LIMITS.money, d.afford.savings),
      dutyPct: num(afford.dutyPct, LIMITS.dutyPct, d.afford.dutyPct),
    },
    rentBuy: {
      price: num(home.price, LIMITS.amount, d.rentBuy.price),
      downPayment: num(home.downPayment, LIMITS.money, d.rentBuy.downPayment),
      dutyPct: num(home.dutyPct, LIMITS.dutyPct, d.rentBuy.dutyPct),
      ratePct: num(home.ratePct, LIMITS.rate, d.rentBuy.ratePct),
      months: int(home.months, LIMITS.months, d.rentBuy.months),
      upkeep: num(home.upkeep, LIMITS.money, d.rentBuy.upkeep),
      rent: num(home.rent, LIMITS.money, d.rentBuy.rent),
      years: int(home.years, LIMITS.years, d.rentBuy.years),
      priceGrowthPct: num(home.priceGrowthPct, LIMITS.growthPct, d.rentBuy.priceGrowthPct),
      costGrowthPct: num(home.costGrowthPct, LIMITS.growthPct, d.rentBuy.costGrowthPct),
      returnPct: num(home.returnPct, LIMITS.returnPct, d.rentBuy.returnPct),
      sellingPct: num(home.sellingPct, LIMITS.dutyPct, d.rentBuy.sellingPct),
      gainsTaxPct: num(home.gainsTaxPct, LIMITS.pct, d.rentBuy.gainsTaxPct),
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

/** Smallest EMI the planner accepts, in paise: the one that closes the loan in the longest tenure. */
export const smallestEmi = (loan: PlannerState['loan']): Paise =>
  emiFor(toPaise(loan.amount), loan.ratePct, LIMITS.months.max);

/** An EMI that is too small for the loan is raised to the smallest one that works. */
function toLoan(loan: PlannerState['loan']): Loan {
  const principal = toPaise(loan.amount);
  const { ratePct: annualRatePct, firstEmi } = loan;
  if (loan.emi === null) return { principal, annualRatePct, months: loan.months, firstEmi };
  const emi = Math.max(toPaise(loan.emi), smallestEmi(loan));
  const months = monthsFor(principal, annualRatePct, emi);
  return { principal, annualRatePct, months, firstEmi, emi };
}

/** Turns the typed values into engine input. `baseline` is the same loan with nothing extra paid. */
export function toEngine(state: LoanPlan): {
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
    loan: toLoan(loan),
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

export function toDebt({ card, balance, ratePct, payment, minimum }: DebtState): Debt {
  return {
    balance: toPaise(balance),
    annualRatePct: ratePct,
    payment: card && minimum !== null ? MINIMUMS[minimum] : toPaise(payment),
    gstPct: card ? GST_PCT : 0,
  };
}

/** Only the plan itself, without the inputs of the other tools. */
export const planOf = (s: LoanPlan): LoanPlan => ({
  loan: s.loan,
  chargePct: s.chargePct,
  stepUpPct: s.stepUpPct,
  prepayments: s.prepayments,
  rateChanges: s.rateChanges,
});

export const samePlan = (a: LoanPlan, b: LoanPlan): boolean =>
  JSON.stringify(planOf(a)) === JSON.stringify(planOf(b));

/**
 * Brings a kept plan back on screen. The one it replaces takes its place, unless that is
 * already kept, so nothing is lost.
 */
export function openKept(s: PlannerState, index: number): PlannerState {
  const chosen = s.kept[index];
  if (!chosen) return s;
  const known = s.kept.some((plan) => samePlan(plan, s));
  return { ...s, ...chosen, kept: known ? s.kept : s.kept.with(index, planOf(s)) };
}

/** The rate agreed for a statement, with the parts the user left open worked out from its start. */
export function toAgreed(
  check: PlannerState['check'],
  charged: Charged,
): { agreed: AgreedRate; marginPct: number; ratePct: number } {
  const [first] = charged.periods;
  const marginPct = check.marginPct ?? firstMargin(charged, check.resetMonths) ?? 0;
  const ratePct = check.ratePct ?? (first ? likelyRate(first, charged.basis) : 0);
  const agreed =
    check.follows === 'repo'
      ? repoLinked(marginPct, check.resetMonths)
      : announcedRates(ratePct, check.changes);
  return { agreed, marginPct, ratePct };
}

export function toConstruction(build: PlannerState['build']): ConstructionLoan {
  const at = (month: string): number =>
    Math.min(MAX_BUILD, Math.max(1, monthsBetween(build.start, month) + 1));
  return {
    principal: toPaise(build.amount),
    annualRatePct: build.ratePct,
    months: build.months,
    start: build.start,
    possession: at(build.possession),
    stages: build.stages.map((s) => ({ month: at(s.from), sharePct: s.sharePct })),
  };
}

export function toEducation(e: PlannerState['education']): {
  loan: EducationLoan;
  options: StudyOptions;
} {
  return {
    loan: {
      releases: equalReleases(toPaise(e.amount), e.courseMonths, e.payEvery),
      start: e.start,
      studyRatePct: e.ratePct,
      annualRatePct: e.ratePct,
      courseMonths: e.courseMonths,
      breakMonths: e.breakMonths,
      months: e.months,
      adds: e.adds,
      help: e.help,
    },
    options: {
      monthly: toPaise(e.monthly),
      cutPct: e.cutPct,
      cutLasts: e.cutLasts,
      savingsPct: e.savingsPct,
    },
  };
}

export function toGold(g: PlannerState['gold']): {
  gold: Gold;
  loan: Paise;
  fees: Paise;
  terms: (way: GoldWay) => GoldTerms;
} {
  const fee = toPaise(g.fee);
  return {
    gold: { grams: g.weight, carats: g.carats, price: toPaise(g.price) },
    loan: toPaise(g.amount),
    fees: fee + percentOf(fee, GST_PCT),
    terms: (way) => ({
      way,
      annualRatePct: way === 'end' ? g.endRatePct : g.ratePct,
      months: g.months,
      limitPct: g.limitPct,
    }),
  };
}

export function toDeposit(f: PlannerState['deposit']): {
  deposit: Deposit;
  need: Need;
  loans: OtherLoans;
  own: OwnLoan;
} {
  const held = Math.min(f.held, f.months - 1);
  const left = f.months - held;
  const card = f.takes === 'held' ? f.heldPct : Math.min(f.heldPct, f.ratePct);
  const amount = toPaise(f.need);
  const fee = percentOf(amount, f.feePct);
  return {
    deposit: {
      amount: toPaise(f.amount),
      annualRatePct: f.ratePct,
      months: f.months,
      held,
      brokenPct: Math.max(0, card - f.penaltyPct),
      newPct: f.newPct,
      taxPct: f.taxPct,
    },
    need: {
      amount,
      // A loan on the deposit has to end with it.
      months: f.way === 'never' ? left : Math.min(f.back, left),
      way: f.way === 'monthly' ? 'monthly' : 'once',
    },
    loans: {
      borrow: { annualRatePct: f.ratePct + f.overPct, fee: 0 },
      personal: { annualRatePct: f.personalPct, fee: fee + percentOf(fee, GST_PCT) },
    },
    own: {
      principal: toPaise(f.owed),
      annualRatePct: f.loanPct,
      months: f.loanMonths,
      chargePct: f.chargePct,
    },
  };
}

/** The loan with its two kinds of insurance, and the month after which it ends. */
export function toInsured(i: PlannerState['insurance']): { loan: InsuredLoan; endsAfter: number } {
  return {
    loan: {
      principal: toPaise(i.amount),
      months: i.months,
      annualRatePct: i.ratePct,
      premium: toPaise(i.premium),
      gstPct: GST_PCT,
      coverMonths: Math.min(i.coverMonths ?? i.months, i.months),
      refund: i.refund,
      extraPct: i.extraPct,
      yearly: toPaise(i.yearly),
    },
    endsAfter: Math.min(i.endsAfter, i.months),
  };
}

export const toRateOffers = (f: PlannerState['fixed']): RateOffers => ({
  principal: toPaise(f.amount),
  months: f.months,
  floatingPct: f.floatingPct,
  fixedPct: f.ratePct,
  fixedMonths: Math.min(f.fixedMonths ?? f.months, f.months),
  exitPct: f.exitPct * (1 + GST_PCT / 100),
  endsAfter: Math.min(f.endsAfter, f.months),
});

export const toParking = (o: PlannerState['overdraft']): Parking => ({
  principal: toPaise(o.amount),
  months: o.months,
  annualRatePct: o.ratePct,
  overdraftPct: o.overdraftPct,
  savings: toPaise(o.savings),
  monthly: toPaise(o.monthly),
  returnPct: o.returnPct,
  reserve: toPaise(o.reserve),
});

export const toSubsidyClaim = (u: PlannerState['subsidy']): SubsidyClaim => ({
  income: toPaise(u.income),
  principal: toPaise(u.amount),
  price: toPaise(u.price),
  area: u.area,
  months: u.months,
  ownsHouse: u.ownsHouse,
  hadHelp: u.hadHelp,
});

export const toSubsidisedLoan = (u: PlannerState['subsidy']): SubsidisedLoan => ({
  principal: toPaise(u.amount),
  annualRatePct: u.ratePct,
  months: u.months,
  firstWith: u.firstWith,
  yearly: toPaise(u.yearly),
});

export function toShortfall(x: PlannerState['shortfall']): {
  shortfall: Shortfall;
  charges: LateCharges;
} {
  const [year = 0, month = 0] = x.from.split('-').map(Number);
  return {
    shortfall: {
      principal: toPaise(x.amount),
      annualRatePct: x.ratePct,
      months: x.months,
      firstDue: dayNumber(year, month, x.dueDay) ?? 0,
      short: Math.min(x.short, x.months),
      pay: toPaise(x.pay),
      savings: toPaise(x.savings),
    },
    charges: { latePct: x.latePct, bounce: toPaise(x.bounce) },
  };
}

export function toTax(
  tax: PlannerState['tax'],
  completed: string | null,
): { owners: TaxOwner[]; home: TaxHome } {
  const shares = tax.owners.length > 1 ? [tax.sharePct, 100 - tax.sharePct] : [100];
  return {
    owners: tax.owners.map((o, i) => ({
      sharePct: shares[i] ?? 0,
      regime: o.regime,
      marginalRatePct: o.ratePct,
      otherSection123: toPaise(o.other),
    })),
    home: {
      rent: tax.rentedOut ? toPaise(tax.rent) : null,
      municipalTax: toPaise(tax.municipalTax),
      completed,
    },
  };
}

export const replaceAt = <T>(items: readonly T[], index: number, patch: Partial<T>): T[] =>
  items.map((item, i) => (i === index ? { ...item, ...patch } : item));
