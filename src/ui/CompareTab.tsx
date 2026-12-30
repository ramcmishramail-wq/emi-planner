import { useId } from 'react';
import { evaluateOffer, flatToReducingPct, toPaise } from '../engine/index.ts';
import { inr, pct } from '../state/format.ts';
import { GST_PCT, LIMITS, MAX_OFFERS, type OfferState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { NumberField, Select, TenureField } from './fields.tsx';

export function CompareTab({ state, update }: TabProps) {
  const { amount, offers } = state.compare;
  const nameId = useId();
  const setOffers = (change: (offers: OfferState[]) => OfferState[]): void =>
    update((s) => ({ ...s, compare: { ...s.compare, offers: change(s.compare.offers) } }));
  const patch = (index: number, value: Partial<OfferState>): void =>
    setOffers((all) => all.map((o, i) => (i === index ? { ...o, ...value } : o)));

  const results = offers.map((offer) =>
    evaluateOffer(toPaise(amount), {
      ...offer,
      feeFlat: toPaise(offer.feeFlat),
      gstPct: GST_PCT,
    }),
  );
  const cheapest = Math.min(...results.map((r) => r.aprPct ?? Infinity));
  const sameTenure = offers.every((o) => o.months === offers[0]?.months);
  const winners = offers.filter((_, i) => results[i]?.aprPct === cheapest);

  return (
    <>
      <section className="card">
        <h2>Compare loans by what they really cost</h2>
        <p>
          The APR rolls interest and fees into one yearly rate. It is the number to compare, and
          lenders must print it in your{' '}
          <a href="https://www.rbi.org.in/Scripts/FS_Notification.aspx?Id=12663">
            Key Facts Statement
          </a>
          .
        </p>
        <NumberField
          label="Loan amount"
          kind="money"
          value={amount}
          {...LIMITS.amount}
          onChange={(value) => update((s) => ({ ...s, compare: { ...s.compare, amount: value } }))}
        />
        {offers.length > 1 && winners.length === 1 && (
          <p aria-live="polite">
            <b>{winners[0]?.name || 'Unnamed offer'}</b> is the cheapest, at {pct(cheapest)} APR.
            {!sameTenure &&
              ' The tenures differ, so also check total cost: a shorter loan can cost less in all even at a higher APR.'}
          </p>
        )}
      </section>
      <div className="offers">
        {offers.map((offer, i) => {
          const result = results[i];
          if (!result) return null;
          const best = offers.length > 1 && winners.length === 1 && winners[0] === offer;
          return (
            <section className="card" key={i} aria-label={offer.name || `Offer ${i + 1}`}>
              <div className="field">
                <label htmlFor={`${nameId}-${i}`}>Name</label>
                <div className="box">
                  <input
                    id={`${nameId}-${i}`}
                    value={offer.name}
                    maxLength={40}
                    onChange={(e) => patch(i, { name: e.target.value })}
                  />
                </div>
              </div>
              <Select
                label="How interest is quoted"
                value={offer.basis}
                options={[
                  ['reducing', 'Reducing balance'],
                  ['flat', 'Flat rate'],
                ]}
                onChange={(basis) => patch(i, { basis })}
              />
              <NumberField
                label="Rate a year"
                kind="percent"
                value={offer.ratePct}
                {...LIMITS.rate}
                hint={
                  offer.basis === 'flat'
                    ? `Same as ${pct(flatToReducingPct(offer.ratePct, offer.months))} reducing`
                    : undefined
                }
                onChange={(ratePct) => patch(i, { ratePct })}
              />
              <TenureField
                label="Tenure"
                value={offer.months}
                onChange={(months) => patch(i, { months })}
              />
              <NumberField
                label="Processing fee, before GST"
                kind="percent"
                value={offer.feePct}
                {...LIMITS.chargePct}
                hint={`${GST_PCT}% GST is added`}
                onChange={(feePct) => patch(i, { feePct })}
              />
              <NumberField
                label="Other fees and insurance"
                kind="money"
                value={offer.feeFlat}
                {...LIMITS.money}
                onChange={(feeFlat) => patch(i, { feeFlat })}
              />
              <dl className="ledger">
                <div className="lead">
                  <dt>APR{best && ' (cheapest)'}</dt>
                  <dd>{result.aprPct === null ? 'Fees exceed loan' : pct(result.aprPct)}</dd>
                </div>
                <div>
                  <dt>EMI</dt>
                  <dd>{inr(result.emi)}</dd>
                </div>
                <div>
                  <dt>Interest</dt>
                  <dd>{inr(result.totalInterest)}</dd>
                </div>
                <div>
                  <dt>Fees</dt>
                  <dd>{inr(result.fees)}</dd>
                </div>
                <div>
                  <dt>Total cost</dt>
                  <dd>{inr(result.totalCost)}</dd>
                </div>
              </dl>
              {offers.length > 1 && (
                <button
                  type="button"
                  className="quiet"
                  onClick={() => setOffers((all) => all.filter((_, k) => k !== i))}
                >
                  Remove {offer.name || `offer ${i + 1}`}
                </button>
              )}
            </section>
          );
        })}
      </div>
      {offers.length < MAX_OFFERS && (
        <button
          type="button"
          onClick={() =>
            setOffers((all) => [
              ...all,
              {
                name: `Offer ${all.length + 1}`,
                ratePct: 10,
                basis: 'reducing',
                months: all[0]?.months ?? 48,
                feePct: 0,
                feeFlat: 0,
              },
            ])
          }
        >
          Add an offer
        </button>
      )}
    </>
  );
}
