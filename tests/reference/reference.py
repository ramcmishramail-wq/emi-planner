"""A second, separate implementation of the planner's maths, to check the TypeScript engine against.

It is written from the rules in docs/method.md, not from the engine's code. Money is worked out in
exact fractions, so no result depends on how a computer stores decimals. Run it only when the rules
change:

    python3 tests/reference/reference.py > tests/reference/reference.json
"""

import json
import random
import re
from bisect import bisect_left
from calendar import isleap, monthrange
from datetime import date, timedelta
from decimal import Decimal, getcontext
from fractions import Fraction
from itertools import accumulate, chain
from math import ceil, floor
from operator import mul
from pathlib import Path

getcontext().prec = 60
LONGEST = 360


def exact(x):
    return Fraction(str(x))


def monthly(rate):
    return exact(rate) / 1200


def paise(x):
    """Nearest paisa, with an exact half rounded up."""
    return floor(x + Fraction(1, 2))


def rupee_up(x):
    """Round up to a whole rupee, in paise. A stray 1e-9 of a rupee does not count."""
    return ceil(Fraction(x) / 100 - Fraction(1, 10**9)) * 100


def log(x):
    return (Decimal(x.numerator) / Decimal(x.denominator)).ln()


def instalment(balance, rate, months):
    r = monthly(rate)
    if r == 0:
        return rupee_up(Fraction(balance, months))
    growth = (1 + r) ** months
    return rupee_up(balance * r * growth / (growth - 1))


def months_needed(balance, rate, emi):
    """Whole months to repay, or None if the EMI does not cover the interest."""
    r = monthly(rate)
    if r == 0:
        needed = Decimal(balance) / Decimal(emi)
    elif balance * r >= emi:
        return None
    else:
        needed = log(emi / (emi - balance * r)) / log(1 + r)
    # Less than 1/10,000 of a month left over goes into the last instalment.
    return max(1, ceil(needed - Decimal("0.0001")))


def schedule(case):
    balance, rate = case["principal"], case["rate"]
    last = case["months"]
    emi = instalment(balance, rate, last)
    if case["raise"]:
        # The borrower pays more than the usual EMI, and knows that EMI but not the time left.
        emi = rupee_up(emi * exact(case["raise"]))
        last = months_needed(balance, rate, emi)
    longest = max(LONGEST, last)
    interest_total = charges = 0
    emis, paid = [], []
    month = 0
    while balance > 0:
        month += 1
        left = last - month + 1
        for change in case["changes"]:
            if change["month"] != month:
                continue
            rate = change["rate"]
            full = instalment(balance, rate, left)
            if change["adjust"] == "emi":
                emi = full
                continue
            if change["adjust"] == "both":
                emi = rupee_up(Fraction(emi + full, 2))
            needed = months_needed(balance, rate, emi)
            if needed is None or month - 1 + needed > longest:
                last = longest
                emi = instalment(balance, rate, longest - month + 1)
            else:
                last = month - 1 + needed
            left = last - month + 1
        if case["stepUp"] and month > 12 and month % 12 == 1:
            emi = rupee_up(emi * (100 + exact(case["stepUp"])) / 100)
            last = min(last, month - 1 + months_needed(balance, rate, emi))
        interest = paise(balance * monthly(rate))
        interest_total += interest
        payment = balance + interest
        if month < last:
            payment = min(payment, emi)
        emis.append(payment)
        paid.append(payment)
        balance += interest - payment
        for extra in case["extras"]:
            since = month - extra["month"]
            every = extra["every"]
            due = since == 0 if every == 0 else since >= 0 and since % every == 0
            if not due or balance == 0 or extra["amount"] == 0:
                continue
            amount = min(extra["amount"], balance)
            balance -= amount
            charge = paise(amount * exact(case["charge"]) / 100)
            charges += charge
            paid[-1] += amount + charge
            if balance == 0:
                break
            if extra["adjust"] == "emi":
                emi = instalment(balance, rate, last - month)
            else:
                last = min(last, month + months_needed(balance, rate, emi))
    return {
        "months": month,
        "interest": interest_total,
        "charges": charges,
        "highest": max(emis),
        "sample": [emis[i] for i in range(0, len(emis), 12)],
        "paid": paid,
    }


def growth(pct, years):
    return (1 + Decimal(str(pct)) / 100) ** years


def schedule_and_choice(case):
    """The schedule, and what prepaying or investing leaves you with on its last day.

    Each side has the future value of every rupee it put aside.
    """
    out = schedule(case)
    plan = out.pop("paid")
    usual = schedule({**case, "extras": [], "stepUp": 0})["paid"]
    end = max(len(plan), len(usual))
    invest = prepay = Decimal(0)
    for month in range(end):
        extra = plan[month] if month < len(plan) else 0
        extra -= usual[month] if month < len(usual) else 0
        later = extra * growth(case["return"], Decimal(end - 1 - month) / 12)
        if later > 0:
            invest += later
        else:
            prepay -= later
    return {**out, "invest": paise(Fraction(invest)), "prepay": paise(Fraction(prepay))}


def apr(received, payments):
    """Yearly rate at which the payments are worth what was received, by bisection.

    None if that takes more than 1,000% a month, or if nothing is received.
    """

    def worth(rate):
        value = Decimal(0)
        for p in reversed(payments):
            value = (value + p) / (1 + rate)
        return value

    low, high = Decimal("-0.5"), Decimal(10)
    if received <= 0 or worth(high) >= received:
        return None
    for _ in range(120):
        middle = (low + high) / 2
        low, high = (middle, high) if worth(middle) > received else (low, middle)
    return float(low * 1200)


def repay(principal, rate, months, emi=None):
    """Payments and closing balances of a plain loan."""
    emi = emi or instalment(principal, rate, months)
    balance, payments, balances = principal, [], []
    while balance > 0:
        due = balance + paise(balance * monthly(rate))
        pay = due if len(payments) == months - 1 else min(emi, due)
        balance = due - pay
        payments.append(pay)
        balances.append(balance)
    return payments, balances


def offer(case):
    principal, months, rate = case["principal"], case["months"], case["rate"]
    fee = paise(principal * exact(case["feePct"]) / 100)
    fees = fee + paise(fee * exact(0.18)) + case["feeFlat"]
    if case["basis"] == "flat":
        emi = rupee_up((principal + principal * monthly(rate) * months) / months)
        payments = [emi] * months
    else:
        emi = instalment(principal, rate, months)
        payments, _ = repay(principal, rate, months)
    return {
        "emi": emi,
        "fees": fees,
        "interest": sum(payments) - principal,
        "apr": apr(principal - fees, payments),
    }


def card_emi(case):
    """A "no-cost" EMI: equal payments that add up to the price, taxed on the interest in them."""
    months, r = case["months"], monthly(case["rate"])
    price = case["price"]
    worth = Fraction(months) if r == 0 else (1 - (1 + r) ** -months) / r
    lent = floor(Fraction(price, months) * worth)
    each = price // months
    owed, paid, taxes = lent, [], 0
    for month in range(1, months + 1):
        pay = each if month < months else price - each * (months - 1)
        interest = paise(owed * r) if month < months else pay - owed
        owed -= pay - interest
        gst = paise(interest * exact(0.18))
        taxes += gst
        paid.append(pay + gst)
    fee = case["fee"] + paise(case["fee"] * exact(0.18))
    paid[0] += fee
    return {
        "gst": taxes,
        "discount": price - lent,
        "extra": sum(paid) - case["cash"],
        "apr": apr(case["cash"], paid),
    }


def month_on_debt(debt, owed):
    """The interest and GST that a month adds to a debt, and what the borrower means to pay."""
    interest = paise(owed * monthly(debt["rate"]))
    tax = paise(interest * Fraction(18, 100)) if debt.get("card") else 0
    asked = debt.get("minimum")
    if asked is None:
        return interest + tax, debt["payment"]
    if asked["ofInterest"]:
        part = max(interest, paise((owed + interest) * exact(asked["share"]) / 100))
    else:
        part = interest + paise(owed * exact(asked["share"]) / 100)
    return interest + tax, min(max(part + tax, asked["floor"]), owed + interest + tax)


def debts(case):
    owed = [d["balance"] for d in case["debts"]]
    if not any(owed):
        return {"months": 0, "interest": 0, "closed": owed}
    budget = sum(month_on_debt(d, d["balance"])[1] for d in case["debts"]) + case["extra"]
    cost = [exact(d["rate"]) * (Fraction(118, 100) if d.get("card") else 1) for d in case["debts"]]
    closed = [0] * len(owed)
    interest_total = 0
    for month in range(1, 601):
        spare = budget if case["order"] else 0
        for i, d in enumerate(case["debts"]):
            added, pay = month_on_debt(d, owed[i])
            interest_total += added
            owed[i] += added
            pay = min(owed[i], pay)
            owed[i] -= pay
            spare -= pay
        while spare > 0 and any(owed):
            open_debts = [i for i, x in enumerate(owed) if x > 0]
            if case["order"] == "rate":
                first = min(open_debts, key=lambda i: (-cost[i], owed[i], i))
            else:
                first = min(open_debts, key=lambda i: (owed[i], -cost[i], i))
            pay = min(spare, owed[first])
            owed[first] -= pay
            spare -= pay
        for i, x in enumerate(owed):
            if x == 0 and closed[i] == 0 and case["debts"][i]["balance"] > 0:
                closed[i] = month
        if not any(owed):
            return {"months": month, "interest": interest_total, "closed": closed}
    return None


def study(case, habit, cut=0, lasts=False, wait=None):
    """A loan paid out during a course. `habit` is what the borrower pays before the EMIs."""
    course, every = case["course"], case["every"]
    wait = course + case["break"] if wait is None else wait
    rate = max(exact(case["rate"]) - exact(cut), Fraction(0))
    aid = {"none": Fraction(0), "part": min(rate, Fraction(3)), "all": rate}[case["help"]]
    times = ceil(Fraction(course, every)) if every else 1
    parts = [case["amount"] // times] * times
    parts[-1] += case["amount"] - sum(parts)
    lent = arrears = helped = 0
    paid, of_interest = [], []
    for month in range(wait):
        if parts and month % (every or 1) == 0:
            lent += parts.pop(0)
        owed = lent + arrears if case["adds"] == "monthly" else lent
        arrears += paise(owed * rate / 1200)
        if month < course + 12:
            share = paise(min(lent, 10 * LAKH) * aid / 1200)
            arrears -= share
            helped += share
        if habit == "interest" or habit == "last" and month == wait - 1:
            pay = arrears
        else:
            pay = 0 if habit == "last" else min(habit, lent + arrears)
        paid.append(pay)
        of_interest.append(min(pay, arrears))
        lent -= max(0, pay - arrears)
        arrears = max(0, arrears - pay)
    owed = lent + arrears
    if not lasts:
        rate = exact(case["rate"])
    before = sum(paid)
    emi = 0
    if owed:
        emi = instalment(owed, rate, case["months"])
        payments, balances = repay(owed, rate, case["months"])
        paid += payments
        openings = [owed, *balances]
        of_interest += [p - (a - b) for p, a, b in zip(payments, openings, balances)]
    # Eight tax years, from the first one with any interest. Payment n is made n months after the start.
    years = {}
    for n, part in enumerate(of_interest, 1):
        year = (case["start"] + n) // 12
        years[year] = years.get(year, 0) + part
    first = min((year for year, part in years.items() if part), default=0)
    saved = sum(paise(part * exact(case["tax"]) / 100) for year, part in years.items() if year < first + 8)
    return {
        "before": before,
        "owed": owed,
        "emi": emi,
        "helped": helped,
        "interest": sum(paid) - case["amount"],
        "tax": saved,
        "early": paid[:wait],
    }


def education(case):
    ways = {"nothing": study(case, 0)}
    if case["monthly"]:
        ways["some"] = study(case, case["monthly"])
    if ways["nothing"]["owed"] > case["amount"]:
        ways["interest"] = study(case, "interest", case["cut"], case["lasts"])
        if case["adds"] == "once":
            ways["last"] = study(case, "last")
    if case["break"]:
        ways["sooner"] = study(case, 0, wait=case["course"])
    usual = ways["nothing"]["interest"]
    for name, way in ways.items():
        way["saving"] = usual - way["interest"]
        way.pop("early")
        if name == "last":
            each = study(case, "interest")["early"]
            earned = sum(
                Decimal(amount) * (growth(case["savings"], Decimal(len(each) - n) / 12) - 1)
                for n, amount in enumerate(each, 1)
            )
            way["saving"] += int(earned.to_integral_value())
    return ways


HALLMARK = {24: 1000, 22: 916, 20: 833, 18: 750, 14: 585}


def gold(case):
    """A loan against gold: what the gold can carry, what the loan costs, and what a fall asks for."""
    rate, at_end = case["rate"], case["way"] == "end"
    bands = [(250_000_00, 85), (5 * LAKH, 80), (None, 75)]

    def share(rbi):
        return min(exact(case["limit"]), Fraction(rbi)) / 100

    def limit(size):
        return next(share(rbi) for top, rbi in bands if top is None or size <= top)

    def due(owed, months):
        for _ in range(months):
            owed += paise(owed * monthly(rate))
        return owed

    def needs(owed, left):
        """Least value of the gold, in whole paise."""
        counts = due(owed, left if at_end else 1)
        return ceil(counts / limit(counts if at_end else owed))

    def most(value, left):
        """A formula says where to look in each band. Rounding can move it by a rupee or two."""
        grows = (1 + monthly(rate)) ** (left if at_end else 1)
        found = [0]
        for top, rbi in bands:
            fits, top = value * share(rbi), top or value
            guess = min(fits, top) / grows if at_end else min(fits / grows, top)
            loan = (floor(guess / 100) + 3) * 100
            while loan > 0 and needs(loan, left) > value:
                loan -= 100
            found.append(loan)
        return max(found)

    loan, months = case["loan"], case["months"]
    pure = Fraction(HALLMARK[case["carats"]], 1000)
    value = paise(exact(case["grams"]) * pure * case["price"])
    if at_end:
        paid = [0] * (months - 1) + [due(loan, months)]
        owed = [due(loan, n) for n in range(months)]
    elif case["way"] == "interest":
        interest = due(loan, 1) - loan
        paid = [interest] * (months - 1) + [interest + loan]
        owed = [loan] * months
    else:
        paid, balances = repay(loan, rate, months)
        owed = [loan, *balances[:-1]]
    floors = [needs(amount, months - n) for n, amount in enumerate(owed)]
    price = paise(case["price"] * (100 - exact(case["fall"])) / 100)
    cheaper = paise(exact(case["grams"]) * pure * price)
    missing = max(0, floors[0] - cheaper)
    fees = case["fee"] + paise(case["fee"] * exact(0.18))
    return {
        "value": value,
        "most": most(value, months),
        "paid": sum(paid),
        "first": paid[0],
        "floors": [floors[0], floors[-1], sum(floors)],
        "payBack": max(0, loan - most(cheaper, months)),
        "add": ceil(missing / (pure * price) * 100),
        "apr": apr(loan - fees, paid),
    }


def parking(case):
    """Three households with the same loan and savings, some time later.

    The savings stay in the bank, are parked in an overdraft loan, or prepay an ordinary loan. The
    overdraft is followed as its bank writes it down: the loan as usual, and the money inside it,
    which is credited with the interest that it saves. Money in a bank is the future value of
    everything put there.
    """
    principal, months, savings = case["principal"], case["months"], case["savings"]
    low, high, after = case["rate"], case["overdraft"], case["after"]
    end = max(after, months)
    emi, overdraft_emi = instalment(principal, low, months), instalment(principal, high, months)
    budget = max(emi, overdraft_emi) + case["monthly"]
    factor = growth(case["return"], Decimal(1) / 12)
    powers = list(accumulate([factor] * end, mul, initial=Decimal(1)))

    def to_the_end(values):
        return values + [0] * (end + 1 - len(values))

    def follow(first, rate, emi):
        """What is owed after each month, and what goes to the bank, if `first` is paid at once."""
        payments, owed = repay(principal - first, rate, months, emi)
        payments = to_the_end([0, *payments])
        banked = [savings - first, *(budget - paid for paid in payments[1:])]
        return to_the_end([principal - first, *owed]), banked

    def in_bank(banked, month):
        return paise(Fraction(sum(x * powers[month - n] for n, x in enumerate(banked[: month + 1]))))

    def prepaid(reserve):
        return follow(max(0, min(principal, savings - reserve)), low, budget)

    def parked():
        payments, owed = repay(principal, high, months)
        payments, owed = to_the_end([0, *payments]), to_the_end([principal, *owed])
        inside, banked = [min(savings, principal)], [max(0, savings - principal)]
        for month in range(1, end + 1):
            before = owed[month - 1]
            saved = paise(before * monthly(high)) - paise((before - inside[-1]) * monthly(high))
            total = inside[-1] + saved + budget - payments[month]
            # Money beyond what is owed would save nothing.
            inside.append(min(total, owed[month]))
            banked.append(total - inside[-1])
        return owed, inside, banked

    owed, inside, banked = parked()
    plain = {"bank": follow(0, low, emi), "prepay": prepaid(case["reserve"])}
    standing = {
        way: lambda month, path=path: [path[0][month], in_bank(path[1], month)]
        for way, path in plain.items()
    }
    standing["overdraft"] = lambda month: [owed[month], inside[month] + in_bank(banked, month)]

    def left(way, month):
        owes, has = standing[way](month)
        return has - owes

    def parking_wins(rupees):
        owes, spare = prepaid(rupees * 100)
        return left("overdraft", after) >= in_bank(spare, after) - owes[after]

    all_of_it = ceil(Fraction(savings, 100))
    reserve = None
    if parking_wins(all_of_it):
        reserve = bisect_left(range(all_of_it), True, key=parking_wins) * 100
    # Everything owed costs `extra` more, and what is parked saves `gain`.
    extra = Decimal(str(high)) - Decimal(str(low))
    gain = Decimal(str(high)) - 1200 * (factor - 1)
    return {
        "emis": [emi, overdraft_emi],
        "ways": {way: standing[way](after) for way in standing},
        "clear": {
            way: bisect_left(range(months + 1), True, key=lambda month: left(way, month) >= 0)
            for way in standing
        },
        "share": None if gain <= 0 or extra > gain else max(0.0, float(extra / gain)),
        "reserve": reserve,
    }


def insurance(case):
    """What two ways to be insured have cost, and what they pay, if the loan ends after some months.

    The bank lends its premium on top of the loan. A plan of one's own has a premium a year, and can
    come with a higher rate. Each costs what it adds to the same loan without insurance.
    """
    principal, months, end = case["principal"], case["months"], case["end"]
    premium, cover = case["premium"], case["cover"]
    lent = principal + premium
    usual, dearer = exact(case["rate"]), exact(case["rate"]) + exact(case["extra"])

    def one_rupee(rate):
        """What is owed on a rupee in the end, and the interest on it by then. EMIs are not rounded."""
        r = Decimal(rate.numerator) / rate.denominator / 1200
        growth = (1 + r) ** months
        emi = r * growth / (growth - 1) if r else Decimal(1) / months
        owed, interest = Decimal(1), Decimal(0)
        for _ in range(end):
            interest += owed * r
            owed += owed * r - emi
        return Fraction(owed), Fraction(interest)

    owed, interest = one_rupee(usual)
    unused = Fraction(max(0, cover - end), cover)
    back = {
        "seventy": Fraction(7, 10) * unused * owed,
        "sixty": Fraction(3, 5) * unused * owed,
        "half": unused / 2 if end >= 12 else 0,
        "none": 0,
    }[case["refund"]]
    # A premium with GST is 118% of what the insurer gets.
    refund = paise(premium * back * 100 / 118)
    r = Decimal(usual.numerator) / usual.denominator / 1200
    growth = (1 + r) ** months
    emi = lent * (r * growth / (growth - 1) if r else Decimal(1) / months)
    return {
        "emis": [instalment(lent, usual, months), instalment(principal, dearer, months)],
        "refund": refund,
        "bank": premium + paise(premium * interest) - refund,
        "own": max(1, ceil(end / 12)) * case["yearly"]
        + paise(principal * (one_rupee(dearer)[1] - interest)),
        "owed": paise(lent * owed),
        "cover": paise(lent * owed) if end < cover else 0,
        "apr": apr(principal, [emi] * months),
        "perRupee": float(1 + interest - back * 100 / 118),
    }


def fixed_or_floating(case):
    """What a floating and a fixed rate cost until the loan ends, and when the fixed one wins.

    Both loans are followed month by month. When the rate of one changes, its EMI is worked out again
    for the months that are left. EMIs are not rounded.
    """
    principal, months, end = case["principal"], case["months"], case["end"]
    today, fixed = exact(case["floating"]), exact(case["fixed"])

    def follow(rate_in):
        """Interest paid, what is still owed and the last EMI, on a loan of one rupee."""
        owed, interest, emi, r, rate = Decimal(1), Decimal(0), None, None, None
        for month in range(1, end + 1):
            if rate_in(month) != rate:
                rate, left = rate_in(month), months - month + 1
                r = Decimal(rate.numerator) / rate.denominator / 1200
                growth = (1 + r) ** left
                emi = owed * (r * growth / (growth - 1) if r else Decimal(1) / left)
            interest += owed * r
            owed += owed * r - emi
        return [Fraction(x) * principal for x in (interest, owed, emi)]

    def costs(moved):
        """What both cost, if the floating rate has moved by some points when an EMI is due."""
        floats = lambda month: max(Fraction(0), today + moved(month))
        interest, _, emi = follow(floats)
        fixed_interest, owed, _ = follow(lambda m: fixed if m <= case["fixedFor"] else floats(m))
        ends_early = end < case["fixedFor"]
        charge = paise(paise(owed) * exact(case["exit"]) * Fraction(118, 100_00)) if ends_early else 0
        return paise(interest), paise(fixed_interest) + charge, charge, rupee_up(emi)

    step = lambda points: lambda month: exact(points) if month > 3 else Fraction(0)

    def saves(moved):
        floating, other, _, _ = costs(moved)
        return floating - other

    def repo(day):
        return [rate for changed, rate in REPO if changed <= day][-1]

    def history(first, last):
        """The RBI's moves from the start of one month to the end of another."""
        start = date.fromisoformat(first + "-01")
        over = months_later(date.fromisoformat(last + "-01"), 1)

        def moved(month):
            reset = months_later(start, (month - 1) // 3 * 3)
            return repo(min(reset, over) - timedelta(1)) - repo(start - timedelta(1))

        # Every month between two resets has the same answer.
        known = {reset: moved(reset) for reset in range(1, end + 1, 3)}
        return lambda month: known[(month - 1) // 3 * 3 + 1]

    # The smallest rise, in hundredths of a point, with which the fixed rate costs no more.
    lowest, highest = -ceil(today * 100), 100_00
    wins = lambda hundredths: saves(step(Fraction(hundredths, 100))) >= 0
    if wins(lowest):
        wins_from = "always"
    elif not wins(highest):
        wins_from = "never"
    else:
        wins_from = bisect_left(range(lowest, highest + 1), True, key=wins) + lowest

    # The loan begun in every month since April 2004 that it can be followed to its end from.
    begun = []
    month = date(2004, 4, 1)
    while months_later(month, end - 1) <= REPO[-1][0]:
        last = months_later(month, end - 1).strftime("%Y-%m")
        first = month.strftime("%Y-%m")
        begun.append((saves(history(first, last)), first, float(repo(month - timedelta(1)))))
        month = months_later(month, 1)
    return {
        "step": costs(step(case["rise"])),
        "replay": costs(history(case["from"], case["to"])),
        "winsFrom": wins_from,
        "begun": len(begun),
        "won": sum(saved >= 50 for saved, _, _ in begun),
        "total": sum(saved for saved, _, _ in begun),
        "some": begun[:: max(1, len(begun) // 4)],
    }


def subsidy(case):
    """A home loan that the government pays a part of, under PMAY-U 2.0."""
    principal, months, first = case["principal"], case["months"], case["first"]
    r = monthly(case["rate"])
    share = Fraction(min(principal, 8 * LAKH), 8 * LAKH) * Fraction(min(months, 144), 144)
    part = floor(36_000 * share) * 100

    def run(yearly, lowers, until=10**6):
        """Follows the loan month by month. `lowers` is what a payment lowers: "emi" or "tenure"."""
        owed, end, month = principal, months, 0
        emi = instalment(principal, case["rate"], months)
        payments, spent, owing, interest = [], [], [], 0
        while owed and month < until:
            month += 1
            added = (2 * owed * r.numerator + r.denominator) // (2 * r.denominator)
            interest += added
            owed += added
            paid = owed if month == end else min(emi, owed)
            owed -= paid
            if month % 12 == 0 and yearly and owed:
                extra = min(yearly, owed)
                owed -= extra
                paid += extra
                if owed:
                    end = min(end, month + months_needed(owed, case["rate"], emi))
            if month >= first and (month - first) % 12 == 0 and len(payments) < 5:
                comes = owed > Fraction(principal, 2)
                payments.append([month, owed, comes])
                if comes:
                    owed -= part
                    if lowers == "emi":
                        emi = instalment(owed, case["rate"], end - month)
                    else:
                        end = min(end, month + months_needed(owed, case["rate"], emi))
            spent.append(paid)
            owing.append(owed)
        # Nothing is owed any more when the others would have come.
        payments += [[first + 12 * k, 0, False] for k in range(len(payments), 5)]
        got = part * sum(comes for _, _, comes in payments)
        if month < 60:
            # Closed within five years, so the borrower has to give everything back.
            got = 0
        return {
            "payments": payments,
            "months": month,
            "interest": interest,
            "subsidy": got,
            "spent": spent,
            "owing": owing,
        }

    def most(lowers):
        """The most to prepay a year, in thousands, for which as much comes as without prepaying."""
        everything = run(0, lowers, 73)["subsidy"]
        best = 0
        for step in (1_00_000_00, 10_000_00, 1_000_00) if everything else ():
            while run(best + step, lowers, 73)["subsidy"] == everything:
                best += step
        return best

    def wait(lowers, safe):
        """The yearly return for which it is as good to prepay what is safe and to save the rest."""
        now, later = run(case["yearly"], lowers), run(safe, lowers)
        if now["subsidy"] == later["subsidy"]:
            return None
        last = max([60] + [month for month, _, comes in later["payments"] if comes])
        at = lambda path, i: path[i] if i < len(path) else 0
        # What each household spends in a month. What came off the loan early has to be given back.
        costs = [list(run_["spent"]) for run_ in (now, later)]
        if now["months"] < 60:
            costs[0][-1] += part * sum(comes for _, _, comes in now["payments"])
        behind = at(later["owing"], last - 1) - at(now["owing"], last - 1)

        def ahead(pct):
            grows = Decimal(1 + Decimal(pct) / 100) ** (Decimal(1) / 12)
            bank = Decimal(0)
            for i in range(last):
                bank = bank * grows + at(costs[0], i) - at(costs[1], i)
            return bank - behind

        if ahead(0) >= 0:
            return 0
        low, high = Decimal(0), Decimal(100)
        while high - low > Decimal(10) ** -10:
            middle = (low + high) / 2
            low, high = (low, middle) if ahead(middle) >= 0 else (middle, high)
        return float(round(high, 8))

    def way(lowers):
        path, safe = run(case["yearly"], lowers), most(lowers)
        return {
            "payments": path["payments"],
            "months": path["months"],
            "interest": path["interest"],
            "subsidy": path["subsidy"],
            "spent": principal + path["interest"] - path["subsidy"],
            "most": safe,
            "wait": wait(lowers, safe),
        }

    # The sum behind the scheme's ceiling: 4% interest at its value on the first day, times 1.2.
    lent, time = Decimal(min(principal, 8 * LAKH)), min(months, 144)
    four, eight = Decimal(4) / 1200, Decimal("8.5") / 1200
    due = lent * four / (1 - (1 + four) ** -time)
    left = [lent * (1 + four) ** m - due * ((1 + four) ** m - 1) / four for m in range(time)]
    value = sum(owed * four / (1 + eight) ** (m + 1) for m, owed in enumerate(left))
    claim = case["claim"]
    limits = {"income": 9 * LAKH, "principal": 25 * LAKH, "price": 35 * LAKH, "area": 120}
    broken = [name for name, limit in limits.items() if {**case, **claim}[name] > limit]
    broken += ["months"] * (months <= 60) + [x for x in ("ownsHouse", "hadHelp") if claim[x]]
    return {
        "part": part,
        "byValue": min(1_80_000 * 100, paise(Fraction(value) * Fraction(6, 5))),
        "broken": broken,
        "emi": way("emi"),
        "tenure": way("tenure"),
    }


def shortfall(case):
    """A time without enough money for the EMIs: what a break costs, and when the loan turns bad."""
    principal, rate, short = case["principal"], case["rate"], case["short"]
    first = date.fromisoformat(case["first"])
    due, owing = repay(principal, rate, case["months"])
    emi = due[0]
    planned = owing[short - 1] if short <= len(owing) else 0

    def pays(income):
        """What is paid of each of these EMIs. Savings top up the income until they are gone."""
        purse, missing, paid = case["savings"], 0, []
        for month in range(short):
            wanted = missing + (due[month] if month < len(due) else 0)
            earned = min(income, wanted)
            saved = min(purse, wanted - earned)
            purse -= saved
            paid.append(earned + saved)
            missing = wanted - earned - saved
        return paid, missing

    paid, missing = pays(case["pay"])
    owed = principal
    for amount in paid:
        owed += paise(owed * monthly(rate)) - amount
    behind = owed - planned

    def whole(months, instalments=None):
        """The rest of the loan in one piece, over so many months."""
        if not owed or months is None or not 1 <= months <= 600:
            return None
        after, _ = repay(owed, rate, months, instalments)
        return [after[0], short + len(after), sum(paid) + sum(after) - sum(due)]

    ways = {
        "once": [emi, max(case["months"], short), behind - missing],
        "year": None,
        "end": whole(case["months"] - short),
        "never": whole(months_needed(owed, rate, emi) if owed else None, emi),
    }
    if behind:
        extra, _ = repay(behind, rate, 12)
        ways["year"] = [
            extra[0] + (emi if planned else 0),
            max(case["months"], short + len(extra)),
            sum(extra) - missing,
        ]

    def walk(income, extra=0):
        """Goes through the days one by one. What is paid goes to the oldest EMI first."""
        paid, _ = pays(income)
        unpaid, reached, ages, fees = [], {}, [], Fraction(0)
        back = months_later(first, short)
        day, month = first, 0
        while month <= short + 14:
            if day == months_later(first, month):
                if month < short + 12:
                    ages.append((day - unpaid[0][0]).days if unpaid else 0)
                    if month < len(due):
                        unpaid.append([day, due[month]])
                money = paid[month] if month < short else emi + (extra if month == short else 0)
                if month < short and month < len(due) and money < due[month]:
                    fees += case["bounce"]
                while money and unpaid:
                    part = min(money, unpaid[0][1])
                    money -= part
                    unpaid[0][1] -= part
                    if not unpaid[0][1]:
                        unpaid.pop(0)
                month += 1
            if unpaid:
                for days in (30, 60, 90):
                    if (day - unpaid[0][0]).days >= days:
                        reached.setdefault(days, day.isoformat())
                if day < back:
                    fees += sum(left for _, left in unpaid) * exact(case["latePct"]) / 36_500
            day += timedelta(1)
        return [reached.get(days) for days in (30, 60, 90)], ages, paise(fees)

    def lowest(amount, stays_good):
        """Lowers an amount in smaller and smaller steps, for as long as the loan stays good."""
        if not stays_good(amount):
            return None
        for step in (10**k for k in range(11, 1, -1)):
            while amount >= step and stays_good(amount - step):
                amount -= step
        return amount

    reached, ages, charges = walk(case["pay"])
    least = lowest(rupee_up(emi), lambda pay: walk(pay)[0][2] is None)
    extra = lowest(rupee_up(missing), lambda top: walk(case["pay"], top)[0][2] is None)
    return {
        "missing": missing,
        "owed": owed,
        "planned": planned,
        "ways": ways,
        "reached": reached,
        "ages": ages,
        "charges": charges,
        "least": least,
        "extra": extra,
    }


def broken_deposit(case):
    """A fixed deposit: breaking it, moving it, repaying a loan with it, or borrowing on it."""
    amount, term, held = case["amount"], case["months"], case["held"]
    left = term - held
    keeps = 1 - exact(case["tax"]) / 100

    def run(start, a_month, months, rounded=lambda x: x):
        """Month by month. Interest waits beside the deposit, and joins it at the end of a quarter."""
        inside, waiting = start, start * 0
        for month in range(1, months + 1):
            waiting += inside * a_month
            if months > 6 and month % 3 == 0:
                inside, waiting = inside + rounded(waiting), start * 0
        return inside + rounded(waiting)

    now = run(amount, monthly(case["broken"]), held, paise)
    end = run(amount, monthly(case["rate"]), term, paise)
    fresh = [run(Fraction(1), monthly(case["new"]), left - month) for month in range(left + 1)]

    def rate_for(wanted, after):
        """A year's rate, in percent, at which something comes to so much."""
        low, high = Decimal(-1), Decimal(1)
        for _ in range(80):
            middle = (low + high) / 2
            low, high = (middle, high) if after(middle) < wanted else (low, middle)
        return float(high * 1200)

    def tax_on(gained):
        return paise(gained * exact(case["tax"]) / 100)

    moved = run(now, monthly(case["new"]), left, paise)

    def later(value, month):
        """What is saved after so many months comes to this in the end, after tax."""
        return value + (value * fresh[month] - value) * keeps

    def repaying(rate, partly):
        """Two people with the same loan and the same deposit. One of them breaks it for the loan."""
        owed, charge = case["owed"], exact(case["charge"]) / 100
        to_close = owed + paise(owed * charge)
        if now >= to_close:
            spent, repaid = to_close, owed
        else:
            spent, repaid = now, paise(now / (1 + charge))
        if partly:
            taken = paise(Fraction(amount * spent, now))
            other = run(amount - taken, monthly(case["rate"]), term, paise)
        else:
            taken, other = amount, run(now - spent, monthly(case["new"]), left, paise)

        emi = instalment(owed, rate, case["term"])
        first = repay(owed, rate, case["term"])
        rest = owed - repaid
        second = repay(rest, rate, months_needed(rest, rate, emi), emi) if rest else ([], [])
        spared, still = Fraction(0), [0, 0]
        for month in range(1, left + 1):
            pays = [0, 0]
            for who, (payments, balances) in enumerate((first, second)):
                if month <= len(payments):
                    pays[who], still[who] = payments[month - 1], balances[month - 1]
                else:
                    still[who] = 0
            spared += later(pays[0] - pays[1], month)
        one = [end, tax_on(end - amount), 0, still[0]]
        # All that comes out of the deposits, less all that went in, is interest.
        two = [other, tax_on(spent + other - amount), paise(spared), still[1]]
        return {
            "loan": [repaid, spent - repaid, taken],
            "kept": one,
            "then": two,
            "sooner": len(first[0]) - len(second[0]),
            "less": sum(first[0]) - owed - (sum(second[0]) - rest),
        }

    def worth_repaying():
        """The first hundredth of a percent, up to 60%, at which the second person is not behind."""

        def pays(rate):
            both = repaying(rate, True)
            has = [x[0] - x[1] + x[2] - x[3] for x in (both["kept"], both["then"])]
            return has[1] >= has[0]

        if not pays(60):
            return None
        rate = Decimal(60)
        for step in (Decimal(10) ** -k for k in range(-1, 3)):
            while rate >= step and pays(rate - step):
                rate -= step
        return float(rate)

    def costs(months):
        """Four people with the same income, and a fifth whom somebody lends the money for nothing."""
        need = case["need"]
        back = [Fraction(need, months)] * months
        if case["once"]:
            back = [0] * (months - 1) + [need]

        def lender(rate):
            if not case["once"]:
                # Rounding up the EMI of a tiny loan can end it early.
                payments = repay(need, rate, months)[0]
                return payments + [0] * (months - len(payments))
            owed = need
            for _ in range(months):
                owed += paise(owed * monthly(rate))
            return [0] * (months - 1) + [owed]

        on_time = amount + (end - amount) * keeps
        people = {
            "nothing": (on_time, 0, back),
            "personal": (on_time, case["fee"], lender(case["personal"])),
        }
        if need * 10 <= amount * 9:
            people["borrow"] = (on_time, 0, lender(case["loan"]))
        if need <= now:
            saved = sum(later(value, month) for month, value in enumerate(back, 1))
            taken = Fraction(need * amount, now)
            rest = (amount - taken) * Fraction(end, amount)
            taxed = (rest - (amount - taken) + need - taken) * (1 - keeps)
            people["part"] = (rest - taxed + saved, 0, back)
            whole = later(now - need, 0) - (now - amount) * (1 - keeps)
            people["all"] = (whole + saved, 0, back)
        most = [max(pays) for pays in zip(*(pays for _, _, pays in people.values()))]
        first = max(fee for _, fee, _ in people.values())

        def ends_with(name):
            has, fee, pays = people[name]
            spared = sum(later(a - b, month) for month, (a, b) in enumerate(zip(most, pays), 1))
            return has + later(first - fee, 0) + spared

        best = ends_with("nothing")
        ways = ("borrow", "part", "all", "personal")
        when = -1 if case["once"] else 0
        return {
            name: [paise(people[name][2][when]), paise(best - ends_with(name))]
            if name in people
            else None
            for name in ways
        }

    def borrow_up_to(partly):
        for months in range(1, left + 1):
            ways = costs(months)
            if not ways["borrow"]:
                return months - 1
            if not ways["all"]:
                continue
            broken = ways["all"][1]
            if partly:
                broken = min(broken, ways["part"][1])
            if broken < ways["borrow"][1]:
                return months - 1
        return left

    return {
        "now": now,
        "kept": [end, tax_on(end - amount)],
        "moved": [moved, tax_on(moved - amount)],
        "needed": rate_for(end, lambda rate: run(Decimal(now), rate, left)),
        "repaid": {name: repaying(case["home"], name == "part") for name in ("part", "all")},
        "worthIt": worth_repaying(),
        "ways": costs(case["back"]),
        "upTo": [borrow_up_to(True), borrow_up_to(False)],
    }


def construction(case):
    total, months, rate = case["principal"], case["months"], case["rate"]
    ready = case["possession"]
    released = {}
    remaining = total
    for stage in sorted(case["stages"], key=lambda s: s["month"]):
        part = min(remaining, paise(total * exact(stage["share"]) / 100))
        when = min(stage["month"], ready)
        released[when] = released.get(when, 0) + part
        remaining -= part
    released[ready] = released.get(ready, 0) + remaining
    emi = instalment(total, rate, months)
    balance = interest_total = before = 0
    month = 0
    while month < ready or balance > 0:
        month += 1
        balance += released.get(month, 0)
        interest = paise(balance * monthly(rate))
        interest_total += interest
        if case["mode"] == "interest" and month <= ready:
            pay = interest
        elif month == ready + months:
            pay = balance + interest
        else:
            pay = min(emi, balance + interest)
        balance += interest - pay
        if month <= ready:
            before += pay
    return {"months": month, "interest": interest_total, "before": before}


def rent_or_buy(case):
    """Both sides at the end, as the future value of everything each of them put aside."""

    def grown(key, years):
        return growth(case[key], years)

    def share(key):
        return Decimal(str(case[key])) / 100

    price, years, end = case["price"], case["years"], case["years"] * 12
    loan = max(0, price - case["down"])
    payments, balances = repay(loan, case["rate"], case["months"]) if loan else ([], [])
    duty = price * share("duty")
    renter = (price - loan + duty) * grown("return", years)
    buyer = Decimal(0)
    for month in range(1, end + 1):
        costs = (case["rent"] - case["upkeep"]) * grown("costGrowth", (month - 1) // 12)
        gap = (payments[month - 1] if month <= len(payments) else 0) - costs
        gap *= grown("return", Decimal(end - month) / 12)
        if gap > 0:
            renter += gap
        else:
            buyer -= gap
    received = price * grown("priceGrowth", years) * (1 - share("selling"))
    tax = max(Decimal(0), received - price - duty) * share("gainsTax")
    owed = balances[end - 1] if end <= len(balances) else 0
    return {
        "buy": paise(Fraction(received - tax - owed + buyer)),
        "rent": paise(Fraction(renter)),
    }


def position(principal, rate, months):
    """After each month, what has been paid so far and what is still owed, added up."""
    payments, balances = repay(principal, rate, months)
    return [principal, *(paid + owed for paid, owed in zip(accumulate(payments), balances))]


def gains(now, new, cost):
    """After each month, how much better off a borrower is who clears the loan then."""
    end = max(len(now), len(new))
    # A loan that has ended costs nothing more.
    now, new = ([*x, *[x[-1]] * (end - len(x))] for x in (now, new))
    return [a - b - cost for a, b in zip(now, new)]


def ahead_for_good(lead):
    """The first month from which a lead is never lost again. None if there never is a difference."""
    kept = [m for m in range(len(lead)) if min(lead[m:]) >= 0]
    return kept[0] if kept and any(lead) else None


def transfer(case):
    now = position(case["owed"], case["oldRate"], case["oldMonths"])
    gain = gains(now, position(case["owed"], case["newRate"], case["newMonths"]), case["cost"])
    return {"net": gain[-1], "ahead": ahead_for_good(gain)}


def lenders(case):
    """Staying as you are, a lower rate from the same lender, and a new lender."""
    owed, rate, left = case["owed"], case["rate"], case["left"]
    months = min(left, case["newMonths"])
    now = position(owed, rate, months)
    own = gains(now, position(owed, case["ownRate"], months), case["ownCost"])
    new = gains(now, position(owed, case["newRate"], case["newMonths"]), case["cost"])
    same = gains(now, position(owed, case["newRate"], months), case["cost"])[-1]
    best = max([(own[-1], "own"), (new[-1], "next")], key=lambda x: x[0])
    best = best[1] if best[0] > 0 else None
    out = {
        "own": {"net": own[-1], "ahead": ahead_for_good(own)},
        "next": {"net": new[-1], "ahead": ahead_for_good(new)},
        "best": best,
        "sameTenure": same,
        "lead": None,
        "match": None,
        "sameEmi": None,
    }
    if same > 0:

        def as_good(hundredths):
            asked = position(owed, hundredths / 100, months)
            return now[-1] - asked[-1] - case["ownCost"] >= same

        low, high = 0, floor(exact(rate) * 100) + 1
        if as_good(0):
            while high - low > 1:
                middle = (low + high) // 2
                low, high = (middle, high) if as_good(middle) else (low, middle)
            out["match"] = low / 100
    if best:
        a, b = (own, new) if best == "own" else (new, own)
        a, b = ([*x, *[x[-1]] * (max(len(a), len(b)) - len(x))] for x in (a, b))
        out["lead"] = ahead_for_good([x - y for x, y in zip(a, b)])
        lower, time = (case["ownRate"], months) if best == "own" else (case["newRate"], case["newMonths"])
        usual, _ = repay(owed, lower, time)
        today = repay(owed, rate, left)[0][0]
        if today > usual[0]:
            kept, _ = repay(owed, lower, months_needed(owed, lower, today), today)
            out["sameEmi"] = {"months": len(kept), "saving": sum(usual) - sum(kept)}
    return out


def afford(case):
    """Raises the price for as long as the savings cover what the loan does not."""
    most = case["income"] * exact(case["share"]) / 100 - case["otherEmis"]
    r = monthly(case["rate"])
    by_income = max(0, most) * (case["months"] if r == 0 else (1 - (1 + r) ** -case["months"]) / r)
    lakh = 100_000_00

    def largest_loan(price):
        bank = max(
            min(30 * lakh, price * Fraction(90, 100)),
            min(75 * lakh, price * Fraction(80, 100)),
            price * Fraction(75, 100),
        )
        return min(by_income, bank)

    low, high = Fraction(0), Fraction(10**14)
    while high - low > Fraction(1, 100):
        middle = (low + high) / 2
        needed = middle * (1 + exact(case["duty"]) / 100) - largest_loan(middle)
        low, high = (middle, high) if needed <= case["savings"] else (low, middle)
    return {"price": floor(low), "loan": floor(largest_loan(low))}


def tax(case):
    """Tax saved by each owner in each financial year, from the taxable income with and without the loan."""
    first = case["start"]  # months since April of year 0
    balances = [case["principal"]] + repay(case["principal"], case["rate"], case["months"])[1]
    payments = repay(case["principal"], case["rate"], case["months"])[0]
    ready = first if case["ready"] is None else first + case["ready"]
    ready_year = ready // 12
    years = range(first // 12, (first + len(payments) - 1) // 12 + 1)
    interest = dict.fromkeys(years, 0)
    principal = dict.fromkeys(years, 0)
    let = dict.fromkeys(years, 0)  # months in which the finished home could be let
    for i, payment in enumerate(payments):
        year = (first + i) // 12
        repaid = balances[i] - balances[i + 1]
        principal[year] += repaid
        interest[year] += payment - repaid
        let[year] += first + i >= ready
    before = sum(v for y, v in interest.items() if y < ready_year)
    limit = 30_000_00 if ready_year - first // 12 > 5 else 2_00_000_00

    saved = dict.fromkeys(years, 0)
    for owner in case["owners"]:
        part = exact(owner["share"]) / 100
        old = owner["regime"] == "old"
        carried = {}  # year of the loss: what is left of it
        for year in years:
            if year < ready_year:
                continue
            claim = part * (interest[year] + (Fraction(before, 5) if year < ready_year + 5 else 0))
            if case["rent"] is None:
                less = min(claim, limit) if old else 0
            else:
                months = let[year]
                rent = part * max(0, case["rent"] * months - Fraction(case["municipal"] * months, 12))
                rent = rent * 7 / 10
                house = rent - claim  # income from the home, with the loan
                if old:
                    if house < 0:
                        taxable = max(house, -2_00_000_00)
                        carried[year] = taxable - house
                    else:
                        taxable = house
                        for since in sorted(carried):
                            if year - since <= 8:
                                used = min(carried[since], taxable)
                                carried[since] -= used
                                taxable -= used
                else:
                    taxable = max(house, 0)
                less = rent - taxable
            if old:
                less += min(part * principal[year], max(0, 1_50_000_00 - owner["other"]))
            saved[year] += paise(less * exact(owner["rate"]) / 100)
    return [saved[y] for y in years]


def repo_history():
    """The dates of the RBI's changes are facts, not maths, so they come from the planner's own list."""
    source = (Path(__file__).resolve().parents[2] / "src/engine/repo.ts").read_text()
    found = re.findall(r"\['(\d{4}-\d\d-\d\d)', ([\d.]+)\]", source)
    return [(date.fromisoformat(day), exact(rate)) for day, rate in found]


REPO = repo_history()


def months_later(day, count):
    """The same day of another month, or its last day if it is shorter."""
    index = day.year * 12 + day.month - 1 + count
    year, month = index // 12, index % 12 + 1
    return date(year, month, min(day.day, monthrange(year, month)[1]))


def allowed(case, day):
    """Every rate that the lender may charge on a day."""
    if case["margin"] is not None:
        since = months_later(day, -case["reset"])
        before = [rate for changed, rate in REPO if changed <= since][-1]
        rates = [before] + [rate for changed, rate in REPO if since < changed <= day]
        return [rate + exact(case["margin"]) for rate in rates]
    this = day.strftime("%Y-%m")
    before = [case["first"]] + [c["rate"] for c in case["changes"] if c["from"] < this]
    return [exact(before[-1])] + [exact(c["rate"]) for c in case["changes"] if c["from"] == this]


def bank_account(case, rng):
    """Runs a loan account for some months, and returns its entries."""
    day = date.fromisoformat(case["start"])
    balance = case["owed"]
    entries = [(day, "INTEREST", 1_000_00, balance)]
    for month, error in enumerate(case["errors"]):
        end = months_later(date.fromisoformat(case["start"]), month + 1)
        end = end.replace(day=monthrange(end.year, end.month)[1])
        # The rate in force when the month began, which is always one of those allowed.
        rate = allowed(case, day)[0] + exact(error)
        payments = [(day + timedelta(case["payDay"]), case["emi"])]
        if rng.random() < 0.1:
            payments.append((day + timedelta(rng.randrange(1, 28)), rng.randrange(1_000, 90_000) * 100))
        opening, product, since = balance, 0, day
        for on, amount in sorted(payments):
            product += balance * (on - since).days
            balance -= amount
            since = on
            entries.append((on, "PAYMENT", amount, balance))
        product += balance * (end - since).days
        yearly = Fraction(product, 365) if case["basis"] == "days" else Fraction(opening, 12)
        interest = floor(yearly * rate / 10_000 + Fraction(1, 2)) * 100
        balance += interest
        entries.append((end, "INTEREST", interest, balance))
        day = end
    return entries


def check_interest(case):
    """What was charged beyond the agreed rates, read back from the text of the statement."""
    entries = []
    for line in case["text"]:
        day, kind, amount, balance = line.split()
        entries.append((date.fromisoformat(day), kind, *(int(exact(x) * 100) for x in (amount, balance))))
    over = under = total = 0
    start = None
    for i, (day, kind, amount, _) in enumerate(entries):
        if kind != "INTEREST":
            continue
        if start is None:
            start = i
            continue
        # One entry for each night: the balance that evening, and the rates of either day.
        nights = []
        for before, after in zip(entries[start:i], entries[start + 1 : i + 1]):
            for n in range((after[0] - before[0]).days):
                evening = before[0] + timedelta(n)
                rates = allowed(case, evening) + allowed(case, evening + timedelta(1))
                nights.append((before[3], min(rates), max(rates), isleap(evening.year)))
        moved = sum(e[2] for e in entries[start + 1 : i])
        start = i
        if case["basis"] == "days":
            unit = Fraction(1, 36_500)
            highest = sum(b * high for b, _, high, _ in nights) * unit
            lowest = sum(b * low for b, low, _, _ in nights) * unit
            average = Fraction(sum(b for b, *_ in nights), len(nights))
            slack = 100 + moved * unit * highest / (sum(b for b, *_ in nights) * unit)
        else:
            average = nights[0][0]
            highest = Fraction(average, 1200) * max(high for _, _, high, _ in nights)
            lowest = Fraction(average, 1200) * min(low for _, low, _, _ in nights)
            slack = 100
        floor_ = lowest
        if case["basis"] == "days" and any(leap for *_, leap in nights):
            floor_ = lowest * 365 / 366
        excess = 0
        if amount > highest + slack:
            excess = paise(amount - highest)
            over += excess
        elif amount < floor_ - slack:
            excess = paise(amount - lowest)
            under -= excess
        total += excess + paise(Fraction(total * (amount - excess)) / average)
    return {"over": over, "under": under, "total": total}


def everyday(rng):
    """Loans like the ones most people have, drawn at random."""
    rates = lambda low, high: rng.randrange(low * 20, high * 20 + 1) / 20
    how = lambda: rng.choice(["tenure", "emi"])
    for _ in range(60):
        yield "schedules", {
            "principal": rng.randrange(50_000, 2_00_00_000) * 100,
            "rate": rates(6, 18),
            "months": rng.randrange(12, 361),
            "changes": sorted(
                (
                    {
                        "month": rng.randrange(1, 120),
                        "rate": rates(5, 20),
                        "adjust": rng.choice(["tenure", "emi", "both"]),
                    }
                    for _ in range(rng.choice([0, 0, 1, 2, 4]))
                ),
                key=lambda c: c["month"],
            ),
            "extras": [
                {
                    "amount": rng.randrange(0, 5_00_000) * 100,
                    "month": rng.randrange(1, 60),
                    "every": rng.choice([0, 1, 12]),
                    "adjust": how(),
                }
                for _ in range(rng.choice([0, 1, 1, 2]))
            ],
            "stepUp": rng.choice([0, 0, 0, 5, 8]),
            "charge": rng.choice([0, 0, 2, 4]),
            "return": rates(0, 14),
            "raise": rng.choice([None, None, None, 1.02, 1.15, 1.4]),
        }
    for _ in range(30):
        yield "offers", {
            "principal": rng.randrange(20_000, 1_00_00_000) * 100,
            "rate": rates(5, 30),
            "months": rng.choice([1, 6, 12, 36, 60, 84, 180, 240, 360, 480]),
            "basis": rng.choice(["reducing", "reducing", "flat"]),
            "feePct": rng.choice([0, 0.5, 1, 2.5]),
            "feeFlat": rng.randrange(0, 5_000) * 100,
        }
    for _ in range(30):
        yield "debts", {
            "debts": [
                {
                    "balance": rng.randrange(5_000, 10_00_000) * 100,
                    "rate": rates(8, 45),
                    "payment": rng.randrange(1_000, 40_000) * 100,
                }
                for _ in range(rng.randrange(1, 6))
            ],
            "extra": rng.randrange(0, 20_000) * 100,
            "order": rng.choice(["rate", "balance"]),
        }
    for _ in range(20):
        yield "constructions", {
            "principal": rng.randrange(5_00_000, 2_00_00_000) * 100,
            "rate": rates(7, 12),
            "months": rng.randrange(60, 361),
            "possession": rng.randrange(1, 73),
            "stages": [
                {"month": rng.randrange(1, 80), "share": rng.randrange(5, 45)}
                for _ in range(rng.randrange(1, 6))
            ],
            "mode": rng.choice(["interest", "full"]),
        }
    for _ in range(30):
        price = rng.randrange(20_00_000, 5_00_00_000) * 100
        yield "homes", {
            "price": price,
            "down": price * rng.choice([10, 20, 25, 50, 100]) // 100,
            "duty": rates(3, 12),
            "rate": rates(6, 12),
            "months": rng.randrange(60, 361),
            "upkeep": rng.randrange(0, 20_000) * 100,
            "rent": rng.randrange(5_000, 1_50_000) * 100,
            "costGrowth": rates(0, 10),
            "priceGrowth": rates(0, 12),
            "selling": rates(0, 4),
            "gainsTax": rng.choice([0, 13, 20.8]),
            "return": rates(0, 14),
            "years": rng.randrange(1, 36),
        }
    for _ in range(20):
        yield "transfers", {
            "owed": rng.randrange(1_00_000, 1_00_00_000) * 100,
            "oldRate": rates(8, 14),
            "oldMonths": rng.randrange(12, 300),
            "newRate": rates(7, 12),
            "newMonths": rng.randrange(12, 361),
            "cost": rng.randrange(0, 1_00_000) * 100,
        }
    for _ in range(40):
        yield "budgets", {
            "income": rng.randrange(20_000, 8_00_000) * 100,
            "otherEmis": rng.choice([0, 0, rng.randrange(0, 60_000) * 100]),
            "share": rng.choice([40, 45, 50, 60]),
            "rate": rates(7, 12),
            "months": rng.randrange(60, 361),
            "savings": rng.randrange(1_00_000, 1_00_00_000) * 100,
            "duty": rates(0, 10),
        }
    for _ in range(40):
        shares = rng.choice([[100], [50, 50], [70, 30]])
        yield "taxes", {
            "principal": rng.randrange(10_00_000, 2_00_00_000) * 100,
            "rate": rates(6, 12),
            "months": rng.randrange(24, 301),
            "start": rng.randrange(0, 12),
            "ready": rng.choice([None, rng.randrange(0, 90)]),
            "rent": rng.choice([None, rng.randrange(5_000, 1_50_000) * 100]),
            "municipal": rng.randrange(0, 20_000) * 100,
            "owners": [
                {
                    "share": share,
                    "regime": rng.choice(["old", "old", "new"]),
                    "rate": rng.choice([5.2, 20.8, 31.2]),
                    "other": rng.randrange(0, 2_00_000) * 100,
                }
                for share in shares
            ],
        }
    for _ in range(30):
        price = rng.randrange(3_000, 2_00_000) * 100
        yield "cards", {
            "price": price,
            "cash": price * rng.choice([100, 97, 95, 90]) // 100,
            "months": rng.choice([3, 6, 9, 12, 18, 24]),
            "rate": rates(11, 21),
            "fee": rng.choice([0, 99, 199, 699]) * 100,
        }
    for n in range(30):
        yield "statements", statement(rng, n)


LAKH = 1_00_000_00
CRORE = 100 * LAKH
SMALLEST, LARGEST = 1_000_00, 100 * CRORE


def unusual():
    """The edges of what the planner accepts: free, tiny, huge, very short and very long loans."""
    loans = [
        (SMALLEST, 0, 1),
        (SMALLEST, 0, 3),
        (SMALLEST, 60, 480),
        (LARGEST, 0, 480),
        (LARGEST, 60, 480),
        (50 * LAKH, 8.5, 1),
        (50 * LAKH, 8.5, 2),
        (50 * LAKH, 8.5, 480),
        (50 * LAKH, 0.05, 240),
        (7 * LAKH, 24, 361),
    ]
    for principal, rate, months in loans:
        last = max(1, months - 1)
        plain = {"changes": [], "extras": [], "stepUp": 0, "charge": 0, "return": 7, "raise": None}
        once = {"month": 1, "every": 0}
        happens = [
            {},
            {"changes": [{"month": 1, "rate": 0, "adjust": "tenure"}]},
            {"changes": [{"month": 2, "rate": 60, "adjust": "tenure"}]},
            {"changes": [{"month": last, "rate": 60, "adjust": "both"}]},
            {
                "changes": [
                    {"month": last, "rate": 0, "adjust": "emi"},
                    {"month": last, "rate": 20, "adjust": "tenure"},
                    {"month": months, "rate": 0, "adjust": "both"},
                    {"month": months + 5, "rate": 9, "adjust": "emi"},
                ]
            },
            {"extras": [{**once, "amount": principal * 2, "adjust": "emi"}], "charge": 10},
            {"extras": [{**once, "amount": 100, "adjust": "tenure", "every": 1}], "return": 40},
            {
                "extras": [
                    {"month": last, "every": 0, "amount": principal // 50, "adjust": "emi"},
                    {"month": months, "every": 0, "amount": principal, "adjust": "tenure"},
                    {"month": months + 1, "every": 12, "amount": principal, "adjust": "tenure"},
                ]
            },
            {"stepUp": 50, "return": 0},
            {"raise": 1.0001},
            {"raise": 5, "stepUp": 50},
        ]
        for event in happens:
            yield "schedules", {
                "principal": principal,
                "rate": rate,
                "months": months,
                **plain,
                **event,
            }

    for principal, rate, months, percent, flat in [
        (SMALLEST, 0, 1, 0, 0),
        (SMALLEST, 0, 480, 0, 0),
        (SMALLEST, 60, 480, 10, 0),
        (LARGEST, 60, 1, 10, 0),
        (LARGEST, 8.5, 480, 0.3333, 1),
        (50 * LAKH, 8.5, 1, 1, 0),
        (50 * LAKH, 8.5, 240, 0, 49 * LAKH),
        (50 * LAKH, 8.5, 240, 0, 50 * LAKH),
        (1 * LAKH, 12, 1, 0, 1 * LAKH - 100),
    ]:
        for basis in ["reducing", "flat"]:
            yield "offers", {
                "principal": principal,
                "rate": rate,
                "months": months,
                "basis": basis,
                "feePct": percent,
                "feeFlat": flat,
            }

    def debt(balance, rate, payment):
        return {"balance": balance * 100, "rate": rate, "payment": payment * 100}

    for extra, owed in [
        (0, []),
        (0, [debt(0, 12, 1_000)]),
        (0, [debt(1_00_000, 0, 1)]),
        (0, [debt(1_00_000, 0, 200)]),
        (0, [debt(1_00_000, 12, 1_000)]),
        (0, [debt(1_00_000, 12, 1_001)]),
        (0, [debt(1_00_000, 12, 1_100)]),
        (5_000, [debt(1_00_000, 12, 0), debt(0, 40, 3_000), debt(50_000, 42, 0)]),
        (100, [debt(80_000, 42, 2_000), debt(10_000, 0, 5_000), debt(3_00_000, 13, 4_000)]),
        (1_00_00_000, [debt(5_00_000, 60, 0), debt(4_00_000, 60, 0)]),
        (7_777, [debt(25_000, 18, 900) for _ in range(12)]),
        (0, [debt(1_000 * i, 60 - 5 * i, 400) for i in range(12)]),
    ]:
        for order in ["rate", "balance"]:
            yield "debts", {"debts": owed, "extra": extra * 100, "order": order}

    for months, ready, stages in [
        (240, 1, []),
        (240, 1, [(1, 100)]),
        (1, 1, [(1, 50)]),
        (1, 120, [(1, 30), (60, 30)]),
        (480, 120, []),
        (480, 120, [(1, 0), (119, 100)]),
        (240, 30, [(1, 70), (10, 70), (20, 70)]),
        (240, 30, [(31, 20), (120, 80)]),
        (12, 60, [(1, 5), (30, 5), (59, 5)]),
        (240, 30, [(5, 33.33), (5, 33.33), (5, 33.34)]),
    ]:
        for mode in ["interest", "full"]:
            for principal, rate in [(SMALLEST, 0), (50 * LAKH, 8.5), (LARGEST, 60)]:
                yield "constructions", {
                    "principal": principal,
                    "rate": rate,
                    "months": months,
                    "possession": ready,
                    "stages": [{"month": m, "share": share} for m, share in stages],
                    "mode": mode,
                }

    home = {
        "price": 80 * LAKH,
        "down": 20 * LAKH,
        "duty": 7,
        "rate": 8.5,
        "months": 240,
        "upkeep": 4_000_00,
        "rent": 25_000_00,
        "costGrowth": 5,
        "priceGrowth": 5,
        "selling": 2,
        "gainsTax": 13,
        "return": 7,
        "years": 10,
    }
    for change in [
        {"years": 1},
        {"years": 40},
        {"years": 40, "months": 480},
        {"months": 1},
        {"months": 13, "years": 1},
        {"down": 0},
        {"down": 80 * LAKH},
        {"rate": 0},
        {"rate": 60, "return": 0},
        {"rent": 0, "upkeep": 0},
        {"rent": 5 * LAKH, "years": 30},
        {"priceGrowth": -20, "costGrowth": -20, "years": 30},
        {"priceGrowth": 40, "gainsTax": 100, "years": 15},
        {"costGrowth": 40, "return": 40, "years": 15},
        {"duty": 0, "selling": 0, "gainsTax": 0},
        {"duty": 20, "selling": 20},
        {"price": SMALLEST, "down": 0, "rent": 100, "upkeep": 0},
        {"price": LARGEST, "down": LARGEST // 4, "rent": 10 * LAKH},
    ]:
        yield "homes", {**home, **change}

    for old, new, cost in [
        ((9, 180), (9, 180), 0),
        ((9, 180), (9, 180), 1),
        ((0, 1), (0, 1), 0),
        ((9, 1), (0, 1), 500),
        ((9, 1), (8, 480), 0),
        ((60, 480), (0, 1), 1_00_000),
        ((8, 120), (9, 60), 0),
        ((9, 180), (8.5, 240), 25_000),
        ((9, 180), (8.95, 180), 5_00_000),
    ]:
        yield "transfers", {
            "owed": 40 * LAKH,
            "oldRate": old[0],
            "oldMonths": old[1],
            "newRate": new[0],
            "newMonths": new[1],
            "cost": cost * 100,
        }

    for income, others, share, rate, months, savings, duty in [
        (0, 0, 50, 8.5, 240, 0, 7),
        (0, 0, 50, 8.5, 240, 20_00_000, 0),
        (1_00_000, 50_000, 50, 8.5, 240, 20_00_000, 7),
        (1_00_000, 90_000, 50, 8.5, 240, 20_00_000, 7),
        (1_00_000, 0, 0, 8.5, 240, 20_00_000, 7),
        (1_00_000, 0, 100, 0, 1, 20_00_000, 20),
        (1_00_000, 0, 50, 8.5, 240, 0, 0),
        (50_00_000, 0, 50, 8.5, 480, 3_33_333, 0),
        (50_00_000, 0, 50, 8.5, 480, 7_50_000, 0),
        (50_00_000, 0, 50, 8.5, 480, 18_75_000, 0),
        (50_00_000, 0, 50, 8.5, 480, 25_00_000, 0),
        (100_00_00_000, 0, 100, 0, 480, 100_00_00_000, 0),
    ]:
        yield "budgets", {
            "income": income * 100,
            "otherEmis": others * 100,
            "share": share,
            "rate": rate,
            "months": months,
            "savings": savings * 100,
            "duty": duty,
        }

    old = {"share": 100, "regime": "old", "rate": 31.2, "other": 0}
    new = {**old, "regime": "new"}
    for change in [
        {"months": 1},
        {"months": 1, "start": 11, "rent": 10_000_00},
        {"rate": 0},
        {"months": 480, "rent": 20_000_00},
        {"ready": 24, "months": 24},
        {"ready": 200, "months": 24},
        {"start": 0, "ready": 71},
        {"start": 0, "ready": 72},
        {"start": 11, "ready": 61},
        {"start": 11, "ready": 60, "rent": 30_000_00},
        {"rent": 0},
        {"rent": 1_000_00, "municipal": 50_000_00},
        {"rent": 1_00_000_00, "municipal": 0},
        {"owners": [{**old, "share": 100}, {**old, "share": 0}]},
        {"owners": [{**new, "share": 0}, {**old, "share": 100}], "rent": 15_000_00},
        {"owners": [{**old, "other": 1_50_000_00}]},
        {"owners": [{**old, "other": 9_00_000_00, "rate": 0}]},
        {"owners": [{**old, "rate": 42.744, "share": 33.33}, {**new, "share": 66.67}]},
        {"principal": SMALLEST},
        {"principal": LARGEST, "rent": 1_00_000_00},
    ]:
        yield "taxes", {
            "principal": 50 * LAKH,
            "rate": 8.5,
            "months": 240,
            "start": 5,
            "ready": None,
            "rent": None,
            "municipal": 5_000_00,
            "owners": [old],
            **change,
        }

    for price, cash, months, rate, fee in [
        (1_000, 1_000, 1, 0, 0),
        (1_000, 1_000, 60, 60, 0),
        (1_000, 1_000, 7, 15, 199),
        (60_000, 57_000, 1, 15, 199),
        (60_000, 66_000, 6, 15, 199),
        (60_000, 30_000, 6, 15, 199),
        (99_999, 99_999, 60, 0, 0),
        (100_00_00_000, 100_00_00_000, 60, 60, 100_00_00_000),
    ]:
        yield "cards", {
            "price": price * 100,
            "cash": cash * 100,
            "months": months,
            "rate": rate,
            "fee": fee * 100,
        }


def credit_cards(rng):
    """Debts with cards among them: 40 random lists, and 24 cards that are unusual in some way."""
    rules = [
        {"share": 5, "ofInterest": True, "floor": 200_00},
        {"share": 2, "ofInterest": False, "floor": 200_00},
        {"share": 1, "ofInterest": False, "floor": 100_00},
        None,
    ]
    for _ in range(40):
        owed = []
        for _ in range(rng.randrange(1, 5)):
            card = rng.random() < 0.7
            owed.append(
                {
                    "card": card,
                    "balance": rng.randrange(500, 5_00_000) * 100,
                    "rate": rng.randrange(20 * 20, 48 * 20) / 20 if card else rng.randrange(160, 400) / 20,
                    "payment": rng.randrange(500, 25_000) * 100,
                    "minimum": rng.choice(rules) if card else None,
                }
            )
        yield "debts", {
            "debts": owed,
            "extra": rng.choice([0, rng.randrange(0, 20_000) * 100]),
            "order": rng.choice(["rate", "balance", None]),
        }
    for balance, rate in [
        (0, 42),
        (1, 42),
        (150, 42),
        (1_000, 45),
        (10_000, 24),
        (80_000, 0),
        (80_000, 60),
        (100_00_00_000, 42),
    ]:
        for rule in rules[:3]:
            card = {"card": True, "balance": balance * 100, "rate": rate, "payment": 0, "minimum": rule}
            yield "debts", {"debts": [card], "extra": 0, "order": None}


def offers_of_a_lower_rate(rng):
    """Loans with an offer from the same lender and one from a new one: 40 random, 21 unusual."""
    for _ in range(40):
        rate = rng.randrange(8 * 20, 14 * 20) / 20
        left = rng.randrange(12, 300)
        yield "lenders", {
            "owed": rng.randrange(1_00_000, 1_00_00_000) * 100,
            "rate": rate,
            "left": left,
            "ownRate": round(rate - rng.randrange(0, 30) / 20, 2),
            "ownCost": rng.randrange(0, 25_000) * 100,
            "newRate": round(rate - rng.randrange(0, 50) / 20, 2),
            "newMonths": rng.choice([left, rng.randrange(12, 361)]),
            "cost": rng.randrange(0, 1_00_000) * 100,
        }
    usual = {
        "owed": 40_00_000 * 100,
        "rate": 9.25,
        "left": 180,
        "ownRate": 8.75,
        "ownCost": 5_900 * 100,
        "newRate": 8.5,
        "newMonths": 180,
        "cost": 35_000 * 100,
    }
    for change in [
        {},
        {"ownRate": 9.25, "ownCost": 0, "newRate": 9.25, "cost": 0},
        {"ownRate": 9.25, "ownCost": 0},
        {"ownRate": 8.5, "ownCost": 35_000 * 100},
        {"ownRate": 8.56},
        {"ownRate": 9.5, "newRate": 9.75},
        {"newRate": 9.2, "ownRate": 9.24},
        {"newMonths": 240},
        {"newMonths": 181},
        {"newMonths": 480, "newRate": 7},
        {"newMonths": 120},
        {"newMonths": 174},
        {"newMonths": 1},
        {"left": 1},
        {"left": 480, "newMonths": 480, "newRate": 0},
        {"left": 360, "rate": 60, "ownRate": 59.99},
        {"rate": 0, "ownRate": 0, "newRate": 0},
        {"rate": 9.255, "ownRate": 8.123, "newRate": 8.1234},
        {"ownCost": 4_00_000 * 100},
        {"ownCost": 35_00_000 * 100},
        {"owed": 100_00_00_000 * 100},
    ]:
        yield "lenders", {**usual, **change}


def study_loans(rng):
    """Education loans: 40 random, 26 unusual."""
    for _ in range(40):
        yield "educations", {
            "amount": rng.randrange(1_00_000, 60_00_000) * 100,
            "rate": rng.randrange(7 * 20, 14 * 20) / 20,
            "course": rng.choice([10, 12, 18, 24, 36, 42, 48, 60, 66]),
            "every": rng.choice([0, 6, 12, 12]),
            "break": rng.choice([0, 6, 12, 12]),
            "months": rng.randrange(24, 181),
            "adds": rng.choice(["once", "once", "monthly"]),
            "help": rng.choice(["none", "none", "part", "all"]),
            "monthly": rng.choice([0, rng.randrange(500, 30_000) * 100]),
            "cut": rng.choice([0, 0.5, 1]),
            "lasts": rng.choice([True, False]),
            "savings": rng.randrange(3 * 20, 9 * 20) / 20,
            "start": rng.randrange(12),
            "tax": rng.choice([5.2, 20.8, 31.2]),
        }
    usual = {
        "amount": 12 * LAKH,
        "rate": 9.5,
        "course": 48,
        "every": 12,
        "break": 12,
        "months": 120,
        "adds": "once",
        "help": "none",
        "monthly": 0,
        "cut": 0,
        "lasts": False,
        "savings": 6,
        "start": 4,
        "tax": 31.2,
    }
    for change in [
        {},
        {"rate": 0},
        {"rate": 0, "monthly": 50_000_00, "adds": "monthly"},
        {"rate": 60, "adds": "monthly", "course": 120, "break": 24, "months": 480},
        {"rate": 60, "break": 24, "months": 480},
        {"rate": 2, "help": "part"},
        {"rate": 2, "help": "part", "cut": 10, "lasts": True},
        {"cut": 9.5, "lasts": True},
        {"cut": 9.5},
        {"course": 1, "break": 0, "months": 1},
        {"course": 1, "break": 24, "months": 1, "every": 0},
        {"course": 13, "amount": 10 * LAKH + 1},
        {"course": 11, "every": 6, "amount": SMALLEST},
        {"course": 35, "every": 6, "help": "all"},
        {"amount": 10 * LAKH, "help": "all"},
        {"amount": 10 * LAKH, "help": "all", "adds": "monthly", "break": 24},
        {"amount": 30 * LAKH, "help": "part", "break": 24, "cut": 1, "monthly": 10_000_00},
        {"amount": 40 * LAKH, "help": "all", "adds": "monthly", "monthly": 12_345_67},
        {"monthly": 1_00},
        {"monthly": 2_375_00},
        {"monthly": 25_000_00},
        {"monthly": 26_000_00, "every": 0},
        {"monthly": 5 * LAKH},
        {"savings": 0},
        {"savings": 40, "start": 11, "tax": 100},
        {"amount": LARGEST, "every": 6, "monthly": LAKH},
    ]:
        yield "educations", {**usual, **change}


def gold_loans(rng):
    """Loans against gold: 50 random, 30 unusual."""
    for _ in range(50):
        way = rng.choice(["end", "end", "interest", "emi"])
        grams = rng.randrange(500, 20_000) / 100
        carats = rng.choice([24, 22, 22, 20, 18, 14])
        price = rng.randrange(8_000, 18_000) * 100
        worth = grams * HALLMARK[carats] / 1000 * price
        yield "golds", {
            "grams": grams,
            "carats": carats,
            "price": price,
            "loan": max(1_000, round(worth * rng.uniform(0.3, 0.9) / 100)) * 100,
            "way": way,
            "rate": rng.randrange(8 * 20, 28 * 20) / 20,
            "months": rng.randrange(1, 13) if way == "end" else rng.randrange(1, 43),
            "limit": rng.choice([85, 85, 85, 75, 70, 65.5]),
            "fee": rng.randrange(0, 3_000) * 100,
            "fall": rng.randrange(0, 50),
        }
    usual = {
        "grams": 25,
        "carats": 22,
        "price": 12_500_00,
        "loan": 2 * LAKH,
        "way": "end",
        "rate": 10,
        "months": 12,
        "limit": 85,
        "fee": 500_00,
        "fall": 30,
    }
    for change in [
        {},
        {"way": "interest"},
        {"way": "emi"},
        {"rate": 0},
        {"rate": 0, "way": "interest"},
        {"rate": 0, "way": "emi", "loan": 2_00_001_00},
        {"rate": 60},
        {"rate": 60, "way": "interest", "months": 60},
        {"rate": 60, "way": "emi", "months": 60},
        {"months": 1},
        {"months": 1, "way": "interest"},
        {"months": 1, "way": "emi"},
        # Gold on which the most is at the edge of a limit, or just over it.
        {"grams": 100, "carats": 24, "price": 2_941_17, "rate": 0, "loan": 2_50_000_00},
        {"grams": 100, "carats": 24, "price": 2_941_18, "rate": 0, "loan": 2_50_000_00},
        {"grams": 100, "carats": 24, "price": 3_125_00, "rate": 0, "loan": 2_50_001_00},
        {"grams": 100, "carats": 24, "price": 3_125_01, "way": "emi", "loan": 2_50_000_00},
        {"grams": 100, "carats": 24, "price": 6_250_00, "rate": 0, "way": "emi", "loan": 5_00_000_00},
        {"grams": 100, "carats": 24, "price": 6_400_00, "rate": 0, "way": "interest", "loan": 5_00_001_00},
        {"grams": 100, "carats": 24, "price": 7_000_00, "loan": 5_00_000_00},
        # The loan is under a limit, but not with its interest.
        {"loan": 2_40_000_00, "grams": 40},
        {"loan": 2_40_000_00, "grams": 40, "way": "interest"},
        {"loan": 4_90_000_00, "grams": 80, "fall": 0},
        {"limit": 10},
        {"limit": 74.25, "way": "emi", "months": 36},
        {"loan": SMALLEST, "grams": 0.1, "carats": 14, "price": 100_00, "fee": 5_000_00},
        {"loan": SMALLEST, "fall": 0},
        {"loan": LARGEST},
        {"loan": 35 * CRORE, "grams": 5_000, "carats": 24, "price": LAKH, "way": "interest"},
        {"fall": 99.99},
        {"fee": 1_69_492_00, "rate": 24},
    ]:
        yield "golds", {**usual, **change}


def parked_savings(rng):
    """Savings beside a home loan: 50 random, 30 unusual."""
    for _ in range(50):
        principal = rng.randrange(10_00_000, 3_00_00_000)
        savings = rng.choice([0, 0.05, 0.1, 0.2, 0.4, 1.1]) * rng.uniform(0.5, 1) * principal
        rate = rng.randrange(7 * 20, 11 * 20) / 20
        months = rng.randrange(12, 361)
        yield "parkings", {
            "principal": principal * 100,
            "months": months,
            "rate": rate,
            "overdraft": round(rate + rng.choice([0, 0.2, 0.25, 0.4, 0.5, 0.75]), 2),
            "savings": round(savings) * 100,
            "monthly": rng.choice([0, rng.randrange(1_000, 50_000) * 100]),
            "return": rng.randrange(2 * 20, 8 * 20) / 20,
            "reserve": round(savings * rng.choice([0, 0, 0.3, 0.6, 1])) * 100,
            "after": rng.randrange(1, months + 25),
        }
    usual = {
        "principal": 50 * LAKH,
        "months": 240,
        "rate": 8,
        "overdraft": 8.5,
        "savings": 5 * LAKH,
        "monthly": 10_000_00,
        "return": 4.5,
        "reserve": 2 * LAKH,
        "after": 120,
    }
    nothing = {"savings": 0, "monthly": 0, "reserve": 0}
    for change in [
        {},
        {"reserve": 0},
        {"reserve": 5 * LAKH},
        {"reserve": 9 * LAKH},
        nothing,
        {**nothing, "overdraft": 8},
        {**nothing, "rate": 0, "overdraft": 0, "return": 0},
        {"monthly": 0},
        {"savings": 0},
        {"savings": 0, "monthly": 1_00},
        {"savings": 50 * LAKH, "after": 6},
        {"savings": 50 * LAKH - 1_00, "after": 6, "reserve": 0},
        {"savings": 50 * LAKH + 1_00, "after": 1},
        {"savings": 80 * LAKH, "reserve": 40 * LAKH},
        {"overdraft": 8, "reserve": 0},
        {"overdraft": 7.5},
        {"rate": 0, "overdraft": 0.5, "return": 0},
        {"rate": 59.5, "overdraft": 60, "months": 480, "after": 300},
        {"return": 0},
        {"return": 7},
        {"return": 8.4},
        {"return": 40, "after": 480},
        {"months": 1, "after": 1},
        {"months": 1, "after": 12, "savings": 49 * LAKH},
        {"months": 480, "after": 479},
        {"months": 480, "after": 480, "monthly": 0, "savings": 30_000_00, "reserve": 0},
        {"after": 1},
        {"after": 240, "monthly": 0},
        {"principal": SMALLEST, "savings": 100_00, "monthly": 0, "reserve": 50_00, "after": 60},
        {"principal": LARGEST, "savings": 9 * CRORE, "monthly": 5 * LAKH, "after": 100},
    ]:
        yield "parkings", {**usual, **change}


def insured_loans(rng):
    """Loans with the bank's insurance or a term plan of one's own: 50 random, 30 unusual."""
    for _ in range(50):
        principal = rng.randrange(2_00_000, 3_00_00_000)
        months = rng.randrange(12, 361)
        yield "insurances", {
            "principal": principal * 100,
            "months": months,
            "rate": rng.randrange(7 * 20, 15 * 20) / 20,
            "premium": round(principal * rng.uniform(0.005, 0.05)) * 100,
            "cover": rng.choice([months, months, rng.randrange(1, months + 1)]),
            "refund": rng.choice(["seventy", "sixty", "half", "none"]),
            "extra": rng.choice([0, 0, 0.05, 0.1, 0.25, 0.5]),
            "yearly": rng.randrange(1_000, 60_000) * 100,
            "end": rng.randrange(1, months + 1),
        }
    usual = {
        "principal": 50 * LAKH,
        "months": 240,
        "rate": 8.5,
        "premium": 1_50_000_00,
        "cover": 240,
        "refund": "seventy",
        "extra": 0,
        "yearly": 9_400_00,
        "end": 120,
    }
    for change in [
        {},
        {"end": 0},
        {"end": 1},
        {"end": 239},
        {"end": 240},
        {"refund": "half"},
        {"refund": "half", "end": 0},
        {"refund": "half", "end": 11},
        {"refund": "half", "end": 12},
        {"refund": "sixty", "end": 13},
        {"refund": "none"},
        # Insurance that is over before the loan is, on the last day it lasts and around it.
        {"cover": 120},
        {"cover": 121},
        {"cover": 119, "refund": "half"},
        {"cover": 1, "end": 1},
        {"cover": 1, "end": 0},
        {"premium": 0},
        {"yearly": 0},
        {"premium": 0, "yearly": 0, "extra": 0.05},
        {"extra": 0.05},
        {"extra": 10},
        {"rate": 0},
        {"rate": 0, "extra": 0.25, "refund": "half"},
        {"rate": 60, "months": 480, "cover": 480, "end": 400},
        {"rate": 60, "months": 480, "cover": 480, "end": 480, "extra": 5},
        {"months": 1, "cover": 1, "end": 1},
        {"months": 1, "cover": 1, "end": 0, "refund": "none"},
        {"principal": SMALLEST, "premium": 50_00, "yearly": 10_00},
        {"principal": SMALLEST, "premium": 5 * LAKH, "end": 60},
        {"principal": LARGEST, "premium": 3 * CRORE, "yearly": 20 * LAKH, "end": 77},
    ]:
        yield "insurances", {**usual, **change}


def fixed_rates(rng):
    """Loans at a fixed or a floating rate: 50 random, 30 unusual."""
    for _ in range(50):
        months = rng.randrange(12, 361)
        floating = rng.randrange(7 * 20, 15 * 20) / 20
        first = date(rng.randrange(2004, 2027), rng.randrange(4, 13), 1)
        last = min(months_later(first, rng.randrange(0, 60)), date(2026, 12, 1))
        yield "fixedRates", {
            "principal": rng.randrange(2_00_000, 3_00_00_000) * 100,
            "months": months,
            "floating": floating,
            "fixed": floating + rng.randrange(-10, 40) / 20,
            "fixedFor": rng.choice([months, rng.randrange(1, months + 1)]),
            "exit": rng.choice([0, 2, 2, 4]),
            "end": rng.randrange(1, months + 1),
            "rise": rng.randrange(-60, 100) / 20,
            "from": first.strftime("%Y-%m"),
            "to": last.strftime("%Y-%m"),
        }
    usual = {
        "principal": 50 * LAKH,
        "months": 240,
        "floating": 8.5,
        "fixed": 9.25,
        "fixedFor": 60,
        "exit": 2,
        "end": 60,
        "rise": 1,
        "from": "2010-03",
        "to": "2011-10",
    }
    for change in [
        {},
        # The loan ends before the rate can move, just after that, and around the end of the fixed time.
        {"end": 1},
        {"end": 3},
        {"end": 3, "fixedFor": 3, "fixed": 8.45},
        {"end": 4},
        {"end": 59},
        {"end": 61},
        {"end": 240, "from": "2004-04", "to": "2026-12"},
        {"end": 240, "fixedFor": 240, "from": "2008-10", "to": "2009-04"},
        {"end": 84, "fixedFor": 240, "floating": 7.95, "fixed": 8.95, "from": "2008-10", "to": "2009-04"},
        {"fixedFor": 1},
        {"fixedFor": 3},
        {"fixedFor": 4},
        # Rates that are equal, or that the fixed one is below.
        {"fixed": 8.5, "rise": 0},
        {"fixed": 8.5, "end": 36},
        {"fixed": 8.25, "rise": -0.25},
        {"fixed": 0},
        {"floating": 0, "rise": -1},
        {"floating": 0, "fixed": 0, "exit": 0},
        {"floating": 1, "fixed": 1.5, "rise": -3, "from": "2008-10", "to": "2009-04"},
        {"floating": 8.515, "fixed": 9.1275, "rise": 0.01},
        {"floating": 60, "fixed": 45, "rise": 40, "months": 480, "fixedFor": 480, "end": 200},
        {"fixed": 60, "fixedFor": 240, "end": 12, "exit": 10},
        # Nothing moved, or only once, or on two days of one month.
        {"from": "2012-05", "to": "2012-12"},
        {"from": "2026-12", "to": "2026-12"},
        {"from": "2008-06", "to": "2008-06"},
        # As long as the records go back, and a month longer.
        {"months": 480, "fixedFor": 120, "end": 273},
        {"months": 480, "fixedFor": 120, "end": 274},
        {"months": 1, "fixedFor": 1, "end": 1, "principal": SMALLEST},
        {"principal": LARGEST, "end": 100, "fixedFor": 120},
    ]:
        yield "fixedRates", {**usual, **change}


def subsidised_loans(rng):
    """Home loans with the subsidy of PMAY-U 2.0: 50 random, 30 unusual."""
    for _ in range(50):
        yield "subsidies", {
            "principal": rng.randrange(2_00_000, 26_00_000) * 100,
            "rate": rng.randrange(7 * 20, 12 * 20) / 20,
            "months": rng.randrange(61, 361),
            "first": rng.randrange(1, 25),
            "yearly": rng.choice([0, 0, rng.randrange(1_000, 5_00_000) * 100]),
            "claim": {
                "income": rng.randrange(2_00_000, 11_00_000) * 100,
                "price": rng.randrange(10_00_000, 42_00_000) * 100,
                "area": rng.randrange(250, 1400) / 10,
                "ownsHouse": rng.random() < 0.2,
                "hadHelp": rng.random() < 0.2,
            },
        }
    most = {
        "income": 9 * LAKH,
        "price": 35 * LAKH,
        "area": 120,
        "ownsHouse": False,
        "hadHelp": False,
    }
    usual = {
        "principal": 20 * LAKH,
        "rate": 8.5,
        "months": 240,
        "first": 6,
        "yearly": 0,
        "claim": most,
    }
    for change in [
        {},
        {"first": 1},
        {"first": 12},
        {"first": 24},
        # Prepaying a little, just enough to lose a payment, and all at once.
        {"yearly": 1_39_000_00},
        {"yearly": 1_39_001_00},
        {"yearly": 1_40_000_00},
        {"yearly": 2 * LAKH},
        {"yearly": 2 * LAKH, "first": 24},
        {"yearly": 5 * LAKH},
        {"yearly": 20 * LAKH},
        {"yearly": 1},
        # Loans at and around ₹8 lakh and 12 years, and the largest and the longest.
        {"principal": 8 * LAKH, "months": 144},
        {"principal": 8 * LAKH, "months": 144, "first": 12, "yearly": 20_000_00},
        {"principal": 8 * LAKH - 1, "months": 143},
        {"principal": 8 * LAKH + 1, "months": 145},
        {"principal": 25 * LAKH, "months": 480},
        {"principal": 25 * LAKH + 1, "claim": {**most, "income": 9 * LAKH + 1, "area": 120.01}},
        # So short that payments are lost, or that they end the loan within five years.
        {"principal": 8 * LAKH, "months": 120},
        {"principal": 8 * LAKH, "months": 72},
        {"principal": 8 * LAKH, "months": 61},
        {"principal": 8 * LAKH, "months": 61, "yearly": 5_000_00},
        {"months": 61},
        {"months": 61, "first": 24, "yearly": 50_000_00},
        # Without interest. In the second one, exactly half is owed when the first payment is due.
        {"rate": 0, "yearly": 7 * LAKH},
        {"rate": 0, "principal": 62_000_00, "months": 62, "first": 12, "yearly": 19_000_00},
        {"rate": 60, "months": 180, "yearly": 1 * LAKH},
        {"rate": 8.1275, "principal": 12_34_567_89, "months": 199, "yearly": 1_23_456_78},
        {"principal": SMALLEST, "months": 61},
        {"principal": SMALLEST, "months": 480, "rate": 13.92, "yearly": 100_00},
    ]:
        yield "subsidies", {**usual, **change}


def short_of_money(rng):
    """Loans whose EMIs can't be paid in full for a while: 50 random, 40 unusual."""
    for _ in range(50):
        principal = rng.randrange(50_000, 1_00_00_000) * 100
        rate, months = rng.randrange(6 * 20, 24 * 20) / 20, rng.randrange(12, 361)
        emi = instalment(principal, rate, months)
        yield "shortfalls", {
            "principal": principal,
            "rate": rate,
            "months": months,
            "first": (date(2026, 1, 1) + timedelta(rng.randrange(2000))).isoformat(),
            "short": rng.randrange(1, 25),
            "pay": rng.choice([0, rng.randrange(0, emi), rng.randrange(0, emi)]),
            "savings": rng.choice([0, rng.randrange(0, 6 * emi)]),
            "latePct": rng.randrange(0, 36 * 4) / 4,
            "bounce": rng.randrange(0, 1_000) * 100,
        }
    emi = 43_392_00
    usual = {
        "principal": 50 * LAKH,
        "rate": 8.5,
        "months": 240,
        "first": "2027-01-05",
        "short": 6,
        "pay": 20_000_00,
        "savings": 50_000_00,
        "latePct": 5,
        "bounce": 500_00,
    }
    nothing = {"pay": 0, "savings": 0}
    for change in [
        {},
        nothing,
        {**nothing, "short": 1},
        {**nothing, "short": 24},
        # Exactly two EMIs missing, and a paisa more or less.
        {**nothing, "short": 2},
        {**nothing, "short": 3, "savings": emi},
        {**nothing, "short": 3, "savings": emi - 1},
        {**nothing, "short": 3, "savings": emi + 1},
        # Nothing missing: enough income, enough savings, or just enough of both.
        {"pay": emi},
        {"pay": 60_000_00, "savings": 0},
        {"savings": 10 * LAKH},
        {"savings": 6 * (emi - 20_000_00)},
        {"pay": emi - 1, "savings": 0},
        # The ends of months, and a leap year.
        {**nothing, "first": "2026-12-31"},
        {**nothing, "first": "2027-01-30"},
        {**nothing, "first": "2028-02-29"},
        {"first": "2027-11-30", "short": 9},
        # Loans that end while money is short, or soon after.
        {"months": 1, "principal": 10_000_00, "short": 1, **nothing},
        {"months": 4, "principal": LAKH, "short": 6, **nothing},
        {"months": 4, "principal": LAKH, "short": 6, "pay": 10_000_00, "savings": 0},
        {"months": 3, "principal": LAKH, "short": 24, "pay": 5_000_00, "savings": 0},
        {"months": 7, "principal": LAKH, "short": 6, **nothing},
        {"months": 18, "short": 6},
        # No interest, a lot of it, and an EMI that then never repays the loan.
        {"rate": 0, **nothing},
        {"rate": 0.01, "principal": 1_000_00},
        {"rate": 36, "months": 36, "principal": 3 * LAKH, "pay": 5_000_00, "savings": 0},
        {"rate": 15, "months": 480, **nothing},
        {"principal": 10**11, "months": 360, "pay": 10 * LAKH, "savings": 100 * LAKH},
        {"latePct": 0, "bounce": 0},
        {"latePct": 36.5, "bounce": 1_180_00, **nothing},
        # Money is back before the loan turns bad, so there is still something to pay on top.
        {**nothing, "short": 3},
        {**nothing, "short": 3, "first": "2027-12-05"},
        {**nothing, "short": 3, "first": "2026-12-31"},
        {**nothing, "short": 3, "first": "2028-01-31"},
        {**nothing, "short": 3, "months": 5, "principal": LAKH},
        {"savings": 0, "short": 5},
        {"savings": 0, "short": 6, "pay": emi // 2},
        {"savings": 0, "short": 10, "pay": 30_000_00},
        {**nothing, "short": 3, "principal": 3 * LAKH, "rate": 14, "months": 36},
        {"savings": 0, "short": 4, "pay": 3_000_00, "principal": 3 * LAKH, "rate": 14, "months": 36},
    ]:
        yield "shortfalls", {**usual, **change}


def broken_deposits(rng):
    """Fixed deposits that may be broken: 50 random, 36 unusual."""
    for _ in range(50):
        amount = rng.randrange(10_000, 1_00_00_000) * 100
        months = rng.randrange(2, 61)
        held = rng.randrange(0, months)
        rate = rng.randrange(3 * 20, 9 * 20) / 20
        yield "deposits", {
            "amount": amount,
            "rate": rate,
            "months": months,
            "held": held,
            "broken": max(0, round(rate - rng.randrange(-10, 60) / 20, 2)),
            "new": rng.randrange(3 * 20, 9 * 20) / 20,
            "tax": rng.choice([0, 5.2, 20.8, 31.2]),
            "need": rng.randrange(1, amount // 100) * 100,
            "back": rng.randrange(1, months - held + 1),
            "once": rng.random() < 0.4,
            "loan": round(rate + rng.choice([0.5, 1, 2]), 2),
            "personal": rng.randrange(10 * 20, 24 * 20) / 20,
            "fee": rng.randrange(0, 10_000) * 100,
            "home": rng.randrange(4 * 20, 20 * 20) / 20,
            "charge": rng.choice([0, 0, 0, 2.36, 4.72]),
            "owed": round(amount * rng.choice([0.2, 0.8, 1.1, 3, 6]) * (1 + rng.random())) // 100 * 100,
            "term": rng.choice([rng.randrange(1, 61), rng.randrange(60, 361)]),
        }
    usual = {
        "amount": 8 * LAKH,
        "rate": 6.3,
        "months": 36,
        "held": 18,
        "broken": 5.25,
        "new": 6.5,
        "tax": 31.2,
        "need": 3 * LAKH,
        "back": 12,
        "once": False,
        "loan": 7.3,
        "personal": 12,
        "fee": 7_080_00,
        "home": 8.5,
        "charge": 0,
        "owed": 50 * LAKH,
        "term": 240,
    }
    for change in [
        {},
        {"once": True},
        {"tax": 0},
        {"tax": 100},
        # Around the six months up to which interest is simple.
        {"held": 5, "back": 1},
        {"held": 6, "back": 1},
        {"held": 7, "back": 1},
        {"held": 29, "back": 7},
        {"held": 30, "back": 6},
        {"held": 31, "back": 5},
        {"months": 6, "held": 3, "back": 3},
        {"months": 7, "held": 3, "back": 4, "once": True},
        # Only just begun, or almost over.
        {"held": 0, "broken": 0},
        {"held": 35, "back": 1, "charge": 4.72, "term": 1},
        {"months": 1, "held": 0, "back": 1, "need": LAKH, "home": 60, "charge": 10},
        # The most that can be borrowed, and that breaking it can give.
        {"need": 7_20_000_00},
        {"need": 7_20_000_01},
        {"need": 8_65_103_72, "back": 3},
        {"need": 8_65_103_73, "back": 3},
        {"need": 1_00, "back": 18},
        # A loan that is smaller than the deposit, just as large, or over before it.
        {"owed": 3 * LAKH, "term": 24, "home": 14, "charge": 4.72},
        {"owed": 3 * LAKH, "term": 24, "home": 14, "tax": 0, "new": 0},
        {"owed": 8_65_103_72, "term": 60},
        {"owed": 8_65_103_73, "term": 60},
        {"owed": 9 * LAKH, "term": 10, "home": 11},
        {"owed": 1_000_00, "term": 18, "home": 16},
        # Rates that make one way win, whatever the time.
        {"broken": 0},
        {"new": 9, "back": 18},
        {"new": 0},
        {"rate": 0, "broken": 0, "new": 0, "loan": 0, "personal": 0, "fee": 0, "home": 0},
        {"loan": 6.3, "tax": 0, "new": 6.3, "broken": 6.3, "home": 6.3},
        {"broken": 7.5, "rate": 6.05, "months": 60, "held": 30, "back": 30},
        {"new": 15, "loan": 12, "back": 18, "tax": 5.2},
        {"personal": 36, "fee": 25_000_00, "back": 18, "once": True},
        {"months": 120, "held": 13, "back": 60, "home": 24, "charge": 2.36},
        {"amount": 100 * CRORE, "need": 50 * CRORE, "months": 119, "held": 59, "back": 45},
    ]:
        yield "deposits", {**usual, **change}


def statement(rng, n):
    """The account of a borrower whose lender keeps to the agreed rate at first, but maybe not later."""
    rates = lambda low, high: rng.randrange(low * 20, high * 20 + 1) / 20
    follows_repo = n % 2 == 0
    count = rng.randrange(6, 30)
    start = date(rng.randrange(2018, 2025), rng.randrange(1, 13), 1)
    start = start.replace(day=monthrange(start.year, start.month)[1])
    owed = rng.randrange(10_00_000, 1_50_00_000)
    right, wrong = rng.randrange(1, count), rng.choice([0, 0.25, 0.5, 1, -0.5])
    case = {
        "basis": rng.choice(["days", "days", "months"]),
        "start": start.isoformat(),
        "owed": owed * 100,
        "emi": owed // rng.randrange(70, 110) * 100,
        "payDay": rng.randrange(1, 28),
        "margin": rng.randrange(40, 80) / 20 if follows_repo else None,
        "reset": rng.choice([1, 3]),
        "first": None if follows_repo else rates(7, 12),
        "changes": [
            {"from": months_later(start, m).strftime("%Y-%m"), "rate": rates(7, 12)}
            for m in ([] if follows_repo else [count // 2])
        ],
        "errors": [0 if m < right else wrong for m in range(count)],
    }
    case["text"] = [
        f"{day.isoformat()} {kind} {amount / 100:.2f} {balance / 100:.2f}"
        for day, kind, amount, balance in bank_account(case, rng)
    ]
    return case


SOLVE = {
    "schedules": schedule_and_choice,
    "offers": offer,
    "debts": debts,
    "constructions": construction,
    "homes": rent_or_buy,
    "transfers": transfer,
    "lenders": lenders,
    "budgets": afford,
    "taxes": tax,
    "cards": card_emi,
    "statements": check_interest,
    "educations": education,
    "golds": gold,
    "parkings": parking,
    "insurances": insurance,
    "fixedRates": fixed_or_floating,
    "subsidies": subsidy,
    "shortfalls": shortfall,
    "deposits": broken_deposit,
}


def cases():
    out = {name: [] for name in SOLVE}
    rng = random.Random(20261230)
    for name, case in chain(
        everyday(rng),
        unusual(),
        credit_cards(rng),
        offers_of_a_lower_rate(rng),
        study_loans(rng),
        gold_loans(rng),
        parked_savings(rng),
        insured_loans(rng),
        fixed_rates(rng),
        subsidised_loans(rng),
        short_of_money(rng),
        broken_deposits(rng),
    ):
        out[name].append({"input": case, "expect": SOLVE[name](case)})
    return out


if __name__ == "__main__":
    print(json.dumps(cases(), separators=(",", ":")))
