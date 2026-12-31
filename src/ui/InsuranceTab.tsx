import { useMemo } from 'react';
import {
  costPerRupee,
  insureLoan,
  leadsFrom,
  type InsuredLoan,
  type InsuredMonth,
  type InsuredWay,
  type Paise,
  type RefundRule,
} from '../engine/index.ts';
import { duration, inr, inrShort, isZero, pct } from '../state/format.ts';
import { LIMITS, toEngine, toInsured, type PlannerState } from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NumberField, Select, Stat, TenureField } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const RBI = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=';
const IRDAI = 'https://www.caalley.com/irdai_mc/MC_Protection_of_Policyholders_interests_2024.pdf';
const HDFC =
  'https://bandhan.bank.in/sites/default/files/2026-05/HDFC-Life-Group-Credit-Protect-Plus-Insurance-Plan.pdf';
const ICICI =
  'https://www.icicilife.com/content/dam/icicipru/brochures/ICICI_Pru_Shubh_Raksha_Credit_Brochure.pdf';
const SBI = 'https://www.sbilife.co.in/documents/d/sbil/product-brochure-prospectus-23';
const LIC_TERM =
  'https://licindia.in/documents/20121/1319704/Digi+Term+-+Sales+Brochure_April+25.pdf/31117c26-5e06-2f66-3c21-d92610e51051?t=1744863655602';
const LIC_LOAN =
  'https://licindia.in/documents/20121/1194683/LIC_Digi+Credit_Sales+Brochure_Eng-LICINDIA+.pdf/f9db2fa1-1956-8b0e-20ef-0728fd900345?t=1722868958169';

const REFUNDS = [
  ['seventy', '70% of the unused part'],
  ['sixty', '60% of the unused part'],
  ['half', '50%, after the first year'],
  ['none', 'Nothing'],
] as const satisfies readonly (readonly [RefundRule, string])[];
const COVERS = [
  ['loan', 'As long as the loan runs'],
  ['less', 'A shorter time'],
] as const;

/** What LIC asks a man who does not smoke for ₹50 lakh of cover, in rupees. */
const LIC = [
  { age: 20, yearly: 3_600, once: 34_550 },
  { age: 30, yearly: 4_700, once: 45_500 },
  { age: 40, yearly: 9_400, once: 88_750 },
] as const;

type InsuranceState = PlannerState['insurance'];

interface Outcome {
  loan: InsuredLoan;
  endsAfter: number;
  bank: InsuredWay;
  own: InsuredWay;
  aprPct: number | null;
  /** Where each way stands when the loan ends. */
  then: { bank: InsuredMonth; own: InsuredMonth };
  /** What every rupee of the bank's premium has cost by then. */
  perRupee: number;
}

const NOTHING: InsuredMonth = { premiums: 0, interest: 0, refund: 0, cost: 0, owed: 0, cover: 0 };

function outcome(i: InsuranceState): Outcome {
  const { loan, endsAfter } = toInsured(i);
  const { bank, own, aprPct } = insureLoan(loan);
  const at = (way: InsuredWay): InsuredMonth => way.months[endsAfter] ?? NOTHING;
  const then = { bank: at(bank), own: at(own) };
  return { loan, endsAfter, bank, own, aprPct, then, perRupee: costPerRupee(loan, endsAfter) };
}

const costs = (way: InsuredWay): Paise[] => way.months.map((month) => month.cost);

/** Which way is cheaper if the loan ends sooner or later than that. */
function Whenever({ bank, own }: Outcome) {
  // From the first month on. No loan ends on its first day.
  const [theirs, mine] = [costs(bank).slice(1), costs(own).slice(1)];
  const ownFrom = leadsFrom(theirs, mine);
  const from = ownFrom ?? leadsFrom(mine, theirs);
  if (from === null) return null;
  const [cheaper, other] =
    ownFrom === null
      ? ['the bank’s insurance', 'your own plan']
      : ['your own plan', 'the bank’s insurance'];
  return (
    <p>
      {from === 0
        ? 'Whenever the loan ends'
        : `If the loan runs for ${duration(from + 1)} or longer`}
      , {cheaper} costs no more than {other}.
    </p>
  );
}

function Result(result: Outcome) {
  const { loan, endsAfter, bank, own, aprPct, then, perRupee } = result;
  const { premium, months, coverMonths, annualRatePct } = loan;
  const gap = then.bank.cost - then.own.cost;
  // To the ₹100 below. It is a price to bargain with, not one to pay to the rupee.
  const fair = Math.floor(then.own.cost / perRupee / 100_00) * 100_00;
  const years = Math.ceil(endsAfter / 12);
  const rise = bank.emi - own.emi;
  const gst = premium - Math.round((premium * 100) / (100 + loan.gstPct));
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label={`If the loan ends after ${duration(endsAfter)}, your own plan costs you`}
          value={
            isZero(gap) ? 'Just as much' : `${inrShort(Math.abs(gap))} ${gap > 0 ? 'less' : 'more'}`
          }
          note={`${isZero(gap) ? 'as' : 'than'} the bank’s insurance`}
        />
        <Stat
          label="The bank’s insurance costs"
          value={inrShort(then.bank.cost)}
          note={
            isZero(then.bank.refund)
              ? 'the premium, with interest'
              : `the premium, with interest, less ${inr(then.bank.refund)} that you get back`
          }
        />
        <Stat
          label="Your own plan costs"
          value={inrShort(then.own.cost)}
          note={`${years} yearly premium${years === 1 ? '' : 's'}${isZero(then.own.interest) ? '' : ', and the higher rate'}`}
        />
        <Stat
          label="The bank’s insurance makes your EMI"
          value={inr(bank.emi)}
          note={
            rise === 0
              ? 'the same as without it'
              : `${inr(Math.abs(rise))} ${rise > 0 ? 'more' : 'less'} than without it`
          }
        />
        <Stat
          label="To cost the same, the bank could ask"
          value={fair > 0 ? inr(fair) : 'Nothing'}
          note={`instead of ${inr(premium)}`}
        />
      </dl>
      <Whenever {...result} />
      {coverMonths < months && (
        <p className="warn">
          <b>The bank’s insurance ends {duration(months - coverMonths)} before the loan does.</b>{' '}
          You still owe {inrShort(bank.months[coverMonths]?.owed ?? 0)} then, and nothing would
          repay it for your family.
        </p>
      )}
      {!isZero(gst) && (
        <p>
          <b>{inr(gst)} of the premium is GST.</b> You don’t get that back if the loan ends early. A
          term plan of your own has carried none since September 2025.
        </p>
      )}
      {aprPct !== null && premium > 0 && (
        <p>
          Your Key Facts Statement has to count the premium in its yearly rate, the APR. That makes
          it {pct(aprPct)} instead of {pct(annualRatePct)}, before any other fee.
        </p>
      )}
    </section>
  );
}

function SideBySide({ loan, endsAfter, bank, own, then, perRupee }: Outcome) {
  const row = (label: string, cell: (month: InsuredMonth) => string) => (
    <tr>
      <th scope="row">{label}</th>
      <td>{cell(then.bank)}</td>
      <td>{cell(then.own)}</td>
    </tr>
  );
  return (
    <section className="card">
      <h2>What each costs in {duration(endsAfter)}</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="What each costs">
        <table className="wrap words">
          <thead>
            <tr>
              <td />
              <th scope="col">Bank’s insurance</th>
              <th scope="col">Your own plan</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Rate</th>
              <td>{pct(loan.annualRatePct)}</td>
              <td>{pct(loan.annualRatePct + loan.extraPct)}</td>
            </tr>
            <tr>
              <th scope="row">EMI</th>
              <td>{inr(bank.emi)}</td>
              <td>{inr(own.emi)}</td>
            </tr>
            {row('Premiums', (month) => inr(month.premiums))}
            {row('Interest it adds', (month) => inr(month.interest))}
            {row('You get back', (month) => inr(month.refund))}
            {row('Cost', (month) => inr(month.cost))}
          </tbody>
        </table>
      </div>
      <p className="note">
        The bank lends you the premium, so you pay interest on it for as long as the loan runs.
        {then.bank.cost > 0 &&
          ` Every ₹100 of it costs you ${inr(perRupee * 100_00)} this way.`}{' '}
        Paying it from your savings is no cheaper: the same money would have made your loan smaller.
      </p>
    </section>
  );
}

/** What the borrower's family is left with if the borrower dies. */
function ForYourFamily({ loan, endsAfter, then }: Outcome) {
  const { principal, months, coverMonths } = loan;
  return (
    <section className="card">
      <h2>What your family would get</h2>
      <p>
        <b>The bank’s insurance repays what you still owe, and that is all.</b> Its cover shrinks
        with the loan. Your own plan’s cover stays at {inrShort(principal)}. It repays the loan too,
        and what is left is for your family.
      </p>
      {endsAfter < months && (
        <p>
          If you died after {duration(endsAfter)}, your own plan would leave them{' '}
          {inrShort(then.own.cover - then.own.owed)}.
          {endsAfter >= coverMonths &&
            ` The bank’s insurance would be over by then, and they would owe ${inrShort(then.bank.owed)}.`}
        </p>
      )}
    </section>
  );
}

function WhenItEnds({ bank, own }: Outcome) {
  return (
    <section className="card">
      <h2>If the loan ends sooner or later</h2>
      <LineChart
        label="Cost by the month in which the loan ends"
        series={[
          { name: 'Bank’s insurance', slot: 1, values: costs(bank) },
          { name: 'Your own plan', slot: 2, values: costs(own) },
        ]}
        xLabel={(i) => (i === 0 ? 'On the first day' : `After ${duration(i)}`)}
        xTicks={(most) => elapsedTicks(bank.months.length, most)}
      />
      <p className="note">What being insured has cost you by the time the loan ends.</p>
      <details>
        <summary>Show as a table</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label="Cost by year">
          <table className="wrap">
            <thead>
              <tr>
                <th scope="col">After</th>
                <th scope="col">You get back</th>
                <th scope="col">Bank’s insurance</th>
                <th scope="col">Your own plan</th>
              </tr>
            </thead>
            <tbody>
              {bank.months.map((month, i) =>
                i > 0 && (i % 12 === 0 || i === bank.months.length - 1) ? (
                  <tr key={i}>
                    <th scope="row">{duration(i)}</th>
                    <td>{inr(month.refund)}</td>
                    <td>{inr(month.cost)}</td>
                    <td>{inr(own.months[i]?.cost ?? 0)}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function LicPrices() {
  return (
    <section className="card">
      <h2>What LIC asks if you buy it yourself</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="LIC’s prices">
        <table className="wrap">
          <thead>
            <tr>
              <th scope="col">Age</th>
              <th scope="col">Term plan, a year</th>
              <th scope="col">Loan cover, once</th>
            </tr>
          </thead>
          <tbody>
            {LIC.map(({ age, yearly, once }) => (
              <tr key={age}>
                <th scope="row">{age}</th>
                <td>{inr(yearly * 100)}</td>
                <td>{inr(once * 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        For ₹50 lakh of cover, and a man who does not smoke. Neither carries GST. The{' '}
        <a href={LIC_TERM}>term plan</a> runs for 20 years, and its cover stays level. The{' '}
        <a href={LIC_LOAN}>loan cover</a> runs for 25 years, and shrinks with a loan at 8% as a
        bank’s does.
      </p>
    </section>
  );
}

function Rights() {
  return (
    <section className="card">
      <h2>Your rights</h2>
      <ul className="rules">
        <li>
          A bank can’t tie a loan to insurance that it sells. If it wants you to be insured, you
          choose the insurer.
        </li>
        <li>
          From 1 January 2027, a lender has to ask for your yes to every product separately, and
          “No” has to be the answer that is filled in at first. Without your yes, it can’t put the
          premium into the loan.
        </li>
        <li>
          From the same day, a lender that mis-sold you insurance has to pay back all you paid, and
          compensate you for a loss. Complain soon: you may have only 30 days.
        </li>
        <li>
          You can cancel a policy within 30 days of getting it, for any reason. You get the premium
          back, less the days you were covered, medical tests and stamp duty.
        </li>
        <li>
          If the loan ends early, ask for the part you are due. ICICI Prudential and SBI Life also
          let you keep the cover instead.
        </li>
      </ul>
      <h3>Before you say no</h3>
      <ul className="rules">
        <li>
          Have your own plan in force first. An illness can make one dear, or impossible to get.
        </li>
        <li>Take a cover as big as the loan, for as long as the loan runs.</li>
        <li>
          Insurance of the building is a separate matter, and a lender may ask for it. You choose
          that insurer too.
        </li>
      </ul>
      <p className="note">
        From the RBI’s rules of June 2026 for <a href={`${RBI}13485`}>banks</a>,{' '}
        <a href={`${RBI}13493`}>finance companies</a> and{' '}
        <a href={`${RBI}13494`}>housing finance companies</a>, the insurance regulator’s{' '}
        <a href={IRDAI}>rules of 2024</a>, and the terms of <a href={HDFC}>HDFC Life</a>,{' '}
        <a href={ICICI}>ICICI Prudential</a> and <a href={SBI}>SBI Life</a>.
      </p>
    </section>
  );
}

export function InsuranceTab({ state, update }: TabProps) {
  const i = state.insurance;
  const set = (patch: Partial<InsuranceState>): void =>
    update((s) => ({ ...s, insurance: { ...s.insurance, ...patch } }));
  const result = useMemo(() => outcome(i), [i]);
  const { amount, ratePct } = state.loan;
  const { months } = toEngine(state).loan;
  const copied = i.amount === amount && i.ratePct === ratePct && i.months === months;

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>The loan</h2>
          <NumberField
            label="Loan amount, without insurance"
            kind="money"
            value={i.amount}
            {...LIMITS.amount}
            onChange={(amount) => set({ amount })}
          />
          <TenureField
            label="Time to repay"
            value={i.months}
            onChange={(months) => set({ months })}
          />
          <NumberField
            label="Rate"
            kind="percent"
            value={i.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          {!copied && (
            <button type="button" onClick={() => set({ amount, ratePct, months })}>
              Copy my loan from Plan
            </button>
          )}
        </section>
        <section className="card">
          <h2>The bank’s insurance</h2>
          <NumberField
            label="Premium, paid once"
            kind="money"
            value={i.premium}
            {...LIMITS.money}
            hint="With GST. Your Key Facts Statement lists it under insurance charges"
            onChange={(premium) => set({ premium })}
          />
          <Select
            label="It covers you for"
            value={i.coverMonths === null ? 'loan' : 'less'}
            options={COVERS}
            onChange={(id) =>
              set({ coverMonths: id === 'loan' ? null : Math.max(1, Math.round(i.months / 2)) })
            }
          />
          {i.coverMonths !== null && (
            <TenureField
              label="The cover lasts"
              value={i.coverMonths}
              onChange={(coverMonths) => set({ coverMonths })}
            />
          )}
          <Select
            label="If the loan ends early, you get back"
            value={i.refund}
            options={REFUNDS}
            onChange={(refund) => set({ refund })}
          />
          <p className="note">
            HDFC Life pays back 70%, and ICICI Prudential 70% or 60%, in line with the time and the
            cover that are left. SBI Life pays back 50% for the time alone, and nothing in the first
            year.
          </p>
        </section>
        <section className="card">
          <h2>Your own term plan</h2>
          <NumberField
            label="Premium a year"
            kind="money"
            value={i.yearly}
            {...LIMITS.money}
            hint="For a cover as big as the loan, and as long. LIC’s prices are below"
            onChange={(yearly) => set({ yearly })}
          />
          <NumberField
            label="Without its insurance, the bank adds"
            kind="percent"
            value={i.extraPct}
            {...LIMITS.extraPct}
            hint="To your rate. Bank of Baroda adds 0.05 points"
            onChange={(extraPct) => set({ extraPct })}
          />
        </section>
        <section className="card">
          <h2>When the loan ends</h2>
          <TenureField
            label="After"
            value={i.endsAfter}
            onChange={(endsAfter) => set({ endsAfter })}
          />
          <p className="note">
            It ends early if you prepay it, sell the home, or move to another lender.
          </p>
        </section>
      </div>
      <div className="results">
        <Result {...result} />
        <SideBySide {...result} />
        <ForYourFamily {...result} />
        <WhenItEnds {...result} />
        <LicPrices />
        <Rights />
      </div>
    </div>
  );
}
