import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildSchedule, dayText } from '../src/engine/index.ts';
import {
  axisMoney,
  describePlan,
  duration,
  inr,
  inrShort,
  isZero,
  monthLabel,
  parseAmount,
} from '../src/state/format.ts';
import { letterForBreak } from '../src/state/letter.ts';
import {
  decodeState,
  defaultState,
  encodeState,
  openKept,
  planOf,
  replaceAt,
  sanitize,
  smallestEmi,
  toConstruction,
  toDeposit,
  toDebt,
  toEducation,
  toEngine,
  toGold,
  toInsured,
  toParking,
  toRateOffers,
  toShortfall,
  toSubsidisedLoan,
  toSubsidyClaim,
  toTax,
  type PlannerState,
} from '../src/state/planner.ts';

const defaults = defaultState(new Date(2026, 11, 30));

describe('amounts', () => {
  it.each([
    ['50,00,000', 5_000_000],
    ['₹50L', 5_000_000],
    ['50 lakh', 5_000_000],
    ['1.1cr', 11_000_000],
    ['2.5 crore', 25_000_000],
    ['75k', 75_000],
    ['5 thousand', 5_000],
    ['Rs. 50,000/-', 50_000],
    ['INR 2 lakh', 2_00_000],
    ['8.5%', 8.5],
    ['.5', 0.5],
    ['-3', -3],
    ['−2.5%', -2.5],
    // As the planner writes it, copied and pasted back.
    ['−\u2060₹500', -500],
  ])('reads %s', (text, value) => expect(parseAmount(text)).toBe(value));

  it.each(['', '-', 'abc', 'Rs', '5 dollars', '5-', '1.2.3', '5constructor'])(
    'refuses %j',
    (text) => expect(parseAmount(text)).toBeNull(),
  );

  it('uses Indian grouping and units', () => {
    expect(inr(1234567_00)).toBe('₹12,34,567');
    expect(inr(-500_00)).toBe('−\u2060₹500');
    expect(inrShort(52_40_000_00)).toBe('₹52.4\u00a0lakh');
    expect(inrShort(99_99_800_00)).toBe('₹1\u00a0crore');
    expect(inrShort(-1_25_00_000_00)).toBe('−\u2060₹1.25\u00a0crore');
    expect(inrShort(12_345_60_00_000_00)).toBe('₹12,345.6\u00a0crore');
    expect(inrShort(900_00)).toBe('₹900');
    expect([0, 5000_00, 2_50_000_00, 1_50_00_000_00].map(axisMoney)).toEqual([
      '0',
      '5K',
      '2.5L',
      '1.5Cr',
    ]);
  });

  it('knows which amounts read as nothing', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: -200, max: 200 }),
        (paise) => isZero(paise) === (inr(paise) === '₹0'),
      ),
    );
    expect([-51, -50, 0, 49, 50].map(isZero)).toEqual([false, true, true, true, false]);
  });

  it('writes durations and months', () => {
    expect(duration(13)).toBe('1\u00a0year 1\u00a0month');
    expect(duration(24)).toBe('2\u00a0years');
    expect(duration(0)).toBe('0\u00a0months');
    expect(duration(22, true)).toBe('1\u00a0yr 10\u00a0mo');
    expect(monthLabel('2027-01')).toBe('Jan 2027');
  });
});

describe('saved and shared plans', () => {
  it('survive a round trip through a link, including other scripts', () => {
    const state = structuredClone(defaults);
    const [first] = state.compare.offers;
    if (first) first.name = 'बैंक';
    const text = encodeState(state);
    expect(text).toMatch(/^[\w-]+$/);
    expect(decodeState(text, defaults)).toEqual(state);
  });

  it('ignore a broken link', () => {
    expect(decodeState('%%%', defaults)).toBeNull();
    expect(decodeState('', defaults)).toBeNull();
  });

  it('replace anything invalid with a safe value', () => {
    expect(sanitize(null, defaults)).toEqual(defaults);
    const bad = sanitize(
      {
        loan: { amount: 'lots', ratePct: 1e9, months: 12.5, firstEmi: '2027-99' },
        prepayments: [{ amount: -1, from: 5, everyMonths: 0.001 }, null],
        rateChanges: Array(5000).fill({ ratePct: 9, adjust: 'both' }),
        replay: { period: 'constructor', adjust: 'both', resetEvery: 7 },
        goal: 'soon',
        kept: [{ loan: { amount: 7_00_000, emi: 'x' }, stepUpPct: 999 }, ...Array(9).fill({})],
        tax: { rentedOut: 'yes', sharePct: 900, owners: [{ regime: 'old', ratePct: -4 }, 7, 8] },
        debts: {
          extra: Infinity,
          list: [
            { name: 'x'.repeat(500), balance: 5, ratePct: '9', minimum: 3 },
            // From before 1.7, when a card was a debt like any other.
            { name: 'My card', balance: 5, ratePct: 42, payment: 7 },
          ],
        },
        build: { stages: [{ from: '2027-06', sharePct: 101 }, { sharePct: 40 }] },
        compare: { offers: [] },
      },
      defaults,
    );
    expect(bad.loan).toEqual(defaults.loan);
    expect(bad.prepayments).toHaveLength(2);
    expect(bad.prepayments[0]).toMatchObject({ amount: 0, everyMonths: 0 });
    expect(bad.rateChanges).toHaveLength(12);
    expect(bad.rateChanges[0]?.adjust).toBe('both');
    expect(bad.replay).toEqual({ period: 'rise2010', adjust: 'both', resetEvery: 3 });
    expect(bad.compare.offers).toEqual(defaults.compare.offers);
    expect(bad.goal).toBe('2036-12');
    expect(bad.kept).toHaveLength(4);
    expect(bad.kept[0]).toEqual({
      ...planOf(defaults),
      loan: { ...defaults.loan, amount: 7_00_000 },
    });
    expect(bad.tax).toMatchObject({ rentedOut: false, sharePct: 50 });
    expect(bad.tax.owners).toEqual([
      { regime: 'old', ratePct: 31.2, other: 0 },
      { regime: 'new', ratePct: 31.2, other: 0 },
    ]);
    expect(bad.debts.extra).toBe(defaults.debts.extra);
    expect(bad.debts.list).toEqual([
      {
        name: 'x'.repeat(40),
        card: false,
        balance: 5,
        ratePct: 0,
        payment: 0,
        minimum: null,
      },
      { name: 'My card', card: true, balance: 5, ratePct: 42, payment: 7, minimum: null },
    ]);
    expect(bad.build.stages).toEqual([
      { from: '2027-06', sharePct: 0 },
      { from: defaults.build.start, sharePct: 40 },
    ]);
  });

  it('put no words in your lender’s mouth when they are older than its offer', () => {
    const saved = { outstanding: 7_00_000, currentRatePct: 10, monthsLeft: 90, newRatePct: 9 };
    const read = (transfer: object) => sanitize({ transfer }, defaults).transfer;
    const old = { ...saved, cost: 9_000, newMonths: 90 };
    const same = { ...old, ownRatePct: 10, ownCost: 0, newMonths: null };
    expect(read(old)).toEqual(same);
    expect(read({ ...old, newMonths: 120 })).toEqual({ ...same, newMonths: 120 });
    // Since then the offer and the choice of a tenure are kept as they are.
    const offer = { ...old, ownRatePct: 9.5, ownCost: 1_180 };
    expect(read(offer)).toEqual(offer);
    expect(read({ ...offer, newMonths: null })).toEqual({ ...offer, newMonths: null });
    expect(read({ ...offer, newMonths: 0.5, ownRatePct: 'low' })).toEqual({
      ...offer,
      ownRatePct: defaults.transfer.ownRatePct,
    });
  });
});

describe('typed values to engine input', () => {
  it('turns dates into instalment numbers and orders rate changes', () => {
    const { plan } = toEngine({
      ...defaults,
      rateChanges: [
        { from: '2028-01', ratePct: 9, adjust: 'emi' },
        { from: '2027-06', ratePct: 8, adjust: 'emi' },
        { from: '2020-01', ratePct: 7, adjust: 'emi' },
      ],
    });
    expect(plan.rateChanges?.map((c) => c.month)).toEqual([1, 6, 13]);
    expect(plan.prepayments?.[0]?.month).toBe(12);
  });

  it('adds GST and a minimum payment only to a card', () => {
    const [card] = defaults.debts.list;
    if (!card) throw new Error('no debts');
    expect(toDebt(card)).toMatchObject({
      balance: 80_000_00,
      gstPct: 18,
      payment: { sharePct: 2 },
    });
    expect(toDebt({ ...card, minimum: null }).payment).toBe(5_000_00);
    expect(toDebt({ ...card, card: false })).toMatchObject({ gstPct: 0, payment: 5_000_00 });
  });

  it('charges for prepaying only on a fixed rate', () => {
    const fixed = { ...defaults, chargePct: 2, loan: { ...defaults.loan, fixedRate: true } };
    const run = (state: typeof defaults) => {
      const e = toEngine(state);
      return buildSchedule(e.loan, e.plan).totalCharges;
    };
    expect(run(fixed)).toBeGreaterThan(0);
    expect(run({ ...fixed, loan: defaults.loan })).toBe(0);
  });
});

describe('an education loan', () => {
  it('starts in the next August', () => {
    const start = (year: number, month: number): string =>
      defaultState(new Date(year, month - 1, 15)).education.start;
    expect([start(2026, 12), start(2027, 1), start(2027, 8), start(2027, 9)]).toEqual([
      '2027-08',
      '2027-08',
      '2027-08',
      '2028-08',
    ]);
  });

  it('becomes parts paid out over the course, at one rate', () => {
    const { loan, options } = toEducation({ ...defaults.education, monthly: 3_000, cutPct: 0.5 });
    expect(loan.releases).toHaveLength(4);
    expect(loan.releases[3]).toEqual({ month: 37, amount: 3_00_000_00 });
    expect([loan.studyRatePct, loan.annualRatePct]).toEqual([9.5, 9.5]);
    expect(options).toEqual({ monthly: 3_000_00, cutPct: 0.5, cutLasts: false, savingsPct: 6 });
  });

  it('is kept in a link, and repaired if something in it is invalid', () => {
    const mine = {
      ...defaults.education,
      payEvery: 6 as const,
      adds: 'monthly' as const,
      help: 'part' as const,
      breakMonths: 0,
      cutLasts: true,
      regime: 'old' as const,
    };
    const link = encodeState({ ...defaults, education: mine });
    expect(decodeState(link, defaults)?.education).toEqual(mine);
    const broken = {
      ...mine,
      amount: 5,
      courseMonths: 500,
      breakMonths: 2.5,
      payEvery: 7,
      adds: 'x',
      help: 'every',
      regime: 'none',
      start: '2027-13',
      cutLasts: 'yes',
    };
    expect(sanitize({ education: broken }, defaults).education).toEqual(defaults.education);
  });
});

describe('a gold loan', () => {
  it('has one rate if you pay every month, and another if you pay at the end', () => {
    const { gold, loan, fees, terms } = toGold({ ...defaults.gold, ratePct: 9.9, endRatePct: 24 });
    expect(gold).toEqual({ grams: 25, carats: 22, price: 12_500_00 });
    expect([loan, fees]).toEqual([2_00_000_00, 590_00]);
    expect(terms('emi')).toEqual({ way: 'emi', annualRatePct: 9.9, months: 12, limitPct: 85 });
    expect([terms('interest').annualRatePct, terms('end').annualRatePct]).toEqual([9.9, 24]);
  });

  it('is kept in a link, and repaired if something in it is invalid', () => {
    const mine = { ...defaults.gold, carats: 18 as const, way: 'emi' as const, months: 36 };
    const link = encodeState({ ...defaults, gold: mine });
    expect(decodeState(link, defaults)?.gold).toEqual(mine);
    const broken = {
      weight: 0,
      carats: 23,
      price: 'high',
      amount: 5,
      way: 'never',
      months: 2.5,
      ratePct: 61,
      endRatePct: -1,
      fee: null,
      limitPct: 90,
    };
    expect(sanitize({ gold: broken }, defaults).gold).toEqual(defaults.gold);
  });

  it('runs for 12 months at most with nothing to pay until the end', () => {
    const months = (way: string): number =>
      sanitize({ gold: { ...defaults.gold, way, months: 24 } }, defaults).gold.months;
    expect(['end', 'interest', 'emi'].map(months)).toEqual([12, 24, 24]);
  });
});

describe('an overdraft loan', () => {
  it('becomes paise', () => {
    expect(toParking({ ...defaults.overdraft, monthly: 7_500.5 })).toEqual({
      principal: 50_00_000_00,
      months: 240,
      annualRatePct: 8,
      overdraftPct: 8.5,
      savings: 5_00_000_00,
      monthly: 7_500_50,
      returnPct: 4.5,
      reserve: 2_00_000_00,
    });
  });

  it('is kept in a link, and repaired if something in it is invalid', () => {
    const mine = { ...defaults.overdraft, amount: 80_00_000, savings: 0, months: 180, years: 7 };
    const link = encodeState({ ...defaults, overdraft: mine });
    expect(decodeState(link, defaults)?.overdraft).toEqual(mine);
    const broken = {
      amount: 0,
      months: 481,
      ratePct: '8',
      overdraftPct: -1,
      savings: null,
      monthly: -5,
      returnPct: 41,
      reserve: 1e12,
      years: 2.5,
    };
    expect(sanitize({ overdraft: broken }, defaults).overdraft).toEqual(defaults.overdraft);
  });
});

describe('loan insurance', () => {
  it('becomes paise, and ends no later than the loan', () => {
    const { loan, endsAfter } = toInsured({ ...defaults.insurance, extraPct: 0.05 });
    expect(loan).toEqual({
      principal: 50_00_000_00,
      months: 240,
      annualRatePct: 8.5,
      premium: 1_50_000_00,
      gstPct: 18,
      coverMonths: 240,
      refund: 'seventy',
      extraPct: 0.05,
      yearly: 9_400_00,
    });
    expect(endsAfter).toBe(120);
    const short = toInsured({ ...defaults.insurance, months: 36, coverMonths: 60 });
    expect([short.loan.coverMonths, short.endsAfter]).toEqual([36, 36]);
    expect(toInsured({ ...defaults.insurance, coverMonths: 60 }).loan.coverMonths).toBe(60);
  });

  it('is kept in a link, and repaired if something in it is invalid', () => {
    const mine = { ...defaults.insurance, coverMonths: 120, refund: 'half' as const, premium: 0 };
    const link = encodeState({ ...defaults, insurance: mine });
    expect(decodeState(link, defaults)?.insurance).toEqual(mine);
    const broken = {
      amount: 999,
      months: 1.5,
      ratePct: 61,
      premium: -1,
      coverMonths: 'all',
      refund: 'some',
      extraPct: 11,
      yearly: '9400',
      endsAfter: 0,
    };
    expect(sanitize({ insurance: broken }, defaults).insurance).toEqual(defaults.insurance);
    const months = sanitize({ insurance: { months: 60, coverMonths: 999 } }, defaults).insurance;
    expect(months.coverMonths).toBe(60);
  });
});

describe('a fixed or a floating rate', () => {
  it('becomes paise, with GST on the charge, and ends no later than the loan', () => {
    expect(toRateOffers(defaults.fixed)).toEqual({
      principal: 50_00_000_00,
      months: 240,
      floatingPct: 8.5,
      fixedPct: 9.25,
      fixedMonths: 60,
      exitPct: 2.36,
      endsAfter: 60,
    });
    const short = toRateOffers({ ...defaults.fixed, months: 36 });
    expect([short.fixedMonths, short.endsAfter]).toEqual([36, 36]);
    // Fixed for as long as the loan runs.
    expect(toRateOffers({ ...defaults.fixed, fixedMonths: null }).fixedMonths).toBe(240);
  });

  it('is kept in a link, and repaired if something in it is invalid', () => {
    const mine = { ...defaults.fixed, ratePct: 9.15, fixedMonths: null, endsAfter: 84 };
    const link = encodeState({ ...defaults, fixed: mine });
    expect(decodeState(link, defaults)?.fixed).toEqual(mine);
    const broken = {
      amount: 999,
      months: 1.5,
      floatingPct: '8.5',
      ratePct: 61,
      fixedMonths: 0,
      exitPct: 11,
      endsAfter: 481,
    };
    expect(sanitize({ fixed: broken }, defaults).fixed).toEqual(defaults.fixed);
  });
});

describe('the PMAY subsidy', () => {
  it('becomes paise, for the rules and for the loan', () => {
    expect(toSubsidyClaim({ ...defaults.subsidy, hadHelp: true })).toEqual({
      income: 7_20_000_00,
      principal: 20_00_000_00,
      price: 30_00_000_00,
      area: 60,
      months: 240,
      ownsHouse: false,
      hadHelp: true,
    });
    expect(toSubsidisedLoan({ ...defaults.subsidy, yearly: 50_000 })).toEqual({
      principal: 20_00_000_00,
      annualRatePct: 8.5,
      months: 240,
      firstWith: 6,
      yearly: 50_000_00,
    });
  });

  it('is kept in a link, and repaired if something in it is invalid', () => {
    const mine: PlannerState['subsidy'] = {
      ...defaults.subsidy,
      area: 55.5,
      ownsHouse: true,
      adjust: 'tenure',
      firstWith: 24,
      yearly: 1_00_000,
    };
    const link = encodeState({ ...defaults, subsidy: mine });
    expect(decodeState(link, defaults)?.subsidy).toEqual(mine);
    const broken = {
      income: -1,
      price: '30 lakh',
      area: 0,
      ownsHouse: 'no',
      hadHelp: 1,
      amount: 999,
      ratePct: 61,
      months: 0,
      firstWith: 25,
      adjust: 'both',
      yearly: null,
    };
    expect(sanitize({ subsidy: broken }, defaults).subsidy).toEqual(defaults.subsidy);
  });
});

describe('a time with less money', () => {
  it('becomes paise and days, and lasts no longer than the loan', () => {
    const { shortfall, charges } = toShortfall({ ...defaults.shortfall, pay: 7_500.5, months: 4 });
    expect({ ...shortfall, firstDue: dayText(shortfall.firstDue) }).toEqual({
      principal: 50_00_000_00,
      annualRatePct: 8.5,
      months: 4,
      firstDue: `${defaults.shortfall.from}-05`,
      short: 4,
      pay: 7_500_50,
      savings: 50_000_00,
    });
    expect(charges).toEqual({ latePct: 5, bounce: 500_00 });
  });

  it('starts next month, like the loan that the planner opens with', () => {
    expect(defaults.shortfall.from).toBe(defaults.loan.firstEmi);
  });

  it('is kept in a link, and repaired if something in it is invalid', () => {
    const mine: PlannerState['shortfall'] = {
      ...defaults.shortfall,
      security: 'vehicle',
      from: '2027-11',
      dueDay: 28,
      short: 24,
      catchUp: 'never',
    };
    const link = encodeState({ ...defaults, shortfall: mine });
    expect(decodeState(link, defaults)?.shortfall).toEqual(mine);
    const broken = {
      security: 'gold',
      amount: 999,
      ratePct: 61,
      months: 0,
      from: '2027-13',
      dueDay: 29,
      short: 25,
      pay: -1,
      savings: '50,000',
      catchUp: 'soon',
      latePct: null,
      bounce: -500,
    };
    expect(sanitize({ shortfall: broken }, defaults).shortfall).toEqual(defaults.shortfall);
  });
});

describe('a fixed deposit', () => {
  const mine = (patch: Partial<PlannerState['deposit']>) =>
    toDeposit({ ...defaults.deposit, ...patch });

  it('becomes paise, and the loans that could stand in for it', () => {
    expect(mine({ chargePct: 2.36 })).toEqual({
      deposit: {
        amount: 8_00_000_00,
        annualRatePct: 6.3,
        months: 36,
        held: 18,
        brokenPct: 5.25,
        newPct: 6.5,
        taxPct: 31.2,
      },
      need: { amount: 3_00_000_00, months: 12, way: 'monthly' },
      loans: {
        borrow: { annualRatePct: 7.3, fee: 0 },
        // A fee of 2%, with 18% GST on it.
        personal: { annualRatePct: 12, fee: 7_080_00 },
      },
      own: { principal: 50_00_000_00, annualRatePct: 8.5, months: 240, chargePct: 2.36 },
    });
  });

  it('is broken at the lower rate, unless the bank always takes the one for the time held', () => {
    const higher = { ratePct: 6.05, heldPct: 7.5 };
    expect(mine(higher).deposit.brokenPct).toBeCloseTo(5.05, 10);
    expect(mine({ ...higher, takes: 'held' }).deposit.brokenPct).toBe(6.5);
    expect(mine({ takes: 'held' }).deposit.brokenPct).toBe(5.25);
    // A penalty takes no more than the interest.
    expect(mine({ heldPct: 0.5 }).deposit.brokenPct).toBe(0);
  });

  it('has at least a month left, and ends the loan on it by then', () => {
    expect(mine({ held: 36 }).deposit.held).toBe(35);
    expect(mine({ held: 119, months: 1 }).deposit).toMatchObject({ months: 1, held: 0 });
    expect(mine({ back: 24 }).need.months).toBe(18);
    expect(mine({ way: 'never', back: 2 }).need).toMatchObject({ months: 18, way: 'once' });
    expect(mine({ way: 'once', back: 2 }).need).toMatchObject({ months: 2, way: 'once' });
  });

  it('is kept in a link, and repaired if something in it is invalid', () => {
    const changed: PlannerState['deposit'] = {
      ...defaults.deposit,
      goal: 'repay',
      months: 120,
      held: 0,
      takes: 'held',
      way: 'never',
      partly: false,
      loanMonths: 480,
    };
    const link = encodeState({ ...defaults, deposit: changed });
    expect(decodeState(link, defaults)?.deposit).toEqual(changed);
    const broken = {
      goal: 'fun',
      amount: 999,
      ratePct: 41,
      months: 121,
      held: -1,
      heldPct: '6%',
      takes: 'both',
      penaltyPct: 11,
      taxPct: 101,
      newPct: null,
      need: 0,
      back: 1.5,
      way: 'yearly',
      partly: 'no',
      overPct: -1,
      personalPct: 61,
      feePct: 11,
      owed: 100,
      loanPct: -1,
      loanMonths: 0,
      chargePct: 10.5,
    };
    expect(sanitize({ deposit: broken }, defaults).deposit).toEqual(defaults.deposit);
    // A plan that was saved before 2.6.
    expect(sanitize({ loan: defaults.loan }, defaults).deposit).toEqual(defaults.deposit);
  });
});

describe('the message that asks for a break', () => {
  const letter = (patch: Partial<PlannerState['shortfall']>): string => {
    const mine = { ...defaults.shortfall, ...patch };
    return letterForBreak(toShortfall(mine).shortfall, mine.catchUp);
  };

  it('says what can be paid of every EMI', () => {
    expect(letter({})).toContain('My EMI is ₹43,392. From 5 Jan 2027 I will have less money for 6');
    expect(letter({})).toContain(
      'I can pay it in full until 5 Feb 2027. On 5 Mar 2027 I can pay ₹23,216, and after that ₹20,000 a month until 5 Jun 2027.',
    );
    expect(letter({ savings: 0 })).toContain('From 5 Jan 2027 to 5 Jun 2027 I can pay ₹20,000 a');
    expect(letter({ savings: 0, short: 1 })).toContain('On 5 Jan 2027 I can pay ₹20,000.');
    expect(letter({ savings: 10_000, pay: 0 })).toContain(
      'On 5 Jan 2027 I can pay ₹10,000, and after that nothing until 5 Jun 2027.',
    );
    const nothing = letter({ savings: 0, pay: 0 });
    expect(nothing).toContain('From 5 Jan 2027 to 5 Jun 2027 I can pay nothing.');
    expect(nothing).toContain('1. let me skip these EMIs, and stop the auto-debit');
    expect(letter({})).toContain('1. take these smaller amounts in place of the EMI, and stop');
  });

  it('says how the borrower means to catch up', () => {
    const second = (patch: Partial<PlannerState['shortfall']>): string =>
      letter(patch).split('\n')[9] ?? '';
    expect(second({ catchUp: 'once' })).toBe(
      '2. let me pay the ₹91,282 that I am then behind, with its interest, on 5 Jul 2027,',
    );
    expect(second({ catchUp: 'year' })).toBe(
      '2. let me catch up after that with an EMI of ₹51,354 for 12 months,',
    );
    expect(second({ catchUp: 'end' })).toBe(
      '2. raise the EMI to ₹44,192 after that, so that the loan still ends on time,',
    );
    expect(second({ catchUp: 'never' })).toBe(
      '2. keep the EMI as it is after that, until the loan is repaid, 1\u00a0year later than planned,',
    );
    // The rest fits into the last EMI, which would have been smaller.
    expect(
      second({ catchUp: 'never', amount: 10_000, months: 9, pay: 1_150, short: 1, savings: 0 }),
    ).toBe('2. keep the EMI as it is after that, until the loan is repaid,');
    // There is no later EMI to raise when the loan would be over.
    expect(second({ catchUp: 'end', months: 6 })).toContain('that I am then behind');
  });

  it('has nothing to say about payments if none is missing', () => {
    expect(letter({ savings: 5_00_000 })).not.toContain('I can pay');
  });
});

describe('a loan known by its EMI', () => {
  const withEmi = (emi: number) => ({ ...defaults, loan: { ...defaults.loan, emi } });

  it('gives the time left, and keeps that EMI', () => {
    const { loan, baseline } = toEngine(withEmi(50_000));
    expect(loan.months).toBe(175);
    const schedule = buildSchedule(loan, baseline);
    expect(schedule).toMatchObject({ firstEmi: 50_000_00, months: 175 });
  });

  it('raises an EMI that would never close the loan', () => {
    const { loan } = toEngine(withEmi(100));
    expect(loan.emi).toBe(smallestEmi(defaults.loan));
    expect(loan.months).toBe(480);
  });
});

describe('kept plans', () => {
  const steps = { ...defaults, stepUpPct: 5 };

  it('swaps places with the plan on screen, so nothing is lost', () => {
    const opened = openKept({ ...steps, kept: [planOf(defaults)] }, 0);
    expect(planOf(opened)).toEqual(planOf(defaults));
    expect(opened.kept).toEqual([planOf(steps)]);
  });

  it('leaves the list alone if the plan on screen is already in it', () => {
    const kept = [planOf(defaults), planOf(steps)];
    expect(openKept({ ...steps, kept }, 0).kept).toEqual(kept);
    expect(openKept({ ...steps, kept }, 7).stepUpPct).toBe(5);
  });

  it('are described by what they add', () => {
    expect(describePlan(defaults)).toBe('₹1\u00a0lakh every year');
    expect(
      describePlan({
        ...steps,
        prepayments: [
          { amount: 5_00_000, from: '2028-01', everyMonths: 0, adjust: 'emi' },
          { amount: 0, from: '2028-01', everyMonths: 1, adjust: 'tenure' },
        ],
        rateChanges: [{ from: '2028-01', ratePct: 9, adjust: 'emi' }],
      }),
    ).toBe('₹5\u00a0lakh once to lower the EMI, EMI up 5% a year, 1 rate change');
    expect(describePlan({ ...defaults, prepayments: [] })).toBe('No extra payments');
  });
});

describe('construction and tax input', () => {
  it('turns dates into months from the first payment, within ten years', () => {
    const build = { ...defaults.build, start: '2027-01', possession: '2060-01' };
    const input = toConstruction({
      ...build,
      stages: [
        { from: '2026-05', sharePct: 10 },
        { from: '2027-07', sharePct: 90 },
      ],
    });
    expect(input.possession).toBe(120);
    expect(input.stages.map((s) => s.month)).toEqual([1, 7]);
  });

  it('gives a single owner everything and splits a joint loan', () => {
    const tax = { ...defaults.tax, sharePct: 70 };
    expect(toTax(tax, null).owners.map((o) => o.sharePct)).toEqual([100]);
    const [owner] = tax.owners;
    if (!owner) throw new Error('no owner');
    const joint = toTax({ ...tax, rentedOut: true, owners: [owner, owner] }, '2029-01');
    expect(joint.owners.map((o) => o.sharePct)).toEqual([70, 30]);
    expect(joint.home).toEqual({ rent: 20_000_00, municipalTax: 5_000_00, completed: '2029-01' });
  });

  it('changes one item of a list and leaves the rest alone', () => {
    const items = [{ a: 1 }, { a: 2 }];
    expect(replaceAt(items, 1, { a: 5 })).toEqual([{ a: 1 }, { a: 5 }]);
    expect(items[1]).toEqual({ a: 2 });
  });
});
