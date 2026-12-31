import { describe, expect, it } from 'vitest';
import {
  addMonths,
  affordability,
  announcedRates,
  aprPct,
  borrowUpTo,
  brokenFor,
  buildSchedule,
  ceilToRupee,
  chargedRates,
  checkInterest,
  constructionLoan,
  costPerRupee,
  costsByLength,
  dayNumber,
  dayText,
  educationTax,
  emiFor,
  equalReleases,
  evaluateOffer,
  compareLenders,
  compareRates,
  evaluateTransfer,
  everyStart,
  extraToStayGood,
  goLate,
  goldPlan,
  goldValue,
  ifKept,
  ifMoved,
  ifPriceFalls,
  insureLoan,
  lateCharges,
  leastToStayGood,
  monthClear,
  meetsRule,
  monthsFor,
  mostOn,
  mostToPrepay,
  movesBy,
  noCostEmi,
  parkSavings,
  percentOf,
  planDebts,
  prepayOrInvest,
  rateToMove,
  rateToRepay,
  readStatement,
  rentOrBuy,
  repeats,
  repoLinked,
  repayWith,
  reserveToPark,
  returnToWait,
  shareToPark,
  SUBSIDY_RULES,
  subsidyByValue,
  subsidyPayment,
  takeBreak,
  taxByYear,
  waysToFirstEmi,
  waysToRaise,
  winsFrom,
  withSubsidy,
  type Adjust,
  type Carats,
  type ConstructionMode,
  type DebtOrder,
  type EducationLoan,
  type Gold,
  type GoldTerms,
  type InsuredLoan,
  type InTheEnd,
  type Loan,
  type Parking,
  type PlanOptions,
  type RateAdjust,
  type RateBasis,
  type RateCosts,
  type RateOffers,
} from '../../src/engine/index.ts';
import reference from './reference.json' with { type: 'json' };

/**
 * Some steps use ordinary decimals, so the last paisa may round the other way. They hold about 15
 * digits, which is a few paise once an amount runs to thousands of crores.
 */
const near = (got: number | undefined, want: number | undefined): void =>
  expect(Math.abs((got ?? NaN) - (want ?? NaN))).toBeLessThanOrEqual(
    1 + Math.abs(want ?? 0) * 1e-14,
  );
const sameRate = (got: number | null, want: number | null): void =>
  want === null ? expect(got).toBeNull() : expect(got).toBeCloseTo(want, 6);

interface DebtInput {
  balance: number;
  rate: number;
  payment: number;
  card?: boolean;
  minimum?: { share: number; ofInterest: boolean; floor: number } | null;
}

/** Every expected value comes from reference.py, a separate program that uses exact fractions. */
describe('the engine agrees with a separate implementation', () => {
  it.each(reference.schedules.map((c, i) => [i, c] as const))('schedule %i', (_, c) => {
    const { input, expect: want } = c;
    const { principal, rate: annualRatePct } = input;
    let loan: Loan = { principal, annualRatePct, months: input.months, firstEmi: '2027-01' };
    if (input.raise !== null) {
      const emi = ceilToRupee(emiFor(principal, annualRatePct, input.months) * input.raise);
      loan = { ...loan, emi, months: monthsFor(principal, annualRatePct, emi) };
    }
    const usual: PlanOptions = {
      rateChanges: input.changes.map((r) => ({
        month: r.month,
        annualRatePct: r.rate,
        adjust: r.adjust as RateAdjust,
      })),
    };
    const s = buildSchedule(loan, {
      ...usual,
      prepayments: input.extras.map((e) => ({
        amount: e.amount,
        month: e.month,
        everyMonths: e.every,
        adjust: e.adjust as Adjust,
      })),
      annualStepUpPct: input.stepUp,
      prepaymentChargePct: input.charge,
    });
    const { invest, prepay, ...schedule } = want;
    expect({
      months: s.months,
      interest: s.totalInterest,
      charges: s.totalCharges,
      highest: Math.max(...s.rows.map((r) => r.emi)),
      sample: s.rows.filter((_, i) => i % 12 === 0).map((r) => r.emi),
    }).toEqual(schedule);

    const choice = prepayOrInvest(buildSchedule(loan, usual), s, input.return);
    near(choice.investInstead, invest);
    near(choice.prepayThenInvest, prepay);
  });

  it.each(reference.offers.map((c, i) => [i, c] as const))('offer %i', (_, c) => {
    const { input, expect: want } = c;
    const o = evaluateOffer(input.principal, {
      ratePct: input.rate,
      basis: input.basis as RateBasis,
      months: input.months,
      feePct: input.feePct,
      feeFlat: input.feeFlat,
      gstPct: 18,
    });
    expect({ emi: o.emi, fees: o.fees, interest: o.totalInterest }).toEqual({
      emi: want.emi,
      fees: want.fees,
      interest: want.interest,
    });
    sameRate(o.aprPct, want.apr);
  });

  it.each(reference.debts.map((c, i) => [i, c] as const))('debts %i', (_, c) => {
    const { input, expect: want } = c;
    const plan = planDebts(
      input.debts.map((d: DebtInput) => ({
        balance: d.balance,
        annualRatePct: d.rate,
        payment: d.minimum ? { ...d.minimum, sharePct: d.minimum.share } : d.payment,
        gstPct: d.card ? 18 : 0,
      })),
      input.extra,
      input.order as DebtOrder | null,
    );
    expect(
      plan && { months: plan.months, interest: plan.totalInterest, closed: plan.closedIn },
    ).toEqual(want);
  });

  it.each(reference.constructions.map((c, i) => [i, c] as const))('construction %i', (_, c) => {
    const { input, expect: want } = c;
    const plan = constructionLoan(
      {
        principal: input.principal,
        annualRatePct: input.rate,
        months: input.months,
        start: '2027-01',
        possession: input.possession,
        stages: input.stages.map((s) => ({ month: s.month, sharePct: s.share })),
      },
      input.mode as ConstructionMode,
    );
    expect({
      months: plan.rows.length,
      interest: plan.totalInterest,
      before: plan.paidBeforePossession,
    }).toEqual(want);
  });

  it.each(reference.educations.map((c, i) => [i, c] as const))('education %i', (_, c) => {
    const { input, expect: want } = c;
    const ways = waysToFirstEmi(
      {
        releases: equalReleases(input.amount, input.course, input.every),
        // Month 0 of a case is April.
        start: addMonths('2027-04', input.start),
        studyRatePct: input.rate,
        annualRatePct: input.rate,
        courseMonths: input.course,
        breakMonths: input.break,
        months: input.months,
        adds: input.adds as EducationLoan['adds'],
        help: input.help as EducationLoan['help'],
      },
      {
        monthly: input.monthly,
        cutPct: input.cut,
        cutLasts: input.lasts,
        savingsPct: input.savings,
      },
    );
    expect(ways.map((w) => w.id)).toEqual(Object.keys(want));
    for (const { id, plan, saving } of ways) {
      const { tax, saving: wantSaving, ...rest } = want[id as 'nothing'];
      expect({
        before: plan.paidBefore,
        owed: plan.owed,
        emi: plan.emi,
        helped: plan.helped,
        interest: plan.totalInterest,
      }).toEqual(rest);
      near(saving, wantSaving);
      near(
        educationTax(plan.rows, input.tax).reduce((t, y) => t + y.taxSaved, 0),
        tax,
      );
    }
  });

  it.each(reference.golds.map((c, i) => [i, c] as const))('gold %i', (_, c) => {
    const { input, expect: want } = c;
    const { loan } = input;
    const gold: Gold = { grams: input.grams, carats: input.carats as Carats, price: input.price };
    const terms: GoldTerms = {
      way: input.way as GoldTerms['way'],
      annualRatePct: input.rate,
      months: input.months,
      limitPct: input.limit,
    };
    const value = goldValue(gold);
    const { payments, interest, floors } = goldPlan(loan, terms);
    const { payBack, addGrams } = ifPriceFalls(gold, loan, terms, input.fall);
    const { apr, ...exact } = want;
    expect({
      value,
      most: mostOn(value, terms),
      paid: loan + interest,
      first: payments[0],
      floors: [floors[0], floors.at(-1), floors.reduce((a, b) => a + b, 0)],
      payBack,
      add: Math.round(addGrams * 100),
    }).toEqual(exact);
    sameRate(aprPct(loan - input.fee - percentOf(input.fee, 18), payments), apr);
  });

  it.each(reference.parkings.map((c, i) => [i, c] as const))('parking %i', (_, c) => {
    const { input, expect: want } = c;
    const parking: Parking = {
      principal: input.principal,
      months: input.months,
      annualRatePct: input.rate,
      overdraftPct: input.overdraft,
      savings: input.savings,
      monthly: input.monthly,
      returnPct: input.return,
      reserve: input.reserve,
    };
    const { emi, overdraftEmi, ways } = parkSavings(parking, Math.max(input.after, input.months));
    expect([emi, overdraftEmi]).toEqual(want.emis);
    for (const way of ['bank', 'overdraft', 'prepay'] as const) {
      const [owed, money] = want.ways[way];
      expect(ways[way][input.after]?.owed).toBe(owed);
      near(ways[way][input.after]?.money, money);
      expect(monthClear(ways[way])).toBe(want.clear[way]);
    }
    sameRate(shareToPark(parking), want.share);
    expect(reserveToPark(parking, input.after)).toBe(want.reserve);
  });

  it.each(reference.insurances.map((c, i) => [i, c] as const))('insurance %i', (_, c) => {
    const { input, expect: want } = c;
    const loan: InsuredLoan = {
      principal: input.principal,
      months: input.months,
      annualRatePct: input.rate,
      premium: input.premium,
      gstPct: 18,
      coverMonths: input.cover,
      refund: input.refund as InsuredLoan['refund'],
      extraPct: input.extra,
      yearly: input.yearly,
    };
    const { bank, own, aprPct: apr } = insureLoan(loan);
    const [theirs, mine] = [bank.months[input.end], own.months[input.end]];
    expect({
      emis: [bank.emi, own.emi],
      own: mine?.cost,
      owed: theirs?.owed,
      cover: theirs?.cover,
    }).toEqual({ emis: want.emis, own: want.own, owed: want.owed, cover: want.cover });
    near(theirs?.refund, want.refund);
    near(theirs?.cost, want.bank);
    sameRate(apr, want.apr);
    expect(costPerRupee(loan, input.end)).toBeCloseTo(want.perRupee, 9);
  });

  it.each(reference.fixedRates.map((c, i) => [i, c] as const))('fixed rate %i', (_, c) => {
    const { input, expect: want } = c;
    const offers: RateOffers = {
      principal: input.principal,
      months: input.months,
      floatingPct: input.floating,
      fixedPct: input.fixed,
      fixedMonths: input.fixedFor,
      exitPct: input.exit * 1.18,
      endsAfter: input.end,
    };
    const same = (got: RateCosts, costs: number[]): void => {
      near(got.floating, costs[0]);
      near(got.fixed, costs[1]);
      near(got.exitCharge, costs[2]);
      expect(got.lastEmi).toBe(costs[3]);
    };
    same(compareRates(offers, movesBy(input.rise)), want.step);
    same(compareRates(offers, repeats(input)), want.replay);

    const whatever = { always: -Infinity, never: Infinity } as Record<string, number>;
    expect(winsFrom(offers)).toBe(whatever[want.winsFrom] ?? Number(want.winsFrom) / 100);

    const starts = everyStart(offers);
    expect(starts).toHaveLength(want.begun);
    // Under half a rupee, neither of the two has won.
    expect(starts.filter(({ saves }) => saves >= 50)).toHaveLength(want.won);
    const total = starts.reduce((sum, { saves }) => sum + saves, 0);
    expect(Math.abs(total - want.total)).toBeLessThanOrEqual(2 * want.begun);
    for (const [saves, from, repoPct] of want.some) {
      const start = starts.find((s) => s.from === from);
      expect(Math.abs((start?.saves ?? NaN) - Number(saves))).toBeLessThanOrEqual(2);
      expect(start?.repoPct).toBe(repoPct);
    }
  });

  it.each(reference.shortfalls.map((c, i) => [i, c] as const))('shortfall %i', (_, c) => {
    const { input, expect: want } = c;
    const [year = 0, month = 0, day = 0] = input.first.split('-').map(Number);
    const shortfall = {
      principal: input.principal,
      annualRatePct: input.rate,
      months: input.months,
      firstDue: dayNumber(year, month, day) ?? 0,
      short: input.short,
      pay: input.pay,
      savings: input.savings,
    };
    const { ways, ...rest } = takeBreak(shortfall);
    const { reached, ages } = goLate(shortfall);
    expect({
      ...rest,
      ways: Object.fromEntries(
        Object.entries(ways).map(([name, way]) => [name, way && [way.emi, way.months, way.cost]]),
      ),
      reached: [reached.watched, reached.watchedMore, reached.bad].map((x) => x && dayText(x)),
      ages: ages.map(({ late }) => late),
      charges: lateCharges(shortfall, input),
      least: leastToStayGood(shortfall),
      extra: extraToStayGood(shortfall),
    }).toEqual(want);
  });

  it.each(reference.deposits.map((c, i) => [i, c] as const))('deposit %i', (_, c) => {
    const { input, expect: want } = c;
    const deposit = {
      amount: input.amount,
      annualRatePct: input.rate,
      months: input.months,
      held: input.held,
      brokenPct: input.broken,
      newPct: input.new,
      taxPct: input.tax,
    };
    const need = {
      amount: input.need,
      months: input.back,
      way: input.once ? ('once' as const) : ('monthly' as const),
    };
    const loans = {
      borrow: { annualRatePct: input.loan, fee: 0 },
      personal: { annualRatePct: input.personal, fee: input.fee },
    };
    const byLength = costsByLength(deposit, need, loans);
    const own = {
      principal: input.owed,
      annualRatePct: input.home,
      months: input.term,
      chargePct: input.charge,
    };
    const inTheEnd = ({ worth, tax, saved, owed }: InTheEnd) => [worth, tax, saved, owed];
    const repaying = (partly: boolean) => {
      const { repaid, charge, taken, kept, then, sooner, lessInterest } = repayWith(
        deposit,
        own,
        partly,
      );
      return {
        loan: [repaid, charge, taken],
        kept: inTheEnd(kept),
        then: inTheEnd(then),
        sooner,
        less: lessInterest,
      };
    };
    expect(rateToMove(deposit)).toBeCloseTo(want.needed, 9);
    expect({
      now: brokenFor(deposit),
      kept: inTheEnd(ifKept(deposit)).slice(0, 2),
      moved: inTheEnd(ifMoved(deposit)).slice(0, 2),
      repaid: { part: repaying(true), all: repaying(false) },
      worthIt: rateToRepay(deposit, own, true, 60),
      ways: Object.fromEntries(
        Object.entries(waysToRaise(deposit, need, loans)).map(([name, way]) => [
          name,
          way && [way.pay, way.cost],
        ]),
      ),
      upTo: [borrowUpTo(byLength, true), borrowUpTo(byLength, false)],
    }).toEqual({ ...want, needed: undefined });
  });

  it.each(reference.subsidies.map((c, i) => [i, c] as const))('subsidy %i', (_, c) => {
    const { input, expect: want } = c;
    const { principal, months, claim } = input;
    const broken = SUBSIDY_RULES.filter(
      (rule) => !meetsRule({ ...claim, principal, months }, rule),
    );
    expect(broken.sort()).toEqual(want.broken.sort());
    expect(subsidyPayment(principal, months)).toBe(want.part);
    near(subsidyByValue(principal, months), want.byValue);
    const loan = {
      principal,
      annualRatePct: input.rate,
      months,
      firstWith: input.first,
      yearly: input.yearly,
    };
    for (const way of ['emi', 'tenure'] as const) {
      const { payments, schedule, subsidy, spent } = withSubsidy(loan, way);
      const { wait, ...rest } = want[way];
      expect({
        payments: payments.map(({ month, owed, comes }) => [month, owed, comes]),
        months: schedule.months,
        interest: schedule.totalInterest,
        subsidy,
        spent: spent.reduce((total, x) => total + x, 0),
        most: mostToPrepay(loan, way),
      }).toEqual(rest);
      const got = returnToWait(loan, way);
      if (wait === null) expect(got).toBeNull();
      else expect(got).toBeCloseTo(wait, 6);
    }
  });

  it.each(reference.homes.map((c, i) => [i, c] as const))('home %i', (_, c) => {
    const { input, expect: want } = c;
    const end = rentOrBuy({
      price: input.price,
      downPayment: input.down,
      dutyPct: input.duty,
      ratePct: input.rate,
      months: input.months,
      upkeep: input.upkeep,
      rent: input.rent,
      costGrowthPct: input.costGrowth,
      priceGrowthPct: input.priceGrowth,
      sellingPct: input.selling,
      gainsTaxPct: input.gainsTax,
      returnPct: input.return,
      years: input.years,
    }).at(-1);
    near(end?.buy, want.buy);
    near(end?.rent, want.rent);
  });

  it.each(reference.transfers.map((c, i) => [i, c] as const))('transfer %i', (_, c) => {
    const { input, expect: want } = c;
    const t = evaluateTransfer({
      outstanding: input.owed,
      currentRatePct: input.oldRate,
      monthsLeft: input.oldMonths,
      newRatePct: input.newRate,
      newMonths: input.newMonths,
      cost: input.cost,
    });
    expect({ net: t.netSaving, ahead: t.breakEvenMonth }).toEqual(want);
  });

  it.each(reference.lenders.map((c, i) => [i, c] as const))('lenders %i', (_, c) => {
    const { input, expect: want } = c;
    const r = compareLenders({
      outstanding: input.owed,
      currentRatePct: input.rate,
      monthsLeft: input.left,
      own: { ratePct: input.ownRate, cost: input.ownCost },
      next: { ratePct: input.newRate, months: input.newMonths, cost: input.cost },
    });
    expect({
      own: { net: r.own.netSaving, ahead: r.own.breakEvenMonth },
      next: { net: r.next.netSaving, ahead: r.next.breakEvenMonth },
      best: r.best,
      sameTenure: r.sameTenureSaving,
      lead: r.leadFrom,
      match: r.matchPct,
      sameEmi: r.sameEmi,
    }).toEqual(want);
  });

  it.each(reference.budgets.map((c, i) => [i, c] as const))('budget %i', (_, c) => {
    const { input, expect: want } = c;
    const a = affordability({
      monthlyIncome: input.income,
      existingEmis: input.otherEmis,
      foirPct: input.share,
      ratePct: input.rate,
      months: input.months,
      savings: input.savings,
      dutyPct: input.duty,
    });
    near(a.price, want.price);
    near(a.loan, want.loan);
  });

  it.each(reference.cards.map((c, i) => [i, c] as const))('card %i', (_, c) => {
    const { input, expect: want } = c;
    const e = noCostEmi({
      price: input.price,
      cashPrice: input.cash,
      months: input.months,
      ratePct: input.rate,
      fee: input.fee,
      gstPct: 18,
    });
    expect({ gst: e.gst, discount: e.shopDiscount, extra: e.extra }).toEqual({
      gst: want.gst,
      discount: want.discount,
      extra: want.extra,
    });
    sameRate(e.aprPct, want.apr);
  });

  it.each(reference.statements.map((c, i) => [i, c] as const))('statement %i', (_, c) => {
    const { input, expect: want } = c;
    const statement = readStatement(input.text.join('\n'));
    if (typeof statement === 'string') throw new Error(statement);
    expect(statement.gaps).toEqual([]);
    const charged = chargedRates(statement.entries);
    expect(charged.basis).toBe(input.basis);
    const agreed =
      input.margin === null
        ? announcedRates(
            input.first,
            input.changes.map((r) => ({ from: r.from, ratePct: r.rate })),
          )
        : repoLinked(input.margin, input.reset);
    const { over, under, total } = checkInterest(charged, agreed);
    near(over, want.over);
    near(under, want.under);
    near(total, want.total);
  });

  it.each(reference.taxes.map((c, i) => [i, c] as const))('tax %i', (_, c) => {
    const { input, expect: want } = c;
    // Month 0 of a case is April.
    const firstEmi = addMonths('2027-04', input.start);
    const { rows } = buildSchedule({
      principal: input.principal,
      annualRatePct: input.rate,
      months: input.months,
      firstEmi,
    });
    const years = taxByYear(
      rows,
      input.owners.map((o) => ({
        sharePct: o.share,
        regime: o.regime === 'old' ? 'old' : 'new',
        marginalRatePct: o.rate,
        otherSection123: o.other,
      })),
      {
        rent: input.rent,
        municipalTax: input.municipal,
        completed: input.ready === null ? null : addMonths(firstEmi, input.ready),
      },
    );
    expect(years).toHaveLength(want.length);
    years.forEach((year, i) => near(year.taxSaved, want[i]));
  });
});
