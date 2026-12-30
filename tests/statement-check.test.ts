import { describe, expect, it } from 'vitest';
import {
  announcedRates,
  chargedRates,
  checkInterest,
  checkToCsv,
  readStatement,
  repoLinked,
  type AgreedRate,
} from '../src/engine/index.ts';
import { exampleStatement } from '../src/state/example-statement.ts';
import { letterToLender } from '../src/state/letter.ts';
import {
  decodeState,
  defaultState,
  encodeState,
  sanitize,
  toAgreed,
} from '../src/state/planner.ts';

const defaults = defaultState(new Date(2026, 11, 30));
const charged = (text: string) => {
  const statement = readStatement(text);
  if (typeof statement === 'string') throw new Error(statement);
  return chargedRates(statement.entries);
};
const check = (text: string, agreed: AgreedRate) => checkInterest(charged(text), agreed);

describe('the message to the lender', () => {
  it('lists the months, the rates and the total', () => {
    const letter = letterToLender(
      check(exampleStatement(), repoLinked(2.65, 3)),
      defaults.check,
      2.65,
    );
    expect(letter).toContain('the RBI repo rate plus 2.65%, reset at least every three months.');
    expect(letter).toContain('Sep 2025: 8.65% charged, at most 8.25% agreed, ₹1,225 too much');
    expect(letter).toContain(
      'Oct 2025 to Jan 2026: 8.65% charged, at most 8.15% agreed, ₹6,249 too much',
    );
    expect(letter).toContain(
      'Together that is ₹7,474. With the interest it has drawn since, my balance on 30 Nov 2026 is ₹8,087 higher than it should be.',
    );
    expect(letter).not.toContain('taken');
  });

  it('is fair about months that were too cheap, and about refunds', () => {
    // The first of each month, so a run is named after the days on which interest was added.
    const text = `
      01/03/2026 INTEREST 7,000.00 10,00,000.00
      01/04/2026 INTEREST 9,342.00 10,09,342.00
      01/05/2026 INTEREST 9,126.00 10,18,468.00
      01/06/2026 INTEREST 7,000.00 10,25,468.00
      10/06/2026 INTEREST REVERSAL 500.00 10,24,968.00
      01/07/2026 INTEREST 7,583.00 10,32,551.00`;
    const letter = letterToLender(
      check(text, announcedRates(9, [])),
      { ...defaults.check, follows: 'told' },
      0,
    );
    expect(letter).toContain('with the rates you told me.');
    expect(letter).toContain('Apr 2026 to May 2026: 11% charged, at most 9% agreed');
    expect(letter).toMatch(/In other months I was charged ₹\d{3} less than agreed/);
    expect(letter).toContain('I have taken off the ₹500 of interest you gave back.');
  });
});

describe('what was agreed', () => {
  it('is taken from the start of the statement until the user says otherwise', () => {
    const start = charged(exampleStatement());
    expect(toAgreed(defaults.check, start)).toMatchObject({ marginPct: 2.65, ratePct: 9.15 });
    const day = start.periods[0]?.from ?? 0;
    expect(toAgreed({ ...defaults.check, marginPct: 3 }, start).agreed(day).high).toBe(9.5);
    const told = { ...defaults.check, follows: 'told' as const };
    expect(toAgreed(told, start).agreed(day)).toEqual({ low: 9.15, high: 9.15 });
    expect(toAgreed({ ...told, ratePct: 9 }, start).agreed(day).high).toBe(9);
    // Nothing has been read yet.
    expect(toAgreed(defaults.check, { basis: 'days', periods: [], refund: 0 })).toMatchObject({
      marginPct: 0,
      ratePct: 0,
    });
  });

  it('survives a link, and anything odd in one is dropped', () => {
    const state = {
      ...defaults,
      check: {
        follows: 'told' as const,
        marginPct: 2.4,
        resetMonths: 1,
        ratePct: 9,
        changes: [{ from: '2026-04', ratePct: 8.75 }],
      },
    };
    expect(decodeState(encodeState(state), defaults)).toEqual(state);
    const odd = {
      follows: 'x',
      marginPct: 'a',
      resetMonths: 7,
      changes: [{ from: 'x', ratePct: 99 }],
    };
    expect(sanitize({ check: odd }, defaults).check).toEqual({
      follows: 'repo',
      marginPct: null,
      resetMonths: 3,
      ratePct: null,
      changes: [{ from: defaults.loan.firstEmi, ratePct: 0 }],
    });
  });
});

it('writes the check as a spreadsheet', () => {
  const csv = checkToCsv(check(exampleStatement(), repoLinked(2.65, 3))).split('\r\n');
  expect(csv).toHaveLength(34);
  expect(csv[1]).toBe('2024-04-30,30,3862166.67,29046.00,9.150,9.150,9.150,0.00');
  expect(csv[19]).toBe('2025-10-31,31,3722551.97,27348.00,8.650,8.150,8.150,1580.80');
});
