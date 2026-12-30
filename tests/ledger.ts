import { dayNumber, dayText, shiftMonths, type Paise } from '../src/engine/index.ts';

/** A loan account to write statements from. */
export interface Account {
  lent: Paise;
  emi: Paise;
  /** Rate charged in each month. There is one interest entry for each. */
  rates: number[];
  /** Interest is counted on each day's balance, or as a twelfth of a year. */
  basis: 'days' | 'months';
  /** Day of the month on which the EMI is paid. Interest is added on the last day of the month. */
  payDay: number;
  /** Extra payments: in which month, on which day, and how much. */
  extra: { month: number; day: number; amount: Paise }[];
}

export interface Line {
  day: number;
  kind: 'start' | 'interest' | 'paid';
  amount: Paise;
  balance: Paise;
}

const START = dayNumber(2023, 1, 31) ?? 0;

/** Every entry of the account, in order. The money is lent on 31 January 2023. */
export function ledger(account: Account): Line[] {
  const { lent, emi, rates, basis, payDay, extra } = account;
  const lines: Line[] = [{ day: START, kind: 'start', amount: lent, balance: lent }];
  let balance = lent;
  for (const [month, ratePct] of rates.entries()) {
    const from = shiftMonths(START, month);
    // The last day of the month, also after a short one.
    const next = shiftMonths(START, month + 1);
    const to = dayText(next).endsWith('28') || dayText(next).endsWith('29') ? next : lastDay(next);
    const begin = month === 0 ? START : lastDay(from);
    const payments = [
      { day: begin + payDay, amount: emi },
      ...extra.filter((x) => x.month === month).map((x) => ({ ...x, day: begin + x.day })),
    ].sort((a, b) => a.day - b.day);
    const first = balance;
    let product = 0;
    let since = begin;
    for (const { day, amount } of payments) {
      const paid = Math.min(amount, balance);
      if (paid <= 0) continue;
      product += balance * (day - since);
      since = day;
      balance -= paid;
      lines.push({ day, kind: 'paid', amount: paid, balance });
    }
    product += balance * (to - since);
    const raw = basis === 'days' ? (product * ratePct) / 36_500 : (first * ratePct) / 1200;
    const interest = Math.round(raw / 100) * 100;
    if (interest <= 0) break;
    balance += interest;
    lines.push({ day: to, kind: 'interest', amount: interest, balance });
  }
  return lines;
}

function lastDay(day: number): number {
  const [year = 0, month = 0] = dayText(day).split('-').map(Number);
  return (dayNumber(year + Math.floor(month / 12), (month % 12) + 1, 1) ?? 0) - 1;
}

const grouped = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 });
const inr = (paise: Paise): string => grouped.format(paise / 100);
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const parts = (day: number): [string, string, string] => {
  const [y = '', m = '', d = ''] = dayText(day).split('-');
  return [y, m, d];
};
const slashes = (day: number): string => parts(day).reverse().join('/');
const american = (day: number): string => {
  const [y, m, d] = parts(day);
  return `${Number(m)}/${Number(d)}/${y}`;
};
const named = (day: number, gap: string): string => {
  const [y, m, d] = parts(day);
  return [d, MONTHS[Number(m) - 1], y].join(gap);
};
const what = {
  start: 'LOAN PAID OUT',
  interest: 'INTEREST FOR THE MONTH',
  paid: 'EMI NACH 0012345678',
};
const debit = (line: Line): string => (line.kind === 'paid' ? '' : inr(line.amount));
const credit = (line: Line): string => (line.kind === 'paid' ? inr(line.amount) : '');

/** Ways in which banks lay out an account statement. */
export const LAYOUTS: Record<string, (lines: readonly Line[]) => string> = {
  'spreadsheet, balance below zero': (lines) =>
    [
      'Account Name\t:\tA Borrower',
      'Interest Rate(% p.a.)\t:\t8.60',
      'Txn Date\tValue Date\tDescription\tRef No.\tBranch Code\tDebit\tCredit\tBalance',
      ...lines.map((l) =>
        [
          named(l.day, ' '),
          named(l.day, ' '),
          `   ${what[l.kind]}`,
          '1234567890',
          '4430',
          debit(l) || ' ',
          credit(l) || ' ',
          `-${inr(l.balance)}`,
        ].join('\t'),
      ),
      '**This is a computer generated statement',
    ].join('\r\n'),
  'CSV with Dr': (lines) =>
    [
      'Date,Narration,Debit,Credit,Balance',
      ...lines.map((l) =>
        [slashes(l.day), what[l.kind], debit(l), credit(l), `${inr(l.balance)} Dr`]
          .map((cell) => `"${cell}"`)
          .join(','),
      ),
    ].join('\n'),
  'text from a PDF': (lines) =>
    [
      `STATEMENT FOR 01/01/2023 TO 31/12/2030`,
      'Date Value Date Particulars Debit Credit Balance',
      ...lines.map(
        (l, i) =>
          `${slashes(l.day)} ${slashes(l.day)} ${what[l.kind]} ${inr(l.amount)} ${inr(l.balance)} Dr` +
          (i % 25 === 24
            ? `\nPage ${(i + 1) / 25} of 9\nDate Particulars Debit Credit Balance`
            : ''),
      ),
    ].join('\n'),
  'text with month names': (lines) =>
    lines
      .map(
        (l, i) =>
          `${i + 1} ${named(l.day, '-')} ${what[l.kind]} Rs.${inr(l.amount)} Rs.${inr(l.balance)}`,
      )
      .join('\n'),
  'a line for every cell': (lines) =>
    lines
      .map((l) =>
        [slashes(l.day), slashes(l.day), what[l.kind], inr(l.amount), inr(l.balance)].join('\n'),
      )
      .join('\n'),
  'newest first': (lines) =>
    [...lines]
      .reverse()
      .map(
        (l) =>
          `${named(l.day, ' ')} | ${what[l.kind]} | ${debit(l)} | ${credit(l)} | ${inr(l.balance)}`,
      )
      .join('\n'),
  'American dates and bare numbers': (lines) =>
    [
      'Date,Type,Amount,Balance',
      ...lines.map((l) =>
        [american(l.day), what[l.kind], l.amount / 100, l.balance / 100].join(','),
      ),
    ].join('\n'),
};

/** Repayment schedules: a line for each month, with the instalment and the interest inside it. */
export const SCHEDULES: Record<string, (rows: readonly ScheduleRow[]) => string> = {
  'every column': (rows) =>
    [
      'Instl No  Due Date  Opening Principal  EMI  Principal  Interest  Closing Principal',
      ...rows.map(
        (r, i) =>
          `${i + 1} ${slashes(r.day)} ${inr(r.opening)} ${inr(r.emi)} ${inr(r.emi - r.interest)} ${inr(r.interest)} ${inr(r.closing)}`,
      ),
    ].join('\n'),
  'EMI, interest and balance': (rows) =>
    [
      'Month,EMI,Interest,Balance',
      ...rows.map((r) =>
        [named(r.day, '-').slice(3), r.emi / 100, r.interest / 100, r.closing / 100].join(','),
      ),
    ].join('\n'),
  'principal and interest only': (rows) =>
    rows
      .map((r) =>
        [slashes(r.day), '8.50', inr(r.emi - r.interest), inr(r.interest), inr(r.closing)].join(
          '\t',
        ),
      )
      .join('\n'),
};

export interface ScheduleRow {
  day: number;
  opening: Paise;
  emi: Paise;
  interest: Paise;
  closing: Paise;
}
