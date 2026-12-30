import { isDate, startsWithDate } from '../engine/index.ts';

/** Some text on a page. Distances are counted from the top left corner. */
export interface Piece {
  text: string;
  x: number;
  /** The line the letters stand on. */
  y: number;
  width: number;
  /** Height of the letters. */
  size: number;
}

/** Some text as a PDF places it: its lines can run in any direction, and heights go up the page. */
export interface PlacedText {
  text: string;
  width: number;
  /** The direction of the line, the direction and height of the letters, and where it starts. */
  transform: readonly number[];
}

/** Pieces side by side, from left to right. */
type Row = readonly [Piece, ...Piece[]];

/**
 * Turns a page so that most of its text runs from left to right, since some tables are printed
 * sideways. Text in any other direction, such as a watermark, is left out.
 */
export function upright(placed: readonly PlacedText[]): Piece[] {
  const degrees = ({ transform: [a = 1, b = 0] }: PlacedText): number =>
    (Math.round((Math.atan2(b, a) * 180) / Math.PI) + 360) % 360;
  const letters = new Map<number, number>();
  for (const item of placed) {
    const turn = degrees(item);
    letters.set(turn, (letters.get(turn) ?? 0) + item.text.trim().length);
  }
  const most = Math.max(...letters.values());
  return placed
    .filter((item) => letters.get(degrees(item)) === most)
    .map(({ text, width, transform: [a = 1, b = 0, c = 0, d = 0, x = 0, y = 0] }) => {
      const long = Math.hypot(a, b) || 1;
      const [along, up] = [a / long, b / long];
      return {
        text,
        width,
        size: Math.hypot(c, d),
        x: x * along + y * up,
        y: x * up - y * along,
      };
    });
}

/** Takes spaces off both ends, so that a piece begins and ends where its letters do. */
function trim(piece: Piece): Piece {
  const text = piece.text.trim();
  const letter = piece.width / piece.text.length;
  const before = piece.text.length - piece.text.trimStart().length;
  return { ...piece, text, x: piece.x + before * letter, width: text.length * letter };
}

/** Leaves out copies. Some programs print text twice, a hair apart, to make it bold. */
const printedOnce = (pieces: readonly Piece[]): Piece[] =>
  pieces.filter((piece, i) => {
    const near = (a: number, b: number): boolean => Math.abs(a - b) < piece.size * 0.2;
    return !pieces
      .slice(0, i)
      .some((p) => p.text === piece.text && near(p.x, piece.x) && near(p.y, piece.y));
  });

/** Adds the next line of a cell. A line that ends in a hyphen or a slash was cut in a word or date. */
const wrap = (text: string, next: string): string =>
  text === '' || /[-/]$/.test(text) ? text + next : `${text} ${next}`;

/** The nearest text under another, if both could be lines of one cell. */
function under(top: Piece, pieces: readonly Piece[]): Piece | undefined {
  const near = pieces.filter((piece) => {
    const shared = Math.min(piece.x + piece.width, top.x + top.width) - Math.max(piece.x, top.x);
    const below = piece.y - top.y;
    return (
      below > top.size * 0.5 &&
      below < top.size * 1.8 &&
      shared > Math.min(piece.width, top.width) * 0.5
    );
  });
  return near.sort((a, b) => a.y - b.y)[0];
}

/**
 * Puts dates back together that a narrow column has broken over two or three lines. The other lines
 * stay, without text, because they show where a row of the table ends.
 */
function mendDates(pieces: readonly Piece[]): Piece[] {
  const used = new Set<Piece>();
  const mended = pieces.map((piece): Piece => {
    // A line number can come before the date.
    for (const { index } of piece.text.matchAll(/(?<!\S)\d{1,4}(?=[-/. ]|$)/g)) {
      const letter = piece.width / piece.text.length;
      const start = { ...piece, x: piece.x + index * letter, width: piece.width - index * letter };
      let text = piece.text.slice(index);
      const parts: Piece[] = [];
      while (parts.length < 2 && !isDate(text)) {
        const next = under(parts.at(-1) ?? start, pieces);
        if (!next) break;
        parts.push(next);
        text = wrap(text, next.text);
      }
      if (parts.length === 0 || !isDate(text)) continue;
      parts.forEach((part) => used.add(part));
      return { ...piece, text: piece.text.slice(0, index) + text };
    }
    return piece;
  });
  return mended.map((piece, i) => (used.has(pieces[i] ?? piece) ? { ...piece, text: '' } : piece));
}

function toRows(pieces: readonly Piece[]): Row[] {
  const rows: [Piece, ...Piece[]][] = [];
  for (const piece of [...pieces].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && piece.y - row[0].y < piece.size * 0.3) row.push(piece);
    else rows.push([piece]);
  }
  rows.forEach((row) => row.sort((a, b) => a.x - b.x));
  return rows;
}

function words(pieces: readonly Piece[]): string {
  let text = '';
  pieces.forEach((piece, i) => {
    const before = pieces[i - 1];
    const gap = before ? piece.x - before.x - before.width : 0;
    // Letters of one word can be apart by a hair. Anything more, or an overlap, is a new word.
    text += Math.abs(gap) > piece.size * 0.15 ? ` ${piece.text}` : piece.text;
  });
  return text;
}

/**
 * The text of some rows, one column after the other, so that a cell of several lines stays whole.
 * It starts with what the row at `head` has in the first column.
 */
function textOf(rows: readonly Row[], head = 0): string {
  const columns: Piece[][][] = [];
  let end = -Infinity;
  const all = rows.flatMap((row, line) =>
    row.filter((piece) => piece.text !== '').map((piece) => ({ piece, line })),
  );
  for (const { piece, line } of all.sort((a, b) => a.piece.x - b.piece.x)) {
    // A space between two words is about a quarter as wide as the letters are high.
    if (piece.x > end + piece.size * 0.35) columns.push(rows.map(() => []));
    columns.at(-1)?.[line]?.push(piece);
    end = Math.max(end, piece.x + piece.width);
  }
  const [first] = columns;
  first?.unshift(...first.splice(head, 1));
  const cell = (lines: Piece[][]): string =>
    lines
      .filter((line) => line.length > 0)
      .map(words)
      .reduce(wrap, '');
  return columns.map(cell).join(' ');
}

/**
 * The text of a page, with every entry of a table on one line.
 *
 * A description can take several lines and, if the table centres its cells, some of them are above
 * the date. The space between two entries is wider than between the lines of one, so from one date
 * to the next, the entries part at the widest gap.
 */
export function pageText(pieces: readonly Piece[]): string {
  const written = pieces.filter((piece) => piece.text.trim() !== '').map(trim);
  const rows = toRows(mendDates(printedOnce(written)));
  const dated = rows.flatMap((row, i) => (startsWithDate(textOf([row])) ? [{ i, row }] : []));
  // Descriptions can begin with a date too, but not in the first column.
  const left = Math.min(...dated.map(({ row }) => row[0].x));
  const heads = dated.filter(({ row }) => row[0].x < left + row[0].size * 2.5).map(({ i }) => i);
  const [top] = heads;
  const others = (some: readonly Row[]): string[] =>
    some.map((row) => textOf([row])).filter((text) => text !== '');
  if (top === undefined) return others(rows).join('\n');

  const size = rows[top]?.[0].size ?? 0;
  const gapUnder = (i: number): number => (rows[i + 1]?.[0].y ?? Infinity) - (rows[i]?.[0].y ?? 0);
  /** For every entry but the last, its last row. If all gaps are alike, that is just above the next. */
  const lasts = heads.slice(1).map((next, k) => {
    let widest = next - 1;
    for (let i = next - 2; i >= (heads[k] ?? 0); i--) {
      if (gapUnder(i) > gapUnder(widest) + size * 0.1) widest = i;
    }
    return widest;
  });
  // Above the first date and under the last one, only what is clearly closer belongs to an entry.
  const between = lasts.length > 0 ? Math.min(...lasts.map(gapUnder)) : size * 1.5;
  const close = (i: number): boolean => gapUnder(i) < between - size * 0.1;
  let start = top;
  while (start > 0 && close(start - 1)) start -= 1;
  let end = heads.at(-1) ?? top;
  while (close(end)) end += 1;

  const starts = [start, ...lasts.map((i) => i + 1)];
  const entries = heads.map((head, k) => {
    const from = starts[k] ?? head;
    return textOf(rows.slice(from, starts[k + 1] ?? end + 1), head - from);
  });
  return [...others(rows.slice(0, start)), ...entries, ...others(rows.slice(end + 1))].join('\n');
}
