// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { readFile } from '../src/ui/read-file.ts';

const read = (...parts: BlobPart[]) => readFile(new File(parts, 'statement'));

it('reads text as it is', async () => {
  expect(await read('05/04/2026,₹500')).toEqual({ text: '05/04/2026,₹500' });
});

it('reads the UTF-16 that Excel saves', async () => {
  const text = '05/04/2026\t₹500';
  const wide = Uint16Array.from(`\ufeff${text}`, (c) => c.charCodeAt(0));
  expect(await read(wide)).toEqual({ text });
});

it('reads a web page saved as .xls', async () => {
  const page = `\n<html><body><table>
    <tr><th>Date</th><th>Amount</th></tr>
    <tr><td> 05/04/2026 </td><td>500</td></tr></table></body></html>`;
  expect(await read(page)).toEqual({ text: 'Date\tAmount\n05/04/2026\t500' });
});

it('explains what it cannot read', async () => {
  const workbook = { error: expect.stringContaining('a PDF or an Excel workbook') as string };
  expect(await read('%PDF-1.7 …')).toEqual(workbook);
  expect(await read('PK\u0003\u0004…')).toEqual(workbook);
  // The older kind of Excel workbook.
  expect(await read(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toEqual(workbook);
  expect(await read(new Uint8Array(5_000_001))).toEqual({
    error: 'That file is too large to be a loan statement.',
  });
  // As when the file was deleted after it was chosen.
  const gone = new File([], 'statement');
  gone.arrayBuffer = () => Promise.reject(new Error('gone'));
  expect(await readFile(gone)).toEqual({ error: 'That file could not be opened.' });
});
