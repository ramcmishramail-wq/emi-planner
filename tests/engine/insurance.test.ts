import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  costPerRupee,
  insureLoan,
  toPaise,
  type InsuredLoan,
  type InsuredMonth,
  type InsuredWay,
  type Paise,
} from '../../src/engine/index.ts';

const LAKH = toPaise(1_00_000);

const usual: InsuredLoan = {
  principal: 50 * LAKH,
  months: 240,
  annualRatePct: 8.5,
  premium: 1.5 * LAKH,
  gstPct: 18,
  coverMonths: 240,
  refund: 'seventy',
  extraPct: 0,
  yearly: toPaise(9_400),
};

const rate = (max: number): fc.Arbitrary<number> =>
  fc.integer({ min: 0, max: max * 100 }).map((x) => x / 100);
const rupees = (max: number): fc.Arbitrary<Paise> => fc.integer({ min: 0, max }).map(toPaise);
/** Any loan, and a month in which it ends. */
const anyCase = fc
  .record({
    principal: fc.integer({ min: 1_000, max: 10_00_00_000 }).map(toPaise),
    months: fc.integer({ min: 1, max: 480 }),
    annualRatePct: rate(20),
    premium: rupees(50_00_000),
    gstPct: fc.constantFrom(0, 18),
    covered: fc.double({ min: 0, max: 1, noNaN: true }),
    refund: fc.constantFrom('seventy' as const, 'sixty' as const, 'half' as const, 'none' as const),
    extraPct: rate(2),
    yearly: rupees(5_00_000),
    ended: fc.double({ min: 0, max: 1, noNaN: true }),
  })
  .map(({ covered, ended, ...loan }) => ({
    loan: { ...loan, coverMonths: Math.max(1, Math.round(covered * loan.months)) },
    end: Math.round(ended * loan.months),
  }));

const at = (way: InsuredWay, month: number): InsuredMonth => {
  const found = way.months[month];
  if (!found) throw new Error(`no month ${month}`);
  return found;
};
/** Everything paid to be free of a plain loan after some month. Its EMIs are whole rupees. */
const paidBy = (principal: Paise, annualRatePct: number, months: number, end: number): Paise => {
  const { rows } = buildSchedule({ principal, annualRatePct, months, firstEmi: '2027-01' });
  const paid = rows.slice(0, end).reduce((t, row) => t + row.emi, 0);
  return paid + (end === 0 ? principal : (rows[end - 1]?.closing ?? 0));
};
const inRupees = (paise: Paise): number => Math.round(paise / 100);

describe('published examples', () => {
  describe('moneykarma: ₹60 lakh at 7.4% over 20 years, with a premium of ₹1,20,000', () => {
    const theirs = {
      ...usual,
      principal: 60 * LAKH,
      annualRatePct: 7.4,
      premium: 1.2 * LAKH,
      // They leave the GST out.
      gstPct: 0,
    };
    const { bank, own } = insureLoan(theirs);

    it('the EMIs, and what the premium costs over the whole loan', () => {
      // Theirs is ₹47,969 without the premium, to the nearest rupee.
      expect([own.emi, bank.emi]).toEqual([toPaise(47_970), toPaise(48_929)]);
      expect(inRupees(at(bank, 240).cost)).toBe(2_30_253);
      expect(inRupees(at(bank, 240).interest)).toBe(1_10_253);
    });

    it('what is still owed of the premium after eight years', () => {
      expect(inRupees(at(bank, 96).owed - at(own, 96).owed)).toBe(91_385);
    });

    it('what comes back then, by the rules of three insurers', () => {
      const refund = (rule: InsuredLoan['refund']): number =>
        inRupees(at(insureLoan({ ...theirs, refund: rule }).bank, 96).refund);
      expect(refund('half')).toBe(36_000);
      expect(refund('seventy')).toBe(38_382);
    });
  });

  it('realcostiq: ₹50 lakh at 9% over 20 years, with a premium of ₹1,50,000', () => {
    const { bank, own } = insureLoan({ ...usual, annualRatePct: 9 });
    expect([own.emi, bank.emi]).toEqual([toPaise(44_987), toPaise(46_336)]);
    expect(inRupees(at(bank, 60).interest)).toBe(64_036);
    expect(inRupees(at(bank, 60).owed - at(own, 60).owed)).toBe(1_33_061);
    // Theirs is ₹1,73,902.
    expect(inRupees(at(bank, 240).interest)).toBe(1_73_901);
  });

  it('moneykarma: a premium of ₹60,000, or a rate that is 0.05 points higher', () => {
    const { bank, own } = insureLoan({
      ...usual,
      annualRatePct: 7.25,
      premium: 0.6 * LAKH,
      extraPct: 0.05,
      yearly: 0,
    });
    expect(inRupees(at(bank, 240).cost)).toBe(1_13_814);
    expect(inRupees(at(own, 240).cost)).toBe(36_388);
  });

  it('the cover in LIC’s own table, for a loan at 8% over 25 years', () => {
    // Theirs falls once a year, by what is owed on a loan with one payment a year.
    const { bank } = insureLoan({ ...usual, annualRatePct: 8, months: 300, coverMonths: 300 });
    const share = (year: number): number => at(bank, 12 * (year - 1)).cover / at(bank, 0).cover;
    expect(share(1)).toBe(1);
    expect(Math.abs(share(10) - 0.82919)).toBeLessThan(0.01);
    expect(Math.abs(share(20) - 0.43307)).toBeLessThan(0.02);
    expect(Math.abs(share(25) - 0.08674)).toBeLessThan(0.01);
  });
});

describe('what the insurer pays back', () => {
  const refunds = (loan: Partial<InsuredLoan>): Paise[] =>
    insureLoan({ ...usual, ...loan }).bank.months.map((month) => month.refund);

  it('is worked out on the premium without its GST', () => {
    // 0% interest over 10 months, so a tenth of the loan is repaid every month.
    const even = { ...usual, annualRatePct: 0, months: 10, coverMonths: 10, premium: 1.18 * LAKH };
    expect(refunds({ ...even, principal: 10 * LAKH - even.premium })).toEqual(
      [70_000, 56_700, 44_800, 34_300, 25_200, 17_500, 11_200, 6_300, 2_800, 700, 0].map(toPaise),
    );
  });

  it('is a seventh less at 60% than at 70%', () => {
    const [more, less] = [refunds({}), refunds({ refund: 'sixty' })];
    expect(more.filter((paise, i) => Math.abs(paise * (6 / 7) - (less[i] ?? 0)) > 1)).toEqual([]);
  });

  it('starts after a year if it goes by the months alone', () => {
    const list = refunds({ refund: 'half', premium: 1.18 * LAKH });
    expect(list.slice(0, 12)).toEqual(Array.from({ length: 12 }, () => 0));
    expect([list[12], list[120], list[240]]).toEqual([toPaise(47_500), toPaise(25_000), 0]);
  });

  it('is nothing once the cover is over, or if the insurer says so', () => {
    for (const refund of ['seventy', 'sixty', 'half'] as const) {
      const list = refunds({ refund, coverMonths: 60 });
      expect(list.findLastIndex((paise) => paise > 0)).toBe(59);
    }
    expect(refunds({ refund: 'none' }).every((paise) => paise === 0)).toBe(true);
  });

  it('is at most 70% of what was paid, and never grows', async () => {
    await fc.assert(
      fc.property(anyCase, ({ loan }) => {
        const list = insureLoan(loan).bank.months.map((month) => month.refund);
        const net = loan.premium / (1 + loan.gstPct / 100);
        // By the months alone, there is nothing to get in the first year.
        const from = loan.refund === 'half' ? 13 : 1;
        const wrong = list.filter(
          (paise, i) =>
            paise < 0 || paise > 0.7 * net + 1 || (i >= from && paise > (list[i - 1] ?? 0)),
        );
        expect(wrong).toEqual([]);
      }),
    );
  });
});

describe('the two ways to be insured', () => {
  it('cost what they add to everything paid for the loan', async () => {
    await fc.assert(
      fc.property(anyCase, ({ loan, end }) => {
        const { principal, annualRatePct, months, premium, extraPct } = loan;
        const { bank, own } = insureLoan(loan);
        const alone = paidBy(principal, annualRatePct, months, end);
        const [theirs, mine] = [at(bank, end), at(own, end)];
        const added = [
          paidBy(principal + premium, annualRatePct, months, end) - alone - theirs.refund,
          paidBy(principal, annualRatePct + extraPct, months, end) - alone + mine.premiums,
        ];
        // There, up to a rupee too much is paid with every EMI, and saves interest until the end.
        const growth = 1 + (annualRatePct + extraPct) / 1200;
        const savedLater = Array.from({ length: end }, (_, i) => growth ** i);
        const rounding = 100 * savedLater.reduce((a, b) => a + b, 0) + end + 2;
        const wrong = [theirs.cost, mine.cost].filter(
          (cost, i) => Math.abs(cost - (added[i] ?? 0)) > rounding,
        );
        expect(wrong).toEqual([]);
      }),
    );
  });

  it('cost nothing if they are free', async () => {
    await fc.assert(
      fc.property(anyCase, ({ loan }) => {
        const { bank, own } = insureLoan({ ...loan, premium: 0, extraPct: 0, yearly: 0 });
        expect([...bank.months, ...own.months].filter((month) => month.cost !== 0)).toEqual([]);
        expect(bank.emi).toBe(own.emi);
      }),
    );
  });

  it('take a yearly premium at the start of every year, and none on the last day', () => {
    const { own } = insureLoan(usual);
    const premiums = [0, 1, 12, 13, 24, 239, 240].map((month) => at(own, month).premiums);
    expect(premiums).toEqual([1, 1, 1, 2, 2, 20, 20].map((years) => years * usual.yearly));
  });

  it('pay the bank what is owed, or the whole loan', async () => {
    await fc.assert(
      fc.property(anyCase, ({ loan, end }) => {
        const { bank, own } = insureLoan(loan);
        const [theirs, mine] = [at(bank, end), at(own, end)];
        expect(theirs.cover).toBe(end < loan.coverMonths ? theirs.owed : 0);
        expect(mine.cover).toBe(loan.principal);
        expect(mine.owed).toBeLessThanOrEqual(mine.cover);
      }),
    );
  });

  it('put the premium into the APR', () => {
    expect(insureLoan(usual).aprPct).toBeCloseTo(8.9086, 4);
    expect(insureLoan({ ...usual, premium: 0 }).aprPct).toBeCloseTo(8.5, 9);
    // So dear that no rate can describe it.
    expect(insureLoan({ ...usual, months: 1, premium: 600 * LAKH }).aprPct).toBeNull();
  });
});

describe('what every rupee of the premium costs', () => {
  it('is the same however big the premium is', async () => {
    await fc.assert(
      fc.property(anyCase, ({ loan, end }) => {
        const { cost } = at(insureLoan(loan).bank, end);
        // The premium, its interest and the refund are each rounded to a paisa.
        expect(Math.abs(cost - loan.premium * costPerRupee(loan, end))).toBeLessThan(1.01);
      }),
    );
  });

  it('grows with every month of interest', async () => {
    await fc.assert(
      fc.property(anyCase, ({ loan }) => {
        const list = Array.from({ length: loan.months + 1 }, (_, i) =>
          costPerRupee({ ...loan, refund: 'none' }, i),
        );
        const wrong = list.filter((cost, i) => cost < (list[i - 1] ?? 1) - 1e-12);
        expect(wrong).toEqual([]);
      }),
    );
  });

  it('is the premium, its interest, and less what comes back', () => {
    const without = { ...usual, refund: 'none' as const };
    expect(costPerRupee(without, 0)).toBe(1);
    // An EMI of 0.86782 paise a month for every rupee.
    expect(costPerRupee(without, 240)).toBeCloseTo(0.0086782 * 240, 4);
    expect(costPerRupee({ ...without, annualRatePct: 0 }, 120)).toBeCloseTo(1, 12);
    expect(costPerRupee(usual, 0)).toBeCloseTo(1 - 0.7 / 1.18, 12);
    expect(costPerRupee({ ...usual, refund: 'half' }, 12)).toBeCloseTo(
      costPerRupee(without, 12) - (0.5 * 0.95) / 1.18,
      12,
    );
  });

  it('tells which premium would be worth its price', () => {
    const fair = (loan: InsuredLoan): number =>
      Math.round(at(insureLoan(loan).own, 120).cost / costPerRupee(loan, 120) / 100);
    expect(fair(usual)).toBe(61_289);
    expect(fair({ ...usual, extraPct: 0.05 })).toBe(77_075);
    expect(fair({ ...usual, yearly: 0 })).toBe(0);
  });
});
