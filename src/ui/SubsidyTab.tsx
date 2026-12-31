import { useMemo } from 'react';
import {
  meetsRule,
  mostToPrepay,
  returnToWait,
  safeAfter,
  SUBSIDY,
  SUBSIDY_RULES,
  subsidyByValue,
  subsidyPayment,
  withoutSubsidy,
  withSubsidy,
  type Adjust,
  type Paise,
  type Payout,
  type Schedule,
  type SubsidisedLoan,
  type SubsidyClaim,
} from '../engine/index.ts';
import { duration, inr, inrShort, isZero, pct } from '../state/format.ts';
import {
  LIMITS,
  toEngine,
  toSubsidisedLoan,
  toSubsidyClaim,
  type PlannerState,
} from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { NumberField, Select, Stat, TenureField } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const GUIDELINES =
  'https://pmay-urban.gov.in/uploads/guidelines/Operational-Guidelines-of-PMAY-U-2.pdf';
const ANSWERS = 'https://pmaymis.gov.in/PMAYMIS2_2024/PmayFAQ.aspx';
const PORTAL = 'https://pmaymis.gov.in/PMAYMIS2_2024/interest-subsidy-scheme-ISS.html';

const SQUARE_FEET = 10.7639;

type SubsidyState = PlannerState['subsidy'];

const NO_YES = [
  ['no', 'No'],
  ['yes', 'Yes'],
] as const;

const GOES_DOWN: readonly (readonly [Adjust, string])[] = [
  ['emi', 'My EMI goes down'],
  ['tenure', 'My EMI stays, and the loan ends sooner'],
];

const lakh = (amount: Paise): string => inrShort(amount);
const LIMIT = {
  income: lakh(SUBSIDY.income),
  principal: lakh(SUBSIDY.principal),
  price: lakh(SUBSIDY.price),
  fullLoan: lakh(SUBSIDY.fullLoan),
};

/** Each rule, what the user has, and why there is no subsidy if it is not met. */
const RULES: Record<
  keyof SubsidyClaim,
  { rule: string; has: (claim: SubsidyClaim) => string; reason: string }
> = {
  income: {
    rule: `The family earns ${LIMIT.income} a year or less`,
    has: ({ income }) => lakh(income),
    reason: `the family earns more than ${LIMIT.income} a year`,
  },
  principal: {
    rule: `The loan is ${LIMIT.principal} or less`,
    has: ({ principal }) => lakh(principal),
    reason: `the loan is more than ${LIMIT.principal}`,
  },
  price: {
    rule: `The home costs ${LIMIT.price} or less`,
    has: ({ price }) => lakh(price),
    reason: `the home costs more than ${LIMIT.price}`,
  },
  area: {
    rule: `Its carpet area is ${SUBSIDY.area} square metres or less`,
    has: ({ area }) => `${area} sq m`,
    reason: `the carpet area is more than ${SUBSIDY.area} square metres`,
  },
  months: {
    rule: 'The loan runs for more than five years',
    has: ({ months }) => duration(months, true),
    reason: 'the loan has to run for more than five years',
  },
  ownsHouse: {
    rule: 'Nobody in the family owns a pucca house in India',
    has: ({ ownsHouse }) => (ownsHouse ? 'Someone does' : 'Nobody'),
    reason: 'someone in the family already owns a house',
  },
  hadHelp: {
    rule: 'Nobody got a house from a government scheme in the last 20 years',
    has: ({ hadHelp }) => (hadHelp ? 'Someone did' : 'Nobody'),
    reason: 'someone in the family already got a house from a government scheme',
  },
};

/** Lets an amount or a time break over two lines, so that a table fits on a small phone. */
const loose = (text: string): string => text.replaceAll('\u00a0', ' ');

const came = ({ payments }: Payout): number => payments.filter(({ comes }) => comes).length;
const total = (amounts: readonly Paise[]): Paise => amounts.reduce((sum, x) => sum + x, 0);
/** Once a payment is lost, so are all that would have come after it. */
const lostOnes = (count: number): string => (count === 1 ? 'The 5th is' : `The last ${count} are`);

/** When a loan can be repaid faster without losing anything. */
const whenSafe = (payout: Payout): string =>
  safeAfter(payout) > SUBSIDY.lockedFor ? 'once the last payment has come' : 'after five years';

/** What a loan that breaks only the rules on its own size or length could get with others. */
function Instead({ loan, broken, adjust }: ViewProps & { broken: (keyof SubsidyClaim)[] }) {
  if (broken.some((rule) => rule !== 'principal' && rule !== 'months')) return null;
  const principal = Math.min(loan.principal, SUBSIDY.principal);
  const months = Math.max(loan.months, SUBSIDY.fullMonths);
  const payout = withSubsidy({ ...loan, principal, months }, adjust);
  if (payout.subsidy === 0) return null;
  const changes = [
    broken.includes('principal') && `borrow ${LIMIT.principal}`,
    broken.includes('months') && `take ${duration(months)} to repay`,
  ].filter(Boolean);
  return (
    <p>
      <b>
        If you {changes.join(' and ')}, it pays {inr(payout.subsidy)}.
      </b>
      {broken.includes('principal') &&
        ` The other ${inrShort(loan.principal - principal)} then has to come from your savings.`}
      {broken.includes('months') && ` You can still repay sooner, ${whenSafe(payout)}.`}
    </p>
  );
}

interface ViewProps {
  loan: SubsidisedLoan;
  adjust: Adjust;
}

function Refused(props: ViewProps & { broken: (keyof SubsidyClaim)[] }) {
  const [first, second] = props.broken;
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label="The government pays"
          value="Nothing"
          note={
            first && !second
              ? `because ${RULES[first].reason}`
              : `because ${props.broken.length} of the rules below are not met`
          }
        />
      </dl>
      <Instead {...props} />
    </section>
  );
}

/** What prepaying costs in lost payments, and the other way to do it. */
function Hurrying({ loan, adjust, lost, most }: ViewProps & { lost: Paise; most: Paise }) {
  const wait = returnToWait(loan, adjust);
  const later = withSubsidy({ ...loan, yearly: most }, adjust);
  return (
    <p>
      <b>
        Prepaying {inrShort(loan.yearly)} a year costs you {inr(lost)} of it.
      </b>{' '}
      The other way is to {most > 0 && `prepay ${inrShort(most)} a year, `}keep the{' '}
      {most > 0 ? 'rest' : 'money'} in the bank, and add it to the loan {whenSafe(later)}.{' '}
      {wait !== null &&
        `That leaves you better off ${wait > 0 ? `if your savings earn more than ${pct(wait)} a year after tax` : 'whatever your savings earn'}.`}
    </p>
  );
}

/** What would bring more: a longer loan, or letting the EMI go down. */
function Better({ loan, adjust, subsidy }: ViewProps & { subsidy: Paise }) {
  const longer = Math.max(loan.months, SUBSIDY.fullMonths);
  const over = withSubsidy({ ...loan, months: longer }, adjust);
  const lower = withSubsidy(loan, 'emi').subsidy;
  if (Math.max(over.subsidy, lower) <= subsidy) return null;
  return lower >= over.subsidy ? (
    <p>
      <b>If you let your EMI go down, it pays {inr(lower)}.</b> You then owe more than half of the
      loan for longer.
    </p>
  ) : (
    <p>
      <b>
        If you take {duration(longer)} to repay, it pays {inr(over.subsidy)}.
      </b>{' '}
      You can still repay sooner, {whenSafe(over)}.
    </p>
  );
}

/** How much less the borrower pays than without the subsidy. */
function inAll(less: Paise, subsidy: Paise): { label: string; value: string; note?: string } {
  const label = 'You pay less in all';
  if (isZero(less)) return { label, value: 'Nothing' };
  if (less < 0) {
    // This takes a loan at next to no interest, or one so small that rounding its EMI matters.
    const note = 'because a lower EMI repays the loan more slowly';
    return { label: 'You pay more in all', value: inrShort(-less), note };
  }
  const note = subsidy > 0 ? 'the subsidy, and the interest it saves' : 'the interest it saves';
  return { label, value: inrShort(less), note };
}

function Result({ loan, adjust, plain, payout }: ViewProps & { plain: Schedule; payout: Payout }) {
  const { principal, months, yearly } = loan;
  const { schedule, subsidy, spent } = payout;
  const each = subsidyPayment(principal, months);
  const count = came(payout);
  const less = plain.totalPaid - total(spent);
  const sooner = plain.months - schedule.months;
  const most = mostToPrepay(loan, adjust);
  const patient = withSubsidy({ ...loan, yearly: 0 }, adjust);
  const free = patient.subsidy;
  const lost = SUBSIDY.payments - count;
  const emiNow = schedule.rows.at(-2)?.emi ?? schedule.firstEmi;
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label="The government pays"
          value={subsidy > 0 ? inr(subsidy) : 'Nothing'}
          note={
            subsidy === 0
              ? 'because the loan ends within five years, and then it takes its money back'
              : `of your loan, in ${count} yearly payment${count === 1 ? '' : 's'} of ${inr(each)}${
                  lost > 0
                    ? `. ${lostOnes(lost)} lost, because you then owe half of the loan or less`
                    : ''
                }`
          }
        />
        <Stat {...inAll(less, subsidy)} />
        {adjust === 'emi' ? (
          <Stat
            label="Your EMI goes down to"
            value={inr(emiNow)}
            note={`from ${inr(schedule.firstEmi)}, step by step`}
          />
        ) : (
          <Stat
            label="You are debt-free in"
            value={duration(schedule.months)}
            note={sooner > 0 ? `${duration(sooner)} sooner` : undefined}
          />
        )}
        {free > 0 && (
          <Stat
            label="You can prepay a year"
            value={most > 0 ? inrShort(most) : 'Less than ₹1,000'}
            note={`without losing ${came(patient) < SUBSIDY.payments ? 'another' : 'a'} payment`}
          />
        )}
      </dl>
      {yearly > most && subsidy < free && (
        <Hurrying loan={loan} adjust={adjust} lost={free - subsidy} most={most} />
      )}
      <Better loan={loan} adjust={adjust} subsidy={subsidy} />
      {each < SUBSIDY.payment && (
        <p className="note">
          The most is {inr(SUBSIDY.payment)} a payment, for {LIMIT.fullLoan} or more over{' '}
          {duration(SUBSIDY.fullMonths)} or more. Below that, the scheme only says that it is less,
          “pro rata”.
          {months < SUBSIDY.fullMonths &&
            ` The planner goes by the months. Worked out like the scheme’s own ceiling, a payment would be ${inr(
              subsidyByValue(principal, months) / SUBSIDY.payments,
            )}.`}
        </p>
      )}
    </section>
  );
}

function SideBySide({ loan, plain }: { loan: SubsidisedLoan; plain: Schedule }) {
  const ways = [withSubsidy(loan, 'emi'), withSubsidy(loan, 'tenure')];
  const row = (label: string, before: string, cell: (way: Payout) => string) => (
    <tr>
      <th scope="row">{label}</th>
      <td>{loose(before)}</td>
      {ways.map((way, i) => (
        <td key={i}>{loose(cell(way))}</td>
      ))}
    </tr>
  );
  const lastEmi = ({ rows, firstEmi }: Schedule): string => inr(rows.at(-2)?.emi ?? firstEmi);
  return (
    <section className="card">
      <h2>What it does to your loan</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="With and without the subsidy">
        <table className="wrap words">
          <thead>
            <tr>
              <td />
              <th scope="col">Without it</th>
              <th scope="col">EMI goes down</th>
              <th scope="col">EMI stays</th>
            </tr>
          </thead>
          <tbody>
            {row('Subsidy', '', ({ subsidy }) => (subsidy > 0 ? inrShort(subsidy) : 'Nothing'))}
            {row('EMI at the end', lastEmi(plain), ({ schedule }) => lastEmi(schedule))}
            {row('Debt-free in', duration(plain.months, true), ({ schedule }) =>
              duration(schedule.months, true),
            )}
            {row('Interest', inrShort(plain.totalInterest), ({ schedule }) =>
              inrShort(schedule.totalInterest),
            )}
            {row('You pay in all', inrShort(plain.totalPaid), ({ spent }) =>
              inrShort(total(spent)),
            )}
          </tbody>
        </table>
      </div>
      <p className="note">
        The scheme allows both ways. Tell your lender which one you want. If the EMI stays, you pay
        more every month than with the lower one, so you save more interest.
      </p>
    </section>
  );
}

function Payments({ loan, payout }: { loan: SubsidisedLoan; payout: Payout }) {
  const { principal, months } = loan;
  const { payments, schedule, subsidy } = payout;
  const each = subsidyPayment(principal, months);
  const until = Math.min(schedule.months, (payments.at(-1)?.month ?? 0) + 6);
  const owed = [principal, ...schedule.rows.slice(0, until).map((row) => row.closing)];
  return (
    <section className="card">
      <h2>When the payments come</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="The five payments">
        <table className="wrap words">
          <thead>
            <tr>
              <th scope="col">After</th>
              <th scope="col">You owe</th>
              <th scope="col">Of the loan</th>
              <th scope="col">It pays</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((payment) => (
              <tr key={payment.month}>
                <th scope="row">{duration(payment.month, true)}</th>
                <td>{loose(inrShort(payment.owed))}</td>
                <td>{pct((payment.owed / principal) * 100)}</td>
                <td>{payment.comes ? inr(each) : 'Nothing'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {subsidy === 0 && (
        <p>
          <b>All of it has to be paid back,</b> because the loan ends after{' '}
          {duration(schedule.months)}.
        </p>
      )}
      <LineChart
        label="What you still owe, and half of the loan"
        series={[
          { name: 'You still owe', slot: 1, values: owed },
          { name: 'Half of the loan', slot: 2, values: owed.map(() => principal / 2) },
        ]}
        xLabel={(i) => (i === 0 ? 'On the first day' : `After ${duration(i)}`)}
        xTicks={(most) => elapsedTicks(owed.length, most)}
      />
      <p className="note">
        A payment only comes while you owe more than half of what you borrowed. Your EMIs, what you
        prepay and the payments themselves all bring that day closer.
      </p>
    </section>
  );
}

function Rules({ claim }: { claim: SubsidyClaim }) {
  return (
    <section className="card">
      <h2>Who can get it</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="The rules, and what you have">
        <table className="wrap words">
          <thead>
            <tr>
              <th scope="col">Rule</th>
              <th scope="col">You</th>
              <th scope="col">Met</th>
            </tr>
          </thead>
          <tbody>
            {SUBSIDY_RULES.map((rule) => (
              <tr key={rule}>
                <th scope="row">{RULES[rule].rule}</th>
                <td>{RULES[rule].has(claim)}</td>
                <td>{meetsRule(claim, rule) ? 'Yes' : <b className="error">No</b>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>What the planner can’t check</h3>
      <ul className="rules">
        <li>The home is in a town that the scheme covers, and you will live in it.</li>
        <li>
          You buy it or build it. A used home counts if this subsidy was never paid on it. Repairs,
          more rooms and a plot alone don’t count.
        </li>
        <li>
          A woman of the family owns it, alone or with her husband. If the family has no adult
          woman, a man can.
        </li>
        <li>
          The loan was sanctioned and paid out on or after 1 September 2024, and was not moved from
          another lender.
        </li>
      </ul>
    </section>
  );
}

function HowToKeepIt() {
  return (
    <section className="card">
      <h2>How to get it, and keep it</h2>
      <ul className="rules">
        <li>
          Register on the <a href={PORTAL}>government’s portal</a> before you take the loan. Your
          lender has to ask for the first payment within 30 days of paying it out. The scheme runs
          until August 2029.
        </li>
        <li>The lender can’t take a processing fee for the first {LIMIT.fullLoan} of the loan.</li>
        <li>
          If you sell the home or close the loan within five years, you have to give back what has
          come. You can’t rent the home out in that time either.
        </li>
        <li>Don’t move the loan to another lender. A new one can’t ask for the subsidy.</li>
        <li>Pay on time. Nothing comes if you have fallen three months behind.</li>
        <li>
          A home that is being built has to be finished before the 4th payment. Until the lender has
          paid out the whole loan, the subsidy counts only the part it has.
        </li>
      </ul>
      <p className="note">
        From the <a href={GUIDELINES}>guidelines of PMAY-U 2.0</a> and the ministry’s{' '}
        <a href={ANSWERS}>answers</a>. Some states add their own help, which is not counted here.
      </p>
    </section>
  );
}

export function SubsidyTab({ state, update }: TabProps) {
  const u = state.subsidy;
  const set = (patch: Partial<SubsidyState>): void =>
    update((s) => ({ ...s, subsidy: { ...s.subsidy, ...patch } }));
  const claim = toSubsidyClaim(u);
  const broken = SUBSIDY_RULES.filter((rule) => !meetsRule(claim, rule));
  const { adjust } = u;
  const [loan, plain, payout] = useMemo(() => {
    const it = toSubsidisedLoan(u);
    return [it, withoutSubsidy(it), withSubsidy(it, u.adjust)];
  }, [u]);
  const { amount, ratePct } = state.loan;
  const { months } = toEngine(state).loan;
  const copied = u.amount === amount && u.ratePct === ratePct && u.months === months;

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>Your family and the home</h2>
          <NumberField
            label="Your family earns a year"
            kind="money"
            value={u.income}
            {...LIMITS.money}
            hint="Before tax: you, your husband or wife, and unmarried children"
            onChange={(income) => set({ income })}
          />
          <NumberField
            label="Price of the home"
            kind="money"
            value={u.price}
            {...LIMITS.money}
            onChange={(price) => set({ price })}
          />
          <NumberField
            label="Carpet area in square metres"
            value={u.area}
            {...LIMITS.area}
            hint={`${Math.round(u.area * SQUARE_FEET).toLocaleString('en-IN')} square feet`}
            onChange={(area) => set({ area })}
          />
          <Select
            label="Does anyone in the family own a pucca house?"
            value={u.ownsHouse ? 'yes' : 'no'}
            options={NO_YES}
            onChange={(id) => set({ ownsHouse: id === 'yes' })}
          />
          <Select
            label="Has anyone got a house from a government scheme in the last 20 years?"
            value={u.hadHelp ? 'yes' : 'no'}
            options={NO_YES}
            onChange={(id) => set({ hadHelp: id === 'yes' })}
          />
        </section>
        <section className="card">
          <h2>The loan</h2>
          <NumberField
            label="Loan amount"
            kind="money"
            value={u.amount}
            {...LIMITS.amount}
            onChange={(amount) => set({ amount })}
          />
          <NumberField
            label="Interest rate a year"
            kind="percent"
            value={u.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          <TenureField
            label="Time to repay"
            value={u.months}
            onChange={(months) => set({ months })}
          />
          <NumberField
            label="What you prepay a year"
            kind="money"
            value={u.yearly}
            {...LIMITS.money}
            hint="On top of the EMI, to finish sooner"
            onChange={(yearly) => set({ yearly })}
          />
          {!copied && (
            <button type="button" onClick={() => set({ amount, ratePct, months })}>
              Copy my loan from Plan
            </button>
          )}
        </section>
        <section className="card">
          <h2>The subsidy</h2>
          <NumberField
            label="Months until the first payment"
            kind="count"
            value={u.firstWith}
            {...LIMITS.firstWith}
            hint="No date is promised, so six is a guess. The others follow year by year"
            onChange={(firstWith) => set({ firstWith })}
          />
          <Select
            label="When a payment comes"
            value={adjust}
            options={GOES_DOWN}
            onChange={(id) => set({ adjust: id })}
          />
        </section>
      </div>
      <div className="results">
        {broken.length > 0 ? (
          <Refused loan={loan} adjust={adjust} broken={broken} />
        ) : (
          <>
            <Result loan={loan} adjust={adjust} plain={plain} payout={payout} />
            <SideBySide loan={loan} plain={plain} />
            <Payments loan={loan} payout={payout} />
          </>
        )}
        <Rules claim={claim} />
        <HowToKeepIt />
      </div>
    </div>
  );
}
