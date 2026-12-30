import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { noCostEmi, toPaise, type NoCostOffer } from '../../src/engine/index.ts';

const phone: NoCostOffer = {
  price: toPaise(30_000),
  cashPrice: toPaise(30_000),
  months: 3,
  ratePct: 15,
  fee: 0,
  gstPct: 18,
};

describe('no-cost EMI', () => {
  // https://cleartax.in/s/gst-on-no-cost-emi, a phone for 30,000 rupees over three months.
  // It gives 245.38 for the second month, having cut off 245.3895 instead of rounding it.
  it('matches a published example', () => {
    const { rows, shopDiscount, gst } = noCostEmi(phone);
    expect(rows.map((r) => [r.interest, r.gst, r.paid])).toEqual([
      [365_82, 65_85, 10_065_85],
      [245_39, 44_17, 10_044_17],
      [123_46, 22_22, 10_022_22],
    ]);
    expect(shopDiscount).toBe(734_67);
    expect(gst).toBe(132_24);
  });

  it('adds the fee with its GST and the discount you give up', () => {
    const offer = { ...phone, cashPrice: toPaise(28_500), fee: toPaise(199) };
    const result = noCostEmi(offer);
    expect(result.fee).toBe(234_82);
    expect(result.lostDiscount).toBe(toPaise(1_500));
    expect(result.extra).toBe(132_24 + 234_82 + toPaise(1_500));
    expect(result.rows[0]?.fee).toBe(234_82);
    // Paying 1,867 rupees more on 28,500 over an average of two months is a dear loan.
    expect(result.aprPct).toBeGreaterThan(35);
  });

  it('costs nothing without interest, a fee or a cash discount', () => {
    const free = noCostEmi({ ...phone, ratePct: 0 });
    expect(free.extra).toBe(0);
    expect(free.aprPct).toBeCloseTo(0, 6);
  });

  it('always adds up', () =>
    fc.assert(
      fc.asyncProperty(
        fc.record({
          price: fc.integer({ min: toPaise(500), max: toPaise(5_00_000) }),
          cut: fc.integer({ min: 0, max: 20 }),
          months: fc.integer({ min: 1, max: 24 }),
          ratePct: fc.integer({ min: 0, max: 40 }),
          fee: fc.integer({ min: 0, max: toPaise(1_000) }),
        }),
        async ({ cut, ...offer }) => {
          const cashPrice = offer.price - Math.floor((offer.price * cut) / 100);
          const r = noCostEmi({ ...offer, cashPrice, gstPct: 18 });
          const sum = (key: 'instalment' | 'interest' | 'gst' | 'paid') =>
            r.rows.reduce((t, row) => t + row[key], 0);
          expect(sum('instalment')).toBe(offer.price);
          expect(sum('interest')).toBe(r.shopDiscount);
          expect(sum('paid')).toBe(cashPrice + r.extra);
          expect(r.extra).toBe(r.gst + r.fee + r.lostDiscount);
          expect(r.rows.every((row) => row.interest >= 0)).toBe(true);
        },
      ),
    ));
});
