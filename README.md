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

Amounts can be typed as `50,00,000`, `50 lakh` or `1.2cr`. Plans are saved in your browser. A statement is not: it is forgotten when you close the page. "Copy link" puts your figures in the link after the `#`, a part that browsers don't send to the web server, but anyone who has the link can read them.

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
- A [second program](tests/reference/reference.py), written separately in Python with exact fractions, works out 330 random cases across every tool, tax and statements included. The planner must match each one to within a paisa.
- Every figure quoted in the method document is recalculated by a test.
- Property tests build hundreds of random loans, debts and construction plans. Each must close at zero, on time, with every row balancing.
- Browser tests run on desktop and phone sizes, in light and dark mode, with an automated accessibility scan of every tool. One checks that the page contacts no other site, and one that it opens offline.
- Those tests also open statements as banks send them: a PDF printed on the spot with dates and descriptions broken over several lines, one locked with a password, and an Excel workbook.
- The live site is published only after every test passes, from the same files that were tested.

## Rules it relies on

Checked in December 2026. Rules change, so check them before you act.

| Rule                                                                                                      | Source                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No prepayment charge on floating-rate, non-business loans to individuals from 1 January 2026              | [RBI pre-payment charges directions](https://www.rbi.org.in/scripts/bs_circularindexdisplay.aspx?Id=12878)                                                                                                                      |
| Choice of a higher EMI, a longer tenure or both when a floating rate resets                               | [RBI circular on floating rate resets](https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=12529&Mode=0)                                                                                                                    |
| Repo rate changes since March 2010                                                                        | [krore.in](https://krore.in/blog/repo-rate-history-india-every-rbi-change-since-2001-tested), compared with [helloaccounting.in](https://helloaccounting.in/rbi-rates/repo-rate-history)                                        |
| New floating-rate home loans from banks follow an outside benchmark, reset at least every three months    | [RBI directions on interest rates, 2025](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13149), paragraphs 25 and 38. The rule began in [October 2019](https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=11677). |
| Interest is added once a month. Some banks count it by the day, over 365 or 366 days                      | Paragraph 6 of the same directions, and [IDFC FIRST Bank's loan agreement](https://www.idfcfirst.bank.in/content/dam/idfcfirstbank/pdf/HL-Loan-Agreement-AppForm.pdf)                                                           |
| No interest on penalties since 2024                                                                       | [RBI circular on penal charges](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12527)                                                                                                                                  |
| Free complaints about a bank after 30 days, and where to go about a housing finance company               | [RBI Ombudsman](https://www.rbi.org.in/Scripts/FS_FAQs.aspx?Id=153) and [National Housing Bank](https://www.nhb.org.in/grievance-redressal-officer/)                                                                            |
| 18% GST on the interest and the fee of a credit card EMI, and interest hidden by a shop discount          | [HDFC Bank's EMI terms](https://www.hdfc.bank.in/easyemi/credit-card) and [ClearTax](https://cleartax.in/s/gst-on-no-cost-emi)                                                                                                  |
| APR and Key Facts Statement                                                                               | [RBI circular](https://www.rbi.org.in/Scripts/FS_Notification.aspx?Id=12663) and its [worked example](https://www.rbi.org.in/hindi1/Upload/content/PDFs/KFS15042024_AN2.pdf) (Hindi edition)                                    |
| Home loan ceilings of 90%, 80% and 75%                                                                    | [Summary by Ujjivan Small Finance Bank](https://ujjivansfb.bank.in/banking-blogs/home-loan/rbi-home-loan-guidelines-repo-rate-ltv). Not checked against the RBI text for commercial banks.                                      |
| ₹2 lakh of interest on a home you live in, ₹30,000 if it is completed late, and the five-year instalments | [Income-tax Act, 2025, section 22](https://www.incometaxindia.gov.in/w/section-22-218)                                                                                                                                          |
| Rented-out homes: 30% deduction, ₹2 lakh loss set-off, eight-year carry forward, co-owners                | [Taxmann on house property income](https://www.taxmann.com/post/blog/income-from-house-property-income-tax-act-2025)                                                                                                            |
| No loss from house property against other income in the new regime                                        | [Income-tax Act, 2025, section 202](https://www.incometaxindia.gov.in/w/section-202-78)                                                                                                                                         |
| 12.5% tax on the profit from a home, and none if it goes into another home in time                        | Income-tax Act, 2025, [section 197](https://www.incometaxindia.gov.in/w/section-197-78) and [section 82](https://www.incometaxindia.gov.in/w/section-82-59)                                                                     |
| Home prices: the all-India index went from 100 in 2022-23 to 120.5 in July to September 2026              | [RBI press release](https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=64079)                                                                                                                                      |
| ₹1.5 lakh of principal, old regime only                                                                   | [ClearTax summary](https://cleartax.in/s/home-loan-tax-benefit) of section 123                                                                                                                                                  |

## What it leaves out

- Daily interest when planning. Some lenders count by the day, so their figures can differ by a small amount. Check statement handles both.
- Statements that are scans or photos, which have no text to read, and Excel files in the format used before 2007.
- How much of a repo rate change a lender really passes on. The replay assumes all of it.
- GST on credit card interest, late fees and penalties.
- Older deductions for first homes, and taking back deductions if a home is sold within five years.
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
