import { describe, expect, it } from 'vitest';
import { calendarTicks, elapsedTicks, valueTicks, yearTicks } from '../src/ui/ticks.ts';

const texts = (ticks: { text: string }[]) => ticks.map((t) => t.text);

describe('labels under a chart', () => {
  it('puts a year on its own January', () => {
    const ticks = calendarTicks('2027-11', 241, 9);
    expect(ticks[0]).toEqual({ index: 2, text: '2028' });
    expect(ticks[1]).toEqual({ index: 38, text: '2031' });
    expect(calendarTicks('2027-01', 241, 9)[0]).toEqual({ index: 0, text: '2027' });
  });

  it('names months when a loan is too short for years, and never repeats a label', () => {
    expect(texts(calendarTicks('2027-01', 13, 5))).toEqual([
      'Jan 2027',
      'Apr 2027',
      'Jul 2027',
      'Oct 2027',
      'Jan 2028',
    ]);
    for (const count of [2, 13, 25, 37, 49, 61, 121, 241, 361, 481]) {
      for (const most of [1, 3, 4, 9]) {
        const shown = texts(calendarTicks('2027-06', count, most));
        expect(new Set(shown).size).toBe(shown.length);
        expect(shown.length).toBeLessThanOrEqual(most);
      }
    }
  });

  it('counts elapsed time in months or whole years, not both', () => {
    expect(texts(elapsedTicks(24, 9))).toEqual([
      '0',
      '3 mo',
      '6 mo',
      '9 mo',
      '12 mo',
      '15 mo',
      '18 mo',
      '21 mo',
    ]);
    expect(texts(elapsedTicks(181, 9))).toEqual([
      '0',
      '2 yr',
      '4 yr',
      '6 yr',
      '8 yr',
      '10 yr',
      '12 yr',
      '14 yr',
    ]);
  });

  it('thins out financial years', () => {
    expect(texts(yearTicks(2026, 3, 9))).toEqual(['2026-27', '2027-28', '2028-29']);
    expect(yearTicks(2026, 30, 4).map((t) => t.index)).toEqual([0, 10, 20]);
  });
});

describe('values beside a chart', () => {
  it('are round and cover the data', () => {
    expect(valueTicks(0, 97)).toEqual([0, 25, 50, 75, 100]);
    expect(valueTicks(-3, 8)[0]).toBeLessThanOrEqual(-3);
    expect(valueTicks(0, 0)).toEqual([0]);
  });

  it('leave no empty band for a value that is barely past the last one', () => {
    expect(valueTicks(-1, 900)).toEqual([0, 250, 500, 750, 1000]);
    expect(valueTicks(0, 1001)).toEqual([0, 500, 1000]);
    expect(valueTicks(-8, 900)[0]).toBe(-250);
  });
});
