import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { type Paper, progressPaper, schoolPaper, turnoverPaper } from '../../progress/papers/paper.ts';
import { drawable, pdfOf } from '../../progress/papers/pdfPaper.ts';
import { wordOf } from '../../progress/papers/wordPaper.ts';
import type { TaskRecord } from '../../progress/types/index.ts';
import { type DocBlock, readDocxBlocks } from '../../progress/utils/docxBlocks.ts';

// Daily Progress's documents, read back from the files themselves: the words on each page of the PDF, and the Word
// file through the reader the Google Doc import uses.

async function pagesOf(paper: Paper): Promise<string[]> {
  const pdf = await getDocument({ data: new Uint8Array(pdfOf(paper).output('arraybuffer')) }).promise;
  return Promise.all(
    Array.from({ length: pdf.numPages }, async (_, i) => {
      const { items } = await (await pdf.getPage(i + 1)).getTextContent();
      return items.map((item) => ('str' in item ? item.str : '')).join(' ').replace(/\s+/g, ' ');
    }),
  );
}

const textOf = (blocks: DocBlock[]): string =>
  blocks
    .map((b) => (b.kind === 'p' ? b.text : b.rows.map((row) => row.map((c) => c.paragraphs.map((p) => p.text).join('\n')).join(' | ')).join('\n')))
    .join('\n');
const wordText = async (paper: Paper) => textOf(readDocxBlocks(new Uint8Array(await (await wordOf(paper)).arrayBuffer())));

const task = (day: number, who: string, words: string, more: Partial<TaskRecord> = {}): TaskRecord => ({
  id: `${day}-${who}-${words}`,
  year: 2026,
  month: 12,
  day,
  date: `2026-12-${day}`,
  assignedPerson: who,
  task: words,
  time: '',
  inquiriesCount: 0,
  listingsCount: 0,
  status: 'Completed',
  ...more,
});

const listing = task(10, 'MARIA', 'Look for listing and inquiries', { listingsCount: 6, inquiriesCount: 1, time: '8:00 AM - 10:30 AM' });
const captions = task(10, 'MARIA', 'Prepare the captions', { status: 'In progress', details: ['[x] Draft them', 'Send them for checking'] });

describe('the progress report', () => {
  it('says who did what, when, and the listings and inquiries it found', async () => {
    const [page, ...rest] = await pagesOf(progressPaper([captions, listing], 'December 10, 2026', 'daily'));
    expect(rest).toEqual([]);
    for (const words of ['DAILY PROGRESS REPORT', 'December 10, 2026', 'Thursday', '1 INTERN, 2 TASKS', 'MARIA', 'Look for listing and inquiries', '6 listings, 1 inquiry', '8:00 AM – 10:30 AM', 'Draft them', 'Send them for checking', 'In progress', 'Page 1 of 1']) {
      expect(page).toContain(words);
    }
    expect(page).not.toContain('[x]');
  });

  it('says the same in the Word file, a week under a heading for each day', async () => {
    const word = await wordText(progressPaper([captions, listing, task(11, 'PAOLO', 'File the forms')], 'December 7–11, 2026', 'weekly'));
    for (const words of ['DAILY PROGRESS REPORT', 'December 7–11, 2026', '2 interns, 3 tasks', 'THURSDAY, DECEMBER 10, 2026', 'FRIDAY, DECEMBER 11, 2026', 'MARIA', '6 listings, 1 inquiry', '8:00 AM – 10:30 AM', '☑ Draft them', '☐ Send them for checking', 'In progress', 'PAOLO']) {
      expect(word).toContain(words);
    }
  });

  it('marks a checklist item done or open', () => {
    const [, table] = progressPaper([captions], 'December 10, 2026', 'daily').blocks;
    const cell = table.kind === 'table' ? table.groups[0].rows[0][0] : [];
    expect(cell.map((line) => [line.mark, line.runs[0].text])).toEqual([[undefined, 'Prepare the captions'], ['done', 'Draft them'], ['open', 'Send them for checking']]);
  });

  it('runs over pages without losing a task, repeating the headings and the name', async () => {
    const many = Array.from({ length: 60 }, (_, i) => task(10, 'MARIA', `Task number ${i + 1}.`));
    const pages = await pagesOf(progressPaper([...many, task(11, 'PAOLO', 'File the forms')], 'December 7–11, 2026', 'weekly'));
    expect(pages.length).toBeGreaterThan(2);
    for (const { task: words } of many) expect(pages.join(' ').split(words)).toHaveLength(2);
    expect(pages[1]).toContain('INTERN TASK TIME STATUS');
    expect(pages[1]).toMatch(/MARIA continued/);
    expect(pages.at(-1)).toContain('FRIDAY, DECEMBER 11, 2026');
    expect(pages.at(-1)).toContain(`Page ${pages.length} of ${pages.length}`);
  });
});

describe('the weekly school report', () => {
  const who = { intern: 'Maria Clarissa D. Santos', period: 'December 7, 2026 – December 11, 2026' };
  const days = schoolPaper({
    ...who,
    work: [
      { date: 'December 7, 2026', day: 'Monday', activities: '• Filed the forms\n  - Scanned them' },
      { date: 'December 8, 2026', day: 'Tuesday', activities: '' },
    ],
  });

  it('says the same in the PDF and the Word file', async () => {
    const [page] = await pagesOf(days);
    const word = await wordText(days);
    for (const words of [who.intern, who.period, 'Monday', 'Filed the forms', 'Scanned them', 'No recorded activities.', 'Prepared by (Student Intern)', 'Immediate Supervisor']) {
      expect(page).toContain(words);
      expect(word).toContain(words);
    }
  });

  it('prints the whole week as one summary', async () => {
    expect(await wordText(schoolPaper({ ...who, work: { summary: 'A full week.' } }))).toContain('A full week.');
  });
});

describe('the intern turnover', () => {
  it('prints a job task longer than a page to its last line', async () => {
    const steps = Array.from({ length: 150 }, (_, i) => `Step ${i + 1}.`);
    const paper = turnoverPaper('Maria Santos', 'Marketing Intern', [{ jobTask: steps.join('\n'), turnoverTo: 'Paolo Lim' }]);
    const text = (await pagesOf(paper)).join(' ');
    for (const step of steps) expect(text).toContain(step);
    expect(text).toContain('Paolo Lim');
  });

  it('prints the words between ** in bold, without the asterisks', async () => {
    const word = await wordText(turnoverPaper('Maria Santos', 'Intern', [{ jobTask: '**Catalog.** Keep it', turnoverTo: '' }]));
    expect(word).toContain('Catalog. Keep it');
  });
});

describe('what the PDF fonts can draw', () => {
  it('keeps names and pesos, and makes the rest plain', () => {
    expect(drawable('Peña – ₱1,500.00 “ok”')).toBe('Peña – ₱1,500.00 “ok”');
    expect(drawable('𝗙𝗼𝗿 𝗟𝗲𝗮𝘀𝗲 → 45m² 🎉')).toBe('For Lease -> 45m² ');
    expect(drawable('中')).toBe('?');
  });
});
