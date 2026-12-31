import type { ReactNode } from 'react';
import {
  aheadBy,
  borrowUpTo,
  brokenFor,
  cheapestBreak,
  costsByLength,
  ifKept,
  ifMoved,
  LENT_PCT,
  percentOf,
  rateToMove,
  rateToRepay,
  repayWith,
  waysToRaise,
  worthAfter,
  type Deposit,
  type InTheEnd,
  type MoneyFrom,
  type MoneyWay,
  type Paise,
} from '../engine/index.ts';
import { duration, inr, inrShort, isZero, pct } from '../state/format.ts';
import { LIMITS, toDeposit, type DepositGoal, type PlannerState } from '../state/planner.ts';
import { LineChart } from './charts.tsx';
import { Stat } from './fields.tsx';
import { elapsedTicks } from './ticks.ts';

const RULES = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13157';
const TAX_SAVING =
  'https://sbi.bank.in/web/personal-banking/investments-deposits/deposits/sbi-tax-savings-scheme-2006';
const IN_PARTS = 'https://sbi.bank.in/web/personal-banking/investments-deposits/deposits/mod';
const INSURED = 'https://dicgc.org.in/FAQs';

type DepositState = PlannerState['deposit'];

const NAMES: Record<MoneyFrom, string> = {
  borrow: 'Borrow on it',
  part: 'Take out a part',
  all: 'Break all of it',
  personal: 'Take a personal loan',
};

/** "₹500 less", for an amount that is compared with another one. */
const apart = (more: Paise): string =>
  isZero(more) ? 'The same' : `${inr(Math.abs(more))} ${more > 0 ? 'more' : 'less'}`;

/** What the bank pays now, against what the deposit has earned so far. */
function BankPays({ deposit }: { deposit: Deposit }) {
  const broken = brokenFor(deposit);
  const more = broken - worthAfter(deposit, deposit.held);
  return (
    <Stat
      label="The bank pays for all of it now"
      value={inr(broken)}
      note={isZero(more) ? 'all that it has earned' : `${apart(more)} than it has earned`}
    />
  );
}

function TwoColumns(props: {
  title: string;
  names: readonly [string, string];
  rows: readonly (readonly [label: string, first: string, second: string])[];
  children?: ReactNode;
}) {
  return (
    <section className="card">
      <h2>{props.title}</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label={props.title}>
        <table className="wrap words">
          <thead>
            <tr>
              <td />
              {props.names.map((name) => (
                <th scope="col" key={name}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {props.rows.map(([label, first, second]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{first}</td>
                <td>{second}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {props.children}
    </section>
  );
}

/** The ways to get money out of a deposit, or around it, and the cheapest of them. */
export function lookAtMoney(d: DepositState) {
  const { deposit, need, loans } = toDeposit(d);
  const ways = waysToRaise(deposit, need, loans);
  const shown = (Object.keys(NAMES) as MoneyFrom[]).filter(
    (from) =>
      // A personal loan is repaid every month, and not all at once.
      (from !== 'part' || d.partly) && (from !== 'personal' || d.way === 'monthly'),
  );
  const cheapest = shown.reduce<MoneyFrom | null>((best, from) => {
    const [a, b] = [best && ways[best], ways[from]];
    return b && (!a || b.cost < a.cost) ? from : best;
  }, null);
  const byLength = d.way === 'never' ? [] : costsByLength(deposit, need, loans);
  return { d, deposit, need, loans, ways, shown, cheapest, byLength };
}
type MoneyView = ReturnType<typeof lookAtMoney>;

function costText(cost: Paise): string {
  if (isZero(cost)) return 'It costs you nothing';
  return cost > 0 ? `It costs you ${inr(cost)}` : `It even leaves you ${inr(-cost)} more`;
}

/** What to do, in a sentence or two. */
function HowTo({ view, from }: { view: MoneyView; from: MoneyFrom }) {
  const { d, deposit, need, loans, ways } = view;
  const { amount, annualRatePct, newPct } = deposit;
  const left = duration(deposit.months - deposit.held);
  const time = duration(need.months);
  const broken = brokenFor(deposit);
  const rest = broken - need.amount;
  const pay = ways[from]?.pay ?? 0;
  if (from === 'borrow') {
    const THEN = {
      monthly: `The EMI is ${inr(pay)} for ${time}.`,
      once: `After ${time} you pay back ${inr(pay)}.`,
      never: `When it ends, in ${left}, the bank takes ${inr(pay)} from it, and you get the other ${inr(worthAfter(deposit) - pay)}.`,
    };
    return (
      <p>
        <b>Leave the deposit alone, and borrow on it.</b> {THEN[d.way]}
      </p>
    );
  }
  if (from === 'personal') {
    return (
      <p>
        <b>Check the rate and the fee of that personal loan.</b> A loan on the deposit costs{' '}
        {pct(loans.borrow.annualRatePct)}, and hardly any personal loan costs less.
      </p>
    );
  }
  if (isZero(rest)) {
    return (
      <p>
        <b>You need all that the bank pays.</b> Nothing is left of the deposit then.
      </p>
    );
  }
  const taken = Math.round((amount * need.amount) / broken);
  const gain = aheadBy(ifMoved(deposit), ifKept(deposit));
  return from === 'part' ? (
    <p>
      <b>Take out {inrShort(need.amount)}, and leave the rest.</b> That breaks {inr(taken)} of what
      you put in. The other {inr(amount - taken)} goes on at {pct(annualRatePct)}.
    </p>
  ) : (
    <p>
      <b>Break it, and put what you don’t need into a new deposit.</b> That is {inr(rest)}, and it
      then earns {pct(newPct)} for {left}.
      {gain > 0 &&
        !isZero(gain) &&
        ` That rate is so much higher that you would gain ${inr(gain)} by moving the deposit even if you needed no money.`}
    </p>
  );
}

export function MoneyResult({ view }: { view: MoneyView }) {
  const { d, deposit, need, ways, cheapest, byLength } = view;
  const broken = brokenFor(deposit);
  if (!cheapest || !ways.all) {
    return (
      <section className="card" aria-label="Result">
        <dl className="stats" aria-live="polite">
          <Stat
            hero
            label="The most that this deposit can give you"
            value={inr(broken)}
            note="if you break all of it now"
          />
        </dl>
        <p>
          <b>That is {inr(need.amount - broken)} less than you need.</b> On a loan, a bank gives you
          even less: up to {LENT_PCT}% of what you put in.
        </p>
      </section>
    );
  }
  const other = cheapest === 'borrow' ? cheapestBreak(ways, d.partly) : 'borrow';
  const cost = ways[cheapest]?.cost ?? 0;
  const against = other && ways[other];
  const upTo = borrowUpTo(byLength, d.partly);
  const [until, note] =
    upTo === 0
      ? ['Never', 'not even for one month']
      : upTo === byLength.length
        ? ['Always', 'until the deposit ends']
        : [`Up to ${duration(upTo)}`, 'if you need the money for longer, break it'];
  return (
    <section className="card" aria-label="Result">
      <dl className="stats" aria-live="polite">
        <Stat
          hero
          label={`The cheapest way to get ${inrShort(need.amount)}`}
          value={NAMES[cheapest]}
          note={costText(cost)}
        />
        {against && (
          <Stat
            label={other === 'borrow' ? 'Borrowing on it costs' : 'Breaking it costs'}
            value={apart(against.cost - cost)}
            note={against.cost > 0 ? `${inr(against.cost)} in all` : undefined}
          />
        )}
        {ways.borrow && byLength.length > 1 && (
          <Stat label="Borrowing on it is cheaper" value={until} note={note} />
        )}
        <BankPays deposit={deposit} />
      </dl>
      <HowTo view={view} from={cheapest} />
    </section>
  );
}

export function WaysToGetIt({ view }: { view: MoneyView }) {
  const { d, deposit, need, loans, ways, shown } = view;
  const { fee, annualRatePct } = loans.personal;
  const about: Record<MoneyFrom, string> = {
    borrow: `at ${pct(loans.borrow.annualRatePct)}`,
    part: `the rest goes on at ${pct(deposit.annualRatePct)}`,
    all: `what you don’t need earns ${pct(deposit.newPct)}`,
    personal: `at ${pct(annualRatePct)}${fee > 0 ? `, with a fee of ${inr(fee)}` : ''}`,
  };
  const HEADER = {
    monthly: 'You pay a month',
    once: `You pay after ${duration(need.months)}`,
    never: 'The bank takes at the end',
  };
  const pays = (from: MoneyFrom, { pay }: MoneyWay): string =>
    d.way === 'never' && from !== 'borrow' ? 'Nothing' : inr(pay);
  return (
    <section className="card">
      <h2>Ways to get {inrShort(need.amount)}</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="Ways to get the money">
        <table className="wrap words">
          <thead>
            <tr>
              <td />
              <th scope="col">{HEADER[d.way]}</th>
              <th scope="col">It costs you</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((from) => {
              const way = ways[from];
              return (
                <tr key={from}>
                  <th scope="row">
                    {NAMES[from]} <span className="note">{about[from]}</span>
                  </th>
                  <td>{way ? pays(from, way) : 'Not possible'}</td>
                  <td>{way && inr(way.cost)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!ways.borrow && (
        <p>
          Banks lend up to {LENT_PCT}% of what you put in, and that is{' '}
          {inrShort(percentOf(deposit.amount, LENT_PCT))} here.
        </p>
      )}
      <p className="note">
        {d.way !== 'never' &&
          `If you break the deposit, you pay the ${inr(ways.all?.pay ?? 0)}${d.way === 'monthly' ? ' a month' : ''} to yourself, into a new deposit at ${pct(deposit.newPct)}. `}
        What a way costs you is how much less you have on the day the deposit was to end, after tax,
        than if the money had cost nothing.
      </p>
    </section>
  );
}

export function CostByLength({ view }: { view: MoneyView }) {
  const { d, need, byLength } = view;
  const upTo = borrowUpTo(byLength, d.partly);
  const borrow = byLength.map((ways) => ways.borrow?.cost ?? 0);
  const broken = byLength.map((ways) => {
    const from = cheapestBreak(ways, d.partly);
    return (from && ways[from]?.cost) ?? 0;
  });
  if (borrow.length < 2 || !byLength[0]?.borrow || !byLength[0].all) return null;
  return (
    <section className="card">
      <h2>What it costs, by how long you need the money</h2>
      <LineChart
        label={`What ${inrShort(need.amount)} costs, by how long you need it`}
        series={[
          { name: 'Borrow on it', slot: 1, values: borrow },
          { name: d.partly ? 'Break it, or a part of it' : 'Break it', slot: 2, values: broken },
        ]}
        xLabel={(i) => `For ${duration(i + 1)}`}
        xTicks={(most) =>
          // The first point is one month, so the label for none is left out.
          elapsedTicks(borrow.length + 1, most + 1)
            .slice(1)
            .map(({ index, text }) => ({ index: index - 1, text }))
        }
      />
      <p>
        {upTo === 0
          ? 'Here, breaking it costs you less than a loan on it, even if you need the money for only a month.'
          : upTo === borrow.length
            ? 'Breaking it costs you interest for the time that is over, all at once. The deposit ends before a loan costs you as much as that.'
            : 'Breaking it costs you interest for the time that is over, all at once. After that, every month costs you only what the money would have earned, less the tax on it. A loan costs more than that a month.'}
      </p>
      <details>
        <summary>Show as a table</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label="Costs by length">
          <table>
            <thead>
              <tr>
                <th scope="col">You need it for</th>
                <th scope="col">Borrow</th>
                <th scope="col">Break</th>
              </tr>
            </thead>
            <tbody>
              {borrow.map((cost, i) =>
                i < 12 || (i + 1) % 6 === 0 || i === borrow.length - 1 ? (
                  <tr key={i}>
                    <th scope="row">{duration(i + 1)}</th>
                    <td>{inr(cost)}</td>
                    <td>{inr(broken[i] ?? 0)}</td>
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

/** The headline for something that leaves you with more or with less. */
function GainStat({ what, gain }: { what: string; gain: Paise }) {
  return (
    <Stat
      hero
      label={`If you ${what}, you ${gain < 0 && !isZero(gain) ? 'lose' : 'gain'}`}
      value={isZero(gain) ? 'Nothing' : inr(Math.abs(gain))}
      note="after tax, by the day the deposit was to end"
    />
  );
}

export function HigherRate({ d }: { d: DepositState }) {
  const { deposit } = toDeposit(d);
  const { newPct } = deposit;
  const left = duration(deposit.months - deposit.held);
  const earned = worthAfter(deposit, deposit.held);
  const broken = brokenFor(deposit);
  const [kept, moved] = [ifKept(deposit), ifMoved(deposit)];
  const gain = aheadBy(moved, kept);
  const pays = gain > 0 && !isZero(gain);
  const lost = Math.max(0, earned - broken);
  const needed = rateToMove(deposit);
  const both = (figure: (end: InTheEnd) => Paise) =>
    [inr(figure(kept)), inr(figure(moved))] as const;
  return (
    <>
      <section className="card" aria-label="Result">
        <dl className="stats" aria-live="polite">
          <GainStat what="move it now" gain={gain} />
          <Stat
            label="A new deposit has to pay"
            value={needed <= 0 ? 'Any rate' : pct(needed)}
            note={`for the ${left} left, or you lose by moving`}
          />
          <BankPays deposit={deposit} />
        </dl>
        {isZero(lost) ? (
          <p>
            <b>{pays ? 'Move it.' : 'Keep it.'}</b> Breaking it costs you nothing here, and a new
            deposit pays {pays ? 'more' : 'no more than yours'}.
          </p>
        ) : (
          <p>
            <b>{pays ? 'Move it.' : isZero(gain) ? 'It makes no difference.' : 'Keep it.'}</b>{' '}
            Breaking it costs you {inr(lost)} of the interest it has earned. At {pct(newPct)}, a new
            deposit{' '}
            {pays
              ? `earns that back in ${left}, and more`
              : isZero(gain)
                ? `earns just that back in ${left}`
                : `doesn’t earn that back in ${left}`}
            .
          </p>
        )}
      </section>
      <TwoColumns
        title="Side by side"
        names={['Keep it', 'Move it']}
        rows={[
          ['Now', inr(earned), inr(broken)],
          ['Rate a year', pct(deposit.annualRatePct), pct(newPct)],
          [`After ${left}`, ...both(({ worth }) => worth)],
          ['Tax on the interest', ...both(({ tax }) => tax)],
          ['Left for you', ...both(({ worth, tax }) => worth - tax)],
        ]}
      >
        <p className="note">
          A deposit earns more a year than its rate, because its interest is added every quarter.
          One of six months or less has simple interest.
        </p>
      </TwoColumns>
      <section className="card">
        <h2>What other rates would do</h2>
        <div className="scroll" tabIndex={0} role="region" aria-label="Other rates">
          <table>
            <thead>
              <tr>
                <th scope="col">A new deposit pays</th>
                <th scope="col">You end up with</th>
              </tr>
            </thead>
            <tbody>
              {[0, 0.25, 0.5, 0.75, 1, 1.25].map((more) => (
                <tr key={more}>
                  <th scope="row">{pct(newPct + more)}</th>
                  <td>{apart(aheadBy(ifMoved({ ...deposit, newPct: newPct + more }), kept))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export function RepayLoan({ d }: { d: DepositState }) {
  const { deposit, own } = toDeposit(d);
  const { repaid, charge, taken, kept, then, sooner, lessInterest } = repayWith(
    deposit,
    own,
    d.partly,
  );
  const gain = aheadBy(then, kept);
  const pays = gain > 0 && !isZero(gain);
  const from = rateToRepay(deposit, own, d.partly, LIMITS.rate.max);
  const costs = own.annualRatePct;
  const untaxed = 1 - deposit.taxPct / 100;
  const afterTax = costs * untaxed;
  // Even if breaking the deposit now doesn't pay, its money can go into the loan when it ends.
  const later = kept.owed > 0 && costs > deposit.newPct * untaxed;
  const rest = brokenFor(deposit) - repaid - charge;
  const left = duration(deposit.months - deposit.held);
  const both = (figure: (end: InTheEnd) => Paise) =>
    [inr(figure(kept)), inr(figure(then))] as const;
  return (
    <>
      <section className="card" aria-label="Result">
        <dl className="stats" aria-live="polite">
          <GainStat what="repay the loan with it" gain={gain} />
          {pays && (
            <Stat
              label="The loan ends"
              value={sooner > 0 ? `${duration(sooner)} sooner` : 'At the same time'}
              note={
                isZero(lessInterest)
                  ? undefined
                  : `and costs ${inrShort(lessInterest)} less in interest`
              }
            />
          )}
          <Stat
            label="It pays for a loan at"
            value={from === null ? 'No rate' : pct(from)}
            note={
              from === null ? `up to ${LIMITS.rate.max}%` : `or more. Yours is at ${pct(costs)}`
            }
          />
          <BankPays deposit={deposit} />
          {charge > 0 && (
            <Stat label="Your lender takes" value={inr(charge)} note="as its charge, with GST" />
          )}
        </dl>
        <p>
          <b>
            {isZero(gain)
              ? 'It makes no difference.'
              : pays
                ? 'Repay the loan.'
                : later
                  ? `Keep the deposit until it ends, in ${left}, and repay the loan then.`
                  : 'Keep the deposit.'}
          </b>{' '}
          {from === null
            ? 'It ends so soon that breaking it costs you more than any loan would save.'
            : `After the penalty${charge > 0 ? ', your lender’s charge' : ''} and tax, the deposit earns you ${pays ? 'no more than' : 'as much as'} a loan at ${pct(from)} costs.`}{' '}
          {pays &&
            from !== null &&
            deposit.taxPct > 0 &&
            `If you claim the loan’s interest against your tax, it costs you only ${pct(afterTax)}${afterTax < from ? ', and then it is better to keep the deposit' : ', and repaying it still pays'}.`}
        </p>
        {!isZero(rest) && (pays || !d.partly) && (
          <p>
            The loan doesn’t need all of it.{' '}
            {d.partly
              ? `You break ${inr(taken)} of what you put in, and the other ${inr(deposit.amount - taken)} goes on at ${pct(deposit.annualRatePct)}.`
              : `The other ${inr(rest)} ${pays ? 'goes' : 'would go'} into a new deposit at ${pct(deposit.newPct)}.`}
          </p>
        )}
      </section>
      <TwoColumns
        title="On the day the deposit was to end"
        names={['Keep both', 'Repay the loan']}
        rows={[
          ['Your deposits are worth', ...both(({ worth }) => worth)],
          ['Tax on their interest', ...both(({ tax }) => tax)],
          ...(then.saved > 0
            ? [['EMIs you no longer paid, saved', ...both(({ saved }) => saved)] as const]
            : []),
          ['You still owe', ...both(({ owed }) => owed)],
          [
            'What you have, less what you owe',
            ...both(({ worth, tax, saved, owed }) => worth - tax + saved - owed),
          ],
        ]}
      >
        <p className="note">
          You pay the same EMI in both.
          {then.saved > 0 &&
            ` Once the loan is over, it goes into new deposits at ${pct(deposit.newPct)}.`}
        </p>
      </TwoColumns>
    </>
  );
}

export function BanksRules() {
  return (
    <section className="card">
      <h2>What the bank has to do</h2>
      <ul className="rules">
        <li>Break your deposit when you ask for it, if it is not above ₹1&nbsp;crore.</li>
        <li>
          Pay you interest for the time that is over. It takes its rate for that long, as it was on
          the day you opened the deposit.
        </li>
        <li>
          Tell you about its penalty when you open the deposit. If it didn’t, it can’t take one.
        </li>
      </ul>
      <p className="note">
        From the RBI’s <a href={RULES}>rules</a> for banks. If you break a deposit within its first
        seven days, you get no interest.
      </p>
    </section>
  );
}

export function BeforeYouDecide({ goal }: { goal: DepositGoal }) {
  return (
    <section className="card">
      <h2>Before you decide</h2>
      <ul className="rules">
        <li>
          A <a href={TAX_SAVING}>tax-saving deposit</a> can’t be broken for five years, and no bank
          lends on it.
        </li>
        {goal === 'money' && (
          <li>
            A loan on a deposit has to end with it. What you still owe then comes out of the
            deposit.
          </li>
        )}
        {goal === 'rate' && (
          <>
            <li>
              Look at the rate for the time that is left, and not at the highest one on the list.
            </li>
            <li>
              A small bank may pay more. If a bank fails, you get back{' '}
              <a href={INSURED}>₹5&nbsp;lakh</a> at most for all that you have there, with interest.
            </li>
          </>
        )}
        {goal === 'repay' && (
          <li>
            Keep enough for a few months of EMIs and other costs. What you have repaid, you can’t
            take out again, except from an overdraft loan.
          </li>
        )}
        {goal !== 'rate' && (
          <li>
            Not every bank pays out a part of a deposit. HDFC Bank does, and so does SBI for its{' '}
            <a href={IN_PARTS}>multi option deposits</a>, in steps of ₹5,000.
          </li>
        )}
        <li>
          Next time, open a few small deposits in place of a large one. Then you can break one, and
          leave the others alone. SBI’s penalty is also lower for deposits of up to ₹5&nbsp;lakh.
        </li>
      </ul>
    </section>
  );
}
