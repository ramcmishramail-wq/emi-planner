import { useMemo } from 'react';
import { brokenFor, percentOf } from '../engine/index.ts';
import { duration } from '../state/format.ts';
import {
  LIMITS,
  toDeposit,
  toEngine,
  type DepositGoal,
  type DepositWay,
  type PlannerState,
} from '../state/planner.ts';
import type { TabProps } from './App.tsx';
import {
  BanksRules,
  BeforeYouDecide,
  CostByLength,
  HigherRate,
  lookAtMoney,
  MoneyResult,
  RepayLoan,
  WaysToGetIt,
} from './DepositCards.tsx';
import { NumberField, Select, TenureField } from './fields.tsx';

type DepositState = PlannerState['deposit'];
type SetDeposit = (patch: Partial<DepositState>) => void;

const GOALS: readonly (readonly [DepositGoal, string])[] = [
  ['money', 'Money that I need'],
  ['rate', 'A higher rate'],
  ['repay', 'A loan that I could repay'],
];
const PAY_BACK: readonly (readonly [DepositWay, string])[] = [
  ['monthly', 'Every month'],
  ['once', 'All at once'],
  ['never', 'Not at all. The deposit pays for it'],
];
const MAX_YEARS = LIMITS.depositMonths.max / 12;

interface InputProps {
  d: DepositState;
  set: SetDeposit;
}

function InParts({ d, set }: InputProps) {
  return (
    <Select
      label="Does your bank pay out a part of a deposit?"
      value={d.partly ? 'yes' : 'no'}
      options={[
        ['yes', 'Yes'],
        ['no', 'No, only all of it'],
      ]}
      onChange={(partly) => set({ partly: partly === 'yes' })}
    />
  );
}

function YourDeposit({ d, set }: InputProps) {
  return (
    <section className="card">
      <h2>Your deposit</h2>
      <Select
        label="What would you break it for?"
        value={d.goal}
        options={GOALS}
        onChange={(goal) => set({ goal })}
      />
      <NumberField
        label="You put in"
        kind="money"
        value={d.amount}
        {...LIMITS.amount}
        onChange={(amount) => set({ amount })}
      />
      <NumberField
        label="Its rate a year"
        kind="percent"
        value={d.ratePct}
        {...LIMITS.returnPct}
        onChange={(ratePct) => set({ ratePct })}
      />
      <TenureField
        label="It runs for"
        value={d.months}
        maxYears={MAX_YEARS}
        onChange={(months) => set({ months })}
      />
      <TenureField
        label="Of that, it has already run for"
        value={d.held}
        maxYears={MAX_YEARS}
        least={0}
        onChange={(held) => set({ held: Math.min(held, LIMITS.heldMonths.max) })}
      />
      {d.held >= d.months && (
        <p className="note error">It is over by then. The planner takes it that a month is left.</p>
      )}
    </section>
  );
}

function MoneyNeeded({ d, set, left }: InputProps & { left: number }) {
  return (
    <section className="card">
      <h2>The money you need</h2>
      <NumberField
        label="How much?"
        kind="money"
        value={d.need}
        {...LIMITS.amount}
        onChange={(need) => set({ need })}
      />
      <Select
        label="How will you pay it back?"
        value={d.way}
        options={PAY_BACK}
        onChange={(way) => set({ way })}
      />
      {d.way !== 'never' && (
        <NumberField
          label={d.way === 'monthly' ? 'For how many months?' : 'After how many months?'}
          kind="count"
          value={d.back}
          {...LIMITS.depositMonths}
          hint={
            d.back > left &&
            `The deposit ends in ${duration(left)}, and a loan on it too. So the planner counts with that`
          }
          onChange={(back) => set({ back })}
        />
      )}
      <InParts d={d} set={set} />
    </section>
  );
}

function OwnLoanInputs({ d, set, state }: InputProps & { state: PlannerState }) {
  const { deposit, own } = toDeposit(d);
  const mine = toEngine(state).loan;
  const plan = {
    owed: state.loan.amount,
    loanPct: state.loan.ratePct,
    loanMonths: mine.months,
    chargePct: state.loan.fixedRate ? state.chargePct : 0,
  };
  const copied = Object.entries(plan).every(
    ([key, value]) => d[key as keyof typeof plan] === value,
  );
  const toClose = own.principal + percentOf(own.principal, own.chargePct);
  return (
    <section className="card">
      <h2>The loan</h2>
      <NumberField
        label="You still owe"
        kind="money"
        value={d.owed}
        {...LIMITS.amount}
        onChange={(owed) => set({ owed })}
      />
      <NumberField
        label="Interest rate a year"
        kind="percent"
        value={d.loanPct}
        {...LIMITS.rate}
        onChange={(loanPct) => set({ loanPct })}
      />
      <TenureField
        label="Time left"
        value={d.loanMonths}
        onChange={(loanMonths) => set({ loanMonths })}
      />
      <NumberField
        label="Prepayment charge, with GST"
        kind="percent"
        value={d.chargePct}
        {...LIMITS.chargePct}
        hint="None on a floating-rate loan, unless it is for business"
        onChange={(chargePct) => set({ chargePct })}
      />
      {toClose < brokenFor(deposit) && <InParts d={d} set={set} />}
      {!copied && (
        <button type="button" onClick={() => set(plan)}>
          Copy my loan from Plan
        </button>
      )}
    </section>
  );
}

function IfYouBreakIt({ d, set }: InputProps) {
  const { held, months } = toDeposit(d).deposit;
  return (
    <section className="card">
      <h2>If you break it</h2>
      <NumberField
        label={`The bank’s rate for ${held === 0 ? 'less than a month' : duration(held)}`}
        kind="percent"
        value={d.heldPct}
        {...LIMITS.returnPct}
        hint="As it was on the day you opened the deposit, and not as it is today"
        onChange={(heldPct) => set({ heldPct })}
      />
      {d.heldPct > d.ratePct && (
        <Select
          label="That is more than your deposit’s rate. What does your bank pay?"
          value={d.takes}
          options={[
            ['lower', 'The lower of the two, as SBI does'],
            ['held', 'The higher one, as HDFC Bank does'],
          ]}
          onChange={(takes) => set({ takes })}
        />
      )}
      <NumberField
        label="Penalty, in points off that rate"
        value={d.penaltyPct}
        {...LIMITS.extraPct}
        hint="SBI takes 0.5 up to ₹5 lakh, and 1 above that. HDFC Bank takes 1"
        onChange={(penaltyPct) => set({ penaltyPct })}
      />
      <NumberField
        label="A new deposit pays"
        kind="percent"
        value={d.newPct}
        {...LIMITS.returnPct}
        hint={`For the ${duration(months - held)} left`}
        onChange={(newPct) => set({ newPct })}
      />
      <NumberField
        label="Top tax rate, with cess"
        kind="percent"
        value={d.taxPct}
        {...LIMITS.pct}
        onChange={(taxPct) => set({ taxPct })}
      />
    </section>
  );
}

function LoanCosts({ d, set }: InputProps) {
  return (
    <section className="card">
      <h2>What a loan costs</h2>
      <NumberField
        label="On the deposit, in points above its rate"
        value={d.overPct}
        {...LIMITS.extraPct}
        hint="1 at SBI, and 2 at HDFC Bank and ICICI Bank"
        onChange={(overPct) => set({ overPct })}
      />
      {d.way === 'monthly' && (
        <>
          <NumberField
            label="Rate of a personal loan"
            kind="percent"
            value={d.personalPct}
            {...LIMITS.rate}
            onChange={(personalPct) => set({ personalPct })}
          />
          <NumberField
            label="Its fee, before GST"
            kind="percent"
            value={d.feePct}
            {...LIMITS.chargePct}
            onChange={(feePct) => set({ feePct })}
          />
        </>
      )}
    </section>
  );
}

export function DepositTab({ state, update }: TabProps) {
  const d = state.deposit;
  const set: SetDeposit = (patch) => update((s) => ({ ...s, deposit: { ...s.deposit, ...patch } }));
  const view = useMemo(() => lookAtMoney(d), [d]);
  const { months, held } = view.deposit;
  return (
    <div className="split">
      <div className="inputs">
        <YourDeposit d={d} set={set} />
        {d.goal === 'money' && <MoneyNeeded d={d} set={set} left={months - held} />}
        {d.goal === 'repay' && <OwnLoanInputs d={d} set={set} state={state} />}
        <IfYouBreakIt d={d} set={set} />
        {d.goal === 'money' && <LoanCosts d={d} set={set} />}
      </div>
      <div className="results">
        {d.goal === 'money' && (
          <>
            <MoneyResult view={view} />
            {view.ways.all && <WaysToGetIt view={view} />}
            <CostByLength view={view} />
          </>
        )}
        {d.goal === 'rate' && <HigherRate d={d} />}
        {d.goal === 'repay' && <RepayLoan d={d} />}
        <BanksRules />
        <BeforeYouDecide goal={d.goal} />
      </div>
    </div>
  );
}
