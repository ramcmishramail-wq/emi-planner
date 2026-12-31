import * as fc from 'fast-check';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { emiFor, isMonth } from '../src/engine/index.ts';
import { defaultState, planOf, sanitize, type PlannerState } from '../src/state/planner.ts';
import { VIEWS } from '../src/ui/App.tsx';
import { TOOL_IDS } from '../src/ui/Tools.tsx';

const defaults = defaultState(new Date(2026, 11, 30));
const plan: PlannerState = {
  ...defaults,
  rateChanges: [{ from: '2028-01', ratePct: 9.25, adjust: 'both' }],
};
/** The example, with something in every list. */
const full: PlannerState = {
  ...plan,
  kept: [planOf(plan)],
  check: { ...plan.check, changes: [{ from: '2025-06', ratePct: 9 }] },
};

/** Every word that a choice in the planner can stand for. */
const WORDS = [
  ...['emi', 'tenure', 'both', 'rise2022', 'all', 'repo', 'told', 'old', 'new', 'flat'],
  ...[
    'reducing',
    'once',
    'monthly',
    'none',
    'part',
    'end',
    'interest',
    'seventy',
    'sixty',
    'half',
    'My card',
    'vehicle',
    'nothing',
    'year',
    'never',
    'rate',
    'repay',
    'held',
  ],
];
const round = (x: number): number => Math.round(x * 100) / 100;

/** Something else for the same place in a saved plan. What can't be typed there is repaired later. */
function another(value: unknown): fc.Arbitrary<unknown> {
  if (typeof value === 'number') {
    return fc.oneof(
      { weight: 3, arbitrary: fc.constant(value) },
      {
        weight: 3,
        arbitrary: fc.double({ min: 0, max: 3, noNaN: true }).map((f) => round(f * value)),
      },
      { weight: 1, arbitrary: fc.integer({ min: 0, max: 60 }) },
      { weight: 2, arbitrary: fc.constantFrom(0, 1, 2, 5, 12, 40, 100, 480, 1_000, 100_00_00_000) },
    );
  }
  if (value === null) return fc.constantFrom(null, 0, 1, 2, 9.5, 5_000, 48);
  if (typeof value === 'boolean') return fc.boolean();
  if (typeof value === 'string') {
    return isMonth(value)
      ? fc
          .tuple(fc.integer({ min: 2020, max: 2045 }), fc.integer({ min: 1, max: 12 }))
          .map(([year, month]) => `${year}-${String(month).padStart(2, '0')}`)
      : fc.constantFrom(value, ...WORDS);
  }
  if (Array.isArray(value)) return fc.array(fc.oneof(...value.map(another)), { maxLength: 4 });
  return fc.record(
    Object.fromEntries(Object.entries(value as object).map(([key, x]) => [key, another(x)])),
  );
}
const wholeLoan = { ...full, fixed: { ...full.fixed, fixedMonths: null } };
const anyState = fc
  .oneof(another(full), another(wholeLoan))
  .map((state) => sanitize(state, defaults));

const nothing = (): void => undefined;
function wordsOf(tool: (typeof TOOL_IDS)[number], state: PlannerState): string {
  const View = VIEWS[tool];
  const html = renderToStaticMarkup(
    <View
      state={state}
      update={nothing}
      statement={null}
      setStatement={nothing}
      openPlan={nothing}
    />,
  );
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

/** What a broken calculation would leave on the page. */
const BROKEN = /NaN|undefined|null|Infinity|∞|\[object|−\u2060?₹0(?![\d,.])|(?<!\d)-\d*\.?\d+e|₹-/;
/** A difference of nothing, which needs other words. */
const NO_DIFFERENCE =
  /₹0 (?:more|less|better off|worse off|of interest|this month)|another ₹0(?!,)/;

const numRuns = Number(process.env.RUNS ?? 100);

describe('every page makes sense whatever is typed', () => {
  it.each(TOOL_IDS)(
    '%s',
    async (tool) => {
      await fc.assert(
        fc.property(anyState, (state) => {
          const words = wordsOf(tool, state);
          expect(words).not.toMatch(BROKEN);
          expect(words).not.toMatch(NO_DIFFERENCE);
        }),
        { numRuns },
      );
    },
    50 * numRuns,
  );
});

describe('the PMAY subsidy', () => {
  // Few random plans meet every rule of the scheme, so these always do.
  const { subsidy } = defaults;
  const eligible = fc.record({
    amount: fc.oneof(fc.integer({ min: 1_000, max: 25_00_000 }), fc.constant(8_00_000)),
    ratePct: fc.oneof(
      fc.integer({ min: 0, max: 15_00 }).map((x) => x / 100),
      fc.constantFrom(0, 0.01, 60),
    ),
    months: fc.integer({ min: 61, max: 480 }),
    firstWith: fc.integer({ min: 1, max: 24 }),
    adjust: fc.constantFrom('emi' as const, 'tenure' as const),
    yearly: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 4_00_000 }), fc.nat(100_00_00_000)),
  });
  const words = (patch: Partial<PlannerState['subsidy']>): string =>
    wordsOf('subsidy', { ...defaults, subsidy: { ...subsidy, ...patch } });

  it(
    'makes sense for every loan that can get it',
    async () => {
      await fc.assert(
        fc.property(eligible, (loan) => {
          const text = words(loan);
          expect(text).toMatch(
            /The government pays (?:₹[\d,]+ of your loan|Nothing because the loan)/,
          );
          expect(text).not.toMatch(BROKEN);
          expect(text).not.toMatch(NO_DIFFERENCE);
        }),
        { numRuns: 3 * numRuns },
      );
    },
    150 * numRuns,
  );

  it('says what stands in the way, and what would help', () => {
    expect(words({ price: 36_00_000 })).toContain('Nothing because the home costs more than ₹35');
    expect(words({ ownsHouse: true, hadHelp: true })).toContain('because 2 of the rules below');
    expect(words({ ownsHouse: true })).not.toContain('it pays');
    expect(words({ amount: 28_00_000 })).toMatch(/If you borrow ₹25 lakh, it pays ₹1,80,000/);
    expect(words({ amount: 28_00_000 })).toMatch(/The other ₹3 lakh then has to come from your/);
    expect(words({ months: 60 })).toMatch(/If you take 12 years to repay, it pays ₹1,80,000/);
    // Closing the loan within five years would lose it all again.
    expect(words({ months: 60 })).toContain('You can still repay sooner, after five years');
    const late = words({ months: 60, firstWith: 24 });
    expect(late).toContain('You can still repay sooner, once the last payment has come');
  });

  it('names the way that brings more', () => {
    const small = { amount: 8_00_000, adjust: 'tenure' as const };
    expect(words({ ...small, months: 144 })).not.toContain('it pays');
    // The 5th payment is lost if it comes late and the EMI stays.
    const late = words({ ...small, months: 144, firstWith: 12 });
    expect(late).toContain('The 5th is lost, because you then owe half of the loan or less');
    expect(late).toContain('If you let your EMI go down, it pays ₹1,80,000');
    const short = words({ ...small, months: 72 });
    expect(short).toContain('The last 2 are lost');
    expect(short).toContain('You can prepay a year ₹21,000 without losing another payment');
    expect(short).toMatch(/If you take 12 years to repay, it pays ₹1,80,000/);
    expect(short).toContain('You can still repay sooner, after five years');
  });

  it('weighs prepaying against waiting', () => {
    expect(words({ yearly: 1_39_000 })).not.toContain('costs you');
    const more = words({ yearly: 2_00_000 });
    expect(more).toMatch(/Prepaying ₹2 lakh a year costs you ₹36,000 of it/);
    expect(more).toMatch(/if your savings earn more than 3.37% a year after tax/);
    expect(words({ yearly: 1_40_000 })).toContain('better off whatever your savings earn');
    // The last payment comes after five years here.
    expect(words({ yearly: 2_00_000, firstWith: 24 })).toContain('once the last payment has come');
  });
});

describe('two choices that come to the same', () => {
  it('your own lender matches the new one', () => {
    const { transfer } = defaults;
    const words = wordsOf('switch', {
      ...defaults,
      transfer: { ...transfer, ownRatePct: transfer.newRatePct, ownCost: 0, cost: 0 },
    });
    expect(words).toMatch(/Your own lender saves you ₹[\d.]+ lakh as much as moving would/);
    expect(words).not.toMatch(NO_DIFFERENCE);
  });

  it('an EMI that really costs nothing', () => {
    const { noCost } = defaults;
    const words = wordsOf('no-cost', {
      ...defaults,
      noCost: { ...noCost, price: noCost.cashPrice, fee: 0, ratePct: 0 },
    });
    expect(words).toContain('This EMI costs you Nothing extra against paying ₹57,000 at once');
    expect(words).toContain('At 0% there is no interest');
  });
});

describe('debts that the payments don’t clear', () => {
  const { debts } = defaults;
  const [loan] = debts.list.filter((debt) => !debt.card);
  if (!loan) throw new Error('The example has no loan.');
  const words = (list: typeof debts.list, extra = 0): string =>
    wordsOf('debts', { ...defaults, debts: { extra, list } });

  it('names the ones with too small a payment', () => {
    const slow = { ...loan, name: 'Old loan', payment: 100 };
    const nameless = { ...slow, name: '' };
    const small = { ...loan, balance: 1_000, payment: 500 };
    expect(words([slow, small])).toContain('You pay too little on Old loan.');
    const three = [slow, small, nameless];
    expect(words(three)).toContain('You pay too little on Old loan and Debt 3.');
    expect(words(three, 50_000)).not.toContain('too little');
  });

  it('says nothing about the minimum on a card that is paid off', () => {
    const card = { ...loan, card: true, minimum: 5 as const };
    expect(words([card])).toMatch(/It comes to ₹[\d,]+ this month, and less as the debt shrinks/);
    expect(words([loan, { ...card, balance: 0 }])).not.toContain('It comes to');
  });
});

describe('when an EMI can’t be paid', () => {
  // In most random plans the EMI is either no problem or far out of reach.
  const { shortfall } = defaults;
  const short = fc.record({
    security: fc.constantFrom('home' as const, 'vehicle' as const, 'nothing' as const),
    amount: fc.oneof(fc.integer({ min: 1_000, max: 1_00_00_000 }), fc.constant(1_00_000)),
    ratePct: fc.oneof(
      fc.integer({ min: 0, max: 36_00 }).map((x) => x / 100),
      fc.constantFrom(0, 0.01, 60),
    ),
    months: fc.oneof(fc.integer({ min: 1, max: 24 }), fc.integer({ min: 1, max: 480 })),
    from: fc.constantFrom('2026-11', '2027-01', '2027-08', '2028-02'),
    dueDay: fc.integer({ min: 1, max: 28 }),
    short: fc.integer({ min: 1, max: 24 }),
    /** Of the EMI, and of what is missing, to a few paise. */
    share: fc.oneof(fc.constantFrom(0, 1), fc.double({ min: 0, max: 1.05, noNaN: true })),
    saved: fc.oneof(fc.constant(0), fc.double({ min: 0, max: 1.2, noNaN: true })),
    catchUp: fc.constantFrom('once' as const, 'year' as const, 'end' as const, 'never' as const),
    latePct: fc.constantFrom(0, 5, 18, 36),
    bounce: fc.constantFrom(0, 250, 500, 1_000),
  });
  const words = (patch: Partial<PlannerState['shortfall']>): string =>
    wordsOf('cant-pay', { ...defaults, shortfall: { ...shortfall, ...patch } });

  it(
    'makes sense however much is missing',
    async () => {
      await fc.assert(
        fc.property(short, ({ share, saved, ...loan }) => {
          const principal = loan.amount * 100;
          const emi = emiFor(principal, loan.ratePct, loan.months) / 100;
          const pay = round(share * emi);
          const savings = round(saved * (emi - pay) * loan.short);
          const text = words({ ...loan, pay, savings: Math.max(0, savings) });
          expect(text).toMatch(/You are short of (?:₹[\d,]+ in \d|Nothing because)/);
          expect(text).not.toMatch(BROKEN);
          expect(text).not.toMatch(NO_DIFFERENCE);
          expect(text).not.toMatch(/₹0 (?:a month more|behind|in|on)/);
          // A lower EMI that makes the loan no longer.
          expect(text).not.toMatch(/would take (\d[^.]*?) in place of \1\./);
        }),
        { numRuns: 3 * numRuns },
      );
    },
    150 * numRuns,
  );

  it('says when the loan turns bad, and what would stop that', () => {
    const text = words({});
    expect(text).toContain('You are short of ₹90,352 in 6 months, after what you can pay and your');
    expect(text).toContain('You fall short on 5 Mar 2027 Your savings cover the 2 EMIs before it');
    expect(text).toContain('A break costs you ₹5,187 if you catch up in a year');
    expect(text).toContain('The loan turns bad 4 Jul 2027 if you just pay less');
    expect(text).toContain('What would avoid that ₹20,595 a month, ₹595 more than you can pay');
    expect(text).toContain('₹595 a month more would keep the loan from turning bad.');
    // Typed with paise, the least is less than a rupee away.
    expect(words({ pay: 20_594.6 })).toContain('₹1 a month more would keep');
  });

  it('says what to pay on top if money is back in time', () => {
    const text = words({ short: 3, pay: 0, savings: 0 });
    expect(text).toContain(
      'So would ₹43,392 on top of your EMIs once money is back, if you pay it by 3 Jun 2027.',
    );
    expect(text).toMatch(/5 Apr 2027 Money is back\..*3 Jun 2027 An EMI is 90 days late/);
    expect(words({})).not.toContain('So would');
    expect(words({})).toMatch(/4 Jul 2027 An EMI is 90 days late.*5 Jul 2027 Money is back\./);
  });

  it('warns of the break where paying late is no worse', () => {
    const text = words({ savings: 1_00_000 });
    expect(text).toContain('The loan turns bad Never because no EMI gets 90 days late');
    expect(text).toContain('it can make the loan count as bad at once. Talk to your lender before');
    expect(text).not.toContain('To avoid that');
    expect(text).not.toContain('NPA');
  });

  it('has nothing to ask for if savings fill the gap, or the EMI is no problem', () => {
    const covered = words({ savings: 5_00_000 });
    expect(covered).toContain('Nothing because your savings fill the gap');
    expect(covered).toContain('Savings left after it ₹3,59,648 of ₹5,00,000');
    expect(covered).toContain('They could fill the gap for 1 year 9 months in all');
    expect(covered).not.toContain('Dear Sir');
    expect(words({ pay: 45_000 })).toContain('because you can still pay your EMI of ₹43,392');
    expect(words({ months: 3, savings: 1_00_00_000 })).toContain('3 months until the loan ends');
  });

  it('says what the lender can take, and from when', () => {
    expect(words({})).toMatch(/2 Sep 2027 The earliest day on which the lender can take the home/);
    expect(words({})).toMatch(/2 Oct 2027 The earliest day on which it can sell the home/);
    // It needs a court for a loan this small.
    expect(words({ amount: 1_00_000, months: 12, pay: 0, savings: 0 })).not.toContain('earliest');
    expect(words({ security: 'vehicle' })).toContain('How a lender can take a vehicle');
    expect(words({ security: 'vehicle' })).not.toContain('earliest');
    expect(words({ security: 'nothing' })).toContain('can’t take your things without a court');
  });

  it('counts interest and charges only where there are any', () => {
    expect(words({})).toContain('₹3,850 for that: ₹930 of interest and ₹2,920 of charges. An');
    expect(words({ latePct: 0, bounce: 0 })).toContain('You also owe ₹930 of interest for that.');
    const free = { ratePct: 0, pay: 5_000, savings: 0 };
    expect(words(free)).toMatch(/You also owe ₹[\d,]+ of charges. An agreed break has none/);
    expect(words({ ...free, latePct: 0, bounce: 0 })).not.toContain('You also owe');
  });

  it('says whether paying less for good would be a way out', () => {
    expect(words({})).toContain('no way out, because the interest alone is ₹35,417 a month');
    expect(words({ pay: 40_000, savings: 0 })).toMatch(
      /would take 25 years 7 months in place of 20 years\./,
    );
    expect(words({ pay: 43_391.5, savings: 0 })).not.toContain('for good');
  });
});

describe('breaking a fixed deposit', () => {
  // In most random plans, the money that is needed has nothing to do with the deposit.
  const { deposit } = defaults;
  const rate = (max: number): fc.Arbitrary<number> =>
    fc.oneof(
      fc.integer({ min: 0, max: 100 * max }).map((x) => x / 100),
      fc.constantFrom(0, 5, 6.3),
    );
  const share = fc.oneof(fc.double({ min: 0.01, max: 1.3, noNaN: true }), fc.constant(0.5));
  const anyDeposit = fc
    .record({
      goal: fc.constantFrom('money' as const, 'rate' as const, 'repay' as const),
      amount: fc.oneof(fc.integer({ min: 10_000, max: 2_00_00_000 }), fc.constant(1_00_000)),
      ratePct: rate(12),
      months: fc.oneof(fc.integer({ min: 1, max: 120 }), fc.integer({ min: 1, max: 8 })),
      held: fc.oneof(fc.integer({ min: 0, max: 119 }), fc.integer({ min: 0, max: 8 })),
      heldPct: rate(12),
      takes: fc.constantFrom('lower' as const, 'held' as const),
      penaltyPct: rate(2),
      taxPct: fc.constantFrom(0, 5.2, 31.2, 42.744),
      newPct: rate(12),
      need: share,
      back: fc.integer({ min: 1, max: 40 }),
      way: fc.constantFrom('monthly' as const, 'once' as const, 'never' as const),
      partly: fc.boolean(),
      overPct: rate(3),
      personalPct: rate(30),
      feePct: rate(4),
      owed: fc.oneof(share, fc.integer({ min: 1, max: 20 })),
      loanPct: rate(30),
      loanMonths: fc.oneof(fc.integer({ min: 1, max: 480 }), fc.integer({ min: 1, max: 24 })),
      chargePct: rate(6),
    })
    .map((x) => ({ ...x, need: round(x.need * x.amount), owed: round(x.owed * x.amount) }))
    .filter((x) => x.need >= 1_000 && x.owed >= 1_000);
  const words = (patch: Partial<PlannerState['deposit']>): string =>
    wordsOf('deposit', { ...defaults, deposit: { ...deposit, ...patch } });

  it(
    'makes sense for every deposit',
    async () => {
      await fc.assert(
        fc.property(anyDeposit, (x) => {
          const text = words(x);
          expect(text).toMatch(
            {
              money: /The cheapest way to get ₹[^₹]+ (?:It costs you|It even leaves)|The most that/,
              rate: /If you move it now, you (?:lose|gain) (?:₹|Nothing)/,
              repay: /If you repay the loan with it, you (?:lose|gain) (?:₹|Nothing)/,
            }[x.goal],
          );
          expect(text).not.toMatch(BROKEN);
          expect(text).not.toMatch(NO_DIFFERENCE);
        }),
        { numRuns: 3 * numRuns },
      );
    },
    150 * numRuns,
  );

  it('finds the cheapest way to get money, and for how long it stays that', () => {
    const text = words({});
    expect(text).toContain('The cheapest way to get ₹3 lakh Take out a part It costs you ₹10,643');
    expect(text).toContain('Borrowing on it costs ₹1,879 more ₹12,522 in all');
    expect(text).toContain('Borrowing on it is cheaper Up to 6 months if you need the money for');
    expect(text).toContain('The bank pays for all of it now ₹8,65,104 ₹13,536 less than it has');
    expect(text).toContain('That breaks ₹2,77,423 of what you put in. The other ₹5,22,577 goes on');
    expect(text).toContain('Take a personal loan at 12%, with a fee of ₹7,080 ₹26,655 ₹28,303');

    const whole = words({ partly: false });
    expect(whole).toContain('to get ₹3 lakh Borrow on it It costs you ₹12,522');
    expect(whole).toContain('Breaking it costs ₹3,540 more ₹16,061 in all');
    expect(whole).toContain('Borrowing on it is cheaper Always until the deposit ends');
    expect(whole).toContain('and borrow on it. The EMI is ₹26,000 for 1 year.');
    expect(whole).not.toContain('Take out a part');

    const free = words({ penaltyPct: 0, heldPct: 6.3 });
    expect(free).toContain('Borrowing on it is cheaper Never not even for one month');
    expect(free).toContain('The bank pays for all of it now ₹8,78,640 all that it has earned');
  });

  it('counts with money that is paid back at once, or never', () => {
    const once = words({ way: 'once', back: 2 });
    expect(once).toContain('After 2 months you pay back ₹3,03,661.');
    expect(once).toContain('You pay after 2 months');
    expect(once).not.toContain('Take a personal loan');
    const never = words({ way: 'never', penaltyPct: 5, held: 33 });
    expect(never).toContain('in 3 months, the bank takes ₹3,05,508 from it, and you get the other');
    expect(never).toContain('Take out a part the rest goes on at 6.3% Nothing ₹34,173');
    expect(never).not.toContain('by how long you need the money');
    // The deposit ends sooner than the money would be paid back, so the loan has to as well.
    expect(words({ back: 30 })).toContain('The deposit ends in 1 year 6 months, and a loan on it');
    expect(words({ back: 30 })).toContain('for 1 year 6 months');
  });

  it('says what a deposit can’t give', () => {
    const more = words({ need: 7_50_000 });
    expect(more).toContain('Borrow on it at 7.3% Not possible Take out a part');
    expect(more).toContain('Banks lend up to 90% of what you put in, and that is ₹7.2 lakh here.');
    const most = words({ need: 9_00_000 });
    expect(most).toContain('The most that this deposit can give you ₹8,65,104');
    expect(most).toContain('That is ₹34,896 less than you need.');
    expect(most).not.toContain('Ways to get');
    expect(words({ need: 8_65_103.72 })).toContain('You need all that the bank pays.');
    expect(words({ held: 40 })).toContain('It is over by then.');
  });

  it('says whether a higher rate makes up for the penalty', () => {
    const text = words({ goal: 'rate' });
    expect(text).toContain('If you move it now, you lose ₹8,295 after tax');
    expect(text).toContain('A new deposit has to pay 7.35% for the 1 year 6 months left');
    expect(text).toContain('Keep it. Breaking it costs you ₹13,536 of the interest it has earned.');
    expect(text).toContain('7.25% ₹1,004 less 7.5% ₹1,442 more');
    const early = words({ goal: 'rate', held: 3, newPct: 7.5 });
    expect(early).toContain('If you move it now, you gain ₹20,119');
    expect(early).toContain('a new deposit earns that back in 2 years 9 months, and more.');
    expect(words({ goal: 'rate', penaltyPct: 0, heldPct: 6.3 })).toContain(
      'Move it. Breaking it costs you nothing here, and a new deposit pays more.',
    );
    const same = words({ goal: 'rate', penaltyPct: 0, heldPct: 6.3, newPct: 6.3 });
    expect(same).toContain('you gain Nothing');
    expect(same).toContain('a new deposit pays no more than yours.');
  });

  it('asks which rate the bank takes only where that matters', () => {
    const old = { goal: 'rate' as const, ratePct: 6.05, months: 60, held: 30 };
    expect(words(old)).toContain('What does your bank pay?');
    expect(words({ ...old, heldPct: 6 })).not.toContain('What does your bank pay?');
    expect(words({ ...old, heldPct: 7.5, takes: 'held' })).toContain(
      'The bank pays for all of it now ₹9,39,930 ₹10,353 more than it has earned',
    );
  });

  it('says whether to repay a loan with it, now or later', () => {
    const text = words({ goal: 'repay' });
    expect(text).toContain('If you repay the loan with it, you gain ₹48,464 after tax');
    expect(text).toContain('The loan ends 6 years 8 months sooner and costs ₹26.39 lakh less in');
    expect(text).toContain('It pays for a loan at 5.11% or more. Yours is at 8.5%');
    expect(text).toContain('it costs you only 5.85%, and repaying it still pays.');
    expect(text).not.toContain('The loan doesn’t need all of it.');
    expect(words({ goal: 'repay', loanPct: 7 })).toContain(
      'it costs you only 4.82%, and then it is better to keep the deposit.',
    );
    const late = words({ goal: 'repay', held: 35 });
    expect(late).toContain('you lose ₹16,481');
    expect(late).toContain('until it ends, in 1 month, and repay the loan then.');
    expect(late).not.toContain('sooner');
    const cheap = words({ goal: 'repay', loanPct: 4 });
    expect(cheap).toMatch(/Keep the deposit\. After the penalty and tax/);
  });

  it('uses only as much of it as a small loan needs', () => {
    const small = { goal: 'repay' as const, owed: 1_00_000, loanMonths: 10, loanPct: 18 };
    const part = words({ ...small, chargePct: 2.36 });
    expect(part).toContain('you gain ₹3,135');
    expect(part).toContain('Your lender takes ₹2,360 as its charge');
    expect(part).toContain('You break ₹94,657 of what you put in, and the other ₹7,05,343 goes on');
    expect(part).toContain('EMIs you no longer paid, saved ₹0 ₹1,13,628');
    const whole = words({ ...small, partly: false });
    expect(whole).toContain('The other ₹7,65,104 would go into a new deposit at 6.5%.');
    expect(words({ goal: 'repay' })).not.toContain('Does your bank pay out a part');
  });
});
