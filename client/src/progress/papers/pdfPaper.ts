/**
 * A paper (paper.ts) as an A4 PDF: real text in Poppins, which can be searched and copied. A row stays on one page
 * unless it is taller than a page; a table that runs on repeats its headings, and an intern whose tasks run on, their
 * name.
 */
import { jsPDF } from 'jspdf';
import medium from '../../fonts/print/Poppins-Medium.ttf?inline';
import regular from '../../fonts/print/Poppins-Regular.ttf?inline';
import semibold from '../../fonts/print/Poppins-SemiBold.ttf?inline';
import logo from '../../assets/logo-paper.png?inline';
import { type Block, type Cell, COMPANY, type Column, type Line, type Paper, type Tone } from './paper';

type Rgb = [number, number, number];
type Weight = 400 | 500 | 600;

const COLOUR: Record<Tone, Rgb> = {
  ink: [24, 23, 20],
  muted: [98, 94, 85],
  gold: [138, 101, 12],
  green: [46, 110, 70],
  red: [166, 58, 38],
};
const TINT: Rgb = [250, 246, 235];
const LINE: Rgb = [198, 162, 84];
const HAIR: Rgb = [222, 216, 202];

const FONT = 'Poppins';
const MARGIN = 42;
/** Where the last row of a page may end: above the foot. */
const FOOT = 58;
const PAD = { x: 8, top: 7, bottom: 6 };
const SIZE = { body: 8.8, small: 8.2 };
const LEADING = { body: 11.8, small: 11.4 };
/** How far a checklist's or bullet's words are set in. */
const INDENT = 12;
/** From a line's top to where its letters stand. */
const BASELINE = 8.2;

/** What the fonts can draw: Latin letters, everyday punctuation and the peso sign (fonts/print/README.md). */
const DRAWN =
  /[\u0020-\u007e\u00a0-\u0107\u010a-\u011b\u011e-\u0123\u0128-\u0131\u0136\u0137\u0139-\u0148\u014c-\u015b\u015e-\u0165\u0168-\u017e\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020\u2022\u2026\u2030\u2039\u203a\u20ac\u20b1\u2122\u2212]/u;
const INSTEAD: Record<string, string> = { '′': "'", '″': '"', '→': '->', '←': '<-', '‑': '-', '‐': '-', '●': '•', '▪': '•', '◦': '•', '≤': '<=', '≥': '>=' };

/**
 * Text the fonts can draw. Styled letters pasted from a post (𝗙𝗼𝗿 𝗹𝗲𝗮𝘀𝗲) become plain ones, an emoji is left out, and a
 * letter of another alphabet prints as "?" so a reader sees something was there.
 */
export function drawable(text: string): string {
  return Array.from(text.normalize('NFC').replace(/[\t\u2000-\u200a\u202f]/g, ' '))
    .map((ch) => {
      if (DRAWN.test(ch)) return ch;
      if (INSTEAD[ch]) return INSTEAD[ch];
      const simple = ch.normalize('NFKD').replace(/\p{M}/gu, '');
      if (simple && Array.from(simple).every((c) => DRAWN.test(c))) return simple;
      return /\p{L}/u.test(ch) ? '?' : '';
    })
    .join('');
}

interface Word {
  text: string;
  weight: Weight;
  width: number;
  /** A space stands before it. */
  apart: boolean;
}

/** A line as it is drawn: part of a paragraph, wrapped to its column. */
interface Drawn {
  words: Word[];
  size: number;
  height: number;
  colour: Rgb;
  indent: number;
  mark?: Line['mark'];
}

interface TableCell {
  lines: Drawn[];
  centre: boolean;
}

const heightOf = (lines: Drawn[]) => lines.reduce((sum, l) => sum + l.height, 0);

class Pen {
  readonly doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
  readonly right = this.doc.internal.pageSize.getWidth() - MARGIN;
  readonly bottom = this.doc.internal.pageSize.getHeight() - FOOT;
  readonly width = this.right - MARGIN;
  y = MARGIN;

  constructor() {
    for (const [weight, file] of [[400, regular], [500, medium], [600, semibold]] as const) {
      this.doc.addFileToVFS(`${FONT}-${weight}.ttf`, file.slice(file.indexOf(',') + 1));
      this.doc.addFont(`${FONT}-${weight}.ttf`, `${FONT}${weight}`, 'normal');
    }
  }

  font(weight: Weight, size: number): void {
    this.doc.setFont(`${FONT}${weight}`, 'normal');
    this.doc.setFontSize(size);
  }

  measure(text: string, weight: Weight, size: number, tracking = 0): number {
    this.font(weight, size);
    return this.doc.getTextWidth(text) + tracking * Math.max(0, text.length - 1);
  }

  text(raw: string, x: number, y: number, o: { weight?: Weight; size?: number; colour?: Rgb; align?: 'left' | 'center' | 'right'; tracking?: number } = {}): void {
    const { weight = 400, size = SIZE.body, colour = COLOUR.ink, align = 'left', tracking = 0 } = o;
    const text = drawable(raw);
    const width = this.measure(text, weight, size, tracking);
    this.doc.setTextColor(...colour);
    this.doc.text(text, align === 'left' ? x : align === 'right' ? x - width : x - width / 2, y, { charSpace: tracking });
  }

  rule(x1: number, y1: number, x2: number, y2: number, colour: Rgb = LINE, thickness = 0.5): void {
    this.doc.setDrawColor(...colour);
    this.doc.setLineWidth(thickness);
    this.doc.line(x1, y1, x2, y2);
  }

  fill(x: number, y: number, w: number, h: number): void {
    this.doc.setFillColor(...TINT);
    this.doc.rect(x, y, w, h, 'F');
  }

  /** A paragraph wrapped to a width. A word longer than the column (a link) is cut where the column ends. */
  wrap(line: Line, column: number): Drawn[] {
    const size = line.small ? SIZE.small : SIZE.body;
    const height = line.small ? LEADING.small : LEADING.body;
    const colour = COLOUR[line.tone ?? 'ink'];
    const indent = line.mark ? INDENT : 0;
    const room = column - indent;
    const base: Weight = line.weight === 'bold' ? 600 : line.weight === 'medium' ? 500 : 400;

    const words: Word[] = [];
    let apart = false;
    for (const run of line.runs) {
      const weight = run.bold ? 600 : base;
      for (const piece of drawable(run.text).split(/( +)/)) {
        if (!piece) continue;
        if (piece.startsWith(' ')) {
          apart = true;
          continue;
        }
        let rest = piece;
        while (rest) {
          let take = rest.length;
          while (take > 1 && this.measure(rest.slice(0, take), weight, size) > room) take--;
          words.push({ text: rest.slice(0, take), weight, width: this.measure(rest.slice(0, take), weight, size), apart });
          rest = rest.slice(take);
          apart = false;
        }
      }
    }

    const space = this.measure(' ', 400, size);
    const lines: Drawn[] = [{ words: [], size, height, colour, indent, mark: line.mark }];
    let used = 0;
    for (const word of words) {
      let last = lines[lines.length - 1];
      const gap = last.words.length && word.apart ? space : 0;
      if (last.words.length && used + gap + word.width > room + 0.01) {
        last = { words: [], size, height, colour, indent };
        lines.push(last);
        used = 0;
      }
      used += (last.words.length ? gap : 0) + word.width;
      last.words.push(word);
    }
    return lines;
  }

  drawn(lines: Drawn[], x: number, top: number, column: number, centre = false): void {
    let y = top;
    for (const line of lines) {
      const space = this.measure(' ', 400, line.size);
      const width = line.words.reduce((sum, w, i) => sum + w.width + (i && w.apart ? space : 0), 0);
      let at = centre ? x + (column - width) / 2 : x + line.indent;
      if (line.mark) this.mark(line.mark, x, y + BASELINE);
      line.words.forEach((word, i) => {
        if (i && word.apart) at += space;
        this.font(word.weight, line.size);
        this.doc.setTextColor(...line.colour);
        this.doc.text(word.text, at, y + BASELINE);
        at += word.width;
      });
      y += line.height;
    }
  }

  mark(mark: NonNullable<Line['mark']>, x: number, y: number): void {
    if (mark === 'bullet' || mark === 'dash') {
      this.text(mark === 'bullet' ? '•' : '–', x + 2, y, { size: SIZE.small });
      return;
    }
    const done = mark === 'done';
    this.doc.setDrawColor(...(done ? COLOUR.ink : COLOUR.muted));
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(x, y - 6.2, 6.6, 6.6, 1, 1, 'S');
    if (done) {
      this.doc.setLineWidth(1);
      this.doc.lines([[1.5, 1.6], [2.8, -3.4]], x + 1.2, y - 3);
    }
  }

  newPage(): void {
    this.doc.addPage();
    this.y = MARGIN;
  }
}

function letterhead(pen: Pen, paper: Paper): void {
  const middle = (MARGIN + pen.right) / 2;
  pen.text(paper.title.toUpperCase(), middle, 46, { weight: 600, size: 13.5, colour: COLOUR.gold, align: 'center', tracking: 1.1 });
  pen.doc.addImage(logo, 'PNG', MARGIN, 58, 140, 42);
  pen.rule(MARGIN + 154, 62, MARGIN + 154, 96, HAIR);
  const address = pen.wrap({ runs: [{ text: COMPANY.address }], small: true, tone: 'muted' }, paper.covers ? 205 : 300);
  const leading = 10.5;
  address.forEach((line, i) => {
    const text = line.words.map((w, j) => (j && w.apart ? ' ' : '') + w.text).join('');
    pen.text(text, MARGIN + 166, 82 - ((address.length - 1) * leading) / 2 + i * leading, { size: 7.6, colour: COLOUR.muted });
  });
  if (paper.covers) {
    pen.text(paper.covers[0], pen.right, 76, { weight: 600, size: 9.5, align: 'right' });
    pen.text(paper.covers[1], pen.right, 90, { size: 8.5, colour: COLOUR.muted, align: 'right' });
  }
  pen.rule(MARGIN, 110, pen.right, 110, LINE, 1.6);
  pen.y = 122;
}

const HEAD = 20;

function table(pen: Pen, columns: Column[], groups: Extract<Block, { kind: 'table' }>['groups']): void {
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  const widths = columns.map((c) => (c.width / total) * pen.width);
  const lefts = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));
  const edges = [...lefts, pen.right];
  let top = 0;

  const open = () => {
    top = pen.y;
    pen.fill(MARGIN, pen.y, pen.width, HEAD);
    columns.forEach((c, i) => {
      const x = c.centre ? lefts[i] + widths[i] / 2 : lefts[i] + PAD.x;
      pen.text(c.title.toUpperCase(), x, pen.y + 13, { weight: 600, size: 7.2, colour: COLOUR.gold, tracking: 0.55, align: c.centre ? 'center' : 'left' });
    });
    pen.y += HEAD;
    pen.rule(MARGIN, top, pen.right, top);
    pen.rule(MARGIN, pen.y, pen.right, pen.y);
  };
  const close = () => {
    for (const x of edges) pen.rule(x, top, x, pen.y);
    pen.rule(MARGIN, pen.y, pen.right, pen.y);
  };
  const cut = () => {
    close();
    pen.newPage();
    open();
  };

  open();
  groups.forEach((group, g) => {
    const from = group.head ? 1 : 0;
    const setCell = (cell: Cell, column: number): TableCell => ({
      lines: cell.flatMap((line) => pen.wrap(line, widths[column] - PAD.x * 2)),
      centre: Boolean(columns[column].centre),
    });
    const fits = (height: number) => pen.y + height <= pen.bottom;
    const page = pen.bottom - MARGIN - HEAD;
    const rowHeight = (cells: TableCell[]) => Math.max(...cells.map((c) => heightOf(c.lines))) + PAD.top + PAD.bottom;
    let head: Drawn[] = group.head ? setCell(group.head.cell, 0).lines : [];
    const again = group.head
      ? setCell([...group.head.cell, { runs: [{ text: 'continued' }], tone: 'muted', small: true }], 0).lines
      : [];

    group.rows.forEach((row, r) => {
      const cells = row.map((cell, i) => setCell(cell, i + from));
      // Beside its first row the name has to fit too; under it, only when the row is the group's last.
      const least = (lines: Drawn[]) => (lines.length && r === group.rows.length - 1 ? heightOf(lines) + PAD.top + PAD.bottom : 0);
      let height = Math.max(rowHeight(cells), r === 0 ? least(head) : 0);

      if (!fits(height) && (height <= page || pen.bottom - pen.y < 80)) {
        cut();
        if (r > 0) head = again;
        height = Math.max(rowHeight(cells), least(head));
      }

      // Its lines go down as they fit; a row taller than a page carries on over the next.
      let rest = cells;
      for (let part = 0; ; part++) {
        const room = pen.bottom - pen.y - PAD.top - PAD.bottom;
        const whole = fits(Math.max(rowHeight(rest), part === 0 ? height : 0));
        const taken = rest.map((cell) => {
          if (whole) return cell.lines.length;
          let n = 0;
          for (let used = 0; n < cell.lines.length && used + cell.lines[n].height <= room; n++) used += cell.lines[n].height;
          return n;
        });
        const now = rest.map((cell, i) => ({ ...cell, lines: cell.lines.slice(0, taken[i]) }));
        const tall = whole ? Math.max(rowHeight(now), part === 0 ? height : 0) : pen.bottom - pen.y;

        if (g % 2) pen.fill(MARGIN, pen.y, pen.width, tall);
        // Gold above a group and under the headings, a hairline between a group's own rows.
        if (r === 0 || pen.y === top + HEAD) pen.rule(MARGIN, pen.y, pen.right, pen.y);
        else pen.rule(lefts[from], pen.y, pen.right, pen.y, HAIR);
        if (head.length) pen.drawn(head, lefts[0] + PAD.x, pen.y + PAD.top, widths[0] - PAD.x * 2);
        head = [];
        now.forEach((cell, i) => {
          const column = i + from;
          const down = cell.centre && whole ? (tall - heightOf(cell.lines)) / 2 : PAD.top;
          pen.drawn(cell.lines, lefts[column] + PAD.x, pen.y + down, widths[column] - PAD.x * 2, cell.centre);
        });
        pen.y += tall;
        if (whole) break;
        rest = rest.map((cell, i) => ({ ...cell, lines: cell.lines.slice(taken[i]) }));
        cut();
        head = again;
      }
    });
    pen.rule(MARGIN, pen.y, pen.right, pen.y);
  });
  close();
}

function block(pen: Pen, b: Block, next?: Block): void {
  switch (b.kind) {
    case 'heading': {
      // Never alone at the foot of a page: its table's headings and first row come with it.
      const row = next?.kind === 'table' ? next.groups[0]?.rows[0]?.[0] : undefined;
      const first = row ? heightOf(row.flatMap((line) => pen.wrap(line, 240))) + PAD.top + PAD.bottom : 0;
      if (pen.y + 16 + HEAD + Math.min(first, 200) > pen.bottom) pen.newPage();
      pen.text(b.text.toUpperCase(), MARGIN, pen.y + 8, { weight: 600, size: 7.6, colour: COLOUR.muted, tracking: 0.6 });
      if (b.aside) pen.text(b.aside, pen.right, pen.y + 8, { weight: 500, size: SIZE.small, colour: COLOUR.gold, align: 'right' });
      pen.y += 16;
      return;
    }
    case 'facts': {
      const width = pen.width / b.facts.length;
      const values = b.facts.map(([, value]) => pen.wrap({ runs: [{ text: value }], weight: 'bold' }, width - PAD.x * 2));
      const height = 24 + Math.max(...values.map(heightOf));
      pen.fill(MARGIN, pen.y, pen.width, height);
      pen.doc.setDrawColor(...LINE);
      pen.doc.setLineWidth(0.5);
      pen.doc.rect(MARGIN, pen.y, pen.width, height, 'S');
      b.facts.forEach(([label], i) => {
        const x = MARGIN + width * i;
        if (i) pen.rule(x, pen.y, x, pen.y + height);
        pen.text(label.toUpperCase(), x + PAD.x, pen.y + 13, { weight: 600, size: 7.2, colour: COLOUR.gold, tracking: 0.55 });
        pen.drawn(values[i], x + PAD.x, pen.y + 18, width - PAD.x * 2);
      });
      pen.y += height + 12;
      return;
    }
    case 'person': {
      const middle = (MARGIN + pen.right) / 2;
      pen.text(b.name, middle, pen.y + 14, { weight: 600, size: 12, align: 'center' });
      pen.text(b.role, middle, pen.y + 29, { size: 9.2, colour: COLOUR.muted, align: 'center' });
      pen.y += 42;
      return;
    }
    case 'table':
      table(pen, b.columns, b.groups);
      pen.y += 16;
      return;
    case 'signatures': {
      if (pen.y + 84 > pen.bottom) pen.newPage();
      const width = 190;
      const y = pen.y + 52;
      b.signers.forEach(([name, role], i) => {
        const x = i === 0 ? MARGIN : pen.right - width;
        pen.rule(x, y, x + width, y, COLOUR.ink, 0.7);
        pen.text(name, x, y + 13, { weight: 600 });
        pen.text(role, x, y + 25, { size: 7.8, colour: COLOUR.muted });
      });
      pen.y = y + 32;
    }
  }
}

/** The paper drawn, ready to save. */
export function pdfOf(paper: Paper): jsPDF {
  const pen = new Pen();
  letterhead(pen, paper);
  paper.blocks.forEach((b, i) => block(pen, b, paper.blocks[i + 1]));

  const pages = pen.doc.getNumberOfPages();
  const foot = pen.doc.internal.pageSize.getHeight() - 30;
  for (let page = 1; page <= pages; page++) {
    pen.doc.setPage(page);
    pen.rule(MARGIN, foot - 12, pen.right, foot - 12, HAIR);
    pen.text(paper.foot, MARGIN, foot, { size: 7, colour: COLOUR.muted });
    pen.text(`Page ${page} of ${pages}`, pen.right, foot, { size: 7, colour: COLOUR.muted, align: 'right' });
  }
  pen.doc.setProperties({ title: paper.foot, author: COMPANY.name });
  return pen.doc;
}
