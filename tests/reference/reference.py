"""A second, separate implementation of the loan maths, to check the TypeScript engine against.

It is written from the rules in docs/method.md, not from the engine's code. Money is worked out in
exact fractions, so no result depends on how a computer stores decimals. Run it only when the rules
change:

    python3 tests/reference/reference.py > tests/reference/reference.json
"""

import json
import random
from decimal import Decimal, getcontext
from fractions import Fraction
from math import ceil, floor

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
    longest = max(LONGEST, last)
    emi = instalment(balance, rate, last)
    interest_total = charges = 0
    emis = []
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
        balance += interest - payment
        for extra in case["extras"]:
            since = month - extra["month"]
            every = extra["every"]
            due = since == 0 if every == 0 else since >= 0 and since % every == 0
            if not due or balance == 0 or extra["amount"] == 0:
                continue
            amount = min(extra["amount"], balance)
            balance -= amount
            charges += paise(amount * exact(case["charge"]) / 100)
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
    }


def apr(received, payments):
    """Yearly rate at which the payments are worth what was received, by bisection."""
    low, high = Decimal("-0.5"), Decimal(10)
    for _ in range(120):
        middle = (low + high) / 2
        value = Decimal(0)
        for p in reversed(payments):
            value = (value + p) / (1 + middle)
        low, high = (middle, high) if value > received else (low, middle)
    return low * 1200


def repay(principal, rate, months):
    """Payments and closing balances of a plain loan."""
    emi = instalment(principal, rate, months)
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
    fees = paise(principal * exact(case["feePct"]) / 100 * exact(1.18)) + case["feeFlat"]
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
        "apr": float(apr(principal - fees, payments)),
    }


def debts(case):
    owed = [d["balance"] for d in case["debts"]]
    budget = sum(d["payment"] for d in case["debts"]) + case["extra"]
    closed = [0] * len(owed)
    interest_total = 0
    for month in range(1, 601):
        spare = budget
        for i, d in enumerate(case["debts"]):
            interest = paise(owed[i] * monthly(d["rate"]))
            interest_total += interest
            owed[i] += interest
            pay = min(owed[i], d["payment"])
            owed[i] -= pay
            spare -= pay
        while spare > 0 and any(owed):
            open_debts = [i for i, x in enumerate(owed) if x > 0]
            if case["order"] == "rate":
                first = min(open_debts, key=lambda i: (-case["debts"][i]["rate"], owed[i], i))
            else:
                first = min(open_debts, key=lambda i: (owed[i], -case["debts"][i]["rate"], i))
            pay = min(spare, owed[first])
            owed[first] -= pay
            spare -= pay
        for i, x in enumerate(owed):
            if x == 0 and closed[i] == 0:
                closed[i] = month
        if not any(owed):
            return {"months": month, "interest": interest_total, "closed": closed}
    return None


def construction(case):
    total, months, rate = case["principal"], case["months"], case["rate"]
    ready = case["possession"]
    released = {}
    remaining = total
    for stage in sorted(case["stages"], key=lambda s: s["month"]):
        part = min(remaining, paise(Fraction(total * stage["share"], 100)))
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
        return (1 + Decimal(str(case[key])) / 100) ** years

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


def cases():
    rng = random.Random(20261230)
    rates = lambda low, high: rng.randrange(low * 20, high * 20 + 1) / 20
    how = lambda: rng.choice(["tenure", "emi"])
    out = {"schedules": [], "offers": [], "debts": [], "constructions": [], "homes": []}
    for n in range(60):
        case = {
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
        }
        out["schedules"].append({"input": case, "expect": schedule(case)})
    for n in range(30):
        case = {
            "principal": rng.randrange(20_000, 1_00_00_000) * 100,
            "rate": rates(5, 30),
            "months": rng.choice([1, 6, 12, 36, 60, 84, 180, 240, 360, 480]),
            "basis": rng.choice(["reducing", "reducing", "flat"]),
            "feePct": rng.choice([0, 0.5, 1, 2.5]),
            "feeFlat": rng.randrange(0, 5_000) * 100,
        }
        out["offers"].append({"input": case, "expect": offer(case)})
    for n in range(30):
        case = {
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
        out["debts"].append({"input": case, "expect": debts(case)})
    for n in range(20):
        case = {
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
        out["constructions"].append({"input": case, "expect": construction(case)})
    for n in range(30):
        price = rng.randrange(20_00_000, 5_00_00_000) * 100
        case = {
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
        out["homes"].append({"input": case, "expect": rent_or_buy(case)})
    return out


if __name__ == "__main__":
    print(json.dumps(cases(), separators=(",", ":")))
