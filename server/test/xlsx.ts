import { PassThrough } from 'node:stream';
import { ZipWriter } from '../src/zip.ts';

// Building small .xlsx files for the import tests, shaped like the ones Google Sheets downloads.

export type Value = string | number | null | { inline: string } | { rich: string[] };
export type Cell = Value | { value: Value; fill: string };

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const columnName = (index: number) => {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};
/** A cell with a fill colour, as Google Sheets saves a coloured cell. */
export const filled = (value: Value, fill: string): Cell => ({ value, fill });

/** A small .xlsx shaped like the one Google Sheets downloads: workbook, relationships, shared strings, styles and sheets. */
export async function buildXlsx(tabs: { name: string; rows: Cell[][] }[]): Promise<Buffer> {
  const strings: string[] = [];
  const stringIndex = (xml: string) => {
    const found = strings.indexOf(xml);
    if (found >= 0) return found;
    strings.push(xml);
    return strings.length - 1;
  };
  const fills: string[] = [];
  const styleOf = (fill: string | null) => {
    if (!fill) return 0;
    if (!fills.includes(fill)) fills.push(fill);
    return fills.indexOf(fill) + 1;
  };
  const sheets = tabs.map((tab) => {
    const rows = tab.rows
      .map((cells, rowIndex) => {
        const number = rowIndex + 1;
        const body = cells
          .map((cell, columnIndex) => {
            const ref = `${columnName(columnIndex)}${number}`;
            const isFilled = cell !== null && typeof cell === 'object' && 'fill' in cell;
            const value: Value = isFilled ? cell.value : (cell as Value);
            const s = styleOf(isFilled ? cell.fill : null);
            if (value === null) return `<c r="${ref}" s="${s}"/>`;
            if (typeof value === 'number') return `<c r="${ref}" s="${s}"><v>${value}</v></c>`;
            if (typeof value === 'object' && 'inline' in value) return `<c r="${ref}" s="${s}" t="inlineStr"><is><t>${escapeXml(value.inline)}</t></is></c>`;
            const xml =
              typeof value === 'object'
                ? value.rich.map((run) => `<r><rPr><b/></rPr><t xml:space="preserve">${escapeXml(run)}</t></r>`).join('')
                : `<t xml:space="preserve">${escapeXml(value)}</t>`;
            return `<c r="${ref}" s="${s}" t="s"><v>${stringIndex(xml)}</v></c>`;
          })
          .join('');
        return `<row r="${number}" spans="1:${cells.length}">${body}</row>`;
      })
      .join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  });
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fills count="${fills.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="lightGray"/></fill>${fills
    .map((fill) => `<fill><patternFill patternType="solid"><fgColor rgb="${fill}"/><bgColor rgb="${fill}"/></patternFill></fill>`)
    .join('')}</fills><cellXfs count="${fills.length + 1}"><xf borderId="0" fillId="0" fontId="0" numFmtId="0" xfId="0" applyAlignment="1"><alignment readingOrder="0"/></xf>${fills
    .map((_fill, index) => `<xf borderId="0" fillId="${index + 2}" fontId="0" numFmtId="0" xfId="0" applyFill="1"/>`)
    .join('')}</cellXfs></styleSheet>`;
  const parts: Buffer[] = [];
  const out = new PassThrough();
  out.on('data', (part: Buffer) => parts.push(part));
  const zip = new ZipWriter(out);
  await zip.add('[Content_Types].xml', Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
  await zip.add(
    'xl/workbook.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr/><sheets>${tabs
        .map((tab, index) => `<sheet state="visible" name="${escapeXml(tab.name)}" sheetId="${index + 1}" r:id="rId${index + 3}"/>`)
        .join('')}</sheets></workbook>`,
    ),
    { compress: true },
  );
  await zip.add(
    'xl/_rels/workbook.xml.rels',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${tabs
        .map(
          (_tab, index) =>
            `<Relationship Id="rId${index + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
        )
        .join('')}</Relationships>`,
    ),
  );
  await zip.add('xl/styles.xml', Buffer.from(styles), { compress: true });
  await zip.add(
    'xl/sharedStrings.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((xml) => `<si>${xml}</si>`).join('')}</sst>`,
    ),
    { compress: true },
  );
  for (const [index, sheet] of sheets.entries()) await zip.add(`xl/worksheets/sheet${index + 1}.xml`, Buffer.from(sheet), { compress: true });
  await zip.finish();
  return Buffer.concat(parts);
}
