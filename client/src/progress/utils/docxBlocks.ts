/**
 * The paragraphs and tables of a Word file (.docx), in order: what the Google Doc import (googleDocImport.ts) reads.
 * Google Docs' "Download → Microsoft Word" keeps each tab as its own section, merged cells as merged, and each bullet as
 * its own paragraph, which a text or Markdown download loses.
 *
 * document.xml is read in one pass over its tags, without a DOM, so the same code runs in the page and in the tests.
 */
import { strFromU8, unzipSync } from 'fflate';

export interface DocParagraph {
  kind: 'p';
  text: string;
  /** A bullet or numbered item. */
  list: boolean;
  /** How deep the bullet is: 0 for a top-level one. */
  level: number;
  /** The last paragraph of a section: in a Google Docs download, the end of a tab. */
  endsSection: boolean;
  /** All its words are struck through. */
  struck: boolean;
}

export interface DocCell {
  /** How many grid columns the cell covers. */
  span: number;
  /** A cell merged with the ones above or below it: 'restart' starts the merge, 'continue' is covered by it. */
  merge: 'restart' | 'continue' | null;
  paragraphs: DocParagraph[];
}

export interface DocTable {
  kind: 'table';
  rows: DocCell[][];
}

export type DocBlock = DocParagraph | DocTable;

export const NOT_A_DOCX = 'This is not a Word file (.docx). In Google Docs, choose File → Download → Microsoft Word (.docx).';

/** The blocks of a .docx file's main document. Throws with the sentence to show when the file is not one. */
export function readDocxBlocks(bytes: Uint8Array): DocBlock[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (file) => file.name === 'word/document.xml' });
  } catch {
    throw new Error(NOT_A_DOCX);
  }
  const xml = files['word/document.xml'];
  if (!xml) throw new Error(NOT_A_DOCX);
  return parseDocumentXml(strFromU8(xml));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return match ? match[1] : null;
}

interface OpenTable {
  table: DocTable;
  row: DocCell[] | null;
  cell: DocCell | null;
}

/** The blocks of word/document.xml. Exported for the tests. */
export function parseDocumentXml(xml: string): DocBlock[] {
  const blocks: DocBlock[] = [];
  const tables: OpenTable[] = [];
  const paragraphs: DocParagraph[] = [];
  let inText = false;
  let inRun = false;
  let runStruck = false;
  // Per open paragraph: letters struck through and not.
  const letterCounts: { struck: number; plain: number }[] = [];
  // Word keeps a copy of some content for older readers (mc:Fallback); reading it too would double the text.
  let fallbackDepth = 0;

  const place = (paragraph: DocParagraph) => {
    const parent = paragraphs[paragraphs.length - 1];
    if (parent) {
      // A paragraph inside a paragraph (a text box): its words join the outer one.
      if (paragraph.text) parent.text = parent.text ? `${parent.text} ${paragraph.text}` : paragraph.text;
      return;
    }
    const open = tables[tables.length - 1];
    if (open?.cell) open.cell.paragraphs.push(paragraph);
    else blocks.push(paragraph);
  };

  const token = /<[^>]*>|[^<]+/g;
  let match: RegExpExecArray | null;
  while ((match = token.exec(xml))) {
    const piece = match[0];
    if (piece[0] !== '<') {
      if (inText && fallbackDepth === 0 && paragraphs.length) {
        const text = decode(piece);
        paragraphs[paragraphs.length - 1].text += text;
        const letters = text.replace(/\s/g, '').length;
        const counts = letterCounts[letterCounts.length - 1];
        if (runStruck) counts.struck += letters;
        else counts.plain += letters;
      }
      continue;
    }
    if (piece[1] === '?' || piece[1] === '!') continue;
    const closing = piece[1] === '/';
    const selfClosing = piece.endsWith('/>');
    const name = piece.slice(closing ? 2 : 1).match(/^[\w:.-]+/)?.[0] ?? '';

    if (name === 'mc:Fallback') {
      if (!selfClosing) fallbackDepth += closing ? -1 : 1;
      continue;
    }
    if (fallbackDepth > 0) continue;

    const paragraph = paragraphs[paragraphs.length - 1];
    const open = tables[tables.length - 1];
    switch (name) {
      case 'w:p':
        if (closing) {
          const done = paragraphs.pop();
          const counts = letterCounts.pop();
          if (done && counts) done.struck = counts.struck > 0 && counts.plain === 0;
          if (done) place(done);
        } else {
          const fresh: DocParagraph = { kind: 'p', text: '', list: false, level: 0, endsSection: false, struck: false };
          if (selfClosing) place(fresh);
          else {
            paragraphs.push(fresh);
            letterCounts.push({ struck: 0, plain: 0 });
          }
        }
        break;
      case 'w:r':
        inRun = !closing && !selfClosing;
        runStruck = false;
        break;
      // In a run's settings; the paragraph mark's own setting (outside any run) does not strike its words.
      case 'w:strike':
      case 'w:dstrike':
        if (inRun && !closing) runStruck = !/w:val="(?:false|0|off)"/.test(piece);
        break;
      case 'w:t':
        inText = !closing && !selfClosing;
        break;
      // Typed tabs and line breaks only: <w:tab> is also a tab stop in a paragraph's settings.
      case 'w:tab':
        if (paragraph && inRun && !closing) paragraph.text += ' ';
        break;
      case 'w:br':
      case 'w:cr':
        if (paragraph && inRun && !closing) paragraph.text += '\n';
        break;
      case 'w:numPr':
        if (paragraph && !closing) paragraph.list = true;
        break;
      case 'w:ilvl':
        if (paragraph && !closing) paragraph.level = Number(attribute(piece, 'w:val')) || 0;
        break;
      case 'w:sectPr':
        if (paragraph && !closing) paragraph.endsSection = true;
        break;
      case 'w:tbl':
        if (!closing) {
          tables.push({ table: { kind: 'table', rows: [] }, row: null, cell: null });
        } else {
          const done = tables.pop();
          const outer = tables[tables.length - 1];
          if (!done) break;
          // A table inside a cell: its paragraphs become the cell's.
          if (outer?.cell) outer.cell.paragraphs.push(...done.table.rows.flat().flatMap((cell) => cell.paragraphs));
          else blocks.push(done.table);
        }
        break;
      case 'w:tr':
        if (!open) break;
        if (!closing) open.row = [];
        else if (open.row) {
          open.table.rows.push(open.row);
          open.row = null;
        }
        break;
      case 'w:tc':
        if (!open) break;
        if (!closing) open.cell = { span: 1, merge: null, paragraphs: [] };
        else if (open.cell) {
          open.row?.push(open.cell);
          open.cell = null;
        }
        break;
      case 'w:gridSpan':
        if (open?.cell && !closing) open.cell.span = Math.max(1, Number(attribute(piece, 'w:val')) || 1);
        break;
      case 'w:vMerge':
        if (open?.cell && !closing) open.cell.merge = attribute(piece, 'w:val') === 'restart' ? 'restart' : 'continue';
        break;
      default:
        break;
    }
  }
  return blocks;
}
