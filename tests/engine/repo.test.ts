import { describe, expect, it } from 'vitest';
import {
  addMonths,
  buildSchedule,
  replayRepo,
  REPO_CHANGES,
  repoMoves,
  toPaise,
  type Loan,
} from '../../src/engine/index.ts';

const rise2010 = { from: '2010-03', to: '2011-10' };
const cuts2019 = { from: '2019-02', to: '2020-05' };
const rise2022 = { from: '2022-05', to: '2023-02' };

describe('repo rate history', () => {
  it('is in date order, and every entry changes the rate', () => {
    REPO_CHANGES.forEach(([day, rate], i) => {
      const previous = REPO_CHANGES[i - 1];
      expect(day).toMatch(/^20\d\d-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/);
      if (!previous) return;
      expect(day > previous[0]).toBe(true);
      expect(rate).not.toBe(previous[1]);
      // The RBI has never moved by more than a point at once since 2004.
      expect(Math.abs(rate - previous[1])).toBeLessThanOrEqual(1);
    });
  });

  it('adds up the moves of a period', () => {
    expect(repoMoves({ from: '2005-10', to: '2008-07' })).toEqual({ count: 10, points: 3 });
    expect(repoMoves({ from: '2008-10', to: '2009-04' })).toEqual({ count: 6, points: -4.25 });
    expect(repoMoves(rise2010)).toEqual({ count: 13, points: 3.75 });
    expect(repoMoves(rise2022)).toEqual({ count: 6, points: 2.5 });
    expect(repoMoves(cuts2019)).toEqual({ count: 7, points: -2.5 });
    expect(repoMoves({ from: '2025-02', to: '2025-12' })).toEqual({ count: 4, points: -1.25 });
    expect(repoMoves({ from: '2020-06', to: '2022-04' })).toEqual({ count: 0, points: 0 });
  });
});

describe('replaying a period', () => {
  it('moves the loan by the same points, one instalment after each change', () => {
    const changes = replayRepo(8.5, rise2022, 1, 'emi');
    expect(changes.map((c) => [c.month, c.annualRatePct])).toEqual([
      [2, 8.9], // May 2022
      [3, 9.4], // June
      [5, 9.9], // August
      [6, 10.4], // September
      [9, 10.75], // December
      [11, 11], // February 2023
    ]);
    expect(changes.every((c) => c.adjust === 'emi')).toBe(true);
  });

  it('counts two changes in one month as one', () => {
    // The RBI moved on 2 and 27 July 2010.
    const july = replayRepo(8.5, { from: '2010-07', to: '2010-07' }, 1, 'tenure');
    expect(july).toEqual([{ month: 2, annualRatePct: 9, adjust: 'tenure' }]);
  });

  it('waits for the next reset when the lender resets every three months', () => {
    const changes = replayRepo(8.5, rise2022, 3, 'emi');
    expect(changes.map((c) => [c.month, c.annualRatePct])).toEqual([
      [4, 9.4], // May and June
      [7, 10.4], // August and September
      [10, 10.75], // December
      [13, 11], // February
    ]);
  });

  it('keeps every decimal of the rate', () => {
    const changes = replayRepo(8.125, rise2022, 3, 'emi');
    expect(changes.map((c) => c.annualRatePct)).toEqual([9.025, 10.025, 10.375, 10.625]);
  });

  it('never takes the rate below zero', () => {
    const changes = replayRepo(1, cuts2019, 1, 'emi');
    expect(changes.at(-1)?.annualRatePct).toBe(0);
    expect(Math.min(...changes.map((c) => c.annualRatePct))).toBe(0);
  });

  it('gives no changes for a quiet period', () => {
    expect(replayRepo(8.5, { from: '2020-06', to: '2022-04' }, 1, 'emi')).toEqual([]);
  });

  it('feeds a schedule', () => {
    const loan: Loan = {
      principal: toPaise(50_00_000),
      annualRatePct: 8.5,
      months: 240,
      firstEmi: '2027-01',
    };
    const byEmi = buildSchedule(loan, { rateChanges: replayRepo(8.5, rise2010, 1, 'emi') });
    expect(byEmi.months).toBe(240);
    expect(byEmi.rows[0]?.annualRatePct).toBe(8.5);
    expect(byEmi.rows.at(-1)?.annualRatePct).toBe(12.25);
    expect(byEmi.rows.find((r) => r.annualRatePct === 12.25)?.date).toBe(addMonths('2027-01', 20));

    // The same moves can't be absorbed by the tenure alone, so the EMI has to rise as well.
    const byTenure = buildSchedule(loan, { rateChanges: replayRepo(8.5, rise2010, 1, 'tenure') });
    expect(byTenure.months).toBe(360);
    expect(byTenure.notices.length).toBeGreaterThan(0);
    expect(byTenure.totalInterest).toBeGreaterThan(byEmi.totalInterest);
  });
});
