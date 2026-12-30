import { dayNumber, dayText } from './calendar.ts';
import type { Paise } from './money.ts';

export type EntryKind =
  /** A balance to start from. Any interest up to that day is already in it. */
  | 'start'
  /** A balance that came about in some unknown way. */
  | 'unknown'
  | 'interest'
  /** Interest the lender gave back. */
  | 'refund'
  /** Money lent, or a charge added to the loan. */
  | 'added'
  | 'paid';

export interface Entry {
  /** Days since 1 January 1970. */
  day: number;
  kind: EntryKind;
  amount: Paise;
  /** What is owed once this entry is in. */
  balance: Paise;
  text: string;
}

export interface Statement {
  /** Oldest first. */
  entries: Entry[];
  /** Days on which the balance doesn't follow from the one before, so something is missing. */
  gaps: number[];
}

/** Why a text can't be used: no lines with a date, no running balance, or no interest. */
export type StatementProblem = 'no-dates' | 'no-balance' | 'no-interest';

/**
 * Reads the text of a loan statement, as copied from a PDF or a spreadsheet, or from a CSV file.
 *
 * Every bank has its own layout, so column headings are not used. A line that starts with a date is
 * an entry, and arithmetic tells what its amounts are: the balance is the one that changes from line
 * to line by an amount written on the line. In an account statement, interest and payments are lines
 * of their own. In a repayment schedule, each line has an instalment and the interest inside it.
 */
export function readStatement(text: string): Statement | StatementProblem {
  const rows = readRows(text);
  if (rows.length < 2) return 'no-dates';
  const column = balanceColumn(rows);
  if (column === null) return 'no-balance';
  const statement = readEntries(withInstalments(withBalance(rows, column)));
  return statement.entries.some((e) => e.kind === 'interest') ? statement : 'no-interest';
}

/* Dates. */

/** A date in which the day and the month may be the other way round. */
interface LooseDate {
  day: number;
  month: number;
  year: number;
  certain: boolean;
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const WORD =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const YEAR = String.raw`(\d{4}|\d{2})(?!\d)`;

/** Ways to write a date, each with the order of its parts. */
const DATES: readonly (readonly [pattern: RegExp, order: string])[] = [
  [/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g, 'ymd'],
  [new RegExp(String.raw`(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.]${YEAR}`, 'g'), '?'],
  [new RegExp(String.raw`(?<!\d)(\d{1,2})[-/. ]?${WORD}[-/., ']{0,2}${YEAR}`, 'gi'), 'dmy'],
  [new RegExp(String.raw`(?<![a-z])${WORD} (\d{1,2}),? (\d{4})(?!\d)`, 'gi'), 'mdy'],
  [new RegExp(String.raw`(?<![a-z])${WORD}[-/., ']{1,2}${YEAR}`, 'gi'), 'my'],
];

function looseDate(parts: readonly string[], order: string): LooseDate {
  const certain = order !== '?';
  const part = (letter: string): string => parts[(certain ? order : 'dmy').indexOf(letter)] ?? '1';
  const word = MONTHS.indexOf(part('m').slice(0, 3).toLowerCase()) + 1;
  const year = part('y');
  return {
    day: Number(part('d')),
    month: word || Number(part('m')),
    year: Number(year) + (year.length === 2 ? 2000 : 0),
    certain,
  };
}

/** The first date in a text, with what comes before and after it. */
function firstDate(text: string): { date: LooseDate; before: string; after: string } | null {
  let first: RegExpExecArray | null = null;
  let found: LooseDate | null = null;
  for (const [pattern, order] of DATES) {
    const [match] = text.matchAll(pattern);
    if (!match || (first && first.index <= match.index)) continue;
    first = match;
    found = looseDate(match.slice(1), order);
  }
  if (!first || !found) return null;
  const { index } = first;
  return { date: found, before: text.slice(0, index), after: text.slice(index + first[0].length) };
}

/** Whether a text is a date and nothing else. */
export const isDate = (text: string): boolean => {
  const found = firstDate(text);
  return found !== null && found.before === '' && found.after === '';
};

/** The date a line begins with. Only a line number may come before it. */
function openingDate(line: string): ReturnType<typeof firstDate> {
  const found = firstDate(line.trim());
  return found && /^[\d\s.):#-]{0,8}$/.test(found.before) ? found : null;
}

/** Whether a line of text is where an entry begins. */
export const startsWithDate = (line: string): boolean => openingDate(line) !== null;

const steps = (days: readonly number[]): { up: number; down: number } => ({
  up: days.filter((day, i) => i > 0 && day > (days[i - 1] ?? day)).length,
  down: days.filter((day, i) => i > 0 && day < (days[i - 1] ?? day)).length,
});

/**
 * 05/04/2026 is 5 April in India, but some spreadsheets write the month first. The right reading
 * has no impossible dates, runs in one direction and, as interest is monthly, covers more months.
 */
function readDays(dates: readonly LooseDate[]): (number | null)[] {
  const [usual, swapped] = [false, true].map((swap) => {
    const days = dates.map(({ day, month, year, certain }) =>
      swap && !certain ? dayNumber(year, day, month) : dayNumber(year, month, day),
    );
    const real = days.filter((day) => day !== null);
    const { up, down } = steps(real);
    const months = new Set(real.map((day) => dayText(day).slice(0, 7))).size;
    return { days, score: real.length * 1e8 - Math.min(up, down) * 1e4 + months };
  });
  if (!usual || !swapped) return [];
  return swapped.score > usual.score ? swapped.days : usual.days;
}

/* Lines. */

interface Amount {
  /** Below zero if it was written with a minus sign, in brackets or with "Dr". */
  value: Paise;
  /** The number of its cell. In plain text, its place from the end of the line: -1 is the last. */
  column: number;
}

interface Line {
  date: LooseDate | null;
  amounts: Amount[];
  words: string;
}

interface Row {
  day: number;
  amounts: Amount[];
  text: string;
}

const GROUPED = String.raw`\d{1,3}(?:,\d{2,3})+(?:\.\d+)?`;
const amount = (digits: string): string => String.raw`(-|\()? ?(${digits}) ?(-|\))? ?(dr|cr)?\.?`;
const inText = (digits: string): RegExp =>
  new RegExp(String.raw`(?<![\w.,@/-])${amount(digits)}(?![\w%]|[.,/-]\d)`, 'gi');

const CELL = new RegExp(`^${amount(String.raw`${GROUPED}|\d{1,12}(?:\.\d+)?`)}$`, 'i');
const FORMATTED = inText(String.raw`${GROUPED}|\d+\.\d+`);
const ANY_NUMBER = inText(String.raw`${GROUPED}|\d{1,12}(?:\.\d+)?`);

function amountOf([, before, digits = '', after, side]: readonly (string | undefined)[]): Paise {
  const value = Math.round(Number(digits.replaceAll(',', '')) * 100);
  return before || after || side?.toLowerCase() === 'dr' ? -value : value;
}

function splitCells(line: string, separator: string): string[] {
  const cells = [''];
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === separator && !quoted) cells.push('');
    else cells[cells.length - 1] += char;
  }
  return cells.map((cell) => cell.trim());
}

/** A line of a table, if one of its first cells is a date and another is an amount. */
function tableLine(line: string, separator: string): Line | null {
  const cells = splitCells(line, separator);
  const first = cells.slice(0, 5).find(isDate);
  const amounts = cells.flatMap((cell, column) => {
    const match = CELL.exec(cell);
    return match ? [{ value: amountOf(match), column }] : [];
  });
  if (first === undefined || amounts.length === 0) return null;
  const words = cells.filter((cell) => /[a-z]/i.test(cell) && !CELL.test(cell) && !isDate(cell));
  return { date: firstDate(first)?.date ?? null, amounts, words: words.join(' ') };
}

/** A line of plain text. It is an entry if it starts with a date. */
function textLine(line: string, numbers: RegExp): Line {
  const found = openingDate(line);
  // Dates inside a description, such as "for 01.03.2026 to 31.03.2026", are not amounts.
  const rest = DATES.reduce(
    (left, [pattern]) => left.replace(pattern, ' '),
    found ? found.after : line,
  );
  const matches = [...rest.matchAll(numbers)];
  return {
    date: found ? found.date : null,
    amounts: matches.map((match, i) => ({ value: amountOf(match), column: i - matches.length })),
    words: rest.replace(numbers, ' ').replace(/\s+/g, ' ').trim(),
  };
}

function readLines(text: string): Line[] {
  const lines = text
    .replace(/[\u00a0\u2000-\u200b\u202f]/g, ' ')
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/₹|\brs\b\.?|\binr\b/gi, ' ')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?( ?[ap]m\b)?/gi, ' ')
    .split(/[\r\n]+/)
    .filter((line) => line.trim() !== '');
  const table = ['\t', ';', '|', ',']
    .map((separator) => lines.flatMap((line) => tableLine(line, separator) ?? []))
    .reduce((best, next) => (next.length > best.length ? next : best));
  const formatted = lines.map((line) => textLine(line, FORMATTED));
  if (table.length >= 2 && table.length * 2 >= formatted.filter((l) => l.date).length) return table;
  // A number without commas or paise can be a reference, so it is an amount only if none has them.
  const found = formatted.filter((line) => line.amounts.length > 0).length;
  return found >= 2 ? formatted : lines.map((line) => textLine(line, ANY_NUMBER));
}

/** Joins the lines of each entry, and puts the entries in date order. */
function readRows(text: string): Row[] {
  const drafts: { date: LooseDate; amounts: Amount[]; text: string; split: boolean }[] = [];
  for (const { date, amounts, words } of readLines(text)) {
    const last = drafts.at(-1);
    const empty = last?.amounts.length === 0;
    // Some PDFs give every cell a line of its own. A second date is then the entry's value date.
    if (date && empty && amounts.length === 0 && !last.text && !words) continue;
    if (date) {
      drafts.push({ date, amounts, text: words, split: amounts.length === 0 });
    } else if (last) {
      if (words) last.text = `${last.text} ${words}`.trim().slice(0, 120);
      if (last.split && (empty || !words)) last.amounts.push(...amounts);
      last.amounts = last.split
        ? last.amounts.map(({ value }, i, all) => ({ value, column: i - all.length }))
        : last.amounts;
    }
  }
  const days = readDays(drafts.map((draft) => draft.date));
  const rows = drafts.flatMap(({ amounts, text }, i): Row[] => {
    const day = days[i] ?? null;
    return day === null || amounts.length === 0 ? [] : [{ day, amounts, text }];
  });
  const { up, down } = steps(rows.map((row) => row.day));
  if (down > up) rows.reverse();
  // An entry with an earlier date than the one above it was put in late, and counts from then.
  rows.forEach((row, i) => (row.day = Math.max(row.day, rows[i - 1]?.day ?? row.day)));
  return rows;
}

/* What the amounts are. */

interface BalanceLine extends Row {
  balance: Paise;
  /** The other amounts on the line, without signs and zeros. */
  others: Amount[];
  /** How far apart two amounts can be and still count as equal. */
  slack: Paise;
}

function withBalance(rows: readonly Row[], column: number): BalanceLine[] {
  // If amounts are rounded to the rupee, a sum of them can be off by one or two.
  const rounded = rows.every((row) => row.amounts.every((a) => a.value % 100 === 0));
  const slack = rounded ? 200 : 2;
  const lines = rows.flatMap((row): BalanceLine[] => {
    const balance = row.amounts.find((a) => a.column === column)?.value;
    if (balance === undefined) return [];
    const others = row.amounts
      .filter((a) => a.column !== column && a.value !== 0)
      .map((a) => ({ ...a, value: Math.abs(a.value) }));
    return [{ ...row, balance, others, slack }];
  });
  // Loans are often shown below zero. Whichever sign is usual is the one that means money owed.
  const side = lines.reduce((total, line) => total + Math.sign(line.balance), 0);
  return side < 0 ? lines.map((line) => ({ ...line, balance: 0 - line.balance })) : lines;
}

/** Highest interest for one line that is still believable, as a share of the balance. */
const MOST_INTEREST = 0.05;

/** The option that misses by least, if it misses by no more than `slack`. */
function closest<T>(options: readonly T[], slack: number, miss: (option: T) => number): T | null {
  const near = options.filter((option) => miss(option) <= slack);
  return near.length === 0 ? null : near.reduce((a, b) => (miss(b) < miss(a) ? b : a));
}

/** The two amounts that explain a change in the balance: an instalment, and the interest in it. */
function instalment(line: BalanceLine, before: Paise): { paid: Paise; interest: Paise } | null {
  const { others, slack } = line;
  const pairs = others.flatMap((paid) =>
    others
      .filter((interest) => interest !== paid && interest.value <= before * MOST_INTEREST)
      .map((interest) => ({ paid: paid.value, interest: interest.value })),
  );
  return closest(pairs, slack, ({ paid, interest }) =>
    Math.abs(before + interest - paid - line.balance),
  );
}

/** The one amount that explains a change in the balance. */
const single = (line: BalanceLine, before: Paise): Amount | null =>
  closest(line.others, line.slack, (a) => Math.abs(a.value - Math.abs(line.balance - before)));

/** The column whose changes are best explained by the other amounts, if most of them are. */
function balanceColumn(rows: readonly Row[]): number | null {
  const columns = new Set(rows.flatMap((row) => row.amounts.map((a) => a.column)));
  let best: number | null = null;
  let most = 0.6;
  // The balance usually comes last, so later columns win a tie.
  for (const column of [...columns].sort((a, b) => b - a)) {
    const lines = withBalance(rows, column);
    const changes = lines.flatMap((line, i) => {
      const before = lines[i - 1]?.balance ?? line.balance;
      return before === line.balance ? [] : [{ line, before }];
    });
    if (changes.length < rows.length * 0.4) continue;
    const explained = changes.map(({ line, before }) => {
      if (instalment(line, before)) return 1;
      return single(line, before) ? 0.99 : 0;
    });
    const share = explained.reduce<number>((total, x) => total + x, 0) / changes.length;
    if (share > most) [best, most] = [column, share];
  }
  return best;
}

/** Some schedules show the two parts of an instalment but not the whole. This adds them up. */
function withInstalments(lines: BalanceLine[]): BalanceLine[] {
  const later = lines.slice(1).map((line, i) => ({ line, before: lines[i]?.balance ?? 0 }));
  const most = (test: (x: { line: BalanceLine; before: Paise }) => boolean): boolean =>
    later.filter(test).length >= later.length * 0.8;
  const isPrincipal = ({ line, before }: { line: BalanceLine; before: Paise }): boolean =>
    line.balance < before && !instalment(line, before) && single(line, before) !== null;
  if (!most(isPrincipal)) return lines;
  const columns = [...new Set(lines.flatMap((line) => line.others.map((a) => a.column)))];
  const interestIn = (line: BalanceLine, column: number): Paise =>
    line.others.find((a) => a.column === column)?.value ?? 0;
  const column = columns.find((c) =>
    most(({ line, before }) => {
      const value = interestIn(line, c);
      // At least 1% a year, which leaves out rates and line numbers.
      return (
        value > before / 1200 &&
        value <= before * MOST_INTEREST &&
        value !== single(line, before)?.value
      );
    }),
  );
  if (column === undefined) return lines;
  return lines.map((line, i) => {
    const before = lines[i - 1]?.balance;
    const interest = interestIn(line, column);
    if (before === undefined || interest === 0) return line;
    const paid = before + interest - line.balance;
    return { ...line, others: [...line.others, { value: paid, column: NaN }] };
  });
}

const says = (text: string, pattern: RegExp): boolean => pattern.test(text);
const INTEREST = /interest|(^|[^a-z])intt?([^a-z]|$)/i;
const PENALTY = /penal|overdue|late/i;
const GIVEN_BACK = /refund|revers|excess|waive/i;

function readEntries(lines: readonly BalanceLine[]): Statement {
  const moves = lines.map((line, i) => {
    const before = lines[i - 1]?.balance;
    return before === undefined ? null : instalment(line, before);
  });
  // Other payments can come between the instalments of a schedule.
  const isSchedule = moves.filter((move) => move !== null).length > lines.length / 4;
  const gaps: number[] = [];
  const entries = lines.flatMap((line, i): Entry[] => {
    const { day, balance, text } = line;
    const isInterest = says(text, INTEREST) && !says(text, PENALTY);
    const before = lines[i - 1]?.balance;
    if (before !== undefined) {
      if (balance === before && !moves[i]) return [];
      const move = moves[i];
      if (move) {
        return [
          { day, kind: 'interest', amount: move.interest, balance: balance + move.paid, text },
          { day, kind: 'paid', amount: move.paid, balance, text },
        ];
      }
      const amount = single(line, before)?.value;
      if (amount !== undefined) {
        const back = isInterest && says(text, GIVEN_BACK);
        const kind =
          balance > before ? (isInterest ? 'interest' : 'added') : back ? 'refund' : 'paid';
        return [{ day, kind, amount, balance, text }];
      }
      gaps.push(day);
    }
    // The first line, or one that doesn't follow from the one before it.
    const lent = line.others.some((a) => a.value === balance);
    const kind = isSchedule || isInterest || lent ? 'start' : 'unknown';
    return [{ day, kind, amount: 0, balance, text }];
  });
  return { entries: named(entries), gaps };
}

/** If no entry says that it is interest, those of a believable size are taken to be. */
function named(entries: Entry[]): Entry[] {
  if (entries.some((e) => e.kind === 'interest')) return entries;
  return entries.map((entry) => {
    const share = entry.amount / (entry.balance - entry.amount);
    const likely = entry.kind === 'added' && share > 1 / 1200 && share <= MOST_INTEREST;
    return likely ? { ...entry, kind: 'interest' } : entry;
  });
}
