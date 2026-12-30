/** Text of the cells of an HTML table, which some banks give out as an .xls file. */
function tableText(html: string): string {
  const page = new DOMParser().parseFromString(html, 'text/html');
  return [...page.querySelectorAll('tr')]
    .map((row) => [...row.cells].map((cell) => cell.textContent.trim()).join('\t'))
    .join('\n');
}

/** Reads a statement file as text, or says why that is not possible. */
export async function readFile(file: File): Promise<{ text: string } | { error: string }> {
  if (file.size > 5e6) return { error: 'That file is too large to be a loan statement.' };
  const buffer = await file.arrayBuffer().catch(() => null);
  if (!buffer) return { error: 'That file could not be opened.' };
  const bytes = new Uint8Array(buffer);
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
  const text = new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(bytes);
  if (text.includes('\0') || text.startsWith('PK') || text.startsWith('%PDF')) {
    return {
      error:
        'That is a PDF or an Excel workbook. Open it, select everything, copy it and paste it above.',
    };
  }
  return { text: text.trimStart().startsWith('<') ? tableText(text) : text };
}
