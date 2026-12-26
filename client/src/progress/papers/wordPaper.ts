/**
 * A paper (paper.ts) as a Word file, laid out as its PDF is (pdfPaper.ts), for whoever changes it after it leaves Daily
 * Progress. Calibri, not Poppins: a school's or a supervisor's computer has it.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  type IBorderOptions,
  ImageRun,
  type ITableCellOptions,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Tab,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  VerticalAlign,
  VerticalMergeType,
  WidthType,
} from 'docx';
import logo from '../../assets/logo-paper.png?inline';
import { type Block, type Cell, COMPANY, type Line, type Paper, type Tone } from './paper';

const FONT = 'Calibri';
const COLOUR: Record<Tone, string> = { ink: '181714', muted: '625E55', gold: '8A650C', green: '2E6E46', red: 'A63A26' };
const TINT = 'FAF6EB';
const LINE = 'C6A254';
const HAIR = 'DED8CA';

/** Twentieths of a point, as Word measures: A4 with the PDF's margins. */
const PAGE = { width: 11906, height: 16838, margin: 840 };
const WIDTH = PAGE.width - PAGE.margin * 2;

const gold: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: LINE };
const hair: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: HAIR };
const none: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const NO_BORDERS = { top: none, bottom: none, left: none, right: none };
const BOX = { top: gold, bottom: gold, left: gold, right: gold };
const shaded = { type: ShadingType.CLEAR, color: 'auto', fill: TINT };
const MARGINS = { top: 90, bottom: 90, left: 150, right: 150 };

interface Style {
  /** In points. */
  size?: number;
  colour?: string;
  bold?: boolean;
  tracking?: number;
}

const words = (text: string, { size = 10, colour = COLOUR.ink, bold, tracking }: Style = {}) =>
  new TextRun({ text, font: FONT, size: Math.round(size * 2), color: colour, bold, characterSpacing: tracking });

const label = (text: string) => words(text.toUpperCase(), { size: 8.5, colour: COLOUR.gold, bold: true, tracking: 14 });

const MARKS = { done: '☑', open: '☐', bullet: '•', dash: '–' };

function paragraph(line: Line, centre: boolean, keepNext: boolean): Paragraph {
  const size = line.small ? 9.5 : 10;
  const colour = COLOUR[line.tone ?? 'ink'];
  const mark = line.mark && MARKS[line.mark];
  return new Paragraph({
    alignment: centre ? AlignmentType.CENTER : AlignmentType.LEFT,
    spacing: { before: 0, after: 30 },
    keepNext,
    ...(mark ? { indent: { left: 260, hanging: 260 }, tabStops: [{ type: TabStopType.LEFT, position: 260 }] } : {}),
    children: [
      ...(mark
        ? [
            line.mark === 'done' || line.mark === 'open'
              ? new TextRun({ text: mark, font: 'Segoe UI Symbol', size: 17, color: COLOUR.ink })
              : words(mark, { size }),
            new TextRun({ children: [new Tab()], font: FONT, size: size * 2 }),
          ]
        : []),
      ...line.runs.map((run) => words(run.text, { size, colour, bold: run.bold || Boolean(line.weight) })),
    ],
  });
}

const paragraphs = (cell: Cell, centre = false, keepNext = false) =>
  cell.length ? cell.map((line) => paragraph(line, centre, keepNext)) : [new Paragraph('')];

/** A table with no lines of its own: Word would draw black ones wherever a cell asks for none. */
const fixed = (widths: number[], rows: TableRow[]) =>
  new Table({
    width: { size: WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: { ...NO_BORDERS, insideHorizontal: none, insideVertical: none },
    rows,
  });

const cellOf = (width: number, children: Paragraph[], options: Partial<ITableCellOptions> = {}) =>
  new TableCell({ width: { size: width, type: WidthType.DXA }, margins: MARGINS, borders: BOX, ...options, children });

const gap = (after: number) => new Paragraph({ spacing: { before: 0, after: 0, line: after, lineRule: 'exact' }, children: [] });

function bytesOf(dataUrl: string): Uint8Array {
  return Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
}

function letterhead(paper: Paper): (Paragraph | Table)[] {
  const widths = paper.covers ? [3080, 4146, 3000] : [3080, 7146];
  const cell = (width: number, children: Paragraph[], borders: Partial<typeof NO_BORDERS> = {}) =>
    cellOf(width, children, {
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 60, bottom: 120, left: 0, right: 0 },
      borders: { ...NO_BORDERS, bottom: { style: BorderStyle.SINGLE, size: 12, color: LINE }, ...borders },
    });

  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [words(paper.title.toUpperCase(), { size: 15, colour: COLOUR.gold, bold: true, tracking: 40 })],
    }),
    fixed(widths, [
      new TableRow({
        children: [
          cell(widths[0], [
            new Paragraph({
              children: [
                new ImageRun({
                  type: 'png',
                  data: bytesOf(logo),
                  transformation: { width: 187, height: 56 },
                  altText: { name: 'Logo', title: 'Logo', description: 'Alpha Premier Group of Companies' },
                }),
              ],
            }),
          ]),
          cell(widths[1], [
            new Paragraph({ indent: { left: 160, right: 200 }, children: [words(COMPANY.address, { size: 8.5, colour: COLOUR.muted })] }),
          ]),
          ...(paper.covers
            ? [
                cell(widths[2], [
                  new Paragraph({ alignment: AlignmentType.RIGHT, children: [words(paper.covers[0], { size: 10.5, bold: true })] }),
                  new Paragraph({ alignment: AlignmentType.RIGHT, children: [words(paper.covers[1], { size: 9.5, colour: COLOUR.muted })] }),
                ]),
              ]
            : []),
        ],
      }),
    ]),
    gap(240),
  ];
}

/** About how many lines a cell takes, a letter being about 95 units wide. */
function linesOf(cell: Cell, width: number): number {
  const letters = (width - MARGINS.left - MARGINS.right) / 95;
  return cell.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.runs.reduce((n, r) => n + r.text.length, 0) / letters)), 0);
}

function table({ columns, groups }: Extract<Block, { kind: 'table' }>): Table {
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  const widths = columns.map((c) => Math.round((c.width / total) * WIDTH));
  widths[widths.length - 1] += WIDTH - widths.reduce((a, b) => a + b, 0);

  return fixed(widths, [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: columns.map((c, i) =>
        cellOf(
          widths[i],
          [new Paragraph({ alignment: c.centre ? AlignmentType.CENTER : AlignmentType.LEFT, keepNext: true, children: [label(c.title)] })],
          { shading: shaded },
        ),
      ),
    }),
    ...groups.flatMap((group, g) => {
      const shading = g % 2 ? shaded : undefined;
      const from = group.head ? 1 : 0;
      const heights = group.rows.map((row) => Math.max(...row.map((cell, i) => linesOf(cell, widths[i + from]))));
      // An intern's tasks stay together, since Word prints their name only beside the first; unless they fill most of a
      // page, when keeping them together would leave a hole in the one before.
      const together = heights.reduce((sum, lines) => sum + lines + 1, 0) <= 30;
      return group.rows.map((row, r) => {
        const keepNext = together && r < group.rows.length - 1;
        // Gold around the group, a hairline between its tasks.
        const borders = { ...BOX, top: r === 0 ? gold : hair, bottom: r === group.rows.length - 1 ? gold : hair };
        return new TableRow({
          // Word would start a row too tall for a page on a new one and leave the rest of the page before empty.
          cantSplit: heights[r] <= 25,
          children: [
            ...(group.head
              ? [
                  cellOf(widths[0], r === 0 ? paragraphs(group.head.cell, false, keepNext) : [new Paragraph({ keepNext, children: [] })], {
                    shading,
                    verticalMerge: group.rows.length > 1 ? (r === 0 ? VerticalMergeType.RESTART : VerticalMergeType.CONTINUE) : undefined,
                  }),
                ]
              : []),
            ...row.map((cell, i) => {
              const centre = Boolean(columns[i + from].centre);
              return cellOf(widths[i + from], paragraphs(cell, centre, keepNext), {
                shading,
                borders,
                verticalAlign: centre ? VerticalAlign.CENTER : VerticalAlign.TOP,
              });
            }),
          ],
        });
      });
    }),
  ]);
}

function block(b: Block): (Paragraph | Table)[] {
  switch (b.kind) {
    case 'heading':
      return [
        new Paragraph({
          keepNext: true,
          spacing: { after: 80 },
          tabStops: [{ type: TabStopType.RIGHT, position: WIDTH }],
          children: [
            words(b.text.toUpperCase(), { size: 9, colour: COLOUR.muted, bold: true, tracking: 10 }),
            ...(b.aside ? [new TextRun({ children: [new Tab()] }), words(b.aside, { size: 9.5, colour: COLOUR.gold, bold: true })] : []),
          ],
        }),
      ];
    case 'facts': {
      const width = WIDTH / b.facts.length;
      return [
        fixed(b.facts.map(() => width), [
          new TableRow({
            children: b.facts.map(([name, value]) =>
              cellOf(
                width,
                [new Paragraph({ spacing: { after: 20 }, children: [label(name)] }), new Paragraph({ children: [words(value, { size: 10.5, bold: true })] })],
                { shading: shaded },
              ),
            ),
          }),
        ]),
        gap(240),
      ];
    }
    case 'person':
      return [
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 20 }, children: [words(b.name, { size: 14, bold: true })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [words(b.role, { size: 10.5, colour: COLOUR.muted })] }),
      ];
    case 'table':
      return [table(b), gap(320)];
    case 'signatures': {
      const line = 3800;
      const between = WIDTH - line * 2;
      const signer = ([name, role]: [string, string]) =>
        cellOf(
          line,
          [
            new Paragraph({ keepNext: true, children: [words(name, { bold: true })] }),
            new Paragraph({ children: [words(role, { size: 9, colour: COLOUR.muted })] }),
          ],
          { margins: { top: 60, bottom: 0, left: 0, right: 0 }, borders: { ...NO_BORDERS, top: { style: BorderStyle.SINGLE, size: 6, color: COLOUR.ink } } },
        );
      return [
        new Paragraph({ keepNext: true, spacing: { before: 0, after: 0, line: 720, lineRule: 'exact' }, children: [] }),
        fixed(
          [line, between, line],
          [
            new TableRow({
              cantSplit: true,
              children: [signer(b.signers[0]), cellOf(between, [new Paragraph('')], { borders: NO_BORDERS }), signer(b.signers[1])],
            }),
          ],
        ),
      ];
    }
  }
}

const small = (children: (string | Tab | (typeof PageNumber)[keyof typeof PageNumber])[]) =>
  new TextRun({ children, font: FONT, size: 16, color: COLOUR.muted });

export function wordOf(paper: Paper): Promise<Blob> {
  return Packer.toBlob(
    new Document({
      title: paper.foot,
      creator: COMPANY.name,
      sections: [
        {
          properties: {
            page: {
              size: { width: PAGE.width, height: PAGE.height },
              margin: { top: PAGE.margin, bottom: 1000, left: PAGE.margin, right: PAGE.margin, footer: 480 },
            },
          },
          footers: {
            default: new Footer({
              children: [
                new Paragraph({
                  border: { top: { ...hair, space: 6 } },
                  tabStops: [{ type: TabStopType.RIGHT, position: WIDTH }],
                  children: [small([paper.foot]), small([new Tab(), 'Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES])],
                }),
              ],
            }),
          },
          children: [...letterhead(paper), ...paper.blocks.flatMap(block)],
        },
      ],
    }),
  );
}
