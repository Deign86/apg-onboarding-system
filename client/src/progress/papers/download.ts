import type { Paper } from './paper';

/**
 * Downloads a paper as a PDF or a Word file, by its file name. Returns the sentence to show: what was downloaded, or
 * that it could not be made (the writers load on first use, which a page open since before an update cannot do).
 */
export async function downloadPaper(paper: Paper, filename: `${string}.pdf` | `${string}.docx`): Promise<string> {
  try {
    const { savePdf, saveWord } = await import('./writers');
    if (filename.endsWith('.pdf')) savePdf(paper, filename);
    else await saveWord(paper, filename);
    return `Downloaded ${filename}`;
  } catch (error) {
    console.error('The file could not be made.', error);
    return 'The file could not be made. Reload the page, then try again.';
  }
}
