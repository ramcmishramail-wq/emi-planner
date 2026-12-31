import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addMonths,
  buildSchedule,
  compareRates,
  everyStart,
  fixedSaves,
  monthsBetween,
  movesBy,
  replayRepo,
  REPO_CHANGES,
  repeats,
  toPaise,
  winsFrom,
  type RateOffers,
  type RatePath,
} from '../../src/engine/index.ts';

const LAKH = toPaise(1_00_000);

const usual: RateOffers = {
  principal: 50 * LAKH,
  months: 240,
  floatingPct: 8.5,
  fixedPct: 9.25,
  fixedMonths: 60,
  exitPct: 2.36,
  endsAfter: 60,
};

const rate = fc.integer({ min: 0, max: 20_00 }).map((x) => x / 100);
const share = fc.double({ min: 0, max: 1, noNaN: true });
const anyOffers = fc
  .record({
    principal: fc.integer({ min: 1_000, max: 10_00_00_000 }).map(toPaise),
    months: fc.integer({ min: 1, max: 480 }),
    floatingPct: rate,
    fixedPct: rate,
    exitPct: fc.constantFrom(0, 2, 2.36),
    fixed: share,
    ended: share,
  })
  .map(({ fixed, ended, ...offers }) => ({
    ...offers,
    fixedMonths: Math.max(1, Math.round(fixed * offers.months)),
    endsAfter: Math.max(1, Math.round(ended * offers.months)),
  }));

const rupees = (paise: number): number => Math.round(paise / 100);
/** A rate that moves by some points every year. */
const yearly =
  (points: number): RatePath =>
  (instalment) =>
    points * Math.floor((instalment - 1) / 12);

/** Interest that the schedule of the Plan tab, with its whole-rupee EMIs, has by some month. */
function planInterest(offers: RateOffers, changes: ReturnType<typeof replayRepo>): number {
  const { principal, months, floatingPct: annualRatePct, endsAfter } = offers;
  const loan = { principal, annualRatePct, months, firstEmi: '2027-01' };
  const { rows } = buildSchedule(loan, { rateChanges: changes });
  return rows.slice(0, endsAfter).reduce((total, row) => total + row.interest, 0);
}

describe('published figures', () => {
  // realcostiq.com: ₹75 lakh over 20 years, fixed at 8.9%, or floating from 8.75%.
  const theirs = { ...usual, principal: 75 * LAKH, floatingPct: 8.75, fixedPct: 8.9 };

  it('interest of the first five years, for six ways in which the rate could move', () => {
    const floating = (path: RatePath): number => rupees(compareRates(theirs, path).floating);
    expect(rupees(compareRates(theirs, movesBy(0)).fixed)).toBe(31_64_331);
    expect(floating(yearly(-0.25))).toBe(29_29_525);
    expect(floating(movesBy(0))).toBe(31_08_185);
    expect(floating((instalment) => (instalment > 24 ? 0.25 : 0))).toBe(31_61_977);
    expect(floating((instalment) => (instalment > 12 ? 0.25 : 0))).toBe(31_81_532);
    expect(floating(yearly(0.25))).toBe(32_87_691);
    expect(floating(yearly(0.5))).toBe(34_67_974);
  });

  it('interest over the whole loan, at four rates', () => {
    const whole = (floatingPct: number): number =>
      rupees(compareRates({ ...theirs, floatingPct, endsAfter: 240 }, movesBy(0)).floating);
    expect(whole(8.75)).toBe(84_06_793);
    expect(whole(9.75)).toBe(95_73_303);
    expect(whole(10.9)).toBe(1_09_57_047);
    expect(whole(11.9)).toBe(1_21_94_204);
  });
});

describe('what each rate costs', () => {
  it('matches the schedule of the Plan tab, but for EMIs in whole rupees', async () => {
    await fc.assert(
      fc.property(
        anyOffers,
        fc.constantFrom(
          { from: '2005-10', to: '2008-07' },
          { from: '2008-10', to: '2009-04' },
          { from: '2010-03', to: '2011-10' },
          { from: '2004-04', to: '2026-12' },
        ),
        (offers, period) => {
          const got = compareRates(offers, repeats(period)).floating;
          const plan = planInterest(offers, replayRepo(offers.floatingPct, period, 3, 'emi'));
          // An EMI that is up to ₹1 higher repays the loan a little sooner, which saves interest.
          const { endsAfter: n } = offers;
          const highest = (offers.floatingPct + 4.25) / 1200;
          const most = 100 * highest * n ** 2 * (1 + highest) ** n + n + 100;
          expect(got - plan).toBeGreaterThan(-n - 100);
          expect(got - plan).toBeLessThan(most);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('is the same for two equal rates, if the floating one stays', async () => {
    await fc.assert(
      fc.property(anyOffers, (offers) => {
        const same = { ...offers, fixedPct: offers.floatingPct };
        const { floating, fixed, exitCharge } = compareRates(same, movesBy(0));
        expect(fixed - exitCharge).toBe(floating);
      }),
    );
  });

  it('is nothing at 0%, and not a hair below it', () => {
    const free = { ...usual, principal: 29_82_008_00, months: 31, floatingPct: 0, fixedPct: 0 };
    expect(compareRates({ ...free, fixedMonths: 1, endsAfter: 1 }, movesBy(0))).toEqual({
      floating: 0,
      fixed: 0,
      exitCharge: 0,
      lastEmi: toPaise(96_194),
    });
  });

  it('is all the interest there is, if the loan runs to its end', () => {
    const { fixed, floating, exitCharge } = compareRates(
      { ...usual, fixedMonths: 240, endsAfter: 240 },
      movesBy(0),
    );
    const interest = (annualRatePct: number): number =>
      planInterest({ ...usual, floatingPct: annualRatePct, endsAfter: 240 }, []);
    expect(exitCharge).toBe(0);
    // An EMI that is up to ₹1 higher saves at most this by the end, with the interest on it.
    const most = (annualRatePct: number): number =>
      (100 * ((1 + annualRatePct / 1200) ** 240 - 1)) / (annualRatePct / 1200);
    for (const [got, ratePct] of [[floating, 8.5] as const, [fixed, 9.25] as const]) {
      expect(got).toBeGreaterThan(interest(ratePct));
      expect(got).toBeLessThan(interest(ratePct) + most(ratePct));
    }
  });

  it('moves the EMI from the fourth month on, and leaves the first three alone', () => {
    const after = (endsAfter: number): number =>
      compareRates({ ...usual, endsAfter }, movesBy(2)).floating -
      compareRates({ ...usual, endsAfter }, movesBy(0)).floating;
    expect(after(3)).toBe(0);
    // Two points on ₹49.76 lakh for a month.
    expect(rupees(after(4))).toBe(8_293);
    expect(compareRates(usual, movesBy(0)).lastEmi).toBe(toPaise(43_392));
    expect(compareRates(usual, movesBy(2)).lastEmi).toBe(toPaise(49_865));
  });

  it('never takes a rate below zero', () => {
    const cheap = { ...usual, floatingPct: 1 };
    const { floating, lastEmi } = compareRates(cheap, movesBy(-2));
    expect(floating).toBe(compareRates(cheap, movesBy(-1)).floating);
    // Interest for three months, and then only the loan is left to repay.
    expect(floating).toBe(compareRates({ ...cheap, endsAfter: 3 }, movesBy(0)).floating);
    expect(lastEmi).toBeLessThan(toPaise(21_000));
  });

  it('is the same loan again once the rate is no longer fixed', () => {
    const later = (endsAfter: number): number =>
      fixedSaves({ ...usual, floatingPct: 9.25, fixedMonths: 24, endsAfter }, movesBy(0));
    expect([later(24), later(25), later(240)]).toEqual([0, 0, 0]);
    // The floating rate then reaches this loan too, at whatever it is by that time.
    const path = movesBy(1);
    const rose = compareRates({ ...usual, fixedMonths: 24, endsAfter: 240 }, path);
    const kept = compareRates({ ...usual, fixedMonths: 240, endsAfter: 240 }, path);
    expect(rose.fixed).toBeGreaterThan(kept.fixed);
  });
});

describe('ending the loan while its rate is fixed', () => {
  it('costs a share of what is still owed', () => {
    const { fixed, exitCharge } = compareRates({ ...usual, endsAfter: 36 }, movesBy(0));
    const free = compareRates({ ...usual, endsAfter: 36, exitPct: 0 }, movesBy(0));
    expect(fixed - free.fixed).toBe(exitCharge);
    const { rows } = buildSchedule({
      principal: usual.principal,
      annualRatePct: 9.25,
      months: 240,
      firstEmi: '2027-01',
    });
    const owed = rows[35]?.closing ?? 0;
    expect(Math.abs(exitCharge - owed * 0.0236)).toBeLessThan(100);
  });

  it('is free on the day the fixed time is over, and after it', () => {
    const charge = (endsAfter: number): number =>
      compareRates({ ...usual, endsAfter }, movesBy(0)).exitCharge;
    expect(charge(59)).toBeGreaterThan(0);
    expect([charge(60), charge(61), charge(240)]).toEqual([0, 0, 0]);
  });
});

describe('the rise from which the fixed rate wins', () => {
  it('is the smallest hundredth of a point that will do', async () => {
    await fc.assert(
      fc.property(anyOffers, (offers) => {
        const from = winsFrom(offers);
        if (!Number.isFinite(from)) return;
        expect(fixedSaves(offers, movesBy(from))).toBeGreaterThanOrEqual(0);
        expect(fixedSaves(offers, movesBy(from - 0.01))).toBeLessThan(0);
      }),
      { numRuns: 300 },
    );
  });

  it('grows with the fixed rate', () => {
    const from = [7.5, 8.4, 8.5, 8.6, 9.25, 10.5, 12].map((fixedPct) =>
      winsFrom({ ...usual, fixedPct }),
    );
    expect(from).toEqual([-1.05, -0.1, 0, 0.11, 0.8, 2.12, 3.71]);
  });

  it('is nothing for two equal rates', async () => {
    await fc.assert(
      fc.property(anyOffers, (offers) => {
        const same = { ...offers, fixedPct: offers.floatingPct, exitPct: 0 };
        // A rate that can't fall, or a loan so small or so short that a change can't be felt.
        expect(winsFrom(same)).toBeLessThanOrEqual(0);
      }),
    );
  });

  it('is never, or always, if the floating rate can’t move in time', () => {
    const short = { ...usual, endsAfter: 3, exitPct: 0 };
    expect(winsFrom(short)).toBe(Infinity);
    expect(winsFrom({ ...short, fixedPct: 8.4 })).toBe(-Infinity);
    // A rate that is fixed for no longer than that has nothing to win either.
    expect(winsFrom({ ...usual, fixedMonths: 3 })).toBe(Infinity);
  });
});

describe('what the RBI did', () => {
  it('reaches the loan as it does in the Plan tab, reset every three months', () => {
    const periods = [
      { from: '2005-10', to: '2008-07' },
      { from: '2008-10', to: '2009-04' },
      { from: '2010-03', to: '2011-10' },
      { from: '2022-05', to: '2023-02' },
      { from: '2024-01', to: '2026-12' },
      { from: '2012-02', to: '2012-02' },
    ];
    for (const period of periods) {
      const changes = replayRepo(8.5, period, 3, 'emi');
      const path = repeats(period);
      const wrong = Array.from({ length: 60 }, (_, i) => i + 1).filter((instalment) => {
        const want = changes.filter((c) => c.month <= instalment).at(-1)?.annualRatePct ?? 8.5;
        return Math.abs(8.5 + path(instalment) - want) > 1e-9;
      });
      expect(wrong).toEqual([]);
    }
  });

  const starts = everyStart(usual);
  const [last = ''] = REPO_CHANGES.at(-1) ?? [];
  const known = monthsBetween('2004-04', last.slice(0, 7)) + 1;

  it('is replayed from every month that has the whole loan behind it', () => {
    expect(starts).toHaveLength(known - 60 + 1);
    starts.forEach(({ from }, i) => expect(from).toBe(addMonths('2004-04', i)));
    expect(starts.at(-1)?.from).toBe(addMonths(last.slice(0, 7), -59));
    // One that runs as long as the records do, and one that is a month longer.
    const long = { ...usual, months: 480 };
    expect(everyStart({ ...long, endsAfter: known })).toHaveLength(1);
    expect(everyStart({ ...long, endsAfter: known + 1 })).toEqual([]);
  });

  it('starts from the repo rate of the day before', () => {
    const repo = (month: string): number | undefined =>
      starts.find(({ from }) => from === month)?.repoPct;
    expect(repo('2004-04')).toBe(6);
    // It went from 9% to 8% on 20 October 2008, and to 7.5% on 3 November.
    expect([repo('2008-10'), repo('2008-11'), repo('2008-12')]).toEqual([9, 8, 7.5]);
    // From 4% to 4.4% on 4 May 2022.
    expect([repo('2022-01')]).toEqual([4]);
  });

  it('gives the same as following one period by hand', () => {
    const at = (month: string): number | undefined =>
      starts.find(({ from }) => from === month)?.saves;
    // The best and the worst month in which the example could have begun.
    const sorted = [...starts].sort((a, b) => a.saves - b.saves);
    expect([sorted[0]?.from, sorted.at(-1)?.from]).toEqual(['2008-10', '2010-03']);
    for (const from of ['2008-10', '2010-03', '2019-02']) {
      const period = { from, to: addMonths(from, 59) };
      const floating = planInterest(usual, replayRepo(8.5, period, 3, 'emi'));
      const fixed = planInterest({ ...usual, floatingPct: 9.25 }, []);
      expect(Math.abs((at(from) ?? NaN) - (floating - fixed))).toBeLessThan(toPaise(20));
    }
  });
});
