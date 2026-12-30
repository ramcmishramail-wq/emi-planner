import { excelText } from './excel.ts';

export type Opened =
  | { text: string }
  | { error: string }
  /** The file has a password. `wrong` says that the one given does not open it. */
  | { locked: true; wrong: boolean };

const UNKNOWN: Opened = {
  error:
    'That kind of file can’t be read here. If it is an older or locked Excel file, open it and save it as .xlsx or .csv first.',
};

/** Text as it was typed. Files from older programs are in the alphabet that Windows used. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Text of the cells of an HTML table, which some banks give out as an .xls file. */
function tableText(html: string): string {
  const page = new DOMParser().parseFromString(html, 'text/html');
  return [...page.querySelectorAll('tr')]
    .map((row) => [...row.cells].map((cell) => cell.textContent.trim()).join('\t'))
    .join('\n');
}

async function openPdf(buffer: ArrayBuffer, password?: string): Promise<Opened> {
  // The part that reads PDFs is large, so it is loaded only when someone opens one.
  const pdf = await import('./pdf.ts').catch(() => null);
  if (!pdf) return { error: 'Opening a PDF for the first time needs an internet connection.' };
  try {
    const text = await pdf.pdfText(buffer, password);
    if (text.trim() !== '') return { text };
    return {
      error:
        'This PDF is a picture of a statement, with no text in it. Ask your lender for the original file.',
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') {
      return { locked: true, wrong: password !== undefined };
    }
    return { error: 'That PDF could not be read.' };
  }
}

/** Reads a statement file as text, or says why that is not possible. */
export async function openFile(file: File, password?: string): Promise<Opened> {
  if (file.size > 2e7) return { error: 'That file is too large to be a loan statement.' };
  const buffer = await file.arrayBuffer().catch(() => null);
  if (!buffer) return { error: 'That file could not be opened.' };
  const bytes = new Uint8Array(buffer);
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (start.includes('%PDF-')) return openPdf(buffer, password);
  if (start.startsWith('PK')) {
    const text = await excelText(buffer).catch(() => '');
    return text.trim() === '' ? { error: 'That is not an Excel file with a statement.' } : { text };
  }
  const typed = decode(bytes);
  const text = typed.trimStart().startsWith('<') ? tableText(typed) : typed;
  return text.includes('\0') || text.trim() === '' ? UNKNOWN : { text };
}
