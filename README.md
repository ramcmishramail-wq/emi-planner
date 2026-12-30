# EMI Planner

A loan planner for Indian borrowers. It answers the questions a plain EMI calculator doesn't: what a prepayment really saves, what happens when the rate moves, which offer is cheaper once fees are counted, and whether switching lender pays off.

It runs entirely in the browser. There is no server, no account and no tracking.

![The planner showing a ₹50 lakh loan with a yearly prepayment](docs/plan.png)

## What it does

| Tool              | What you learn                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Plan**          | Interest and time saved by one-off, monthly or yearly prepayments and by raising the EMI each year. Rate changes, prepay or invest, old-regime tax savings, and a full schedule you can download. |
| **Compare loans** | The APR of up to four offers, with fees and GST included. Flat rates are converted, so a "7.5% flat" loan shows up as the 13.5% loan it is.                                                       |
| **Switch lender** | The net saving from a balance transfer and the month it pays for itself. It warns you when a smaller EMI costs more in the end.                                                                   |
| **Afford a home** | The highest price your income and savings can both reach, within the lending ceilings for each loan size.                                                                                         |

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

## Checks

- The engine reproduces the RBI's own worked example: ₹20,000 at 15% for 24 months with ₹400 of fees gives a ₹970 EMI and a 17.07% APR.
- Property tests build hundreds of random loans with random rate changes and prepayments. Each must close at zero, on time, with every row balancing.
- Browser tests run on desktop and phone sizes, in light and dark mode, with an automated accessibility scan of every tab.

## Rules it relies on

Checked in December 2026. Rules change, so check them before you act.

| Rule                                                                                         | Source                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No prepayment charge on floating-rate, non-business loans to individuals from 1 January 2026 | [RBI pre-payment charges directions](https://www.rbi.org.in/scripts/bs_circularindexdisplay.aspx?Id=12878)                                                                                   |
| Choice of a higher EMI, a longer tenure or both when a floating rate resets                  | [RBI circular on floating rate resets](https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=12529&Mode=0)                                                                                 |
| APR and Key Facts Statement                                                                  | [RBI circular](https://www.rbi.org.in/Scripts/FS_Notification.aspx?Id=12663) and its [worked example](https://www.rbi.org.in/hindi1/Upload/content/PDFs/KFS15042024_AN2.pdf) (Hindi edition) |
| Home loan ceilings of 90%, 80% and 75%                                                       | [Summary by Ujjivan Small Finance Bank](https://ujjivansfb.bank.in/banking-blogs/home-loan/rbi-home-loan-guidelines-repo-rate-ltv). Not checked against the RBI text for commercial banks.   |
| ₹2 lakh interest deduction on a self-occupied home                                           | [Income-tax Act, 2025, section 22](https://www.incometaxindia.gov.in/w/section-22-218)                                                                                                       |
| ₹1.5 lakh principal deduction, old regime only                                               | [ClearTax summary](https://cleartax.in/s/home-loan-tax-benefit) of section 123                                                                                                               |

## What it leaves out

- Daily interest. Some lenders charge by the day, so their figures can differ by a small amount.
- Under-construction homes, let-out property, joint-owner tax claims and older first-home deductions.
- The date a bank actually passes on a repo rate change.

It is a planning aid, not financial advice.

## Layout

```
src/engine   Loan maths. Plain TypeScript with no dependencies and no UI imports.
src/state    What the user typed: checking, saving, sharing, formatting.
src/ui       React components, SVG charts, styles.
tests        Unit and property tests.
e2e          Playwright tests.
```

## License

[MIT](LICENSE)
