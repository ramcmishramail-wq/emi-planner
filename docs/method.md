# How the numbers are worked out

Every rule the planner follows, with worked examples. [`tests/method.test.ts`](../tests/method.test.ts) recalculates each example and fails if a figure here is out of date. [`tests/reference/reference.py`](../tests/reference/reference.py) is a second program written from these rules, and the planner has to agree with it on 1,376 cases: 800 random ones, and 576 unusual ones such as loans at 0%, over one month or over 40 years.

- [Money and rounding](#money-and-rounding)
- [EMI](#emi)
- [Month by month](#month-by-month)
- [Rate changes](#rate-changes)
- [Prepayments and EMI increases](#prepayments-and-emi-increases)
- [Comparing plans](#comparing-plans)
- [Replaying the RBI's rate changes](#replaying-the-rbis-rate-changes)
- [Checking a loan statement](#checking-a-loan-statement)
- [APR and flat rates](#apr-and-flat-rates)
- [No-cost EMI](#no-cost-emi)
- [Prepay or invest](#prepay-or-invest)
- [Switching lender](#switching-lender)
- [Several debts](#several-debts)
- [Credit cards](#credit-cards)
- [When an EMI can't be paid](#when-an-emi-cant-be-paid)
- [Education loans](#education-loans)
- [Gold loans](#gold-loans)
- [Breaking a fixed deposit](#breaking-a-fixed-deposit)
- [Loan insurance](#loan-insurance)
- [Fixed or floating](#fixed-or-floating)
- [Homes under construction](#homes-under-construction)
- [What you can afford](#what-you-can-afford)
- [Rent or buy](#rent-or-buy)
- [Home loan subsidy](#home-loan-subsidy)
- [Overdraft home loans](#overdraft-home-loans)
- [Tax](#tax)

## Money and rounding

Amounts are whole paise. Interest, fees and shares are rounded to the nearest paisa, with an exact half rounded up. An EMI is rounded up to the next rupee.

Percentages are used to four decimals. That matters more than it seems: 37.8 has no exact form in binary, so ₹8,80,350 at 37.8% a year, which is exactly ₹27,731.025 of interest a month, would round down to ₹27,731.02 if it were simply multiplied out. The planner multiplies whole numbers instead and gets ₹27,731.03.

## EMI

Interest is charged each month on what is still owed, at a twelfth of the yearly rate, $r$. The EMI that repays a loan $P$ in $n$ months is

$$\text{EMI} = \frac{P \, r}{1 - (1 + r)^{-n}}$$

and turned around, the months needed at a given EMI are

$$n = \frac{-\ln(1 - P \, r / \text{EMI})}{\ln(1 + r)}$$

rounded up to a whole month. If less than a ten-thousandth of a month is left over, it goes into the last instalment instead of adding a month. If the EMI is no more than the first month's interest, the loan is never repaid.

> **Example.** ₹50 lakh at 8.5% for 20 years works out to ₹43,391.16, so the EMI is ₹43,392.

You can give the EMI you pay instead of the time left. The second formula then gives the months, and the schedule keeps your EMI. An EMI that would take more than 40 years is raised to the one that takes 40.

> **Example.** Paying ₹50,000 a month closes the same loan in 175 months.

## Month by month

A schedule runs one month at a time, in this order:

1. A rate change, if one starts this month.
2. The yearly EMI increase, after every 12 instalments.
3. Interest on the opening balance.
4. The EMI. The last instalment pays whatever is left, so it is usually smaller.
5. Prepayments, and the charge on them if the rate is fixed.

> **Example.** In the first month of that loan, interest is ₹35,416.67. The other ₹7,975.33 of the EMI repays the loan, which leaves ₹49,92,024.67. The last of the 240 instalments is ₹42,866.31, and the interest adds up to ₹54,13,554.31.

## Rate changes

When the rate changes, you choose what moves:

- **EMI.** The balance is spread again over the months that are left.
- **Tenure.** The EMI stays, and the months needed are worked out again.
- **Half in each.** The EMI moves half of the way, and the tenure takes the rest.

A tenure can't grow past 30 years from the next EMI, or past the time left if that is longer. If the old EMI can't close the loan by then, or can't even cover the interest, the EMI goes up to what is needed. So the balance never grows.

> **Example.** The rate goes from 8.5% to 9% after a year.
>
> | What moves   |     EMI |     Tenure |    Interest |
> | ------------ | ------: | ---------: | ----------: |
> | EMI          | ₹44,933 | 240 months | ₹57.65 lakh |
> | Half in each | ₹44,163 | 251 months | ₹60.72 lakh |
> | Tenure       | ₹43,392 | 264 months | ₹64.23 lakh |
>
> At 12%, a month's interest is ₹49,004.78, more than the old EMI. The tenure goes to 360 months and the EMI to ₹50,591.

## Prepayments and EMI increases

A prepayment comes off the balance right after that month's EMI. "Finish sooner" keeps the EMI and works out the months again. "Lower the EMI" keeps the months and works out the EMI again.

Money saved is everything paid without extra payments, less everything paid with them. Both sides have the same rate changes. Prepayment charges count as money paid.

"Finish by a date" looks for the smallest whole-rupee amount that closes the loan in time if it is added to every EMI. It does so by halving the range, running the full schedule each time.

> **Example.** Prepaying ₹1 lakh with every 12th EMI saves ₹18,55,193.03 and closes the loan in 168 months instead of 240.

## Comparing plans

Kept plans are compared by what each loan costs, its interest plus any prepayment charges, and not by "money saved". Each plan saves money against its own loan without extra payments, so savings on two different loans or EMIs can't be compared.

## Replaying the RBI's rate changes

The planner holds every change in the repo rate since March 2004. Before that, the rate came out of auctions. Each change has been checked against the RBI's own publications: its Handbook of Statistics for [2004 to 2006](https://www.rbi.org.in/Scripts/PublicationsView.aspx?id=15836) and [2007 to February 2025](https://rbi.org.in/Scripts/PublicationsView.aspx?id=23217), the [Annual Report](https://rbi.org.in/scripts/AnnualReportPublications.aspx?Id=1473) for the rest of 2025, and the [October](https://rbi.org.in/Scripts/BS_ViewBulletin.aspx?Id=24511) and [December](https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=64116) policies for 2026. To add a new change, put one line in [`src/engine/repo.ts`](../src/engine/repo.ts).

The first month of the chosen period lines up with your next EMI. From there your rate moves by as many points as the repo rate did, and never below zero. A change reaches the loan at the first reset after the month the RBI made it in. Resets come every month or every three months, counted from your next EMI. Changes that fall before the same reset count as one.

Rates you typed yourself are left out of the replay. Prepayments and EMI increases stay in.

> **Example.** From May 2022 to February 2023 the RBI raised the repo rate six times, by 2.5 points in all. With resets every three months, an 8.5% loan would go to 9.4% at the 4th EMI, 10.4% at the 7th, 10.75% at the 10th and 11% at the 13th.

## Checking a loan statement

**Reading it.** Every bank has its own layout, so the planner ignores the headings and lets arithmetic tell the amounts apart. A line that starts with a date is an entry. The balance is the column that changes from one line to the next by an amount written on the line. Whatever raises the balance is interest if its description says so, or else a charge or more money lent. Whatever lowers it is a payment, or interest given back. A repayment schedule can be read too: each of its lines has an instalment and the interest inside it. Where a balance does not follow from the one before, something is missing, and the interest around that line is left out.

**Opening a file.** A PDF has no table in it, only pieces of text and where they stand on the page. The planner puts every entry back on one line. The space between two entries is wider than the space between the lines of one, so from one date to the next, the entries part at the widest gap. Dates that a narrow column has broken over two or three lines are joined again. Text in another direction, such as a watermark, is left out. You can see and correct the result in the box. The file, its password and its text never leave your browser.

**The rate charged.** Interest covers the days from one interest entry up to the next. A lender that counts by the day has charged

$$\text{rate} = \frac{36{,}500 \times \text{interest}}{\text{sum of the balance on each day}}$$

percent a year. For one that counts by the month, it is 1,200 times the interest, divided by the balance at the start. A statement does not say which way was used, so the planner tries both. The wrong way makes the rate seem to jump with the length of each month. Counting by the month is taken to be right only if that rate moves less than half as much from month to month.

**The rate agreed.** Banks may take up to three months to pass on a change in the repo rate. So on any day, every repo rate in force in the last three months is allowed, plus your margin. For rates your lender has told you, both the old and the new one are allowed in the month of a change. A night's interest may be charged at the rate of the day before it or the day after.

If you don't know the margin, it is taken from the first month in which the repo rate had not moved for three months. Rates are round figures, so the planner looks for the roundest one that explains that month's interest to the rupee.

**Too much or too little.** Lenders round differently, and some count a payment from the day after it was made. So a month is only called too much if its interest is above the highest agreed rate by more than ₹1 plus one day's interest on the money that moved in that month. All of the difference then counts. Too little works the same way, and in a leap year it also allows for lenders that divide by 366 days.

**The total.** Interest charged by mistake stays in the balance, and is charged interest itself. Each month the running total grows by that interest, at the rate that should have been used, and then by the month's own difference. Interest given back comes off. What is left is how much lower your balance would be if every month had been right.

> **Example.** The statement the page opens with is made up. Its loan was agreed at the repo rate plus 2.65%. In October 2025 the balance was ₹37,53,081 for 5 days and ₹37,16,681 for 26, and the bank added ₹27,348 of interest. That is 8.65% a year. The repo rate had been 5.5% for over three months, so the most it could charge was 8.15%. The difference is ₹1,580.80. Over five months the differences add up to ₹7,473.91 and, with the interest charged on them, to ₹8,087.39 by 30 November 2026.

## APR and flat rates

The APR is the reducing-balance rate at which the instalments repay the money you actually receive, after fees. As in the RBI's Key Facts Statement, it is the monthly rate times 12, not compounded. A percentage fee is rounded first, and 18% GST on it is added.

A flat rate charges interest on the original loan for the whole tenure. The planner finds the reducing-balance rate with the same EMI.

> **Example.** The RBI's own illustration: ₹20,000 at 15% for 24 months with ₹400 of fees has an EMI of ₹970 and an APR of 17.07%.
>
> A flat 7.5% for 48 months is the same as 13.51% on a reducing balance.

## No-cost EMI

The card issuer does charge interest on a "no-cost" EMI. The shop hides it: it takes the interest off the price it is paid, so your instalments still add up to the full price.

The instalment is the price divided by the number of months. What the card lends is the amount those instalments repay at the card's rate, and the difference is the interest the shop bears. You pay three things on top:

- 18% GST on the interest inside each instalment,
- the processing fee and its GST, with the first instalment,
- any cash or card discount you would have had by paying at once.

The APR is worked out on the price for paying at once, because that is the money the EMI saves you from handing over today.

> **Example.** [ClearTax's example](https://cleartax.in/s/gst-on-no-cost-emi) is a ₹30,000 phone over 3 months at 15%. The instalments are ₹10,000 each and hide ₹734.67 of interest. The GST on it comes to ₹132.24.

## Prepay or invest

Two borrowers spend the same every month until the original loan would have closed. One prepays, and invests the EMIs once the loan is gone. The other invests the extra money from the start. Whoever has more on that last day did better.

The return is growth a year, as funds quote it, so a month's growth is $(1 + g)^{1/12} - 1$. A loan's rate is different: it is charged monthly, so 8.5% on a loan costs 8.84% a year.

> **Example.** That is why investing has to grow by more than about 8.84% a year, after tax, to beat prepaying an 8.5% loan.

## Switching lender

Three choices are compared: leave the loan as it is, take a lower rate from your own lender, or move to a new one. Your own lender keeps the time that is left.

If you clear the loan after some month, an offer has gained you the interest it saved up to then, less what it cost. That counts what you have paid as well as what you still owe. The offer pays for itself in the first month after which this total never drops below zero again. A longer new tenure can be ahead for years and still end in a loss.

Repaying sooner saves interest with any lender, so it is not a gain from moving. If the new tenure is shorter than the time left, all three are worked out over the shorter time.

The rate to ask your own lender for is the highest one, to two decimals, at which it saves as much as moving would over the same time. Its fee and the cost of moving both count.

> **Example.** ₹40 lakh is left at 9.25%, for 15 years. A new lender asks 8.5%, and moving costs ₹35,000. That saves ₹2.85 lakh and pays for itself after 1 year 3 months. Your own lender offers 8.75% for ₹5,900, which saves ₹2.08 lakh. The new lender is ahead of that only after 3 years, and if your own lender goes down to 8.56% there is no reason to move.
>
> Go on paying the old EMI of ₹41,168 at the new lender, and the loan ends in 13 years 10 months, which saves another ₹2.92 lakh. Take 20 years instead of 15, and the EMI drops to ₹34,713 but the extra years cost ₹12.41 lakh.

## Several debts

Your budget is the sum of all the payments in the first month plus the extra amount, and it stays the same as debts close. Each month every debt gets its interest and its own payment. What is left of the budget goes to one debt:

- **Highest rate first** costs the least interest in total.
- **Smallest first** usually closes the first debt sooner.

Ties go to the smaller balance, or the higher rate. A plan that takes more than 50 years counts as never cleared.

## Credit cards

A card charges interest every month on what you owe, and 18% GST on that interest. "Highest rate first" compares debts with the GST included. The planner counts on no new spending: while anything is owed on a card, a new purchase draws interest from the day it is made. Late fees are left out.

You can say that you pay a fixed amount, or only the minimum. Banks work out the minimum in one of three ways, always with the GST on top:

| Who                                |                Minimum payment | At least |
| ---------------------------------- | -----------------------------: | -------: |
| HDFC Bank, ICICI Bank              | 5% of the balance and interest |     ₹200 |
| SBI Card, Axis Bank, IndusInd Bank |    interest, 2% of the balance |     ₹200 |
| Kotak, HSBC                        |    interest, 1% of the balance |     ₹100 |

It falls as the balance does, which is why it takes so long. It is never less than the interest and the GST, because the RBI does not allow a minimum that lets the debt grow.

> **Example.** On a card at 42%, GST makes the cost 49.56% a year. Someone who owes ₹80,000 on it and pays only the minimum of 2% starts with ₹4,904, needs 187 months, and pays ₹1.61 lakh of interest and GST. Paying ₹4,904 every month instead takes 28 months and costs ₹55,745.
>
> Two banks give examples of their own. Kotak says that ₹1,000 takes 14 months, and so does the planner. Axis Bank, whose minimum is at least ₹100, says that ₹5,000 takes about 7 years. The planner makes it 85 months.

## When an EMI can't be paid

Money is short for a number of EMIs. Of each one you pay what you can, and your savings add the rest for as long as they last. What is still missing at the end is what you are short of.

**A break.** The lender agrees to take what you can pay, and the rest of the interest joins the loan. After the break you owe more than planned: what is missing, and the interest on it. The page compares four ways to catch up:

- **All at once.** You pay it on the day of the first EMI after the break. All that the break costs is that interest.
- **A higher EMI for a year.** What you are behind is repaid like a small loan of its own, at the same rate over 12 months, next to the EMI.
- **A higher EMI until the loan ends.** The EMI is worked out again for what you owe and the months that are left.
- **The same EMI, for longer.** The loan runs until all of it is repaid. If that takes more than 50 years, it counts as impossible.

What a break costs is all that you pay in the end, less what you would have paid without one.

**Paying less without a break.** What you pay counts for the oldest EMI first. If an EMI is not paid in full, it is 30 days late 30 days after it was due. By the RBI's rules, a bank then has to class the loan as a "special mention account" (SMA-1), after 60 days as SMA-2, and after 90 days as a non-performing asset (NPA), which the planner calls bad. So are all other loans that the borrower has from this lender, until nothing is overdue any more.

Once money is back, the page counts on the EMI and nothing on top, and follows the loan for another 12 EMIs. Every payment then settles an older EMI, so the loan stays as late as it was. If no more than two EMIs are missing by then, it never turns bad.

**The least to pay.** The planner looks for the smallest amount a month, in whole rupees, with which no EMI gets 90 days late, by halving the range. If money is back before the loan turns bad, there is another way: paying something on top of the EMIs by that day. The planner looks for the least that is enough in the same way.

**Charges.** The lender takes a yearly charge on what is overdue, by the day over 365 days, until money is back. It also takes a fixed one for every month in which it can't collect the whole EMI. Neither draws interest, because the RBI does not allow that.

**A home.** The lender has to give 60 days' notice before it takes a home without a court, and 30 days' notice before it sells it. The page adds them to the day on which the loan turns bad. Those are the earliest days, because it can send its notice later.

> **Example.** You owe ₹50 lakh at 8.5% for 20 years, and the next EMI of ₹43,392 is due on 5 January 2027. For 6 months you can pay ₹20,000 a month, and you have ₹50,000 of savings. That covers two EMIs. In the end ₹90,352 is missing, and you owe ₹91,282 more than planned.
>
> | After the break                  |         You pay | Months | It costs you |
> | -------------------------------- | --------------: | -----: | -----------: |
> | All at once                      |    ₹91,282 once |    240 |         ₹930 |
> | A higher EMI for a year          | ₹51,354 a month |    240 |       ₹5,187 |
> | A higher EMI until the loan ends | ₹44,192 a month |    240 |      ₹96,823 |
> | The same EMI, for longer         | ₹43,392 a month |    252 |    ₹4,07,003 |
>
> Without a break, the EMI of 5 April is 90 days late on 4 July 2027. Paying ₹20,595 a month, which is ₹595 more, would prevent that. The charges come to ₹2,920, at 5% a year and ₹500 a month.
>
> If you can pay nothing for 3 months and have no savings, the same loan turns bad on 3 June 2027. But money is back on 5 April. One EMI of ₹43,392 on top of the usual ones, paid by 3 June, is then enough.
>
> The RBI gives [an example of its own](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13146) in paragraph 31. An EMI that was due on 31 March 2021 is 30, 60 and 90 days late on 30 April, 30 May and 29 June. The planner gets the same days.
>
> In 2020 the RBI let everyone skip EMIs for some months. [emicalculator.net](https://emicalculator.net/emi-moratorium-math/) worked out what three of them cost on ₹50 lakh at 9% over 15 years, if the EMI stays: ₹4,51,335. The planner gets ₹4,51,334.

## Education loans

The lender pays out the loan in equal parts, one at the start of each year or half-year of the course, or all of it at the start. Paise that don't divide go into the last part. You have nothing to repay until some months after the course, usually 12, and then the EMIs start.

**Until then**, interest is charged every month on what has been paid out so far. Interest that nobody pays joins the loan, in one of two ways:

- **When the EMIs start**, with most banks. Until then, no interest is charged on it. Banks call this simple interest.
- **Every month**, with some other lenders. From then on, interest is charged on it too.

If you pay something, it covers the unpaid interest first, and what is left over repays the loan. The first EMI is due a month after the break ends. It is worked out on everything owed by then.

**Help from the government.** PM-Vidyalaxmi pays 3% a year, and PM-USP CSIS all the interest. Both cover at most ₹10 lakh of what has been paid out and not repaid. They stop 12 months after the course, or when the EMIs start if that is sooner.

**Ways to pay less.** Each way is compared with paying nothing until the EMIs. What you save is everything you would have paid, less everything you pay.

- **The interest, all at the end** is one payment, in the last month before the EMIs. To compare it fairly, you put aside each month's interest when it is charged. What that earns until the end is added to what you save. Growth is as in [Prepay or invest](#prepay-or-invest). With a lender that charges interest on unpaid interest, waiting is no use, so this way is left out.
- **The interest, every month** gets the lower rate, if your bank gives one for that. You can say whether it lasts until the EMIs start or for the whole loan.

> **Example.** ₹12 lakh at 9.5%, paid out over a course of four years. By the first EMI, a year after the course, ₹3.99 lakh of interest has joined the loan. That makes ₹15.99 lakh, and an EMI of ₹20,691 for ten years.
>
> Paying the interest every month saves ₹2.21 lakh. It is ₹2,375 a month in the first year and ₹9,500 in the last two. Put the same money into savings at 6% instead, pay all of it just before the first EMI, and you are ₹2.68 lakh better off. Starting the EMIs right after the course saves ₹1.77 lakh.
>
> The education ministry's own example is a loan of ₹30 lakh at 8.5% for two years, with ₹16 lakh paid out in the first and the rest in the second. In the first year the interest is ₹1.36 lakh: PM-Vidyalaxmi pays ₹30,000 and the student ₹1.06 lakh. In each of the next two, it is ₹30,000 and ₹2.25 lakh. The planner gets the same.

**Tax.** In the old regime, all the interest you pay comes off your income, for eight tax years. They start with the first year in which you pay any. Only interest that is paid as interest counts here. What has joined the loan is repaid as part of the loan, so it is left out.

> **Example.** For a course that starts in August 2027, and at a tax rate of 31.2%, that loan saves ₹2.55 lakh of tax. Paying the interest every month brings it down to ₹2.09 lakh, because five of the eight years are over before the first EMI. Paying it all at the end brings it up to ₹3.16 lakh.

## Gold loans

**What the gold is worth.** A lender counts only the gold, without stones, at the purity of its hallmark. 22 carat is 91.6% gold, so a gram counts as 91.6% of the price of 24-carat gold. For 20 carat it is 83.3%, for 18 it is 75%, and for 14 it is 58.5%. You put in the price: lenders have to use yesterday's closing rate, or the average of the last 30 days if that is lower. The weight counts to a hundredth of a gram.

**The limit.** The RBI lets a lender lend up to 85% of that value if the loan is ₹2.5 lakh or less, 80% up to ₹5 lakh, and 75% above that. A lender can set a lower limit of its own, which is used to two decimals. What counts towards the limit depends on how you repay:

- **All at the end.** Everything due on the last day counts from the first day on, with its interest. Its size decides which of the three limits applies. A loan like this can run for 12 months at most.
- **Interest every month, or EMIs.** What you owe just before the next payment counts: the loan, and a month's interest on it. The loan alone decides which limit applies.

The most a lender can give you is the largest loan that fits, in whole rupees.

**Interest** is added to what you owe every month. If you pay nothing until the end, the next month's interest is charged on it too.

**If the price falls.** The loan has to stay within its limit on every day it runs, at that day's price. If it no longer does, your lender can ask for one of two things:

- **Money**: what you owe, less the most that anyone could owe on the same gold at the new price.
- **More gold**: the value that is missing, in the same kind of gold at the new price, rounded up to a hundredth of a gram.

How far the price can fall is the part of the gold's value that the loan doesn't need, rounded down to a tenth of a percent. With EMIs it grows every month.

> **Example.** 25 grams of 22 carat count as ₹2,86,250 when 24-carat gold costs ₹12,500 a gram. At 10% for a year, the most a lender can give you is ₹2,20,249 if you repay all of it at the end, and ₹2,41,301 if you pay the interest every month.
>
> You borrow ₹2 lakh and repay ₹2,20,943 at the end. The price can fall by 9.1% before your lender can ask for more. After a fall of 30%, it can ask for ₹45,826, or for 7.44 grams of the same gold. If you had borrowed ₹1,54,174 or less, it could ask for nothing. With EMIs of ₹17,584 instead, the price can fall by 17.1% in the first month and by 92.7% in the last.
>
> The advisers Vinod Kothari Consultants [work out](https://vinodkothari.com/2026/12/margin-calls-on-gold-loans-should-lenders-predict-the-fall-or-wait-for-an-actual-breach/) a loan at 14% on gold worth ₹10 lakh, with a limit of 75% and nothing to pay until the end. It can be ₹6,52,547 for 12 months. If the price falls by 10% after six months, the borrower has to pay ₹69,958, or pledge gold worth ₹1 lakh. The planner gets the same.

## Breaking a fixed deposit

**What a deposit grows to.** The planner counts a deposit in whole months, and leaves its interest in it until the end. For 6 months or less, interest is simple. In a longer deposit, it is added every quarter, and it is simple in a quarter that isn't over yet.

**What you get if you break it.** The bank pays interest for the months that are over. It takes its rate for that long, as it was on the day the deposit began, or the rate of the deposit if that is lower. Its penalty comes off that rate. Some banks, such as HDFC Bank, take the rate for that long even if it is higher. The page asks about that where it matters.

> **Example.** ₹8 lakh at 6.3% for 3 years comes to ₹9,65,010.33. After 18 months, it has grown to ₹8,78,640.01. For 18 months the bank's rate was 6.25%, and it takes 1 point off. So it pays ₹8,65,103.72.

**Tax.** Interest on deposits is taxed at your top rate, and the planner takes the tax off in the end. Interest you pay doesn't lower your tax.

**Moving to a new deposit.** The planner compares what the deposit pays in the end with what you have on the same day if you break it now, and put all you get into a new one. It also looks for the rate at which both come to the same, by halving the range.

> **Example.** At 6.5%, a new deposit comes to ₹9,52,953.12. After tax of 31.2%, you lose ₹8,295 by moving. The new one would have to pay 7.35%.

**Repaying a loan.** All that the bank pays goes into the loan before the next EMI. If the lender takes a charge for that, it comes out of the same money. A loan that is smaller than the deposit takes only what it needs. The rest goes on at the old rate, or goes into a new deposit if your bank breaks only all of it.

You pay the same EMI as before, so the loan ends sooner. If that is before the deposit was to end, the EMIs that you no longer owe go into new deposits. On the day the deposit was to end, the planner adds up what you have, and takes off the tax and what you still owe. It does the same for keeping the deposit and the loan, and compares the two.

It also looks for the lowest rate of the loan, to two decimals, at which repaying it leaves you with no less.

> **Example.** You owe ₹50 lakh for 20 years at 8.5%. If you keep the deposit, you owe ₹48,47,465 on the day it ends. If you repay the loan with it, you owe ₹38,65,162, and you gain ₹48,464 after tax. Repaying pays for a loan at 5.11% or more.

**Money you need for some months.** There are four ways to get it:

- **Borrow on the deposit.** The deposit goes on. The loan costs its rate and what the bank adds to that. Banks lend up to 90% of what you put in, and the loan has to end with the deposit.
- **Take out a part.** The bank breaks as much of the deposit as is needed. The rest goes on at the old rate.
- **Break all of it.** What you don't need goes into a new deposit for the months that are left.
- **Take a personal loan.** The deposit goes on. You pay a fee at the start, with GST.

You pay the money back in all four. A loan is repaid by EMI, or all at once with the interest that has joined it every month. If you broke the deposit, you put the same part of the money back every month, or all of it at once, into new deposits that end with the old one. If you can't pay it back, the planner counts as if you did on the day the deposit ends, because the money then comes out of the deposit.

What a way costs is how much less you have in the end than if somebody had lent you the money for nothing. If one way asks for less in some month than another, the rest of it is saved in a new deposit too. So all ways take the same from your income, and what is left in the end can be compared.

> **Example.** You need ₹3 lakh, and pay it back in 12 months. The bank adds 1 point for a loan on the deposit. A personal loan costs 12%, with a fee of 2% before GST.
>
> |                       | A month |   Costs |
> | --------------------- | ------: | ------: |
> | Borrow on the deposit | ₹26,000 | ₹12,522 |
> | Take out a part       | ₹25,000 | ₹10,643 |
> | Break all of it       | ₹25,000 | ₹16,061 |
> | Take a personal loan  | ₹26,655 | ₹28,303 |

**For how long borrowing is cheaper.** The planner works out the costs for one month, for two, and so on until the deposit ends. Borrowing is cheaper up to the last month before breaking the deposit costs less.

> **Example.** Here that is 6 months. If the bank breaks only all of the deposit, it is all 18 that are left.

## Loan insurance

Banks sell insurance that repays the loan if you die. It has one premium, which the bank lends you on top of the loan. The other way is a term plan of your own, with a premium every year. Each is compared with the same loan and no insurance at all, up to the month in which the loan ends. What is still owed is repaid then.

- **The bank's insurance** costs the premium and the interest on it, less what the insurer pays back.
- **Your own plan** costs a premium for every year that has started. If the bank asks a higher rate because you said no to its insurance, the extra interest counts too.

Both are added up in plain rupees. Paying the bank's premium from your savings costs as much as having it lent to you, because that money would have made the loan smaller.

The costs are worked out with EMIs that are not rounded. Rounding an EMI up by a few paise makes a long loan end sooner, and on a big loan that can hide what a small premium costs.

**What you get back.** If the loan ends before the insurance does, the insurer pays back a part of the premium, without its GST of 18%:

- HDFC Life pays 70%, and ICICI Prudential 70% or 60%, depending on the policy. That is multiplied by the share of the months that is left, and by the share of the loan that is still owed.
- SBI Life pays 50%, multiplied by the share of the months that is left. In the first year it pays nothing.

**What the insurance would pay.** The bank's pays what you still owe, for as long as it lasts. Your own plan's cover is as big as the loan was at first, and stays that big.

**What the bank could ask.** Every rupee of its premium costs you the same. What your own plan costs, divided by that, is the premium at which both ways cost the same. The page rounds it down to ₹100.

The bank has to count its premium in the [APR](#apr-and-flat-rates). The page shows the rate at which all the EMIs repay the loan without the premium.

> **Example.** On ₹50 lakh at 8.5% for 20 years, the bank asks ₹1,50,000 for its insurance. That makes the EMI ₹44,693 instead of ₹43,392, and the APR 8.91%. If the loan ends after 10 years, the premium has cost ₹1,11,199 of interest, and HDFC Life would pay back ₹31,141. In all, the insurance has cost ₹2.3 lakh, or ₹153 for every ₹100 of premium.
>
> A term plan of your own at ₹9,400 a year costs ₹94,000 by then. To match that, the bank could ask no more than ₹61,200. If you died, your own plan would repay the loan too, and leave your family ₹15 lakh.
>
> [moneykarma's example](https://moneykarma.com/blog/home-loan-insurance-mandatory-cost-term-plan/) is ₹60 lakh at 7.4% for 20 years, with a premium of ₹1,20,000 and no GST. They work out that it costs ₹2,30,253 over the whole loan. If the loan ends after eight years, ₹36,000 comes back by SBI Life's rule and ₹38,382 by HDFC Life's. The planner gets the same.

## Fixed or floating

The same loan is worked out at the floating rate and at the fixed one. What a rate costs is the interest you pay until the loan ends, plus what the lender takes for ending it early. What is still owed is repaid at that point, and is not a cost.

- **The floating rate** is reset every three months, which is the longest that a bank may wait. So it can move at the 4th EMI, at the 7th, and so on. When it does, the EMI is worked out again and the tenure stays. The rate never goes below zero.
- **The fixed rate** stays for as long as it is fixed. After that, this loan has the same rate as the other one, and a new EMI for what is still owed.
- **The charge for ending the loan** is a share of what is still owed, plus GST of 18%. It counts only if the loan ends while its rate is fixed. Once the last EMI of that time is paid, there is no charge.

As with [insurance](#loan-insurance), the costs are worked out with EMIs that are not rounded. Each cost is rounded to the paisa.

**When the fixed rate wins.** The page looks for the smallest rise of the floating rate, in hundredths of a point, with which the fixed rate costs no more. The rise comes at the 4th EMI, all at once, and stays. If the fixed rate is the lower one, the floating rate has to fall before it can win. The page then says how far. If even 100 points are not enough, or no fall is, it says which rate costs less whatever happens.

**Every month since 2004.** The page also begins the loan in every month since April 2004 for which the RBI's moves are known until the loan ends. The first EMI is paid in that month. From there, the floating rate moves by as many points as the repo rate did, at the first reset after the month the RBI moved it in. The two rates you typed stay as they are. Lenders asked for other rates in those years, so this shows what the RBI's moves would have done to your loan, and not what a loan cost then.

The months are also sorted by where the repo rate stood on the day before they began: within half a point of today's, below that, or above it.

> **Example.** A bank lends ₹50 lakh for 20 years at a floating rate of 8.5%, or at 9.25% fixed for five years. At the fixed rate the EMI is ₹45,794 instead of ₹43,392. If nothing changes, the fixed rate costs ₹1,87,216 more over the five years. It wins if the floating rate rises by 0.8 points or more. After a rise of one point, it saves ₹48,887.
>
> This loan could have begun in 214 months, from April 2004 to January 2022. The fixed rate would have won in 59 of them. The best was March 2010, just before 13 rises, when it would have saved ₹4.52 lakh. The worst was October 2008, just before six cuts, when it would have cost ₹7.51 lakh more. If the loan began with the repo rate under 5.5%, the fixed rate won 38 times of 45. If it began with a repo rate over 6.5%, it won twice in 91 times.
>
> If the loan ends after three years, ₹47,00,442 is still owed. The bank can take 2% of that, plus GST, which is ₹1,10,930.
>
> [realcostiq's example](https://realcostiq.com/in/blog/fixed-vs-floating-home-loan-india-2026-rate-hike-cycle/) is ₹75 lakh for 20 years, fixed at 8.9% or floating from 8.75%. They work out that the fixed rate costs ₹31,64,331 of interest in five years. The floating rate costs ₹31,08,185 if it stays, and ₹32,87,691 if it rises by a quarter of a point every year. The planner gets the same.

## Homes under construction

The bank releases the loan in stages, and interest runs only on what it has released. Any share you leave out is released when you get the home.

- **Interest only** pays each month's interest until you get the home. Full EMIs start the month after.
- **Full EMI** pays the EMI for the whole loan from the first month. Early on, much of it repays the loan, because interest is still low.

## What you can afford

The largest EMI is a share of your income, less the EMIs you already pay. That gives the loan your income can carry.

Your savings must cover the down payment and the stamp duty. With savings $S$, duty $d$ and a lending ceiling of $c$ of the price, the loan can't be more than

$$\frac{c \, S}{1 + d - c}$$

The ceiling depends on the size of the loan: 90% up to ₹30 lakh, 80% up to ₹75 lakh and 75% above that. So each band is worked out in turn, and an answer only counts inside its own band. Stamp duty can't be borrowed. The RBI makes an exception for homes of up to ₹10 lakh, which the planner leaves out.

## Rent or buy

Two households start with the same money and spend the same every month.

- The **buyer** pays the down payment and stamp duty, then the EMI and the upkeep.
- The **renter** invests that first sum, then pays the rent.

Each month, whoever has the smaller bill invests the difference. Rent and upkeep go up once a year, by the same percentage. Home prices and savings grow at yearly rates, with a month's growth as in [Prepay or invest](#prepay-or-invest).

At the end of a year the buyer could sell. The money left is the price, less the selling cost, the tax on the profit and the rest of the loan, plus anything invested. The profit is the price less the selling cost, the price paid and the stamp duty.

The lead of buying is therefore

> rise in the home's price − loan interest − upkeep − stamp duty − selling cost − tax + rent paid + growth on the buyer's savings − growth on the renter's savings

which is what the table "Where the difference comes from" shows. "What it takes for buying to win" changes one figure at a time, the price growth or the rent, until the lead is zero.

> **Example.** An ₹80 lakh home with ₹20 lakh down, at 8.5% for 20 years, 7% duty and ₹4,000 of upkeep, or the same home at a rent of ₹25,000. Prices, rent and upkeep rise 5% a year, savings grow 7%, selling costs 2%, and the profit is taxed at 13%. After 10 years the buyer has ₹80.24 lakh and the renter ₹95.45 lakh. Buying would win if prices rose by 6.4% a year.

## Home loan subsidy

The government pays part of the home loan of a family that buys or builds its first pucca house. This is the Interest Subsidy Scheme of PMAY-U 2.0, and its [guidelines](https://pmay-urban.gov.in/uploads/guidelines/Operational-Guidelines-of-PMAY-U-2.pdf) set the rules. The numbers in brackets are their paragraphs.

**Who can get it.** The family earns ₹9 lakh a year or less (5.4.2). The loan is ₹25 lakh or less, the home costs ₹35 lakh or less, and its carpet area is 120 square metres or less (5.4.4). The loan runs for more than five years (5.4.3). Nobody in the family owns a pucca house anywhere in India (3.1), or got one from a government scheme in the last 20 years (3.2).

**How much.** Five yearly payments of ₹36,000, which is ₹1,80,000, on a loan of ₹8 lakh or more over 12 years or more. A smaller or a shorter loan gets less, "pro rata". The planner takes that at its word. With $P$ in lakh and no more than 8, and $n$ in months and no more than 144, each payment is

$$₹36,000 \times \frac{P}{8} \times \frac{n}{144}$$

without the paise.

For a smaller loan, no other reading is possible. For a shorter one there is, because the scheme found its ceiling in another way: it takes the interest at 4% on ₹8 lakh over 12 years, and discounts each month's part to the first day at 8.5% a year. That is worth ₹1,50,240, which the scheme rounds to ₹1.5 lakh. It then pays 1.2 times as much, because it pays over five years. The same sum over 10 years would give ₹31,302 a payment, and not ₹30,000. The page counts on the lower figure and shows both.

**When.** You choose the EMI with which the first payment comes. The others follow every 12 EMIs. Each comes off what you owe, right after that EMI. It only comes if you then owe more than half of what you borrowed (5.4.10). If you don't, it is lost, and so are the ones after it.

**What it does.** Either the EMI is worked out again for the months that are left, or it stays and the loan ends sooner, as with a [prepayment](#prepayments-and-emi-increases). What you pay less in all is the subsidy and the interest it saves.

**Five years.** If the loan closes before its 60th EMI, the government takes back all that it paid. The five years start when the lender first pays out (4.10), which is a month before the first EMI.

**Prepaying.** What you prepay goes in with every 12th EMI and ends the loan sooner. If a payment comes with the same EMI, yours goes first. The page looks for the most you can prepay a year, in steps of ₹1,000, and still get as much as without prepaying.

If you want to prepay more than that, it compares two ways. One prepays all of it and loses a part of the subsidy. The other prepays only what is safe, keeps the rest in the bank, and adds it to the loan after five years, or after the last payment if that comes later. Both spend the same every month. The page gives the yearly return on savings, after tax, at which both then owe the same. If the bank pays more than that, waiting is better.

> **Example.** ₹20 lakh at 8.5% for 20 years, with the first payment after 6 months:
>
> |                | Without it | EMI goes down |  EMI stays |
> | -------------- | ---------: | ------------: | ---------: |
> | EMI at the end |    ₹17,357 |       ₹15,702 |    ₹17,357 |
> | Months         |        240 |           240 |        201 |
> | Interest       | ₹21,65,345 |    ₹19,98,752 | ₹16,52,027 |
> | You pay in all | ₹41,65,345 |    ₹38,18,752 | ₹34,72,027 |
>
> You can prepay ₹1,39,000 a year and still get every payment, or ₹1,28,000 if the EMI stays. If you prepay ₹2 lakh a year, the 5th payment is lost, because by then you owe only 35.68% of the loan. Prepaying ₹1,39,000 and keeping the rest in the bank is better if it earns more than 3.37% a year after tax.
>
> A short loan is down to half before the payments are over. On ₹8 lakh for 6 years, only 3 of the 5 payments of ₹18,000 come. On ₹8 lakh for 10 years, all five come if the EMI goes down, and four if it stays.
>
> [emiformula](https://emiformula.com/guides/pmay-subsidy-guide.html) works out the ₹20 lakh loan with a payment after every year and an EMI that stays. It closes after 202 months, and ₹4,88,200 of interest is saved. The planner gets 202 months and ₹4,88,124, because it rounds the EMI up. [Can Fin Homes](https://www.canfinhomes.com/websitedocuments/ef04e2ed-6273-45f8-8bae-35e60bb42a37.pdf), a lender, does the same at 9.05%. It saves about ₹1.73 lakh of interest if the EMI goes down, or ₹5.43 lakh if it stays, and the loan then ends after 16 years 8 months. The planner agrees.
>
> The older scheme, which ended in 2022, paid the value of the interest on the first day, all at once. The same sum, over 20 years at a discount of 9%, gives the most that it paid: ₹2,67,280 for 6.5% on ₹6 lakh, ₹2,35,068 for 4% on ₹9 lakh, and ₹2,30,156 for 3% on ₹12 lakh. [IDBI Bank lists](https://www.idbi.bank.in/home-loan-pmay-clss.aspx) the same amounts, to the rupee.

## Overdraft home loans

Some home loans, such as SBI's MaxGain, are an overdraft. You can park savings in the loan and take them out again. The bank charges interest on what you owe less what is parked, and in return the rate can be a little higher than for an ordinary home loan.

Three households have the same loan and the same savings. They also spend the same every month: the higher of the two EMIs, and what you add.

- **Savings in the bank.** An ordinary loan. The savings grow in the bank, and what the EMI leaves over is added to them.
- **Overdraft loan.** The savings are parked in it, and so is everything that is added, until they cover all that is owed. More would save nothing, so the rest goes to the bank.
- **Prepay.** An ordinary loan, prepaid with the savings, except for what you want to keep in the bank. What the EMI leaves over prepays it too.

What counts is the money that each could take out, less what it owes. With an overdraft loan, what you owe falls as if nothing had been parked. What you can take out is what you parked, and the interest it saved. Everything happens once a month, together with the EMI. Savings grow each month at the rate that adds up to their yearly growth.

**To pay for itself**, the overdraft loan has to hold a share of what you owe. With $r$ the rate of the ordinary loan, $q$ the rate of the overdraft loan, and $s$ twelve times the monthly growth of savings, that is at least

$$\frac{q - r}{q - s}$$

because everything you owe costs $q - r$ more, and what is parked saves $q$ instead of earning $s$.

**Prepaying** an ordinary loan saves interest too, at the lower rate, but you can't take that money out again. So a dearer overdraft loan only wins if you want to keep enough money within reach. The planner looks for the least you would have to keep in the bank, in whole rupees, by halving the range.

> **Example.** You owe ₹50 lakh for 20 years, at 8% or as an overdraft at 8.5%. You have ₹5 lakh, and can add ₹10,000 a month. In the bank it earns 4.5% after tax. The EMIs are ₹41,823 and ₹43,392. After 10 years:
>
> | Way                                   |     You owe | You can take out | Better off by |
> | ------------------------------------- | ----------: | ---------------: | ------------: |
> | Savings in the bank                   | ₹34.47 lakh |      ₹25.17 lakh |               |
> | Overdraft loan                        |    ₹35 lakh |      ₹30.48 lakh |    ₹4.78 lakh |
> | Prepay, with ₹2 lakh kept in the bank |  ₹6.64 lakh |       ₹3.11 lakh |    ₹5.76 lakh |
>
> The overdraft loan pays for itself while it holds at least 12.2% of what you owe, which is ₹6.11 lakh on the first day. It beats prepaying only if you want to keep more than ₹3.47 lakh in the bank.
>
> The finance site butter.money [works out](https://butter.money/blog/posts/home-loan-overdraft-how-it-works-who-it-suits-and-what-to-ask-first/) ₹80 lakh for 20 years, at 7.75% or as an overdraft at 8.15%, with ₹5 lakh of savings and ₹15,000 a month. After 10 years, the three owe ₹21.1 lakh, ₹16.47 lakh and ₹13.25 lakh more than they have. The planner gets the same.

## Tax

The tax saved is the tax due without the loan, less the tax due with it. It is worked out for each owner and each financial year, April to March.

**A home you live in.** In the old regime, interest up to ₹2 lakh a year and principal up to ₹1.5 lakh come off your income. The principal limit is shared with other savings such as EPF, PPF and life insurance. In the new regime there is nothing to claim.

**A rented-out home.** 30% of the rent, after municipal tax, is never taxed. Interest comes off the rest. In the old regime, up to ₹2 lakh of interest beyond the rent can come off other income, and the remainder can be used against rent for the next eight years. In the new regime, interest can only cancel the rent, and what is left over can't be used in later years.

**Before the home is ready.** Interest paid in the financial years before the one in which the home is completed is claimed in five equal parts, starting in that year. The parts share the ₹2 lakh limit, which falls to ₹30,000 if the home took more than five years. Principal repaid in those earlier years can't be claimed.
