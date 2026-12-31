import { useMemo, type ReactNode } from 'react';
import {
  catchUpBy,
  dayText,
  extraToStayGood,
  goLate,
  HOME_NOTICE,
  LATE_DAYS,
  lateCharges,
  leastToStayGood,
  monthlyInterest,
  monthsFor,
  plannedLoan,
  shiftMonths,
  shortMonths,
  takeBreak,
  type Break,
  type CatchUp,
  type Lateness,
  type Paise,
  type Schedule,
  type Shortfall,
  type ShortMonth,
} from '../engine/index.ts';
import { dayLabel, duration, inr, inrShort, isZero, pct } from '../state/format.ts';
import { letterForBreak } from '../state/letter.ts';
import {
  LIMITS,
  toEngine,
  toShortfall,
  type PlannerState,
  type Security,
} from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import { LineChart } from './charts.tsx';
import { MonthField, NumberField, Select, Stat, TenureField } from './fields.tsx';
import { LetterCard } from './LetterCard.tsx';
import { calendarTicks } from './ticks.ts';

const AGENTS = {
  banks: 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13665',
  finance: 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13672',
};
const BAD_LOANS = 'https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13146';
const CHANGED = 'https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13145';
const EPF = 'https://labour.gov.in/sites/default/files/pib2179689.pdf';
const COVER = 'https://sbigeneral.in/health-insurance/loan-insurance';
const CARDS = 'https://www.paisabazaar.com/credit-card/interest-rates/';
const SET_OFF =
  'https://www.mondaq.com/india/contracts-and-commercial-law/1161896/bankers-right-to-lien-under-section-171-of-indian-contract-act';
const KEEP_HOME =
  'https://www.scobserver.in/supreme-court-observer-law-reports-scolr/sarfaesi-m-rajendran-v-kpk-oils-and-proteins-india-pvt-ltd/';
const TRIBUNAL = 'https://www.advocatekhoj.com/library/bareacts/securitisation/17.php';
const BOUNCED = 'https://www.advocatekhoj.com/library/bareacts/paymentandsettlement/25.php';
const NEEDS_COURT_WHEN = 'https://www.advocatekhoj.com/library/bareacts/securitisation/31.php';

type ShortfallState = PlannerState['shortfall'];

const SECURITY: readonly (readonly [Security, string])[] = [
  ['home', 'A home or other property'],
  ['vehicle', 'A car or other vehicle'],
  ['nothing', 'Nothing, as with a personal loan'],
];

const CATCH_UP: readonly (readonly [CatchUp, string])[] = [
  ['once', 'All at once'],
  ['year', 'A higher EMI for a year'],
  ['end', 'A higher EMI until the loan ends'],
  ['never', 'The same EMI, for longer'],
];

/** What most credit cards take a year, before GST. */
const CARD_PCT = 45;

/** Owed at most, for a lender to need a court before it can take a home. */
const NEEDS_COURT = 1_00_000_00;

/** All that follows from the time with less money. */
interface Outlook {
  shortfall: Shortfall;
  plan: Schedule;
  months: ShortMonth[];
  taken: Break;
  late: Lateness;
  /** What missed EMIs cost in charges, until money is back. */
  charges: Paise;
  /** The day of the first EMI for which there is enough money again. */
  back: number;
  /** What keeps the loan from turning bad: this much a month, or this much on top on that day. */
  least: Paise;
  extra: Paise | null;
}

function lookAhead(state: ShortfallState): Outlook {
  const { shortfall, charges } = toShortfall(state);
  const plan = plannedLoan(shortfall);
  return {
    shortfall,
    plan,
    months: shortMonths(shortfall, plan),
    taken: takeBreak(shortfall),
    late: goLate(shortfall),
    charges: lateCharges(shortfall, charges),
    back: shiftMonths(shortfall.firstDue, shortfall.short),
    least: leastToStayGood(shortfall),
    extra: extraToStayGood(shortfall),
  };
}

const costs = (amount: Paise): string =>
  amount <= 0 || isZero(amount) ? 'Nothing' : inrShort(amount);

/** Nothing is missing, so there is nothing to ask for. */
function Covered({ shortfall, plan, months }: Outlook) {
  const { pay, savings } = shortfall;
  const left = months.reduce((rest, { paid }) => rest - Math.max(0, paid - pay), savings);
  const gap = plan.firstEmi - pay;
  const lasts = gap > 0 ? Math.floor(savings / gap) : Infinity;
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label="You are short of"
          value="Nothing"
          note={
            left < savings
              ? 'because your savings fill the gap'
              : `because you can still pay your EMI of ${inr(plan.firstEmi)}`
          }
        />
        {left < savings && (
          <>
            <Stat label="Savings left after it" value={inr(left)} note={`of ${inr(savings)}`} />
            <Stat
              label="They could fill the gap for"
              value={duration(Math.min(lasts, plan.months))}
              note={lasts >= plan.months ? 'until the loan ends' : 'in all'}
            />
          </>
        )}
      </dl>
      <p>
        <b>Keep paying on time.</b> There is nothing to ask your lender for, and nothing to explain
        on your credit report.
      </p>
    </section>
  );
}

function Result({ outlook, catchUp }: ViewProps & { catchUp: CatchUp }) {
  const { shortfall, months, taken, late, least, extra } = outlook;
  const { pay, savings, short } = shortfall;
  const at = months.findIndex(({ behind }) => behind > 0);
  const first = dayLabel(months[at]?.day ?? 0);
  const { bad } = late.reached;
  const { way, cost } = catchUpBy(taken, catchUp);
  const more = inr(Math.ceil((least - pay) / 100) * 100);
  const used = [pay > 0 && 'what you can pay', savings > 0 && 'your savings']
    .filter(Boolean)
    .join(' and ');
  const HOW: Record<CatchUp, string> = {
    once: 'if you catch up all at once',
    year: 'if you catch up in a year',
    end: 'if you catch up by the end of the loan',
    never: 'if the loan runs longer for it',
  };
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label="You are short of"
          value={inr(taken.missing)}
          note={`in ${duration(short)}${used && `, after ${used}`}`}
        />
        <Stat
          label="You fall short on"
          value={first}
          note={
            at > 0
              ? `Your savings cover the ${at === 1 ? 'EMI' : `${at} EMIs`} before it`
              : undefined
          }
        />
        <Stat label="A break costs you" value={costs(cost)} note={HOW[way]} />
        <Stat
          label="The loan turns bad"
          value={bad === null ? 'Never' : dayLabel(bad)}
          note={
            bad === null ? `because no EMI gets ${LATE_DAYS.bad} days late` : 'if you just pay less'
          }
        />
        {bad !== null && (
          <Stat
            label="What would avoid that"
            value={inr(least)}
            note={`a month, ${more} more than you can pay`}
          />
        )}
      </dl>
      {bad === null ? (
        <p>
          <b>If you pay what you can, the loan doesn’t turn bad.</b> You pay charges, and your
          credit report shows that you were late. An agreed break has no such charges, but it can
          make the loan count as bad at once. Talk to your lender before {first}.
        </p>
      ) : (
        <p>
          <b>{more} a month more would keep the loan from turning bad.</b>{' '}
          {extra !== null &&
            `So would ${inr(extra)} on top of your EMIs once money is back, if you pay it by ${dayLabel(bad)}. `}
          If you can’t find that, ask your lender for a break before {first}.
        </p>
      )}
    </section>
  );
}

interface ViewProps {
  outlook: Outlook;
}

/** Whether a longer loan would be another way out. */
function ForGood({ shortfall, plan }: Outlook) {
  const { principal, annualRatePct, months, pay } = shortfall;
  const length = monthsFor(principal, annualRatePct, pay);
  if (pay === 0 || pay >= plan.firstEmi || length <= months) return null;
  return Number.isFinite(length) ? (
    <p>
      If you could pay only {inr(pay)} a month for good, the loan would take {duration(length)} in
      place of {duration(months)}.
    </p>
  ) : (
    <p>
      Paying only {inr(pay)} a month for good is no way out, because the interest alone is{' '}
      {inr(monthlyInterest(principal, annualRatePct))} a month.
    </p>
  );
}

function BreakCard({ outlook }: ViewProps) {
  const { taken, back } = outlook;
  const { ways, owed, planned } = taken;
  const each: Record<CatchUp, string> = {
    once: `${inr(owed - planned)} on ${dayLabel(back)}`,
    year: `${inr(ways.year?.emi ?? 0)} a month`,
    end: `${inr(ways.end?.emi ?? 0)} a month`,
    never: `${inr(ways.never?.emi ?? 0)} a month`,
  };
  return (
    <section className="card">
      <h2>What a break costs</h2>
      <p>
        In a break, the lender takes what you can pay, and the rest of the interest joins the loan.
        On {dayLabel(back)} you then owe {inrShort(owed)}, which is {inr(owed - planned)} more than
        planned.
      </p>
      <div className="scroll" tabIndex={0} role="region" aria-label="Ways to catch up">
        <table className="wrap words">
          <thead>
            <tr>
              <th scope="col">After the break</th>
              <th scope="col">You pay</th>
              <th scope="col">Debt-free in</th>
              <th scope="col">It costs you</th>
            </tr>
          </thead>
          <tbody>
            {CATCH_UP.map(([way, name]) => {
              const then = ways[way];
              return (
                <tr key={way}>
                  <th scope="row">{name}</th>
                  <td>{then ? each[way] : 'Not possible'}</td>
                  <td>{then && duration(then.months, true)}</td>
                  <td>{then && costs(then.cost)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ForGood {...outlook} />
      <p className="warn">
        <b>A break because you can’t pay leaves a mark.</b> Under the RBI’s{' '}
        <a href={CHANGED}>rules</a>, a loan that is changed for that reason counts as bad at once,
        and for at least a year. Ask your lender how it will report yours before you agree.
      </p>
    </section>
  );
}

/** What is owed on top of the missed EMIs. */
function OnTop({ interest, charges }: { interest: Paise; charges: Paise }) {
  if (isZero(charges)) {
    return isZero(interest) ? null : <>You also owe {inr(interest)} of interest for that.</>;
  }
  return isZero(interest) ? (
    <>You also owe {inr(charges)} of charges. An agreed break has none.</>
  ) : (
    <>
      You also owe {inr(interest + charges)} for that: {inr(interest)} of interest and{' '}
      {inr(charges)} of charges. An agreed break has only the interest.
    </>
  );
}

function MissCard({ outlook, security }: ViewProps & { security: Security }) {
  const { shortfall, months, taken, late, charges, back } = outlook;
  const { watched, watchedMore, bad } = late.reached;
  const first = months.find(({ behind }) => behind > 0)?.day ?? 0;
  /** Without a court, a lender can take a home and sell it this long after the loan turns bad. */
  const without = (days: number): number | null =>
    bad !== null && security === 'home' && shortfall.principal > NEEDS_COURT ? bad + days : null;
  const dates: readonly (readonly [number | null, ReactNode])[] = [
    [
      first,
      'The first EMI bounces. Charges begin, and your credit report shows that you are late.',
    ],
    [
      watched,
      <>
        An EMI is 30 days late. The bank’s books now show the loan as{' '}
        <span className="unbroken">“SMA-1”.</span>
      </>,
    ],
    [
      watchedMore,
      <>
        An EMI is 60 days late. The loan is now <span className="unbroken">“SMA-2”.</span>
      </>,
    ],
    [
      bad,
      <>
        An EMI is 90 days late. <b>The loan is bad, or “NPA”,</b> and so is any other loan you have
        from this lender.
      </>,
    ],
    [without(HOME_NOTICE.take), 'The earliest day on which the lender can take the home.'],
    [
      without(HOME_NOTICE.take + HOME_NOTICE.sell),
      'The earliest day on which it can sell the home.',
    ],
    [back, 'Money is back. You pay your EMI again, and nothing on top of it.'],
  ];
  const events = dates.flatMap(([day, what]) => (day === null ? [] : [{ day, what }]));
  const { ages } = late;
  return (
    <section className="card">
      <h2>If you just pay less</h2>
      <dl className="dates">
        {events
          .sort((a, b) => a.day - b.day)
          .map(({ day, what }, i) => (
            <div key={i}>
              <dt>{dayLabel(day)}</dt>
              <dd>{what}</dd>
            </div>
          ))}
      </dl>
      <p>
        On {dayLabel(back)} you are {inr(taken.missing)} behind.{' '}
        <OnTop interest={Math.max(0, taken.ways.once.cost)} charges={charges} />
      </p>
      <h3>For how many days your oldest EMI is late</h3>
      <LineChart
        label="Days for which your oldest EMI is late, on every due date"
        unit="days"
        series={[
          { name: 'Your oldest EMI', slot: 1, values: ages.map((age) => age.late) },
          { name: 'The loan turns bad', slot: 2, values: ages.map(() => LATE_DAYS.bad) },
        ]}
        xLabel={(i) => dayLabel(ages[i]?.day ?? 0)}
        xTicks={(most) => calendarTicks(dayText(shortfall.firstDue).slice(0, 7), ages.length, most)}
      />
      <p className="note">
        What you pay counts for the oldest EMI first. So if you then pay your EMI and nothing more,
        you stay late month after month.{' '}
        {bad !== null && 'The loan stays bad until nothing is overdue.'}
      </p>
    </section>
  );
}

function SecurityCard({ security }: { security: Security }) {
  if (security === 'nothing') {
    return (
      <section className="card">
        <h2>What the lender can take</h2>
        <p>
          You gave no security, so it can’t take your things without a court. It can send agents,
          and it can go to court.
        </p>
      </section>
    );
  }
  return security === 'home' ? (
    <section className="card">
      <h2>How a lender can take a home</h2>
      <ul className="rules">
        <li>
          A bank doesn’t need a court for it. Once the loan is bad, it sends you a notice, and waits{' '}
          {HOME_NOTICE.take} days before it takes the home. Before a sale, it has to give you
          another {HOME_NOTICE.sell} days.
        </li>
        <li>
          The notice can ask for the whole loan, and not only for the EMIs you missed. You can still
          pay it and <a href={KEEP_HOME}>keep the home</a>, until the day the sale is announced.
        </li>
        <li>
          If the lender breaks the rules, you have <a href={TRIBUNAL}>45 days</a> after it takes the
          home to go to the Debts Recovery Tribunal.
        </li>
        <li>
          It <a href={NEEDS_COURT_WHEN}>does need a court</a> if you owe {inrShort(NEEDS_COURT)} or
          less, if less than a fifth of the loan is left, or for farm land. So does a finance
          company for a loan below ₹20 lakh.
        </li>
        <li>
          If you see that you can’t keep the home, sell it yourself before the lender does. Then you
          choose the buyer and the price.
        </li>
      </ul>
    </section>
  ) : (
    <section className="card">
      <h2>How a lender can take a vehicle</h2>
      <ul className="rules">
        <li>
          It can take the vehicle if your contract says so. The contract has to set how much notice
          you get, how the vehicle is taken and sold, and a last chance to pay before the sale.
        </li>
        <li>If the sale brings less than you owe, you still owe the rest.</li>
      </ul>
    </section>
  );
}

function FirstSteps({ ratePct }: { ratePct: number }) {
  return (
    <section className="card">
      <h2>What to do first</h2>
      <ul className="rules">
        <li>
          <b>Write to your lender now.</b> It has to have a plan for borrowers in difficulty, and to
          talk to you before it sends an agent. The message below is ready to send.
        </li>
        <li>
          <b>Pay what you can, every month.</b> It counts for the oldest EMI, and that one decides
          when the loan turns bad.
        </li>
        <li>
          <b>Don’t borrow at a higher rate to pay the EMI.</b> What you are behind costs{' '}
          {pct(ratePct)} a year here, and <a href={CARDS}>{CARD_PCT}%</a> on most credit cards.
        </li>
        <li>
          <b>Check where your savings are.</b> A bank <a href={SET_OFF}>can use money</a> in your
          account with it for an EMI that is overdue.
        </li>
        <li>
          <b>If you get a notice about a bounced auto-debit,</b> pay that EMI within 15 days. After
          that, the lender can take you <a href={BOUNCED}>to a criminal court</a>.
        </li>
      </ul>
      <h3>What can help</h3>
      <ul className="rules">
        <li>
          <b>Insurance that came with the loan.</b> Some of it pays up to{' '}
          <a href={COVER}>three EMIs</a> if you are dismissed, but not if you resign.
        </li>
        <li>
          <b>Your provident fund.</b> If you lost your job, you can take out{' '}
          <a href={EPF}>75% of it</a> at once. You can count it as savings above.
        </li>
        <li>
          <b>Relief after a flood or another calamity.</b> Banks{' '}
          <a href={CHANGED}>have to offer it</a>, and the loan doesn’t turn bad for that, if you
          were not more than 30 days late when it struck.
        </li>
      </ul>
    </section>
  );
}

function Rights() {
  return (
    <section className="card">
      <h2>What nobody may do to you</h2>
      <ul className="rules">
        <li>
          Call or visit before 8 am or after 7 pm, or when there is a death, an illness or a wedding
          in the family.
        </li>
        <li>Threaten you, shame you online, or bother your family, friends or colleagues.</li>
        <li>
          Send an agent without telling you the agency’s name at least a day before. An agent has to
          show you an identity card and a letter from the lender.
        </li>
        <li>
          Lock your phone, unless the loan was for that phone and an EMI is 30 days late. Calls to
          you and emergency calls have to work even then.
        </li>
        <li>Charge interest on the charges for being late.</li>
      </ul>
      <p>
        Note the time and the name of everyone who calls. The lender has to record these calls, and
        to make good what you lose if its agents break the rules.
      </p>
      <p className="note">
        From 1 January 2027, under the RBI’s rules for <a href={AGENTS.banks}>banks</a> and{' '}
        <a href={AGENTS.finance}>finance companies</a>. Housing finance companies have the same
        ones. The dates above come from its rules on <a href={BAD_LOANS}>bad loans</a>.
      </p>
    </section>
  );
}

export function CantPayTab({ state, update }: TabProps) {
  const s = state.shortfall;
  const set = (patch: Partial<ShortfallState>): void =>
    update((all) => ({ ...all, shortfall: { ...all.shortfall, ...patch } }));
  const outlook = useMemo(() => lookAhead(s), [s]);
  const { shortfall, plan, taken } = outlook;
  const { amount, ratePct } = state.loan;
  const { months: left } = toEngine(state).loan;
  const copied = s.amount === amount && s.ratePct === ratePct && s.months === left;
  const year = Number(s.from.slice(0, 4));

  return (
    <div className="split">
      <div className="inputs">
        <section className="card">
          <h2>Your loan</h2>
          <Select
            label="What did you give as security?"
            value={s.security}
            options={SECURITY}
            onChange={(security) => set({ security })}
          />
          <NumberField
            label="You still owe"
            kind="money"
            value={s.amount}
            {...LIMITS.amount}
            onChange={(amount) => set({ amount })}
          />
          <NumberField
            label="Interest rate a year"
            kind="percent"
            value={s.ratePct}
            {...LIMITS.rate}
            onChange={(ratePct) => set({ ratePct })}
          />
          <TenureField label="Time left" value={s.months} onChange={(months) => set({ months })} />
          {!copied && (
            <button type="button" onClick={() => set({ amount, ratePct, months: left })}>
              Copy my loan from Plan
            </button>
          )}
        </section>
        <section className="card">
          <h2>The time with less money</h2>
          <MonthField
            label="It starts with the EMI of"
            value={s.from}
            fromYear={year - 1}
            toYear={year + 1}
            onChange={(from) => set({ from })}
          />
          <NumberField
            label="Day of the month when it is due"
            kind="count"
            value={s.dueDay}
            {...LIMITS.dueDay}
            onChange={(dueDay) => set({ dueDay })}
          />
          <NumberField
            label="How many months it lasts"
            kind="count"
            value={s.short}
            {...LIMITS.short}
            onChange={(short) => set({ short })}
          />
          <NumberField
            label="What you can still pay a month"
            kind="money"
            value={s.pay}
            {...LIMITS.money}
            hint={`Your EMI is ${inr(plan.firstEmi)}`}
            onChange={(pay) => set({ pay })}
          />
          <NumberField
            label="Savings you can use for it"
            kind="money"
            value={s.savings}
            {...LIMITS.money}
            hint="They fill the gap until they run out"
            onChange={(savings) => set({ savings })}
          />
          <Select
            label="How you will catch up after a break"
            value={s.catchUp}
            options={CATCH_UP}
            onChange={(catchUp) => set({ catchUp })}
          />
        </section>
        <section className="card">
          <h2>What your lender charges</h2>
          <NumberField
            label="On what is overdue, a year"
            kind="percent"
            value={s.latePct}
            {...LIMITS.rate}
            hint="5% at ICICI Bank, and up to 18% at HDFC Bank"
            onChange={(latePct) => set({ latePct })}
          />
          <NumberField
            label="For every EMI that bounces"
            kind="money"
            value={s.bounce}
            {...LIMITS.money}
            hint="Often ₹250 to ₹1,000"
            onChange={(bounce) => set({ bounce })}
          />
        </section>
      </div>
      <div className="results">
        {isZero(taken.missing) ? (
          <Covered {...outlook} />
        ) : (
          <>
            <Result outlook={outlook} catchUp={s.catchUp} />
            <BreakCard outlook={outlook} />
            <MissCard outlook={outlook} security={s.security} />
            <SecurityCard security={s.security} />
            <FirstSteps ratePct={s.ratePct} />
            <LetterCard letter={letterForBreak(shortfall, s.catchUp)} rows={24} />
            <Rights />
          </>
        )}
      </div>
    </div>
  );
}
