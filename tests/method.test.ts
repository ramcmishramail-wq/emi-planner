import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  aheadBy,
  borrowUpTo,
  brokenFor,
  buildSchedule,
  chargedRates,
  cheaper,
  checkInterest,
  compareLenders,
  compareRates,
  costPct,
  costPerRupee,
  costsByLength,
  dayNumber,
  dayText,
  educationLoan,
  educationTax,
  emiFor,
  evaluateOffer,
  everyStart,
  extraToStayGood,
  fixedSaves,
  flatToReducingPct,
  goLate,
  goldPlan,
  goldValue,
  grown,
  ifKept,
  ifMoved,
  ifPriceFalls,
  insureLoan,
  interestToday,
  lateCharges,
  leastToStayGood,
  MINIMUMS,
  monthlyInterest,
  monthsFor,
  mostOn,
  mostToPrepay,
  movesBy,
  noCostEmi,
  parkSavings,
  paymentNow,
  planDebts,
  prepayOrInvest,
  rateToMove,
  rateToRepay,
  rawEmi,
  readStatement,
  rentOrBuy,
  repayWith,
  replayRepo,
  repoLinked,
  reserveToPark,
  returnToWait,
  shareToPark,
  shiftMonths,
  subsidyByValue,
  subsidyPayment,
  takeBreak,
  toPaise,
  waysToFirstEmi,
  waysToRaise,
  whenBuyingWins,
  winsFrom,
  withoutSubsidy,
  withSubsidy,
  worth,
  worthAfter,
  type Debt,
  type DebtPlan,
  type InsuredLoan,
  type LendersResult,
  type Loan,
  type Paise,
  type Parking,
  type RateAdjust,
  type RateReplay,
  type RentBuyInput,
  type Shortfall,
  type StudyWay,
} from '../src/engine/index.ts';
import { exampleStatement } from '../src/state/example-statement.ts';
import { duration, inr, inrShort, pct } from '../src/state/format.ts';
import {
  defaultState,
  toDeposit,
  toEducation,
  toGold,
  toInsured,
  toParking,
  toRateOffers,
  toShortfall,
  toSubsidisedLoan,
} from '../src/state/planner.ts';

/** The document with its layout removed, so that a quoted figure can be found across a line break. */
const doc = readFileSync(new URL('../docs/method.md', import.meta.url), 'utf8')
  .replace(/^> ?/gm, '')
  .replace(/\s+/g, ' ');
const says = (text: string): void => expect(doc).toContain(text.replace(/\s/g, ' '));
/** To the paisa, for the figures that need it. */
const exact = (paise: number): string =>
  `₹${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(paise / 100)}`;

const loan: Loan = {
  principal: toPaise(50_00_000),
  annualRatePct: 8.5,
  months: 240,
  firstEmi: '2027-01',
};
const plain = buildSchedule(loan);

describe('the examples in docs/method.md', () => {
  it('rounding', () => says(`gets ${exact(monthlyInterest(toPaise(8_80_350), 37.8))}`));

  it('EMI', () => {
    says(`works out to ${exact(Math.round(rawEmi(loan.principal, 8.5, 240)))}`);
    says(`so the EMI is ${inr(plain.firstEmi)}`);
  });

  it('a known EMI', () => {
    const months = monthsFor(loan.principal, 8.5, toPaise(50_000));
    says(`Paying ₹50,000 a month closes the same loan in ${months} months`);
  });

  it('month by month', () => {
    const first = plain.rows[0];
    if (!first) throw new Error('empty schedule');
    says(`interest is ${exact(first.interest)}`);
    says(`The other ${exact(first.principal)}`);
    says(`which leaves ${exact(first.closing)}`);
    says(`240 instalments is ${exact(plain.rows.at(-1)?.emi ?? 0)}`);
    says(`adds up to ${exact(plain.totalInterest)}`);
  });

  it.each([
    ['EMI', 'emi'],
    ['Half in each', 'both'],
    ['Tenure', 'tenure'],
  ] satisfies [string, RateAdjust][])('a rate change: %s', (name, adjust) => {
    const s = buildSchedule(loan, { rateChanges: [{ month: 13, annualRatePct: 9, adjust }] });
    const cells = [
      name,
      inr(s.rows[13]?.emi ?? 0),
      `${s.months} months`,
      inrShort(s.totalInterest),
    ];
    expect(doc.replace(/ *\| */g, '|')).toContain(`|${cells.join('|')}|`.replace(/\s/g, ' '));
  });

  it('a rate the old EMI cannot cover', () => {
    const s = buildSchedule(loan, {
      rateChanges: [{ month: 13, annualRatePct: 12, adjust: 'tenure' }],
    });
    says(`a month's interest is ${exact(s.rows[12]?.interest ?? 0)}`);
    says(`goes to ${s.months} months and the EMI to ${inr(s.notices[0]?.emi ?? 0)}`);
  });

  it('a prepayment', () => {
    const s = buildSchedule(loan, {
      prepayments: [{ amount: toPaise(1_00_000), month: 12, everyMonths: 12, adjust: 'tenure' }],
    });
    says(`saves ${exact(plain.totalPaid - s.totalPaid)} and closes the loan in ${s.months} months`);
    says(`grow by more than about ${pct(prepayOrInvest(plain, s, 7).breakEvenPct ?? 0)}`);
  });

  it('a replay', () => {
    const [a, b, c, d] = replayRepo(8.5, { from: '2022-05', to: '2023-02' }, 3, 'emi').map(
      (x) => `${pct(x.annualRatePct)} at the ${x.month}th`,
    );
    says(`go to ${a} EMI, ${b}, ${c} and ${d}.`);
  });

  it('a statement check', () => {
    const statement = readStatement(exampleStatement());
    if (typeof statement === 'string') throw new Error(statement);
    const charged = chargedRates(statement.entries);
    const { periods, over, total } = checkInterest(charged, repoLinked(2.65, 3));
    const october = periods.find((p) => dayText(p.to) === '2025-10-31');
    if (!october) throw new Error('no interest in October 2025');
    // Two balances, held for 5 and 26 days.
    const [before, after] = [...new Set(october.perDay.map((d) => d.interest * 36_500))];
    says(`balance was ${inr(before ?? 0)} for 5 days and ${inr(after ?? 0)} for 26`);
    says(`added ${inr(october.interest)} of interest. That is ${pct(october.ratePct)} a year`);
    says(`the most it could charge was ${pct(october.agreed.high)}`);
    says(`The difference is ${exact(october.excess)}`);
    says(`add up to ${exact(over)}`);
    expect(dayText(periods.at(-1)?.to ?? 0)).toBe('2026-11-30');
    says(`to ${exact(total)} by 30 November 2026`);
  });

  it('a no-cost EMI', () => {
    const price = toPaise(30_000);
    const offer = { price, cashPrice: price, months: 3, ratePct: 15, fee: 0, gstPct: 18 };
    const { shopDiscount, gst } = noCostEmi(offer);
    says(`hide ${exact(shopDiscount)} of interest. The GST on it comes to ${exact(gst)}`);
  });

  it('APR and flat rates', () => {
    const offer = evaluateOffer(toPaise(20_000), {
      ratePct: 15,
      basis: 'reducing',
      months: 24,
      feePct: 0,
      feeFlat: toPaise(400),
      gstPct: 18,
    });
    says(`an EMI of ${inr(offer.emi)} and an APR of ${pct(offer.aprPct ?? 0)}`);
    says(`the same as ${pct(flatToReducingPct(7.5, 48))} on a reducing balance`);
  });

  it('switching lender, which is also what the planner opens with', () => {
    const t = defaultState(new Date(2026, 11, 30)).transfer;
    const compare = (months: number): LendersResult =>
      compareLenders({
        outstanding: toPaise(t.outstanding),
        currentRatePct: t.currentRatePct,
        monthsLeft: t.monthsLeft,
        own: { ratePct: t.ownRatePct, cost: toPaise(t.ownCost) },
        next: { ratePct: t.newRatePct, months, cost: toPaise(t.cost) },
      });
    const { own, next, emi, sameEmi, leadFrom, matchPct, sameTenureSaving } = compare(t.monthsLeft);
    const longer = compare(240).next;
    says(
      `${inrShort(toPaise(t.outstanding))} is left at ${pct(t.currentRatePct)}, for ${duration(t.monthsLeft)}`,
    );
    says(`asks ${pct(t.newRatePct)}, and moving costs ${inr(toPaise(t.cost))}`);
    says(
      `saves ${inrShort(next.netSaving)} and pays for itself after ${duration(next.breakEvenMonth ?? 0)}`,
    );
    says(
      `offers ${pct(t.ownRatePct)} for ${inr(toPaise(t.ownCost))}, which saves ${inrShort(own.netSaving)}`,
    );
    says(`ahead of that only after ${duration(leadFrom ?? 0)}`);
    says(`goes down to ${pct(matchPct ?? 0)} there is no reason to move`);
    says(`the old EMI of ${inr(emi)} at the new lender`);
    says(
      `ends in ${duration(sameEmi?.months ?? 0)}, which saves another ${inrShort(sameEmi?.saving ?? 0)}`,
    );
    says(
      `drops to ${inr(longer.newEmi)} but the extra years cost ${inrShort(sameTenureSaving - longer.netSaving)}`,
    );
  });

  it('credit cards', () => {
    const card = (rupees: number, annualRatePct: number, payment: Debt['payment']): Debt => ({
      balance: toPaise(rupees),
      annualRatePct,
      payment,
      gstPct: 18,
    });
    const run = (debt: Debt): DebtPlan => {
      const plan = planDebts([debt], 0, null);
      if (!plan) throw new Error('never cleared');
      return plan;
    };
    const mine = card(80_000, 42, MINIMUMS[2]);
    const first = paymentNow(mine);
    const least = run(mine);
    const kept = run({ ...mine, payment: first });
    says(`GST makes the cost ${pct(costPct(mine))} a year`);
    says(`starts with ${inr(first)}, needs ${least.months} months, and pays`);
    says(`pays ${inrShort(least.totalInterest)} of interest and GST`);
    says(`takes ${kept.months} months and costs ${inr(kept.totalInterest)}`);
    const axis = { ...MINIMUMS[2], floor: toPaise(100) };
    says(`₹1,000 takes ${run(card(1_000, 45, MINIMUMS[1])).months} months`);
    says(`makes it ${run(card(5_000, 45, axis)).months} months`);
  });

  it('an education loan, which is also what the planner opens with', () => {
    const { education } = defaultState(new Date(2026, 11, 30));
    const { loan, options } = toEducation(education);
    const ways = waysToFirstEmi(loan, options);
    const way = (id: StudyWay['id']): StudyWay => {
      const found = ways.find((w) => w.id === id);
      if (!found) throw new Error(`no way called ${id}`);
      return found;
    };
    const { owed, unpaidInterest, emi } = way('nothing').plan;
    says(`${inrShort(toPaise(education.amount))} at ${pct(education.ratePct)}, paid out over`);
    says(`${inrShort(unpaidInterest)} of interest has joined the loan`);
    says(`That makes ${inrShort(owed)}, and an EMI of ${inr(emi)}`);
    const { rows } = way('interest').plan;
    says(`Paying the interest every month saves ${inrShort(way('interest').saving)}`);
    says(`It is ${inr(rows[0]?.paid ?? 0)} a month in the first year`);
    expect(rows[11]?.paid).toBe(rows[0]?.paid);
    says(`and ${inr(rows[36]?.paid ?? 0)} in the last two`);
    expect(rows[59]?.paid).toBe(rows[36]?.paid);
    says(`savings at ${pct(options.savingsPct)} instead`);
    says(`and you are ${inrShort(way('last').saving)} better off`);
    says(`right after the course saves ${inrShort(way('sooner').saving)}`);

    const tax = (id: StudyWay['id']): string =>
      inrShort(
        educationTax(way(id).plan.rows, education.taxPct).reduce((t, y) => t + y.taxSaved, 0),
      );
    says(`starts in August 2027, and at a tax rate of ${pct(education.taxPct)}`);
    expect(education.start).toBe('2027-08');
    says(`that loan saves ${tax('nothing')} of tax`);
    says(`brings it down to ${tax('interest')}, because five of the eight years`);
    says(`Paying it all at the end brings it up to ${tax('last')}`);
  });

  it('the education ministry’s example', () => {
    const { education } = defaultState(new Date(2026, 11, 30));
    const { rows } = educationLoan(
      {
        ...toEducation({ ...education, ratePct: 8.5, courseMonths: 24, help: 'part' }).loan,
        releases: [
          { month: 1, amount: toPaise(16_00_000) },
          { month: 13, amount: toPaise(14_00_000) },
        ],
      },
      'interest',
    );
    const year = (n: number, of: 'interest' | 'helped' | 'paid'): string =>
      inrShort(rows.slice(12 * n - 12, 12 * n).reduce((t, r) => t + r[of], 0));
    says(
      `the interest is ${year(1, 'interest')}: PM-Vidyalaxmi pays ${year(1, 'helped')} and the student ${year(1, 'paid')}`,
    );
    says(`In each of the next two, it is ${year(2, 'helped')} and ${year(2, 'paid')}`);
    expect([year(3, 'helped'), year(3, 'paid')]).toEqual([year(2, 'helped'), year(2, 'paid')]);
  });

  it('a gold loan, which is also what the planner opens with', () => {
    const { gold, loan, terms } = toGold(defaultState(new Date()).gold);
    const value = goldValue(gold);
    const [end, emi] = [goldPlan(loan, terms('end')), goldPlan(loan, terms('emi'))];
    const room = (floor = 0): string => pct(Math.floor((1 - floor / value) * 1000) / 10, 1);
    says(`${gold.grams} grams of ${gold.carats} carat count as ${inr(value)}`);
    says(`24-carat gold costs ${inr(gold.price)} a gram`);
    says(`At ${pct(terms('end').annualRatePct)} for a year, the most a lender can give you is`);
    says(`is ${inr(mostOn(value, terms('end')))} if you repay all of it at the end`);
    says(`and ${inr(mostOn(value, terms('interest')))} if you pay the interest every month`);
    says(`You borrow ${inrShort(loan)} and repay ${inr(end.payments.at(-1) ?? 0)} at the end`);
    says(`The price can fall by ${room(end.floors[0])} before`);
    const { payBack, addGrams } = ifPriceFalls(gold, loan, terms('end'), 30);
    says(`After a fall of 30%, it can ask for ${inr(payBack)}, or for ${addGrams} grams`);
    says(`had borrowed ${inr(mostOn(goldValue(cheaper(gold, 30)), terms('end')))} or less`);
    says(`With EMIs of ${inr(emi.payments[0] ?? 0)} instead`);
    says(
      `by ${room(emi.floors[0])} in the first month and by ${room(emi.floors.at(-1))} in the last`,
    );
  });

  it('the gold loan worked out by Vinod Kothari Consultants', () => {
    const gold = { grams: 100, carats: 24, price: toPaise(10_000) } as const;
    const terms = { way: 'end', annualRatePct: 14, months: 12, limitPct: 85 } as const;
    says(`a loan at ${pct(terms.annualRatePct)} on gold worth ${inrShort(goldValue(gold))}`);
    const most = mostOn(goldValue(gold), terms);
    says(`It can be ${inr(most)} for 12 months`);
    const owed = grown(most, terms.annualRatePct, 6);
    const { payBack, addGrams } = ifPriceFalls(gold, owed, { ...terms, months: 6 }, 10);
    says(`the borrower has to pay ${inr(payBack)}, or pledge gold worth ₹1 lakh`);
    expect(Math.round(addGrams * 9_000)).toBeGreaterThanOrEqual(1_00_000);
    expect(Math.round((addGrams - 0.01) * 9_000)).toBeLessThanOrEqual(1_00_000);
  });

  it('loan insurance, which is also what the planner opens with', () => {
    const { loan, endsAfter } = toInsured(defaultState(new Date()).insurance);
    const { bank, own, aprPct } = insureLoan(loan);
    const [theirs, mine] = [bank.months[endsAfter], own.months[endsAfter]];
    if (!theirs || !mine) throw new Error('too few months');
    says(`On ${inrShort(loan.principal)} at ${pct(loan.annualRatePct)} for 20 years`);
    says(`the bank asks ${inr(loan.premium)} for its insurance`);
    says(`the EMI ${inr(bank.emi)} instead of ${inr(own.emi)}, and the APR ${pct(aprPct ?? 0)}`);
    says(
      `If the loan ends after 10 years, the premium has cost ${inr(theirs.interest)} of interest`,
    );
    expect([loan.months, endsAfter]).toEqual([240, 120]);
    says(`HDFC Life would pay back ${inr(theirs.refund)}`);
    const perRupee = costPerRupee(loan, endsAfter);
    says(`cost ${inrShort(theirs.cost)}, or ${inr(perRupee * 100_00)} for every ₹100 of premium`);
    says(`your own at ${inr(loan.yearly)} a year costs ${inr(mine.cost)} by then`);
    says(`ask no more than ${inr(Math.floor(mine.cost / perRupee / 100_00) * 100_00)}`);
    says(`and leave your family ${inrShort(mine.cover - mine.owed)}`);
  });

  it('the loan insurance worked out by moneykarma', () => {
    const theirs = (refund: InsuredLoan['refund']): ReturnType<typeof insureLoan>['bank'] =>
      insureLoan({
        principal: toPaise(60_00_000),
        months: 240,
        annualRatePct: 7.4,
        premium: toPaise(1_20_000),
        gstPct: 0,
        coverMonths: 240,
        refund,
        extraPct: 0,
        yearly: 0,
      }).bank;
    const back = (refund: InsuredLoan['refund']): string =>
      inr(theirs(refund).months[96]?.refund ?? 0);
    says(`it costs ${inr(theirs('none').months[240]?.cost ?? 0)} over the whole loan`);
    says(`${back('half')} comes back by SBI Life's rule and ${back('seventy')} by HDFC Life's`);
  });

  describe('a fixed or a floating rate, which is also what the planner opens with', () => {
    const offers = toRateOffers(defaultState(new Date()).fixed);
    const { principal, months, floatingPct, fixedPct, fixedMonths, endsAfter } = offers;

    it('for the five years for which it is fixed', () => {
      expect([months, fixedMonths, endsAfter]).toEqual([240, 60, 60]);
      const [fixed, floating] = [fixedPct, floatingPct].map((r) => emiFor(principal, r, months));
      says(`lends ${inrShort(principal)} for 20 years at a floating rate of ${pct(floatingPct)}`);
      says(`or at ${pct(fixedPct)} fixed for five years`);
      says(`the EMI is ${inr(fixed ?? 0)} instead of ${inr(floating ?? 0)}`);
      const more = -fixedSaves(offers, movesBy(0));
      says(`If nothing changes, the fixed rate costs ${inr(more)} more over the five years`);
      says(`It wins if the floating rate rises by ${winsFrom(offers)} points or more`);
      says(`After a rise of one point, it saves ${inr(fixedSaves(offers, movesBy(1)))}`);
    });

    it('begun in every month since 2004', () => {
      const starts = everyStart(offers);
      const won = (some: RateReplay[]): number => some.filter(({ saves }) => saves > 0).length;
      const [worst, ...better] = [...starts].sort((a, b) => a.saves - b.saves);
      const best = better.at(-1);
      expect([starts[0]?.from, starts.at(-1)?.from]).toEqual(['2004-04', '2022-01']);
      says(`could have begun in ${starts.length} months, from April 2004 to January 2022`);
      says(`The fixed rate would have won in ${won(starts)} of them`);
      expect([best?.from, worst?.from]).toEqual(['2010-03', '2008-10']);
      says(`The best was March 2010, just before 13 rises`);
      says(`when it would have saved ${inrShort(best?.saves ?? 0)}. The worst was October 2008`);
      says(`just before six cuts, when it would have cost ${inrShort(-(worst?.saves ?? 0))} more`);
      const low = starts.filter(({ repoPct }) => repoPct < 5.5);
      const high = starts.filter(({ repoPct }) => repoPct > 6.5);
      says(`under 5.5%, the fixed rate won ${won(low)} times of ${low.length}`);
      expect(won(high)).toBe(2);
      says(`over 6.5%, it won twice in ${high.length} times`);
    });

    it('ended after three years', () => {
      const early = { ...offers, endsAfter: 36 };
      const { exitCharge } = compareRates(early, movesBy(0));
      says(`ends after three years, ${inr(exitCharge / 0.0236)} is still owed`);
      says(`take 2% of that, plus GST, which is ${inr(exitCharge)}`);
    });

    it('as worked out by realcostiq', () => {
      const theirs = { ...offers, principal: toPaise(75_00_000), floatingPct: 8.75, fixedPct: 8.9 };
      const { fixed, floating } = compareRates(theirs, movesBy(0));
      says(`the fixed rate costs ${inr(fixed)} of interest in five years`);
      says(`The floating rate costs ${inr(floating)} if it stays`);
      const rising = compareRates(theirs, (emi) => 0.25 * Math.floor((emi - 1) / 12));
      says(`and ${inr(rising.floating)} if it rises by a quarter of a point every year`);
    });
  });

  describe('the home loan subsidy, which is also what the planner opens with', () => {
    const helped = toSubsidisedLoan(defaultState(new Date()).subsidy);
    const eightLakh = { ...helped, principal: toPaise(8_00_000) };
    const paid = (spent: readonly number[]): number => spent.reduce((sum, x) => sum + x, 0);
    const comes = (months: number, adjust: 'emi' | 'tenure'): number =>
      withSubsidy({ ...eightLakh, months }, adjust).payments.filter((p) => p.comes).length;

    it('the sum behind its ceiling', () => {
      const today = interestToday(toPaise(8_00_000), 4, 144, 8.5);
      says(`That is worth ${inr(today)}, which the scheme rounds to ₹1.5 lakh`);
      const [value, count] = [subsidyByValue(eightLakh.principal, 120), 120];
      says(`would give ${inr(value / 5)} a payment`);
      says(`and not ${inr(subsidyPayment(eightLakh.principal, count))}`);
      const older = (rupees: number, ratePct: number): string =>
        `${inr(interestToday(toPaise(rupees), ratePct, 240, 9))} for ${pct(ratePct)} on ${inrShort(toPaise(rupees))}`;
      says(`${older(6_00_000, 6.5)}, ${older(9_00_000, 4)}, and ${older(12_00_000, 3)}.`);
    });

    it('both ways to use it', () => {
      const [before, lower, same] = [
        withoutSubsidy(helped),
        withSubsidy(helped, 'emi'),
        withSubsidy(helped, 'tenure'),
      ];
      const after = [before, lower.schedule, same.schedule];
      const row = (name: string, cells: (string | number)[]): void =>
        says(`| ${name} | ${cells.join(' | ')} |`);
      row(
        'EMI at the end',
        after.map(({ rows }) => inr(rows.at(-2)?.emi ?? 0)),
      );
      row(
        'Months',
        after.map(({ months }) => months),
      );
      row(
        'Interest',
        after.map(({ totalInterest }) => inr(totalInterest)),
      );
      row('You pay in all', [before.totalPaid, paid(lower.spent), paid(same.spent)].map(inr));
    });

    it('prepaying it', () => {
      const [lower, same] = [mostToPrepay(helped, 'emi'), mostToPrepay(helped, 'tenure')];
      says(`You can prepay ${inr(lower)} a year and still get every payment`);
      says(`or ${inr(same)} if the EMI stays`);
      const faster = { ...helped, yearly: toPaise(2_00_000) };
      const { payments } = withSubsidy(faster, 'emi');
      expect(payments.map((p) => p.comes)).toEqual([true, true, true, true, false]);
      const share = ((payments[4]?.owed ?? 0) / helped.principal) * 100;
      says(`the 5th payment is lost, because by then you owe only ${pct(share)} of the loan`);
      says(`if it earns more than ${pct(returnToWait(faster, 'emi') ?? 0)} a year after tax`);
    });

    it('on short loans', () => {
      const each = inr(subsidyPayment(eightLakh.principal, 72));
      says(`for 6 years, only ${comes(72, 'emi')} of the 5 payments of ${each} come`);
      expect([comes(120, 'emi'), comes(120, 'tenure')]).toEqual([5, 4]);
      says('for 10 years, all five come if the EMI goes down, and four if it stays');
    });

    it('as worked out by emiformula and by Can Fin Homes', () => {
      const yearly = { ...helped, firstWith: 12 };
      const saved = (ratePct: number, adjust: 'emi' | 'tenure'): [Paise, number] => {
        const theirs = { ...yearly, annualRatePct: ratePct };
        const { schedule } = withSubsidy(theirs, adjust);
        return [withoutSubsidy(theirs).totalInterest - schedule.totalInterest, schedule.months];
      };
      const [interest, months] = saved(8.5, 'tenure');
      says(`The planner gets ${months} months and ${inr(interest)}, because it rounds the EMI up`);
      // They cut the first figure off after two decimals of a lakh.
      const [lower] = saved(9.05, 'emi');
      expect(Math.abs(lower - toPaise(1_73_000))).toBeLessThan(toPaise(1_000));
      const [same, after] = saved(9.05, 'tenure');
      says(`or ${inrShort(same)} if it stays, and the loan then ends after ${duration(after)}`);
    });
  });

  describe('an EMI that can’t be paid, which is also what the planner opens with', () => {
    const { shortfall, charges } = toShortfall(defaultState(new Date(2026, 11, 31)).shortfall);
    /** Days as the document writes them: "4 July 2027". */
    const fullDay = (day: number): string =>
      new Date(day * 864e5).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });

    it('the break, and the four ways to catch up', () => {
      const { missing, owed, planned, ways } = takeBreak(shortfall);
      says(`For ${duration(shortfall.short)} you can pay ${inr(shortfall.pay)} a month`);
      says(`you have ${inr(shortfall.savings)} of savings`);
      says(`the next EMI of ${inr(ways.once.emi)} is due on ${fullDay(shortfall.firstDue)}`);
      says(`In the end ${inr(missing)} is missing, and you owe ${inr(owed - planned)} more`);
      const row = (name: string, way: keyof typeof ways, pays: string): void =>
        says(`| ${name} | ${pays} | ${ways[way]?.months} | ${inr(ways[way]?.cost ?? 0)} |`);
      const monthly = (way: keyof typeof ways): string => `${inr(ways[way]?.emi ?? 0)} a month`;
      row('All at once', 'once', `${inr(owed - planned)} once`);
      row('A higher EMI for a year', 'year', monthly('year'));
      row('A higher EMI until the loan ends', 'end', monthly('end'));
      row('The same EMI, for longer', 'never', monthly('never'));
    });

    it('paying less without a break', () => {
      const least = leastToStayGood(shortfall);
      says(
        `is 90 days late on ${fullDay(goLate(shortfall).reached.bad ?? 0)}. Paying ${inr(least)}`,
      );
      says(`which is ${inr(least - shortfall.pay)} more, would prevent that`);
      says(
        `The charges come to ${inr(lateCharges(shortfall, charges))}, at ${pct(charges.latePct)}`,
      );
      says(`a year and ${inr(charges.bounce)} a month`);
    });

    it('money that is back in time', () => {
      const loan = { ...shortfall, short: 3, pay: 0, savings: 0 };
      says(`the same loan turns bad on ${fullDay(goLate(loan).reached.bad ?? 0)}`);
      says(`money is back on ${fullDay(shiftMonths(loan.firstDue, 3)).slice(0, -5)}`);
      says(`One EMI of ${inr(extraToStayGood(loan) ?? 0)} on top of the usual ones`);
    });

    it('the examples of the RBI and of emicalculator.net', () => {
      const skipped: Shortfall = {
        principal: toPaise(50_00_000),
        annualRatePct: 9,
        months: 180,
        firstDue: dayNumber(2021, 3, 31) ?? 0,
        short: 3,
        pay: 0,
        savings: 0,
      };
      const { watched, watchedMore, bad } = goLate(skipped).reached;
      const [first, second, third] = [watched, watchedMore, bad].map((day) => fullDay(day ?? 0));
      expect([first, second, third].map((day) => day?.slice(-4))).toEqual(['2021', '2021', '2021']);
      says(`late on ${first?.slice(0, -5)}, ${second?.slice(0, -5)} and ${third?.slice(0, -5)}.`);
      says(`The planner gets ${inr(takeBreak(skipped).ways.never?.cost ?? 0)}.`);
    });
  });

  it('a fixed deposit, which is also what the planner opens with', () => {
    const state = defaultState(new Date()).deposit;
    const { deposit, need, loans, own } = toDeposit(state);
    const { amount, annualRatePct, held, newPct, taxPct } = deposit;
    const kept = ifKept(deposit);
    says(`${inrShort(amount)} at ${pct(annualRatePct)} for 3 years comes to ${exact(kept.worth)}`);
    says(`After ${held} months, it has grown to ${exact(worthAfter(deposit, held))}`);
    says(`the bank's rate was ${pct(state.heldPct)}, and it takes ${state.penaltyPct} point off`);
    says(`So it pays ${exact(brokenFor(deposit))}`);

    const moved = ifMoved(deposit);
    says(`At ${pct(newPct)}, a new deposit comes to ${exact(moved.worth)}. After tax of`);
    says(`After tax of ${pct(taxPct)}, you lose ${inr(aheadBy(kept, moved))} by moving`);
    says(`The new one would have to pay ${pct(rateToMove(deposit))}`);

    const repaying = repayWith(deposit, own, true);
    says(`You owe ${inrShort(own.principal)} for 20 years at ${pct(own.annualRatePct)}`);
    says(`If you keep the deposit, you owe ${inr(repaying.kept.owed)} on the day it ends`);
    says(`If you repay the loan with it, you owe ${inr(repaying.then.owed)}, and you gain`);
    says(`and you gain ${inr(aheadBy(repaying.then, repaying.kept))} after tax`);
    says(`Repaying pays for a loan at ${pct(rateToRepay(deposit, own, true, 60) ?? 0)} or more`);

    says(`You need ${inrShort(need.amount)}, and pay it back in ${need.months} months`);
    says(`The bank adds ${state.overPct} point for a loan on the deposit`);
    says(`A personal loan costs ${pct(state.personalPct)}, with a fee of ${pct(state.feePct)}`);
    const ways = waysToRaise(deposit, need, loans);
    for (const [name, way] of [
      ['Borrow on the deposit', ways.borrow],
      ['Take out a part', ways.part],
      ['Break all of it', ways.all],
      ['Take a personal loan', ways.personal],
    ] as const) {
      const [pay, cost] = [inr(way?.pay ?? 0), inr(way?.cost ?? 0)];
      expect(doc.replace(/ *\| */g, '|')).toContain(`|${name}|${pay}|${cost}|`);
    }
    const upTo = (partly: boolean) => borrowUpTo(costsByLength(deposit, need, loans), partly);
    says(`Here that is ${upTo(true)} months`);
    says(`If the bank breaks only all of the deposit, it is all ${upTo(false)} that are left`);
    expect(upTo(false)).toBe(deposit.months - held);
  });

  it('an overdraft loan, which is also what the planner opens with', () => {
    const parking = toParking(defaultState(new Date()).overdraft);
    const { principal, savings, monthly, reserve, annualRatePct, overdraftPct } = parking;
    const { emi, overdraftEmi, ways } = parkSavings(parking, 120);
    says(`You owe ${inrShort(principal)} for 20 years, at ${pct(annualRatePct)} or as`);
    says(`as an overdraft at ${pct(overdraftPct)}. You have ${inrShort(savings)}, and can add`);
    says(`add ${inr(monthly)} a month. In the bank it earns ${pct(parking.returnPct)} after tax`);
    says(`The EMIs are ${inr(emi)} and ${inr(overdraftEmi)}. After 10 years`);
    const row = (name: string, way: keyof typeof ways): void => {
      const [now, bank] = [ways[way][120], ways.bank[120]];
      if (!now || !bank) throw new Error('too few months');
      const lead = way === 'bank' ? '' : `${inrShort(worth(now) - worth(bank))} `;
      says(`| ${name} | ${inrShort(now.owed)} | ${inrShort(now.money)} | ${lead}|`);
    };
    row('Savings in the bank', 'bank');
    row('Overdraft loan', 'overdraft');
    row(`Prepay, with ${inrShort(reserve)} kept in the bank`, 'prepay');
    const share = shareToPark(parking) ?? 0;
    says(
      `at least ${pct(share * 100, 1)} of what you owe, which is ${inrShort(share * principal)}`,
    );
    says(`if you want to keep more than ${inrShort(reserveToPark(parking, 120) ?? 0)} in the bank`);
  });

  it('the overdraft loan worked out by butter.money', () => {
    const parking: Parking = {
      principal: toPaise(80_00_000),
      months: 240,
      annualRatePct: 7.75,
      overdraftPct: 8.15,
      savings: toPaise(5_00_000),
      monthly: toPaise(15_000),
      // They use 4.55% a year, added every month.
      returnPct: ((1 + 4.55 / 1200) ** 12 - 1) * 100,
      reserve: 0,
    };
    const { ways } = parkSavings(parking, 120);
    const owe = (['bank', 'overdraft', 'prepay'] as const).map((way) =>
      inrShort(-worth(ways[way][120] ?? { owed: 0, money: 0 })),
    );
    says(`After 10 years, the three owe ${owe[0]}, ${owe[1]} and ${owe[2]} more than they have`);
  });

  it('rent or buy, which is also what the planner opens with', () => {
    const { price, downPayment, upkeep, rent, ...rest } = defaultState(new Date()).rentBuy;
    const input: RentBuyInput = {
      ...rest,
      price: toPaise(price),
      downPayment: toPaise(downPayment),
      upkeep: toPaise(upkeep),
      rent: toPaise(rent),
    };
    const end = rentOrBuy(input).at(-1);
    says(`the buyer has ${inrShort(end?.buy ?? 0)} and the renter ${inrShort(end?.rent ?? 0)}`);
    says(`if prices rose by ${pct(whenBuyingWins(input).priceGrowthPct ?? 0, 1)} a year`);
  });
});
