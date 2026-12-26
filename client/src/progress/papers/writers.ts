/** What draws a paper and hands the file to the browser. Loaded when a file is asked for: the fonts, jsPDF and docx. */
import type { Paper } from './paper';
import { pdfOf } from './pdfPaper';
import { wordOf } from './wordPaper';

export function savePdf(paper: Paper, filename: string): void {
  pdfOf(paper).save(filename);
}

export async function saveWord(paper: Paper, filename: string): Promise<void> {
  const url = URL.createObjectURL(await wordOf(paper));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
