import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  dayNumber,
  emiFor,
  extraToStayGood,
  goLate,
  lateCharges,
  leastToStayGood,
  monthlyInterest,
  plannedLoan,
  shiftMonths,
  shortMonths,
  takeBreak,
  toPaise,
  type CatchUp,
  type Shortfall,
} from '../../src/engine/index.ts';
import { dayLabel } from '../../src/state/format.ts';

const on = (year: number, month: number, day: number): number => {
  const found = dayNumber(year, month, day);
  if (found === null) throw new Error('no such day');
  return found;
};

/** ₹50 lakh at 8.5% for 20 years. The EMI is ₹43,392, and the next one is due on 5 January 2027. */
const home: Shortfall = {
  principal: toPaise(50_00_000),
  annualRatePct: 8.5,
  months: 240,
  firstDue: on(2027, 1, 5),
  short: 6,
  pay: toPaise(20_000),
  savings: toPaise(50_000),
};
const EMI = toPaise(43_392);

/** A break in which nothing at all is paid. */
const pause = (principal: number, annualRatePct: number, months: number, short: number) =>
  takeBreak({
    principal: toPaise(principal),
    annualRatePct,
    months,
    firstDue: on(2020, 4, 1),
    short,
    pay: 0,
    savings: 0,
  });

const reachedOn = (shortfall: Shortfall): (string | null)[] => {
  const { watched, watchedMore, bad } = goLate(shortfall).reached;
  return [watched, watchedMore, bad].map((day) => (day === null ? null : dayLabel(day)));
};

const any = fc.record({
  principal: fc.integer({ min: 1_000, max: 1_00_00_000 }).map(toPaise),
  annualRatePct: fc.oneof(
    fc.integer({ min: 0, max: 40_00 }).map((x) => x / 100),
    fc.constant(0),
  ),
  months: fc.oneof(fc.integer({ min: 1, max: 480 }), fc.integer({ min: 1, max: 30 })),
  firstDue: fc.integer({ min: on(2020, 1, 1), max: on(2030, 12, 31) }),
  short: fc.integer({ min: 1, max: 24 }),
  /** Shares of the EMI that can be paid, and EMIs that the savings are worth. */
  share: fc.oneof(fc.double({ min: 0, max: 1.1, noNaN: true }), fc.constantFrom(0, 1)),
  saved: fc.oneof(fc.double({ min: 0, max: 8, noNaN: true }), fc.constant(0)),
});
const anyShortfall = any.map(({ share, saved, ...loan }): Shortfall => {
  const emi = emiFor(loan.principal, loan.annualRatePct, loan.months);
  return { ...loan, pay: Math.round(emi * share), savings: Math.round(emi * saved) };
});

describe('a break from the EMIs', () => {
  it('costs what emicalculator.net works out', () => {
    // Its EMIs keep their paise, and its last month can be a part of one.
    const cases = [
      [5_00_000, 12, 60, 5_15_151, 62.5, 28_009, 11_459],
      [30_00_000, 9, 120, 30_68_008, 124.5, 1_70_150, 38_864],
      [50_00_000, 9, 180, 51_13_346, 188.9, 4_51_335, 51_863],
      [50_00_000, 9, 240, 51_13_346, 256.1, 7_25_693, 46_006],
    ] as const;
    for (const [principal, rate, months, owed, after, cost, emi] of cases) {
      const { ways, ...rest } = pause(principal, rate, months, 3);
      expect(Math.round(rest.owed / 100)).toBe(owed);
      expect(ways.never?.months).toBe(3 + Math.ceil(after));
      expect(Math.abs((ways.never?.cost ?? 0) / 100 - cost)).toBeLessThan(45);
      // It also gives the EMI that repays the loan in as many months as before the break.
      expect(Math.abs(emiFor(rest.owed, rate, months) / 100 - emi)).toBeLessThanOrEqual(1);
    }
  });

  it('costs what freed.care works out', () => {
    const cases = [
      [30_00_000, 8.5, 180, 3, 30_64_203, 2_36_075],
      [30_00_000, 8.5, 180, 6, 31_29_779, 4_91_788],
      [5_00_000, 14, 36, 3, 5_17_705, 27_289],
      [5_00_000, 14, 36, 6, 5_36_037, 56_086],
    ] as const;
    for (const [principal, rate, months, short, owed, cost] of cases) {
      const { ways, ...rest } = pause(principal, rate, months, short);
      expect(Math.round(rest.owed / 100)).toBe(owed);
      expect(Math.abs((ways.never?.cost ?? 0) / 100 - cost)).toBeLessThan(25);
    }
  });

  it('costs what SBI told its borrowers in 2020', () => {
    // ₹2.34 lakh, or 8 EMIs, and ₹19,000, or 1.5 EMIs. SBI did not name the rate. It was near 8.5%.
    const house = pause(30_00_000, 8.47, 180, 3).ways.never;
    expect((house?.cost ?? 0) / 1e7).toBeCloseTo(2.34, 2);
    expect((house?.cost ?? 0) / (house?.emi ?? 1)).toBeCloseTo(8, 0);
    const car = pause(6_00_000, 8.5, 54, 3).ways.never;
    expect((car?.cost ?? 0) / 1e5).toBeCloseTo(19, 0);
    expect((car?.cost ?? 0) / (car?.emi ?? 1)).toBeCloseTo(1.4, 1);
  });

  it('costs less, the sooner what is missing is paid back', () => {
    const { missing, owed, planned, ways } = takeBreak(home);
    // Savings pay two EMIs, and ₹3,216 of the third.
    expect(missing).toBe(6 * (EMI - home.pay) - home.savings);
    expect(owed - planned).toBeGreaterThan(missing);
    expect(ways.once).toEqual({ emi: EMI, months: 240, cost: owed - planned - missing });
    expect(ways.year).toMatchObject({ emi: toPaise(51_354), months: 240 });
    expect(ways.end).toMatchObject({ emi: toPaise(44_192), months: 240 });
    expect(ways.never).toMatchObject({ emi: EMI, months: 252 });
    const costs = (['once', 'year', 'end', 'never'] as const).map((way) =>
      Math.round((ways[way]?.cost ?? 0) / 100),
    );
    expect(costs).toEqual([930, 5_187, 96_823, 4_07_003]);
  });

  it('is no break if savings or income pay every EMI', () => {
    for (const enough of [{ pay: EMI }, { savings: 6 * (EMI - home.pay) }]) {
      const { missing, owed, planned, ways } = takeBreak({ ...home, ...enough });
      expect([missing, owed]).toEqual([0, planned]);
      expect(ways.once.cost).toBe(0);
      expect(ways.year).toBeNull();
      expect(ways.never).toEqual({ emi: EMI, months: 240, cost: 0 });
      expect(leastToStayGood({ ...home, ...enough })).toBeLessThanOrEqual(enough.pay ?? home.pay);
    }
  });

  it('says when the old EMI would never repay the loan', () => {
    // The EMI is only just above the interest, so the interest of the break is too much for it.
    const { ways } = pause(50_00_000, 15, 480, 6);
    expect(ways.never).toBeNull();
    expect(ways.end?.emi).toBeGreaterThan(emiFor(toPaise(50_00_000), 15, 480));
  });

  it('can outlast the loan', () => {
    const { planned, ways } = pause(1_00_000, 12, 4, 6);
    expect(planned).toBe(0);
    expect(ways.end).toBeNull();
    expect(ways.once.months).toBe(6);
    expect(ways.year).toMatchObject({ months: 18 });
    // Nothing is due any more, so the small loan is all there is to pay.
    expect(ways.year?.emi).toBeLessThan(toPaise(10_000));
  });

  it('adds up, whatever the loan', async () => {
    await fc.assert(
      fc.property(anyShortfall, (shortfall) => {
        const { principal, annualRatePct, short } = shortfall;
        const plan = plannedLoan(shortfall);
        const { missing, owed, planned, ways } = takeBreak(shortfall);
        const paid = shortMonths(shortfall, plan);
        // Follow the loan month by month, and then each way until nothing is owed.
        let balance = principal;
        for (const month of paid) {
          balance += monthlyInterest(balance, annualRatePct) - month.paid;
        }
        expect(owed).toBe(balance);
        expect(missing).toBe(paid.at(-1)?.behind);
        expect(owed - planned).toBeGreaterThanOrEqual(missing);
        expect(
          paid.reduce((sum, month) => sum + Math.max(0, month.paid - shortfall.pay), 0),
        ).toBeLessThanOrEqual(shortfall.savings);

        const { once, year, end, never } = ways;
        expect(once.cost).toBeGreaterThanOrEqual(0);
        if (year) expect(year.cost).toBeGreaterThanOrEqual(once.cost);
        if (never) {
          // The interest on what is missing adds to the cost. But the last EMI is sometimes so small
          // that it joins the one before it, which saves its interest for a month.
          const saved = monthlyInterest(never.emi, annualRatePct);
          expect(never.cost).toBeGreaterThanOrEqual(once.cost - saved);
        }
        if (end) expect(end.months).toBeLessThanOrEqual(shortfall.months);
        const before = paid.reduce((sum, month) => sum + month.paid, 0);
        for (const way of [end, never]) {
          if (!way) continue;
          let left = owed;
          let spent = 0;
          for (let month = short; month < way.months; month++) {
            left += monthlyInterest(left, annualRatePct);
            const amount = month === way.months - 1 ? left : Math.min(left, way.emi);
            left -= amount;
            spent += amount;
          }
          expect(left).toBe(0);
          expect(before + spent - plan.totalPaid).toBe(way.cost);
        }
      }),
      { numRuns: 1_000 },
    );
  });
});

describe('missed EMIs', () => {
  const missed = (firstDue: number): Shortfall => ({ ...home, firstDue, pay: 0, savings: 0 });

  it('turn a loan bad on the dates in the RBI’s example', () => {
    // An EMI due on 31 March 2021 that is never paid.
    expect(reachedOn(missed(on(2021, 3, 31)))).toEqual([
      '30 Apr 2021',
      '30 May 2021',
      '29 Jun 2021',
    ]);
  });

  it('turn a loan bad on the dates in Axis Bank’s example', () => {
    expect(reachedOn(missed(on(2022, 2, 1)))).toEqual(['3 Mar 2022', '2 Apr 2022', '2 May 2022']);
  });

  it('turn a loan bad on the dates in realcostiq’s example', () => {
    // Its loan is this one, with nothing paid from 5 January 2027.
    expect(reachedOn(missed(home.firstDue))).toEqual(['4 Feb 2027', '6 Mar 2027', '5 Apr 2027']);
    const [, , , fourth] = shortMonths(missed(home.firstDue), plannedLoan(home));
    expect(fourth).toMatchObject({ day: on(2027, 4, 5), behind: 4 * EMI });
  });

  it('are paid oldest first', () => {
    // Without savings, three payments of ₹20,000 cover the first EMI, on the day the third is due.
    const { ages, reached } = goLate({ ...home, savings: 0 });
    expect(ages.slice(0, 7).map(({ late }) => late)).toEqual([0, 31, 59, 59, 89, 92, 122]);
    // The EMI of 5 March is the first that is still not paid after 90 days.
    expect(dayLabel(reached.bad ?? 0)).toBe('3 Jun 2027');
    expect(ages).toHaveLength(6 + 12);
  });

  it('are put off by savings', () => {
    expect(reachedOn(home)).toEqual(['4 Apr 2027', '4 May 2027', '4 Jul 2027']);
    expect(reachedOn({ ...home, savings: toPaise(1_00_000) })).toEqual(['4 Jun 2027', null, null]);
    expect(reachedOn({ ...home, savings: toPaise(1_50_000) })).toEqual([null, null, null]);
  });

  it('never turn a loan bad if no more than two are missing', async () => {
    expect(leastToStayGood(home)).toBe(toPaise(20_595));
    await fc.assert(
      fc.property(
        anyShortfall.filter(({ months, short }) => months >= short + 16),
        (shortfall) => {
          const emi = plannedLoan(shortfall).firstEmi;
          const { short, savings } = shortfall;
          const bad = goLate(shortfall).reached.bad !== null;
          expect(bad).toBe(takeBreak(shortfall).missing > 2 * emi);
          const least = emi - (2 * emi + savings) / short;
          expect(leastToStayGood(shortfall)).toBe(Math.max(0, Math.ceil(least / 100 - 1e-9) * 100));
        },
      ),
      { numRuns: 500 },
    );
  });

  it('are late from the day they are due, day by day', async () => {
    await fc.assert(
      fc.property(anyShortfall, (shortfall) => {
        const { firstDue, short } = shortfall;
        const plan = plannedLoan(shortfall);
        const paid = shortMonths(shortfall, plan).map((month) => month.paid);
        const { reached, ages } = goLate(shortfall);
        const found: Record<number, number> = {};
        /** EMIs that are not paid in full, oldest first. */
        const open: { day: number; left: number }[] = [];
        let next = 0;
        for (let day = firstDue; day <= shiftMonths(firstDue, short + 15); day++) {
          if (day === shiftMonths(firstDue, next)) {
            if (next < ages.length) {
              expect(ages[next]).toEqual({ day, late: open[0] ? day - open[0].day : 0 });
            }
            const due = plan.rows[next]?.emi ?? 0;
            // EMIs that fall due after a year are not followed.
            if (due > 0 && next < short + 12) open.push({ day, left: due });
            let money = paid[next] ?? plan.firstEmi;
            while (open[0] && money >= open[0].left) money -= open.shift()?.left ?? 0;
            if (open[0]) open[0].left -= money;
            next++;
          }
          for (const days of [30, 60, 90]) {
            if (open[0] && day - open[0].day >= days) found[days] ??= day;
          }
        }
        expect([reached.watched, reached.watchedMore, reached.bad]).toEqual(
          [30, 60, 90].map((days) => found[days] ?? null),
        );
      }),
      { numRuns: 500 },
    );
  });

  it('need the least that keeps the loan good, and not a rupee less', async () => {
    await fc.assert(
      fc.property(anyShortfall, (shortfall) => {
        const least = leastToStayGood(shortfall);
        expect(goLate({ ...shortfall, pay: least }).reached.bad).toBeNull();
        if (least > 0) {
          expect(goLate({ ...shortfall, pay: least - 100 }).reached.bad).not.toBeNull();
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe('money that is back in time', () => {
  const skipped = (firstDue: number): Shortfall => ({
    ...home,
    firstDue,
    short: 3,
    pay: 0,
    savings: 0,
  });

  it('can still keep the loan from turning bad', () => {
    // Three EMIs are missing on 5 April. One of them, paid by 3 June, leaves two.
    const loan = skipped(home.firstDue);
    expect(goLate(loan).reached.bad).toBe(on(2027, 6, 3));
    expect(extraToStayGood(loan)).toBe(EMI);
    // Every later EMI is then paid within 90 days, but none on time.
    const { ages, reached } = goLate(loan, EMI);
    expect(reached.bad).toBeNull();
    expect(Math.max(...ages.slice(4).map(({ late }) => late))).toBeLessThan(90);
    expect(ages.at(-1)?.late).toBeGreaterThan(31);
  });

  it('is a day late if the first EMI was due in December of a leap year’s winter', () => {
    // From 5 December to 5 March are 91 days in 2028.
    const loan = skipped(on(2027, 12, 5));
    expect(goLate(loan).reached.bad).toBe(on(2028, 3, 4));
    expect(extraToStayGood(loan)).toBeNull();
  });

  it('needs nothing on top if the loan stays good without it', () => {
    expect(extraToStayGood({ ...home, savings: toPaise(1_00_000) })).toBe(0);
  });

  it('needs the least that works, on the day it is back or later, and not a rupee less', async () => {
    // Three months without savings often end just in time.
    const anyOrSoon = fc
      .tuple(anyShortfall, fc.boolean())
      .map(([any, soon]) => (soon ? { ...any, short: 3, savings: 0 } : any));
    let inTime = 0;
    await fc.assert(
      fc.property(anyOrSoon, (shortfall) => {
        const extra = extraToStayGood(shortfall);
        const { bad } = goLate(shortfall).reached;
        const back = shiftMonths(shortfall.firstDue, shortfall.short);
        if (extra === null) {
          expect(bad).toBeLessThan(back);
          return;
        }
        expect(goLate(shortfall, extra).reached.bad).toBeNull();
        expect(bad === null).toBe(extra === 0);
        if (extra === 0) return;
        inTime++;
        expect(bad).toBeGreaterThanOrEqual(back);
        expect(goLate(shortfall, extra - 100).reached.bad).not.toBeNull();
        if (shortfall.months >= shortfall.short + 16) {
          // What is then missing is two EMIs.
          const left = takeBreak(shortfall).missing - 2 * plannedLoan(shortfall).firstEmi;
          expect(extra).toBe(Math.ceil(left / 100) * 100);
        }
      }),
      { numRuns: 1_000 },
    );
    expect(inTime).toBeGreaterThan(20);
  });
});

describe('charges for missed EMIs', () => {
  it('count what is overdue by the day', () => {
    // One EMI of ₹10,000, a month late: ₹10,000 at 5% a year for 31 days, and one bounced payment.
    const one: Shortfall = {
      principal: toPaise(1_20_000),
      annualRatePct: 0,
      months: 12,
      firstDue: on(2027, 1, 5),
      short: 1,
      pay: 0,
      savings: 0,
    };
    const charges = { latePct: 5, bounce: toPaise(500) };
    expect(lateCharges(one, charges) / 100).toBeCloseTo((10_000 * 0.05 * 31) / 365 + 500, 2);
    // The second month has two of them open for 28 days.
    expect(lateCharges({ ...one, short: 2 }, charges) / 100).toBeCloseTo(
      (10_000 * 0.05 * (31 + 2 * 28)) / 365 + 1_000,
      2,
    );
    expect(lateCharges({ ...one, pay: toPaise(10_000) }, charges)).toBe(0);
    expect(lateCharges(one, { latePct: 0, bounce: 0 })).toBe(0);
  });
});

it('covers every way to catch up', () => {
  const ways: CatchUp[] = ['once', 'year', 'end', 'never'];
  expect(Object.keys(takeBreak(home).ways)).toEqual(ways);
  // The way back that lasts a year is a small loan of its own.
  const { owed, planned, missing, ways: found } = takeBreak(home);
  const small = buildSchedule({
    principal: owed - planned,
    annualRatePct: 8.5,
    months: 12,
    firstEmi: '2028-01',
  });
  expect(found.year?.cost).toBe(small.totalPaid - missing);
});
