import * as fc from 'fast-check';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isMonth } from '../src/engine/index.ts';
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
