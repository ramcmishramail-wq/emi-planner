import { useMemo, type ReactNode } from 'react';
import { financialYearLabel, TAX_LIMITS, taxByYear, type TaxRow } from '../engine/index.ts';
import { inr, inrShort } from '../state/format.ts';
import { LIMITS, replaceAt, toTax, type OwnerState, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { NumberField, Select, Stat } from './fields.tsx';

/** `completed` is the month a home under construction is ready, or null for a finished home. */
export function TaxCard(
  props: TabProps & {
    rows: readonly TaxRow[];
    completed: string | null;
    /** Extra choices that belong with these figures. */
    children?: ReactNode;
  },
) {
  const { state, update, rows, completed } = props;
  const { tax } = state;
  const setTax = (patch: Partial<PlannerState['tax']>): void =>
    update((s) => ({ ...s, tax: { ...s.tax, ...patch } }));
  const setOwner = (i: number, patch: Partial<OwnerState>): void =>
    setTax({ owners: replaceAt(tax.owners, i, patch) });

  const years = useMemo(() => {
    const { owners, home } = toTax(tax, completed);
    return taxByYear(rows, owners, home);
  }, [rows, tax, completed]);
  const total = years.reduce((t, y) => t + y.taxSaved, 0);
  const allNew = tax.owners.every((o) => o.regime === 'new');
  const nothing = allNew && !tax.rentedOut;
  const joint = tax.owners.length > 1;

  return (
    <section className="card">
      <h2>Tax saving on a home loan</h2>
      {props.children}
      <div className="grid2">
        <Select
          label="The home is"
          value={tax.rentedOut ? 'let' : 'self'}
          options={[
            ['self', 'For me to live in'],
            ['let', 'Rented out'],
          ]}
          onChange={(v) => setTax({ rentedOut: v === 'let' })}
        />
        <Select
          label="Who owns it and pays the loan"
          value={tax.owners.length}
          options={[
            [1, 'One person'],
            [2, 'Two co-owners'],
          ]}
          onChange={(n) => {
            const [first] = tax.owners;
            if (first) setTax({ owners: n === 2 ? [first, { ...first }] : [first] });
          }}
        />
        {tax.rentedOut && (
          <>
            <NumberField
              label="Rent a month"
              kind="money"
              value={tax.rent}
              {...LIMITS.money}
              onChange={(rent) => setTax({ rent })}
            />
            <NumberField
              label="Municipal tax you pay a year"
              kind="money"
              value={tax.municipalTax}
              {...LIMITS.money}
              onChange={(municipalTax) => setTax({ municipalTax })}
            />
          </>
        )}
        {joint && (
          <NumberField
            label="First owner's share"
            kind="percent"
            value={tax.sharePct}
            {...LIMITS.pct}
            onChange={(sharePct) => setTax({ sharePct })}
          />
        )}
      </div>
      {tax.owners.map((owner, i) => (
        <fieldset key={i} className="grid2">
          <legend className={joint ? 'owner' : 'hidden'}>
            {joint ? (i === 0 ? 'First owner' : 'Second owner') : 'Your tax'}
          </legend>
          <Select
            label="Tax regime"
            value={owner.regime}
            options={[
              ['new', 'New regime'],
              ['old', 'Old regime'],
            ]}
            onChange={(regime) => setOwner(i, { regime })}
          />
          {(owner.regime === 'old' || tax.rentedOut) && (
            <NumberField
              label="Top tax rate, with cess"
              kind="percent"
              value={owner.ratePct}
              {...LIMITS.pct}
              onChange={(ratePct) => setOwner(i, { ratePct })}
            />
          )}
          {owner.regime === 'old' && (
            <NumberField
              label="Other 80C savings a year"
              kind="money"
              value={owner.other}
              {...LIMITS.money}
              hint="EPF, PPF, ELSS, life insurance"
              onChange={(other) => setOwner(i, { other })}
            />
          )}
        </fieldset>
      ))}

      {nothing ? (
        <p>
          The new regime gives no deduction for a home you live in, so there is nothing to add here.
        </p>
      ) : (
        <>
          <dl className="stats">
            <Stat label="Tax saved over the loan" value={inrShort(total)} />
          </dl>
          <details>
            <summary>Year by year</summary>
            <div className="scroll" tabIndex={0} role="region" aria-label="Tax table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Year</th>
                    <th scope="col">Interest deducted</th>
                    <th scope="col">Principal deducted</th>
                    <th scope="col">Tax saved</th>
                  </tr>
                </thead>
                <tbody>
                  {years.map((y) => (
                    <tr key={y.startYear}>
                      <th scope="row">{financialYearLabel(y.startYear)}</th>
                      <td>{inr(y.interestDeduction)}</td>
                      <td>{inr(y.principalDeduction)}</td>
                      <td>{inr(y.taxSaved)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details>
            <summary>Rules used</summary>
            <ul className="rules">
              {tax.rentedOut ? (
                <>
                  <li>
                    Interest first cancels the rent that is left after municipal tax and the flat{' '}
                    {TAX_LIMITS.repairsPct}% deduction.
                  </li>
                  <li>
                    Old regime: up to {inrShort(TAX_LIMITS.lossSetOff)} of any loss reduces your
                    other income each year. The rest can be used against rent for{' '}
                    {TAX_LIMITS.lossYears} years.
                  </li>
                  <li>New regime: a loss cannot reduce other income, or be used in later years.</li>
                </>
              ) : (
                <li>
                  Old regime only: up to {inrShort(TAX_LIMITS.interest)} of interest a year for each
                  owner (section 22, earlier 24(b)).
                </li>
              )}
              <li>
                Old regime only: up to {inrShort(TAX_LIMITS.principal)} of principal a year for each
                owner, shared with other savings (section 123, earlier 80C).
              </li>
              {completed !== null && (
                <li>
                  Interest from the years before the home is ready is claimed in five equal parts
                  from the year you get it. Principal repaid in those years is not counted.
                  {!tax.rentedOut &&
                    ` If the home takes more than five years, the limit on interest falls to ${inrShort(TAX_LIMITS.interestLate)}.`}
                </li>
              )}
              <li>Sections are from the Income-tax Act, 2025.</li>
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
