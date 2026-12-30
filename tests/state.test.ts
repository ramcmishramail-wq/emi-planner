import { describe, expect, it } from 'vitest';
import { buildSchedule } from '../src/engine/index.ts';
import {
  axisMoney,
  duration,
  inr,
  inrShort,
  monthLabel,
  parseAmount,
} from '../src/state/format.ts';
import {
  decodeState,
  defaultState,
  encodeState,
  sanitize,
  toEngine,
} from '../src/state/planner.ts';
import { ticks } from '../src/ui/charts.tsx';

const defaults = defaultState(new Date(2026, 11, 30));

describe('amounts', () => {
  it.each([
    ['50,00,000', 5_000_000],
    ['₹50L', 5_000_000],
    ['50 lakh', 5_000_000],
    ['1.1cr', 11_000_000],
    ['2.5 crore', 25_000_000],
    ['75k', 75_000],
    ['8.5%', 8.5],
    ['.5', 0.5],
  ])('reads %s', (text, value) => expect(parseAmount(text)).toBe(value));

  it.each(['', 'abc', '5 dollars', '-5', '1.2.3', 'constructor'])('refuses %j', (text) =>
    expect(parseAmount(text)).toBeNull(),
  );

  it('uses Indian grouping and units', () => {
    expect(inr(1234567_00)).toBe('₹12,34,567');
    expect(inr(-500_00)).toBe('−₹500');
    expect(inrShort(52_40_000_00)).toBe('₹52.4 lakh');
    expect(inrShort(99_99_800_00)).toBe('₹1 crore');
    expect(inrShort(-1_25_00_000_00)).toBe('−₹1.25 crore');
    expect(inrShort(900_00)).toBe('₹900');
    expect([0, 5000_00, 2_50_000_00, 1_50_00_000_00].map(axisMoney)).toEqual([
      '0',
      '5K',
      '2.5L',
      '1.5Cr',
    ]);
  });

  it('writes durations and months', () => {
    expect(duration(13)).toBe('1 year 1 month');
    expect(duration(24)).toBe('2 years');
    expect(duration(0)).toBe('0 months');
    expect(monthLabel('2027-01')).toBe('Jan 2027');
  });
});

describe('chart ticks', () => {
  it('cover the data with round steps', () => {
    expect(ticks(0, 97)).toEqual([0, 25, 50, 75, 100]);
    expect(ticks(-3, 8)[0]).toBeLessThanOrEqual(-3);
    expect(ticks(0, 0)).toEqual([0]);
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
        rateChanges: Array(5000).fill({ ratePct: 9 }),
        compare: { offers: [] },
      },
      defaults,
    );
    expect(bad.loan).toEqual(defaults.loan);
    expect(bad.prepayments).toHaveLength(2);
    expect(bad.prepayments[0]).toMatchObject({ amount: 0, everyMonths: 0 });
    expect(bad.rateChanges).toHaveLength(12);
    expect(bad.compare.offers).toEqual(defaults.compare.offers);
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
