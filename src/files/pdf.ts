import { getDocument, PDFWorker } from 'pdfjs-dist/legacy/build/pdf.mjs';
import Worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker';
import { pageText, upright } from './page-text.ts';

/** The text of a PDF, page after page. If it has a password, the error is a PasswordException. */
export async function pdfText(data: ArrayBuffer, password?: string): Promise<string> {
  const port = new Worker();
  try {
    const worker = PDFWorker.create({ port });
    const pdf = await getDocument({ data, password, worker, verbosity: 0 }).promise;
    const pages: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const { items } = await (await pdf.getPage(number)).getTextContent();
      const placed = items.flatMap((item) =>
        'str' in item
          ? [{ text: item.str, width: item.width, transform: item.transform as number[] }]
          : [],
      );
      pages.push(pageText(upright(placed)));
    }
    return pages.join('\n');
  } finally {
    port.terminate();
  }
}
