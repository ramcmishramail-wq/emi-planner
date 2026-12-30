import { dayText } from '../engine/index.ts';

const SIGNATURE = { file: 0x02014b50, end: 0x06054b50 };

/** The files inside a zip file, by name. Each is unpacked when it is asked for. */
function unzip(buffer: ArrayBuffer): Map<string, () => Promise<string>> {
  const view = new DataView(buffer);
  const files = new Map<string, () => Promise<string>>();
  // The list of files is at the end, and says where each of them starts.
  let end = view.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== SIGNATURE.end) end -= 1;
  if (end < 0) return files;
  let at = view.getUint32(end + 16, true);
  while (at + 46 <= view.byteLength && view.getUint32(at, true) === SIGNATURE.file) {
    const packed = view.getUint16(at + 10, true) !== 0;
    const size = view.getUint32(at + 20, true);
    const nameSize = view.getUint16(at + 28, true);
    const start = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameSize));
    // Excel does not care about capitals here, and some programs write xl\worksheets.
    files.set(name.replaceAll('\\', '/').toLowerCase(), () => {
      const skip = 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const body = new Response(new Uint8Array(buffer, start + skip, size)).body;
      const unpacked = packed ? body?.pipeThrough(new DecompressionStream('deflate-raw')) : body;
      return new Response(unpacked).text();
    });
    at += 46 + nameSize + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

const all = (node: Document | Element, name: string): Element[] => [
  ...node.getElementsByTagNameNS('*', name),
];

/** Whether each cell style shows a number as a date. */
function dateStyles(styles: Document): boolean[] {
  const own = new Map(
    all(styles, 'numFmt').map((format) => {
      // Letters in quotes, in brackets or after a backslash are not part of the date.
      const code = (format.getAttribute('formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      return [Number(format.getAttribute('numFmtId')), /[dy]/i.test(code)];
    }),
  );
  return all(styles, 'cellXfs').flatMap((group) =>
    all(group, 'xf').map((style) => {
      const id = Number(style.getAttribute('numFmtId'));
      return own.get(id) ?? ((id >= 14 && id <= 17) || id === 22);
    }),
  );
}

/** Position of a cell in its row, from its address: B7 is 1. */
const columnOf = (address: string): number =>
  [...address.replace(/\d+/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The text of every sheet in an Excel workbook, with tabs between the cells. */
export async function excelText(buffer: ArrayBuffer): Promise<string> {
  const files = unzip(buffer);
  const open = async (name: string): Promise<Document> =>
    new DOMParser().parseFromString((await files.get(name)?.()) ?? '<none/>', 'application/xml');
  const strings = all(await open('xl/sharedstrings.xml'), 'si').map((s) => s.textContent);
  const isDate = dateStyles(await open('xl/styles.xml'));
  // Excel counts days from the end of 1899 or, in files from old Macs, from 1904.
  const from1904 = all(await open('xl/workbook.xml'), 'workbookPr').some((settings) =>
    ['1', 'true'].includes(settings.getAttribute('date1904') ?? ''),
  );
  const firstDay = from1904 ? 24_107 : 25_569;

  const textOf = (cell: Element): string => {
    const value = all(cell, 'v')[0]?.textContent ?? '';
    const type = cell.getAttribute('t') ?? 'n';
    if (type === 's') return strings[Number(value)] ?? '';
    if (type === 'inlineStr')
      return all(cell, 't')
        .map((t) => t.textContent)
        .join('');
    // A date can also be written out, as 2026-04-05T00:00:00.
    if (type === 'd') return value.slice(0, 10);
    if (type !== 'n' || value === '') return value;
    if (isDate[Number(cell.getAttribute('s'))])
      return dayText(Math.floor(Number(value)) - firstDay);
    return String(Number(value));
  };
  const sheets = [...files.keys()]
    .filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))
    // Sheet 10 comes after sheet 9.
    .sort(new Intl.Collator('en', { numeric: true }).compare);
  const lines: string[] = [];
  for (const name of sheets) {
    for (const row of all(await open(name), 'row')) {
      const cells: string[] = [];
      for (const cell of all(row, 'c')) {
        const address = cell.getAttribute('r');
        cells[address ? columnOf(address) : cells.length] = textOf(cell);
      }
      lines.push(Array.from(cells, (cell = '') => cell.replace(/["\s]+/g, ' ')).join('\t'));
    }
  }
  return lines.join('\n');
}
