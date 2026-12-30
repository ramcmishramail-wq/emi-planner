// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { readStatement } from '../../src/engine/index.ts';
import { openFile } from '../../src/files/open.ts';
import { exampleStatement } from '../../src/state/example-statement.ts';

/** Reading a real PDF is part of the browser tests. */
const pdfText = vi.hoisted(() =>
  vi.fn<(data: ArrayBuffer, password?: string) => Promise<string>>(),
);
vi.mock('../../src/files/pdf.ts', () => ({ pdfText }));

const open = (...parts: BlobPart[]) => openFile(new File(parts, 'statement'));
const amounts = (text: string) => {
  const statement = readStatement(text);
  if (typeof statement === 'string') throw new Error(statement);
  return statement.entries.map(({ day, kind, amount, balance }) => [day, kind, amount, balance]);
};

describe('text', () => {
  it('is read as it is', async () => {
    expect(await open('05/04/2026,₹500')).toEqual({ text: '05/04/2026,₹500' });
  });

  it('can be the UTF-16 that Excel saves', async () => {
    const text = '05/04/2026\t₹500';
    const wide = Uint16Array.from(`\ufeff${text}`, (c) => c.charCodeAt(0));
    expect(await open(wide)).toEqual({ text });
  });

  it('can be from a program that does not know Unicode', async () => {
    const old = Uint8Array.from('05/04/2026,EMI – paid,500\u00a0', (c) =>
      c === '–' ? 0x96 : c.charCodeAt(0),
    );
    expect(await open(old)).toEqual({ text: '05/04/2026,EMI – paid,500\u00a0' });
  });

  it('can be a web page saved as .xls', async () => {
    const page = `\n<html><body><table>
      <tr><th>Date</th><th>Amount</th></tr>
      <tr><td> 05/04/2026 </td><td>500</td></tr></table></body></html>`;
    expect(await open(page)).toEqual({ text: 'Date\tAmount\n05/04/2026\t500' });
  });
});

describe('an Excel workbook', () => {
  /** A zip file with these files inside, every other one of them compressed. */
  function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
    const list: Buffer[] = [];
    const bodies: Buffer[] = [];
    let offset = 0;
    Object.entries(files).forEach(([name, text], i) => {
      const method = i % 2 === 0 ? 8 : 0;
      const plain = Buffer.from(text);
      const body = method === 8 ? deflateRawSync(plain) : plain;
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(method, 8);
      local.writeUInt16LE(name.length, 26);
      const entry = Buffer.alloc(46);
      entry.writeUInt32LE(0x02014b50, 0);
      entry.writeUInt16LE(method, 10);
      entry.writeUInt32LE(body.length, 20);
      entry.writeUInt16LE(name.length, 28);
      entry.writeUInt32LE(offset, 42);
      list.push(entry, Buffer.from(name));
      bodies.push(local, Buffer.from(name), body);
      offset += 30 + name.length + body.length;
    });
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt32LE(offset, 16);
    return Uint8Array.from(Buffer.concat([...bodies, ...list, end]));
  }
  const sheet = (rows: string): string => `<worksheet><sheetData>${rows}</sheetData></worksheet>`;

  it('gives the same entries as the text it was made from', async () => {
    // Written by openpyxl, with real dates and numbers, and a sheet in front of the entries.
    const file = readFileSync('tests/fixtures/statement.xlsx');
    const opened = await open(Uint8Array.from(file));
    if (!('text' in opened)) throw new Error('not read');
    expect(opened.text).toContain('Interest rate\t0.0915');
    expect(opened.text).toContain('2024-04-05\t2024-04-05\tEMI RECEIVED');
    expect(amounts(opened.text)).toEqual(amounts(exampleStatement()));
  });

  it('keeps every cell in its column, whatever its type', async () => {
    const text = await open(
      zip({
        'xl/SharedStrings.xml': '<sst><si><r><t>Two </t></r><r><t>parts</t></r></si></sst>',
        'xl/styles.xml': `<styleSheet><numFmts>
          <numFmt numFmtId="164" formatCode="[$-409]d\\-mmm\\-yy"/>
          <numFmt numFmtId="165" formatCode="[Red]0.00&quot; days&quot;"/></numFmts>
          <cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
        'xl/worksheets/sheet10.xml': sheet('<row><c t="str"><v>last sheet</v></c></row>'),
        // Some programs write names in this way.
        'xl\\worksheets\\Sheet2.xml': sheet(`
          <row r="1"><c r="B1" t="s"><v>0</v></c><c r="AA1"><v>7</v></c></row>
          <row r="2"><c r="A2" s="1"><v>45387.75</v></c><c r="B2" s="2"><v>12.5</v></c>
            <c r="C2" s="3"><v>25569</v></c><c r="D2"/><c r="E2"><v>1.5E6</v></c>
            <c r="F2" t="inlineStr"><is><t>a "b"
c</t></is></c><c r="G2" t="d"><v>2024-04-05T00:00:00</v></c></row>`),
      }),
    );
    expect(text).toEqual({
      text: [
        `\tTwo parts${'\t'.repeat(25)}7`,
        '2024-04-05\t12.5\t1970-01-01\t\t1500000\ta b c\t2024-04-05',
        'last sheet',
      ].join('\n'),
    });
  });

  it('can count its days from 1904', async () => {
    const opened = await open(
      zip({
        'xl/workbook.xml': '<workbook><workbookPr date1904="1"/></workbook>',
        'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="14"/></cellXfs></styleSheet>',
        'xl/worksheets/sheet1.xml': sheet('<row><c r="A1" s="0"><v>43925</v></c></row>'),
      }),
    );
    expect(opened).toEqual({ text: '2024-04-05' });
  });

  it('is refused if it has no sheets or is damaged', async () => {
    const refused = { error: 'That is not an Excel file with a statement.' };
    expect(await open(zip({ 'word/document.xml': '<document/>' }))).toEqual(refused);
    expect(await open('PK\u0003\u0004 and then nothing')).toEqual(refused);
  });
});

describe('a PDF', () => {
  const file = new File(['junk first\n%PDF-1.7 …'], 'statement.pdf');
  const locked = Object.assign(new Error('No password given'), { name: 'PasswordException' });

  it('is read as text', async () => {
    pdfText.mockResolvedValueOnce('05/04/2026 500');
    expect(await openFile(file)).toEqual({ text: '05/04/2026 500' });
  });

  it('asks for its password, and says if that was wrong', async () => {
    pdfText.mockRejectedValue(locked);
    expect(await openFile(file)).toEqual({ locked: true, wrong: false });
    expect(await openFile(file, 'guess')).toEqual({ locked: true, wrong: true });
    expect(pdfText).toHaveBeenLastCalledWith(expect.anything(), 'guess');
  });

  it('can be a scan without text, or damaged', async () => {
    pdfText.mockResolvedValueOnce(' \n ');
    expect(await openFile(file)).toEqual({
      error: expect.stringContaining('a picture of a statement') as string,
    });
    pdfText.mockRejectedValueOnce(new Error('Invalid PDF structure'));
    expect(await openFile(file)).toEqual({ error: 'That PDF could not be read.' });
  });
});

it('explains what it cannot read', async () => {
  // The older kind of Excel workbook, which is also what a locked one looks like.
  const unknown = { error: expect.stringContaining('save it as .xlsx or .csv') as string };
  expect(await open(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toEqual(unknown);
  // A web page, or a kind of XML, with no table in it.
  expect(await open('<?xml version="1.0"?><Workbook><Row/></Workbook>')).toEqual(unknown);
  expect(await open(new Uint8Array(20_000_001))).toEqual({
    error: 'That file is too large to be a loan statement.',
  });
  // As when the file was deleted after it was chosen.
  const gone = new File([], 'statement');
  gone.arrayBuffer = () => Promise.reject(new Error('gone'));
  expect(await openFile(gone)).toEqual({ error: 'That file could not be opened.' });
});
