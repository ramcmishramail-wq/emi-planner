import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { pageText, upright, type Piece, type PlacedText } from '../../src/files/page-text.ts';

const SIZE = 10;
/** Every letter is as wide here as half its height. */
const width = (text: string): number => (text.length * SIZE) / 2;
const piece = (text: string, x: number, y: number): Piece => ({
  text,
  x,
  y,
  width: width(text),
  size: SIZE,
});

interface Table {
  /** The lines of each cell. */
  rows: string[][][];
  /** Left edge of each column. */
  columns: number[];
  /** Where the cells of a row stand if they have fewer lines than others: 0 is on top, 1 below. */
  align: number;
  /** Extra space between two rows. */
  padding: number;
}

function draw({ rows, columns, align, padding }: Table, top = 100): Piece[] {
  let y = top;
  return rows.flatMap((cells) => {
    const tallest = Math.max(...cells.map((lines) => lines.length));
    const start = y;
    y += tallest * SIZE * 1.2 + padding;
    return cells.flatMap((lines, column) =>
      lines.map((line, i) =>
        piece(line, columns[column] ?? 0, start + (i + (tallest - lines.length) * align) * 12),
      ),
    );
  });
}

/** The way a PDF stores a piece on a page that was turned by some degrees. */
function turned({ text, x, y, width: long, size }: Piece, degrees: number): PlacedText {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return {
    text,
    width: long,
    transform: [
      size * cos,
      size * sin,
      -size * sin,
      size * cos,
      x * cos + y * sin,
      x * sin - y * cos,
    ],
  };
}

const COLUMNS = [30, 100, 300, 400];
const date = fc
  .record({ day: fc.integer({ min: 1, max: 28 }), month: fc.integer({ min: 1, max: 12 }) })
  .map(({ day, month }) => [day, month].map((n) => String(n).padStart(2, '0')));
const word = fc.stringMatching(/^[A-Z]{2,9}$/);
const entry = fc.record({ date, words: fc.array(word, { minLength: 1, maxLength: 6 }) });

describe('the text of a page', () => {
  it('has every entry on one line, however its cells are laid out', async () => {
    await fc.assert(
      fc.property(
        fc.array(entry, { minLength: 1, maxLength: 12 }),
        fc.constantFrom(0, 0.5, 1),
        fc.double({ min: 3, max: 12, noNaN: true }),
        fc.boolean(),
        (entries, align, padding, narrow) => {
          const rows = entries.map(({ date: [day = '', month = ''], words }) => [
            narrow ? [`${day}/${month}/`, '2026'] : [`${day}/${month}/2026`],
            words,
            ['1,000.00'],
            ['20,000.00 Dr'],
          ]);
          const pieces = [
            piece('Example Bank', 30, 40),
            // The heading is a row of the table, too.
            piece('Date', 30, 88 - padding),
            piece('Details', 100, 88 - padding),
            ...draw({ rows, columns: COLUMNS, align, padding }),
            piece('Page 1 of 1', 250, 2000),
          ];
          expect(pageText(pieces).split('\n')).toEqual([
            'Example Bank',
            'Date Details',
            ...entries.map(
              ({ date: [day, month], words }) =>
                `${day}/${month}/2026 ${words.join(' ')} 1,000.00 20,000.00 Dr`,
            ),
            'Page 1 of 1',
          ]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('keeps the lines of a description with the date above if all lines are equally far apart', () => {
    const rows = [
      [['05/04/2026'], ['EMI', 'RECEIVED'], ['1.00']],
      [['06/04/2026'], ['INTEREST'], ['2.00']],
    ];
    expect(pageText(draw({ rows, columns: COLUMNS, align: 0, padding: 0 }))).toBe(
      '05/04/2026 EMI RECEIVED 1.00\n06/04/2026 INTEREST 2.00',
    );
  });

  it('is not misled by a description that starts with a date', () => {
    const rows = [
      [['31/03/2026'], ['INTEREST FOR', '01/03/2026 TO 31/03/2026'], ['5.00']],
      [['30/04/2026'], ['INTEREST FOR', '01/04/2026 TO 30/04/2026'], ['6.00']],
    ];
    expect(pageText(draw({ rows, columns: COLUMNS, align: 1, padding: 6 })).split('\n')).toEqual([
      '31/03/2026 INTEREST FOR 01/03/2026 TO 31/03/2026 5.00',
      '30/04/2026 INTEREST FOR 01/04/2026 TO 30/04/2026 6.00',
    ]);
  });

  it('joins letters and words that were placed one by one', () => {
    expect(
      pageText([
        piece('IN', 0, 0),
        piece('TEREST', 10.4, 0),
        piece('PAID ', 45, 0),
        piece(' ', 65, 0),
        // Text that runs into the next cell is still text of its own.
        piece('5.00', 60, 0),
        piece('', 90, 0),
      ]),
    ).toBe('INTEREST PAID 5.00');
  });

  it('mends dates broken in three, or next to a line number', () => {
    expect(
      pageText([
        piece('5', 30, 0),
        piece('Apr', 30, 12),
        piece('2026', 30, 24),
        piece('EMI', 100, 0),
      ]),
    ).toBe('5 Apr 2026 EMI');
    expect(
      pageText([piece('12 31-Dec-', 10, 0), piece('2026', 27, 12), piece('EMI', 100, 0)]),
    ).toBe('12 31-Dec-2026 EMI');
    // Numbers under each other are not always a date.
    expect(pageText([piece('5', 30, 0), piece('7', 30, 12), piece('9', 30, 24)])).toBe('5\n7\n9');
  });

  it('is not doubled by text printed twice to make it bold', () => {
    const line = [piece('05/04/2026', 30, 0), piece('EMI', 100, 0), piece('500.00', 300, 0)];
    const bold = line.flatMap((p) => [p, { ...p, x: p.x + 0.3, y: p.y + 0.1 }]);
    // The same amount in the next column is not a copy.
    expect(pageText([...bold, piece('500.00', 400, 0)])).toBe('05/04/2026 EMI 500.00 500.00');
  });

  it('is empty if nothing is written on it', () => {
    expect(pageText([])).toBe('');
    expect(upright([])).toEqual([]);
  });
});

describe('a page that was turned', () => {
  const rows = [
    [['31/03/2026'], ['INTEREST'], ['5.00'], ['905.00']],
    [['05/04/2026'], ['EMI', 'RECEIVED'], ['100.00'], ['805.00']],
  ];
  const table = draw({ rows, columns: COLUMNS, align: 0, padding: 6 });
  const text = '31/03/2026 INTEREST 5.00 905.00\n05/04/2026 EMI RECEIVED 100.00 805.00';

  it.each([0, 90, 180, 270, 1.4, -0.7])('is read as if it were not, by %d degrees', (degrees) => {
    expect(pageText(upright(table.map((p) => turned(p, degrees))))).toBe(text);
  });

  it('is read without what runs across it', () => {
    const watermark = { ...piece('DUPLICATE COPY', 60, 160), size: 60, width: 420 };
    const margin = piece('Printed on 01/02/2026 at 10:15', 20, 150);
    const page = [turned(watermark, 45), ...table.map((p) => turned(p, 0)), turned(margin, 90)];
    expect(pageText(upright(page))).toBe(text);
  });
});
