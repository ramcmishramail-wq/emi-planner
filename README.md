# EMI Planner

A loan planner for Indian borrowers. It answers the questions a plain EMI calculator doesn't: what a prepayment really saves, what happens when the rate moves, whether the bank charged the rate it agreed to, which offer is cheaper once fees are counted, which debt to clear first, and whether to buy at all.

**[Open the planner](https://ramcmishramail-wq.github.io/emi-planner/)**

It runs entirely in the browser. There is no server, no account and no tracking, and it keeps working offline.

![The planner showing a ₹50 lakh loan with a yearly prepayment](docs/plan.png)

## What it does

If you have a loan:

- **[Plan](https://ramcmishramail-wq.github.io/emi-planner/).** Interest and time saved by one-off, monthly or yearly prepayments, or by raising the EMI each year. Start from the time left or from the EMI you pay. Add rate changes, or replay the RBI's real ones, such as the 13 rises of 2010 to 2011, to see how high the EMI would go. Find the extra payment that finishes the loan by a date, weigh prepaying against investing, keep up to four plans to compare, and download the full schedule.
- **[Check statement](https://ramcmishramail-wq.github.io/emi-planner/?tool=check).** Open the loan statement your bank sent as a PDF, with its password if it has one, or as an Excel or CSV file. The planner works out the rate behind each month's interest and compares it with the repo rate plus your margin. If you were charged too much, it adds that up and writes the message to your bank.
- **[Switch lender](https://ramcmishramail-wq.github.io/emi-planner/?tool=switch).** The net saving from a balance transfer and the month it pays for itself. It warns you when a smaller EMI costs more in the end.
- **[Clear debts](https://ramcmishramail-wq.github.io/emi-planner/?tool=debts).** How soon you can be free of several debts by paying the highest rate first, against starting with the smallest or paying only the usual amounts.

If you are taking a loan:

- **[Compare loans](https://ramcmishramail-wq.github.io/emi-planner/?tool=compare).** The APR of up to four offers, with fees and GST included. Flat rates are converted, so a "7.5% flat" loan shows up as the 13.5% loan it is.
- **[No-cost EMI](https://ramcmishramail-wq.github.io/emi-planner/?tool=no-cost).** What a "no-cost" offer really costs once you count the cash discount you give up, GST on the hidden interest and the fee, shown as an APR.

If you want a home:

- **[Afford a home](https://ramcmishramail-wq.github.io/emi-planner/?tool=afford).** The highest price your income and savings can both reach, within the lending ceilings for each loan size.
- **[Rent or buy](https://ramcmishramail-wq.github.io/emi-planner/?tool=rent).** Where each choice leaves you, year by year, and how fast home prices would have to rise for buying to win.
- **[Home being built](https://ramcmishramail-wq.github.io/emi-planner/?tool=build).** A loan the bank releases in stages: interest only until you get the home, or full EMIs from the start.

![A statement check that found a rate cut passed on five months late](docs/check-statement.png)

![Rent or buy, with the year in which buying pulls ahead](docs/rent-or-buy.png)

Tax savings cover both regimes, homes you live in or rent out, two co-owners, and interest paid during construction.

Amounts can be typed as `50,00,000`, `50 lakh`, `1.2cr` or `Rs. 50,000/-`. Plans are saved in your browser. A statement is not: it is forgotten when you close the page. "Copy link" puts your figures in the link after the `#`, a part that browsers don't send to the web server, but anyone who has the link can read them.

## Run it

You need Node.js 22 or newer.

```sh
npm install
npm run dev
```

| Command                 | What it does                                                     |
| ----------------------- | ---------------------------------------------------------------- |
| `npm run build`         | Type-checks, then builds a static site into `dist/`              |
| `npm test`              | Engine and state tests                                           |
| `npm run test:coverage` | The same, with coverage limits                                   |
| `npm run test:e2e`      | Browser tests. Run `npx playwright install chromium` once first. |
| `npm run lint`          | ESLint                                                           |

## How the numbers work

[**docs/method.md**](docs/method.md) has every rule and formula with worked examples. The main choices:

- **Whole paise.** The engine never adds up fractions of a paisa, so the principal column always equals the loan exactly.
- **EMI.** Interest is charged monthly on the reducing balance at a twelfth of the yearly rate. The EMI is rounded up to the next rupee and the last instalment is trimmed to fit.
- **Rate rises.** If keeping the EMI would push the loan past 30 years, or never repay it, the EMI goes up just enough to close the loan in time. The balance never grows.
- **APR.** The monthly internal rate of return on the amount received after fees, times 12, as in the RBI's Key Facts Statement.
- **Fair comparisons.** Prepay or invest, and rent or buy, both compare two people who spend the same amount every month, so the money each ends up with can be compared directly.

## Checks

- The engine reproduces the RBI's own worked example: ₹20,000 at 15% for 24 months with ₹400 of fees gives a ₹970 EMI and a 17.07% APR.
- A [second program](tests/reference/reference.py), written separately in Python with exact fractions, works out 609 cases across every tool, tax and statements included. Of these, 330 are random and 279 are unusual on purpose: 0% interest, a single month, 40 years, ₹100 crore, debts that can never be cleared. The planner must match each one to within a paisa.
- Every figure quoted in the method document is recalculated by a test.
- Property tests build hundreds of random loans, debts and construction plans. Each must close at zero, on time, with every row balancing.
- Browser tests run on desktop and phone sizes, in light and dark mode, with an automated accessibility scan of every tool. One checks that the page contacts no other site, and one that it opens offline.
- Those tests also open statements as banks send them: a PDF printed on the spot with dates and descriptions broken over several lines, one locked with a password, and an Excel workbook.
- The live site is published only after every test passes, from the same files that were tested.

## Rules it relies on

Checked in December 2026, against the text of the rule wherever it is public. Rules change, so check them before you act.

| Rule                                                                                                                                     | Source                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No prepayment charge on a floating-rate loan to an individual, unless it is for business                                                 | RBI directions on fair conduct for [banks](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13140), paragraphs 352 and 353, and for [finance companies](https://www.rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12942), paragraphs 33 and 34                                                                                                                                            |
| When a floating rate resets, a choice of a higher EMI, a longer tenure or both. The balance may not grow                                 | The same directions, paragraphs 349 and 31                                                                                                                                                                                                                                                                                                                                                             |
| No interest on penalties since 2024                                                                                                      | The same directions, paragraphs 351 and 30                                                                                                                                                                                                                                                                                                                                                             |
| Property papers back within 30 days of the last payment, or ₹5,000 for each day of delay                                                 | The same directions, paragraphs 354 to 358 and 35 to 39, and the [circular](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12535) they come from                                                                                                                                                                                                                                              |
| APR and Key Facts Statement                                                                                                              | The same directions, paragraphs 348 and 29, with a [worked example](https://www.rbi.org.in/hindi1/Upload/content/PDFs/KFS15042024_AN2.pdf) (Hindi edition)                                                                                                                                                                                                                                             |
| Interest only for the days the money is owed                                                                                             | [RBI circular on fair practices in charging interest](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12678&Mode=0)                                                                                                                                                                                                                                                                            |
| Repo rate changes since March 2010                                                                                                       | RBI: [Handbook of Statistics](https://rbi.org.in/Scripts/PublicationsView.aspx?id=23217) to February 2025, [Annual Report](https://rbi.org.in/scripts/AnnualReportPublications.aspx?Id=1473) for the rest of 2025, and for 2026 the [October](https://rbi.org.in/Scripts/BS_ViewBulletin.aspx?Id=24511) and [December](https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=64116) policies |
| New floating-rate home loans from banks follow an outside benchmark, reset at least every three months                                   | [RBI directions on interest rates, 2025](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13149), paragraphs 25 and 38. The rule began in [October 2019](https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=11677).                                                                                                                                                                        |
| Interest is added once a month. Some banks count it by the day, over 365 or 366 days                                                     | Paragraph 6 of the same directions, and [IDFC FIRST Bank's loan agreement](https://www.idfcfirst.bank.in/content/dam/idfcfirstbank/pdf/HL-Loan-Agreement-AppForm.pdf)                                                                                                                                                                                                                                  |
| Free complaints about a bank if it has not answered in 30 days, for the next 90 days, and where to go about a housing finance company    | [RBI Ombudsman](https://www.rbi.org.in/Scripts/FS_FAQs.aspx?Id=153) and [National Housing Bank](https://www.nhb.org.in/grievance-redressal-officer/)                                                                                                                                                                                                                                                   |
| Home loans of up to 90%, 80% or 75% of the price                                                                                         | RBI directions on lending for [banks](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13156), paragraphs 111 and 113, for [housing finance companies](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12939), paragraph 58, and for [regional rural banks](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13053), paragraph 98                                    |
| 18% GST on fees and on the interest of a credit card EMI. Other interest has none                                                        | [GST circular 218](https://gstcouncil.gov.in/sites/default/files/2024-09/circular-no-218-12-2024.pdf) and [HDFC Bank's EMI terms](https://www.hdfc.bank.in/easyemi/credit-card)                                                                                                                                                                                                                        |
| Interest hidden by a shop discount                                                                                                       | [ClearTax](https://cleartax.in/s/gst-on-no-cost-emi)                                                                                                                                                                                                                                                                                                                                                   |
| ₹2 lakh of interest on a home you live in, ₹30,000 if it is completed late, and the five-year instalments                                | Income-tax Act, 2025, [section 22](https://www.incometaxindia.gov.in/w/section-22-218)                                                                                                                                                                                                                                                                                                                 |
| Rented-out homes: municipal tax and 30% off the rent, ₹2 lakh of loss against other income, and the rest carried forward for eight years | [Sections 21](https://www.incometaxindia.gov.in/w/section-21-203), [22](https://www.incometaxindia.gov.in/w/section-22-218), [109](https://www.incometaxindia.gov.in/w/section-109-102) and [110](https://www.incometaxindia.gov.in/w/section-110-102)                                                                                                                                                 |
| Each co-owner has limits of their own                                                                                                    | [Section 24](https://www.incometaxindia.gov.in/w/section-24-214)                                                                                                                                                                                                                                                                                                                                       |
| ₹1.5 lakh of principal, shared with other savings, in the old regime only                                                                | [Section 123](https://www.incometaxindia.gov.in/w/section-123-96) and [Schedule XV](https://www.incometaxindia.gov.in/w/schedule-xv-2)                                                                                                                                                                                                                                                                 |
| New regime: nothing for a home you live in, and a loss from a rented one can't be used against other income or in later years            | [Section 202](https://www.incometaxindia.gov.in/w/section-202-78) and the [filing guide](https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1)                                                                                                                                                                                                                                |
| 12.5% tax on the profit from a home, and none if it goes into another home in time                                                       | [Section 197](https://www.incometaxindia.gov.in/w/section-197-78) and [section 82](https://www.incometaxindia.gov.in/w/section-82-59)                                                                                                                                                                                                                                                                  |
| Home prices: the all-India index went from 100 in 2022-23 to 120.5 in July to September 2026                                             | [RBI press release](https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=64079)                                                                                                                                                                                                                                                                                                             |

## What it leaves out

- Daily interest when planning. Some lenders count by the day, so their figures can differ by a small amount. Check statement handles both.
- Statements that are scans or photos, which have no text to read, and Excel files in the format used before 2007.
- How much of a repo rate change a lender really passes on. The replay assumes all of it.
- GST on credit card interest, late fees and penalties.
- Older deductions for first homes, the ₹30,000 limit on interest for a loan spent on repairs, and taking back deductions if a home is sold within five years.
- Homes let for less than the usual rent, which are taxed as if they earned it.
- Rent deposits, and tax breaks for rent or a home loan when comparing renting with buying.
- Lenders that set the EMI on the released part of a construction loan instead of the whole loan.

It is a planning aid, not financial advice.

## Layout

```
src/engine   Loan maths. Plain TypeScript with no dependencies and no UI imports.
src/files    Turns a statement file into text: PDF, Excel, CSV or a table from a web page.
src/state    What the user typed: checking, saving, sharing, formatting.
src/ui       React components, SVG charts, styles.
docs         The method, with worked examples.
public       App icon and the service worker that makes it work offline.
tests        Unit and property tests, and the separate Python check.
e2e          Playwright tests.
```

See [CHANGELOG.md](CHANGELOG.md) for what changed between versions.

## License

[MIT](LICENSE). PDFs are read with Mozilla's [pdf.js](https://mozilla.github.io/pdf.js/), which has the Apache 2.0 licence.
