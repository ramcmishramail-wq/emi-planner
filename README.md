# EMI Planner

A loan planner for Indian borrowers. It answers the questions a plain EMI calculator doesn't: what a prepayment really saves, what happens when the rate moves, which offer is cheaper once fees are counted, and which debt to clear first.

**[Open the planner](https://ramcmishramail-wq.github.io/emi-planner/)**

It runs entirely in the browser. There is no server, no account and no tracking, and it keeps working offline.

![The planner showing a ₹50 lakh loan with a yearly prepayment](docs/plan.png)

## What it does

- **Plan.** Interest and time saved by one-off, monthly or yearly prepayments, or by raising the EMI each year. Add rate changes, find the extra payment that finishes the loan by a date, weigh prepaying against investing, and download the full schedule.
- **Compare loans.** The APR of up to four offers, with fees and GST included. Flat rates are converted, so a "7.5% flat" loan shows up as the 13.5% loan it is.
- **Switch lender.** The net saving from a balance transfer and the month it pays for itself. It warns you when a smaller EMI costs more in the end.
- **Clear debts.** How soon you can be free of several debts by paying the highest rate first, against starting with the smallest or paying only the usual amounts.
- **Under construction.** A loan the bank releases in stages: interest only until you get the home, or full EMIs from the start.
- **Afford a home.** The highest price your income and savings can both reach, within the lending ceilings for each loan size.

Tax savings cover both regimes, homes you live in or rent out, two co-owners, and interest paid during construction.

Amounts can be typed as `50,00,000`, `50 lakh` or `1.2cr`. Plans are saved in your browser. "Copy link" puts your figures in the link after the `#`, a part that browsers don't send to the web server, but anyone who has the link can read them.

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

- **Whole paise.** The engine never adds up fractions of a paisa, so the principal column always equals the loan exactly.
- **EMI.** Interest is charged monthly on the reducing balance at a twelfth of the yearly rate. The EMI is rounded up to the next rupee and the last instalment is trimmed to fit.
- **Order within a month.** Rate change, yearly EMI increase, interest, EMI, then prepayment.
- **Rate rises.** If keeping the EMI would push the loan past 30 years, or never repay it, the EMI goes up just enough to close the loan in time. The balance never grows.
- **Savings.** A plan is compared with the same loan, including the same rate changes, with nothing extra paid.
- **APR.** The monthly internal rate of return on the amount received after fees, times 12, as in the RBI's Key Facts Statement.
- **Prepay or invest.** Both routes spend the same amount each month until the original closing date, so the two final amounts are directly comparable.
- **Debts.** The monthly budget stays the same as debts close, so a freed-up payment moves to the next debt.
- **Construction.** Interest runs only on what the bank has released. "Full EMI" is the EMI on the whole loan, paid from the first month.

## Checks

- The engine reproduces the RBI's own worked example: ₹20,000 at 15% for 24 months with ₹400 of fees gives a ₹970 EMI and a 17.07% APR.
- Property tests build hundreds of random loans, debts and construction plans. Each must close at zero, on time, with every row balancing.
- Browser tests run on desktop and phone sizes, in light and dark mode, with an automated accessibility scan of every tab. One checks that the page contacts no other site, and one that it opens offline.
- The live site is published only after every test passes, from the same files that were tested.

## Rules it relies on

Checked in December 2026. Rules change, so check them before you act.

| Rule                                                                                                      | Source                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No prepayment charge on floating-rate, non-business loans to individuals from 1 January 2026              | [RBI pre-payment charges directions](https://www.rbi.org.in/scripts/bs_circularindexdisplay.aspx?Id=12878)                                                                                   |
| Choice of a higher EMI, a longer tenure or both when a floating rate resets                               | [RBI circular on floating rate resets](https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=12529&Mode=0)                                                                                 |
| APR and Key Facts Statement                                                                               | [RBI circular](https://www.rbi.org.in/Scripts/FS_Notification.aspx?Id=12663) and its [worked example](https://www.rbi.org.in/hindi1/Upload/content/PDFs/KFS15042024_AN2.pdf) (Hindi edition) |
| Home loan ceilings of 90%, 80% and 75%                                                                    | [Summary by Ujjivan Small Finance Bank](https://ujjivansfb.bank.in/banking-blogs/home-loan/rbi-home-loan-guidelines-repo-rate-ltv). Not checked against the RBI text for commercial banks.   |
| ₹2 lakh of interest on a home you live in, ₹30,000 if it is completed late, and the five-year instalments | [Income-tax Act, 2025, section 22](https://www.incometaxindia.gov.in/w/section-22-218)                                                                                                       |
| Rented-out homes: 30% deduction, ₹2 lakh loss set-off, eight-year carry forward, co-owners                | [Taxmann on house property income](https://www.taxmann.com/post/blog/income-from-house-property-income-tax-act-2025)                                                                         |
| No loss from house property against other income in the new regime                                        | [Income-tax Act, 2025, section 202](https://www.incometaxindia.gov.in/w/section-202-78)                                                                                                      |
| ₹1.5 lakh of principal, old regime only                                                                   | [ClearTax summary](https://cleartax.in/s/home-loan-tax-benefit) of section 123                                                                                                               |

## What it leaves out

- Daily interest. Some lenders charge by the day, so their figures can differ by a small amount.
- The date a bank actually passes on a repo rate change.
- GST on credit card interest, late fees and penalties.
- Older deductions for first homes, and the tax effect of selling a home within five years.
- Lenders that set the EMI on the released part of a construction loan instead of the whole loan.

It is a planning aid, not financial advice.

## Layout

```
src/engine   Loan maths. Plain TypeScript with no dependencies and no UI imports.
src/state    What the user typed: checking, saving, sharing, formatting.
src/ui       React components, SVG charts, styles.
public       App icon and the service worker that makes it work offline.
tests        Unit and property tests.
e2e          Playwright tests.
```

See [CHANGELOG.md](CHANGELOG.md) for what changed between versions.

## License

[MIT](LICENSE)
