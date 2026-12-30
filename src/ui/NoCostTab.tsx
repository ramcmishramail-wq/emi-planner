import { noCostEmi, toPaise, yearlyGrowthPct } from '../engine/index.ts';
import { inr, isZero, pct } from '../state/format.ts';
import { GST_PCT, LIMITS, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { NumberField, Stat } from './fields.tsx';

export function NoCostTab({ state, update }: TabProps) {
  const offer = state.noCost;
  const set = (patch: Partial<PlannerState['noCost']>): void =>
    update((s) => ({ ...s, noCost: { ...s.noCost, ...patch } }));
  const result = noCostEmi({
    price: toPaise(offer.price),
    cashPrice: toPaise(offer.cashPrice),
    months: offer.months,
    ratePct: offer.ratePct,
    fee: toPaise(offer.fee),
    gstPct: GST_PCT,
  });
  const even = isZero(result.extra);
  const costs = !even && result.extra > 0;
  const atOnce = `paying ${inr(toPaise(offer.cashPrice))} at once`;
  const apr = result.aprPct;

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>The offer</h2>
          <NumberField
            label="Price with the EMI offer"
            kind="money"
            value={offer.price}
            {...LIMITS.amount}
            onChange={(price) => set({ price })}
          />
          <NumberField
            label="Price if you pay at once"
            kind="money"
            value={offer.cashPrice}
            {...LIMITS.amount}
            hint="After cash and card discounts that the EMI offer does not give"
            onChange={(cashPrice) => set({ cashPrice })}
          />
          <NumberField
            label="Number of instalments"
            kind="count"
            value={offer.months}
            {...LIMITS.instalments}
            onChange={(months) => set({ months })}
          />
          <NumberField
            label="Processing fee, before GST"
            kind="money"
            value={offer.fee}
            {...LIMITS.money}
            onChange={(fee) => set({ fee })}
          />
          <NumberField
            label="Interest rate your card charges"
            kind="percent"
            value={offer.ratePct}
            {...LIMITS.rate}
            hint="It is in the EMI terms, even for a no-cost offer"
            onChange={(ratePct) => set({ ratePct })}
          />
        </section>
      </div>
      <div className="results">
        <section className="card" aria-label="Result">
          <dl className="stats" aria-live="polite">
            <Stat
              hero
              label={costs || even ? 'This EMI costs you' : 'This EMI saves you'}
              value={even ? 'Nothing extra' : inr(Math.abs(result.extra))}
              note={even ? `against ${atOnce}` : `${costs ? 'more' : 'less'} than ${atOnce}`}
            />
            <Stat
              label="Instalment"
              value={inr(result.rows[0]?.instalment ?? 0)}
              note={offer.ratePct > 0 ? 'a month, plus GST on the interest in it' : 'a month'}
            />
            {costs && (
              <Stat
                label="Same as a loan at"
                value={apr === null ? 'Over 1,000%' : pct(apr, 1)}
                note="APR, to compare with other loans"
              />
            )}
          </dl>
          {costs && apr !== null && (
            <p>
              It is worth it only if your money would grow by more than{' '}
              {pct(yearlyGrowthPct(apr / 1200), 1)} a year, after tax, while you wait.
            </p>
          )}
          <table className="wrap">
            <caption className="hidden">Where the extra cost comes from</caption>
            <tbody>
              <tr>
                <th scope="row">
                  {result.lostDiscount >= 0 ? 'Discount you give up' : 'Extra discount for the EMI'}
                </th>
                <td>{inr(result.lostDiscount)}</td>
              </tr>
              <tr>
                <th scope="row">GST on the interest</th>
                <td>{inr(result.gst)}</td>
              </tr>
              <tr>
                <th scope="row">Processing fee with GST</th>
                <td>{inr(result.fee)}</td>
              </tr>
              <tr>
                <th scope="row">
                  <b>Extra you pay</b>
                </th>
                <td>
                  <b>{inr(result.extra)}</b>
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Where the interest went</h2>
          {offer.ratePct > 0 ? (
            <p>
              Your card still charges {inr(result.shopDiscount)} of interest. The shop takes that
              much off the price, so your instalments add up to {inr(toPaise(offer.price))} and the
              EMI looks free. You still pay {GST_PCT}% GST on the interest.
            </p>
          ) : (
            <p>
              At 0% there is no interest, and so no GST on it. Look for the rate in the EMI terms:
              your card most likely charges one, even if the offer is called no-cost.
            </p>
          )}
          <div className="scroll" tabIndex={0} role="region" aria-label="What you pay each month">
            <table>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Interest</th>
                  <th scope="col">GST and fee</th>
                  <th scope="col">You pay</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.month}>
                    <th scope="row">{row.month}</th>
                    <td>{inr(row.interest)}</td>
                    <td>{inr(row.gst + row.fee)}</td>
                    <td>{inr(row.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">
            The card company has to{' '}
            <a href="https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13155">
              show you the interest and the discount
            </a>{' '}
            before you agree. Some cards give no reward points on EMIs. If you return the item or
            close the EMI early, the bank can take the discount back.
          </p>
        </section>
      </div>
    </div>
  );
}
