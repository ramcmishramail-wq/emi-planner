import { principalFor } from './emi.ts';
import { aprPct } from './irr.ts';
import { monthlyInterest, percentOf, type Paise } from './money.ts';

export interface NoCostOffer {
  /** Price on the EMI offer. The instalments add up to exactly this. */
  price: Paise;
  /** Price if you pay at once, after any discount that the EMI offer does not give. */
  cashPrice: Paise;
  months: number;
  /** Yearly rate that the card issuer charges behind the offer. */
  ratePct: number;
  /** Processing fee, before GST. Billed with the first instalment. */
  fee: Paise;
  /** GST on the interest and on the fee, in percent. */
  gstPct: number;
}

export interface NoCostRow {
  month: number;
  instalment: Paise;
  /** The part of the instalment that is interest, which is what GST is charged on. */
  interest: Paise;
  gst: Paise;
  fee: Paise;
  paid: Paise;
}

export interface NoCostResult {
  rows: NoCostRow[];
  /** What the shop takes off the price so that the interest seems to vanish. */
  shopDiscount: Paise;
  gst: Paise;
  fee: Paise;
  /** Cash or card discount you give up by choosing the EMI. */
  lostDiscount: Paise;
  /** Everything you pay beyond the cash price. */
  extra: Paise;
  /** The same as a yearly rate on the cash price. Null if it can't be worked out. */
  aprPct: number | null;
}

/**
 * What a "no-cost" EMI costs.
 *
 * The card issuer does charge interest. The shop hides it by lending you only as much as the
 * instalments can repay with interest, so they still add up to the price. GST on that interest, the
 * processing fee and any discount for paying at once are yours to bear.
 */
export function noCostEmi(offer: NoCostOffer): NoCostResult {
  const { price, months, ratePct, gstPct } = offer;
  const usual = Math.floor(price / months);
  const lent = principalFor(price / months, ratePct, months);
  const feeWithGst = offer.fee + percentOf(offer.fee, gstPct);

  let balance = lent;
  const rows = Array.from({ length: months }, (_, i): NoCostRow => {
    const last = i === months - 1;
    // The last instalment takes the paise that do not divide evenly.
    const instalment = last ? price - usual * (months - 1) : usual;
    const interest = last ? instalment - balance : monthlyInterest(balance, ratePct);
    balance -= instalment - interest;
    const gst = percentOf(interest, gstPct);
    const fee = i === 0 ? feeWithGst : 0;
    return { month: i + 1, instalment, interest, gst, fee, paid: instalment + gst + fee };
  });

  const paid = rows.reduce((t, row) => t + row.paid, 0);
  return {
    rows,
    shopDiscount: price - lent,
    gst: rows.reduce((t, row) => t + row.gst, 0),
    fee: feeWithGst,
    lostDiscount: price - offer.cashPrice,
    extra: paid - offer.cashPrice,
    aprPct: aprPct(
      offer.cashPrice,
      rows.map((row) => row.paid),
    ),
  };
}
