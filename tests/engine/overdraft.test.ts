import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  monthClear,
  monthlyGrowth,
  parkSavings,
  reserveToPark,
  shareToPark,
  toPaise,
  worth,
  type Paise,
  type Parking,
  type SavingsWay,
  type Standing,
} from '../../src/engine/index.ts';

const LAKH = toPaise(1_00_000);
const WAYS = ['bank', 'overdraft', 'prepay'] as const;

const parking: Parking = {
  principal: 50 * LAKH,
  months: 240,
  annualRatePct: 8,
  overdraftPct: 8.5,
  savings: 5 * LAKH,
  monthly: toPaise(10_000),
  returnPct: 4.5,
  reserve: 2 * LAKH,
};

const rate = (max: number): fc.Arbitrary<number> =>
  fc.integer({ min: 0, max: max * 100 }).map((x) => x / 100);
const rupees = (max: number): fc.Arbitrary<Paise> => fc.integer({ min: 0, max }).map(toPaise);
const anyParking: fc.Arbitrary<Parking> = fc.record({
  principal: fc.integer({ min: 1_000, max: 10_00_00_000 }).map(toPaise),
  months: fc.integer({ min: 1, max: 480 }),
  annualRatePct: rate(20),
  overdraftPct: rate(20),
  savings: rupees(12_00_00_000),
  monthly: rupees(5_00_000),
  returnPct: rate(20),
  reserve: rupees(12_00_00_000),
});
/** An overdraft loan that costs more than an ordinary one, and savings that earn less than both. */
const usual = anyParking.map((p): Parking => ({
  ...p,
  annualRatePct: 5 + p.annualRatePct / 2,
  overdraftPct: 5 + p.annualRatePct / 2 + p.overdraftPct / 10,
  returnPct: p.returnPct / 4,
}));

const at = (path: readonly Standing[], month: number): Standing => {
  const standing = path[month];
  if (!standing) throw new Error(`no month ${month}`);
  return standing;
};
/** How far a way is ahead of leaving the savings in the bank. */
const lead = (p: Parking, way: SavingsWay, month: number): Paise => {
  const { ways } = parkSavings(p, month);
  return worth(at(ways[way], month)) - worth(at(ways.bank, month));
};
const lakh = (paise: Paise): number => Math.round(paise / 1e5) / 100;

describe('published examples', () => {
  // butter.money, 19 November 2026: ₹80 lakh over 20 years, at 7.75% or as an overdraft at 8.15%.
  // The savings are ₹5 lakh and ₹15,000 a month. They earn 4.55% after tax, added every month.
  const theirs: Parking = {
    principal: 80 * LAKH,
    months: 240,
    annualRatePct: 7.75,
    overdraftPct: 8.15,
    savings: 5 * LAKH,
    monthly: toPaise(15_000),
    returnPct: ((1 + 4.55 / 1200) ** 12 - 1) * 100,
    reserve: 0,
  };
  const { emi, overdraftEmi, ways } = parkSavings(theirs, 240);

  it('the two EMIs', () => {
    expect([emi, overdraftEmi]).toEqual([toPaise(65_676), toPaise(67_664)]);
  });

  it.each([
    [1, 70.94, 71.05, 70.74],
    [5, 52.08, 51.6, 50.01],
    [10, 21.1, 16.47, 13.25],
  ])('what is owed beyond the savings after %i years', (years, ...owed) => {
    expect(WAYS.map((way) => lakh(-worth(at(ways[way], years * 12))))).toEqual(owed);
  });

  it('when each way could clear the loan', () => {
    expect(WAYS.map((way) => monthClear(ways[way]))).toEqual([
      12 * 12 + 9,
      11 * 12 + 10,
      11 * 12 + 5,
    ]);
  });

  it('too little parked: ₹1 lakh and ₹3,000 a month', () => {
    const small = { ...theirs, savings: LAKH, monthly: toPaise(3_000) };
    // They say about ₹2 lakh worse after ten years.
    expect(lakh(lead(small, 'overdraft', 120))).toBe(-2.03);
    // And that about 11% of what is owed has to be parked.
    expect(shareToPark(small)).toBeCloseTo(0.111, 3);
  });

  it('SBI MaxGain with ₹5 lakh parked, month by month', () => {
    // personalfinanceplan.in: ₹50 lakh over 20 years at 9%.
    const maxGain = {
      ...parking,
      annualRatePct: 9,
      overdraftPct: 9,
      monthly: 0,
    };
    const money = parkSavings(maxGain, 2).ways.overdraft.map((s) => Math.round(s.money / 100));
    expect(money).toEqual([5_00_000, 5_03_750, 5_07_528]);
  });

  it('SBI MaxGain with ₹2 lakh parked, after a month', () => {
    // jagoinvestor.com: ₹30 lakh over 20 years at 10%.
    const maxGain = {
      ...parking,
      principal: 30 * LAKH,
      savings: 2 * LAKH,
      annualRatePct: 10,
      overdraftPct: 10,
      monthly: 0,
    };
    expect(at(parkSavings(maxGain, 1).ways.overdraft, 1).money).toBe(toPaise(2_01_666.67));
  });
});

describe('money parked in an overdraft loan', () => {
  it('starts as the savings, on a loan that is owed in full', () => {
    const { ways } = parkSavings(parking, 0);
    expect(ways.bank).toEqual([{ owed: 50 * LAKH, money: 5 * LAKH }]);
    expect(ways.overdraft).toEqual(ways.bank);
    expect(ways.prepay).toEqual([{ owed: 47 * LAKH, money: 2 * LAKH }]);
  });

  it('grows at the loan’s own rate, with nothing to pay in tax', () => {
    const { ways } = parkSavings({ ...parking, monthly: 0 }, 60);
    expect(at(ways.overdraft, 60).money).toBeCloseTo(5 * LAKH * (1 + 0.085 / 12) ** 60, -2);
  });

  it('can be taken out down to the usual balance of the loan, and no further', () => {
    const { ways } = parkSavings(parking, 240);
    const { rows } = buildSchedule({
      principal: 50 * LAKH,
      annualRatePct: 8.5,
      months: 240,
      firstEmi: '2027-01',
    });
    expect(ways.overdraft.slice(1).map((s) => s.owed)).toEqual(rows.map((row) => row.closing));
  });

  it('saves nothing once it covers the loan, so the rest goes to the bank', () => {
    const rich = { ...parking, savings: 60 * LAKH, monthly: 0 };
    const { overdraftEmi, ways } = parkSavings(rich, 1);
    const saved = 10 * LAKH * (1 + monthlyGrowth(4.5)) + overdraftEmi;
    expect(worth(at(ways.overdraft, 1))).toBe(Math.round(saved));
  });
});

describe('the three ways', () => {
  it('are the same if no money is saved and both loans cost the same', async () => {
    await fc.assert(
      fc.property(anyParking, fc.integer({ min: 0, max: 60 }), (p, month) => {
        const same = { ...p, overdraftPct: p.annualRatePct, savings: 0, monthly: 0 };
        expect(lead(same, 'overdraft', month)).toBe(0);
        expect(lead(same, 'prepay', month)).toBe(0);
      }),
    );
  });

  it('put prepaying level with parking if both loans cost the same and nothing is kept back', async () => {
    await fc.assert(
      fc.property(anyParking, fc.integer({ min: 0, max: 480 }), (p, month) => {
        const same = { ...p, overdraftPct: p.annualRatePct, reserve: 0 };
        const { ways } = parkSavings(same, month);
        expect(worth(at(ways.overdraft, month))).toBe(worth(at(ways.prepay, month)));
      }),
    );
  });

  it('never owe more, nor hold less, than nothing', async () => {
    await fc.assert(
      fc.property(anyParking, fc.integer({ min: 1, max: 480 }), (p, month) => {
        const { ways } = parkSavings(p, month);
        const wrong = WAYS.flatMap((way) =>
          // The last payment clears whatever is left, which can be a few paise more than the EMI.
          ways[way].filter(({ owed, money }) => owed < 0 || money < -100),
        );
        expect(wrong).toEqual([]);
      }),
    );
  });

  it('all end with the loan repaid', async () => {
    await fc.assert(
      fc.property(anyParking, (p) => {
        const { ways } = parkSavings(p, p.months);
        expect(WAYS.map((way) => at(ways[way], p.months).owed)).toEqual([0, 0, 0]);
        expect(WAYS.every((way) => monthClear(ways[way]) >= 0)).toBe(true);
      }),
    );
  });

  it('leave prepaying ahead of the bank as long as savings earn less than the loan costs', async () => {
    await fc.assert(
      fc.property(usual, fc.integer({ min: 0, max: 480 }), (p, month) => {
        expect(lead(p, 'prepay', month)).toBeGreaterThanOrEqual(-1);
      }),
    );
  });
});

describe('what an overdraft loan has to hold', () => {
  it('goes by the extra rate, against what parking gains', () => {
    // 0.5 points more on everything owed. Parked money saves 8.5% instead of earning 4.41%.
    expect(shareToPark(parking)).toBeCloseTo(0.5 / (8.5 - 4.4098), 4);
    expect(shareToPark({ ...parking, overdraftPct: 8 })).toBe(0);
    expect(shareToPark({ ...parking, overdraftPct: 7 })).toBe(0);
    // Savings that earn more than an ordinary loan costs, or more than this one.
    expect(shareToPark({ ...parking, returnPct: 8.4 })).toBeNull();
    expect(shareToPark({ ...parking, returnPct: 9 })).toBeNull();
    expect(shareToPark({ ...parking, annualRatePct: 0, overdraftPct: 0, returnPct: 0 })).toBeNull();
  });

  it('is where the first month neither gains nor loses', async () => {
    await fc.assert(
      fc.property(usual, fc.double({ min: 0, max: 1, noNaN: true }), (p, held) => {
        fc.pre(p.months > 1);
        const savings = Math.round(p.principal * held);
        const share = shareToPark(p);
        const gain = lead({ ...p, savings }, 'overdraft', 1);
        // Two roundings of interest, and one of the savings.
        if (share === null || held < share) expect(gain).toBeLessThanOrEqual(2);
        else expect(gain).toBeGreaterThanOrEqual(-2);
      }),
    );
  });
});

describe('what has to stay in the bank for parking to beat prepaying', () => {
  it('is the turning point between the two', async () => {
    const wins = (p: Parking, reserve: Paise, month: number): boolean => {
      const { ways } = parkSavings({ ...p, reserve }, month);
      return worth(at(ways.overdraft, month)) >= worth(at(ways.prepay, month));
    };
    await fc.assert(
      fc.property(usual, fc.integer({ min: 1, max: 240 }), (p, month) => {
        const reserve = reserveToPark(p, month);
        // The least that wins, and a rupee less. If nothing wins, all the savings are not enough.
        expect(wins(p, reserve ?? p.savings, month)).toBe(reserve !== null);
        if (reserve) expect(wins(p, reserve - 100, month)).toBe(false);
      }),
    );
  });

  it('needs a few lakh over ten years, and more than all of it over one', () => {
    expect(lakh(reserveToPark(parking, 120) ?? 0)).toBe(3.47);
    expect(reserveToPark(parking, 12)).toBeNull();
    expect(reserveToPark({ ...parking, overdraftPct: 8 }, 120)).toBe(0);
  });
});
