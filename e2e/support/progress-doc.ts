import { strToU8, zipSync } from 'fflate';

export interface MadeUpDay {
  date: string;
  rows: { person: string; task: string; time: string; status: string }[];
}

const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const bullet = (text: string) =>
  `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const row = (cells: string[]) => `<w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')}</w:tr>`;

/** A Word file shaped like Google's download of the office's Daily Progress Report: each day a tab, each tab a section. */
export function progressDoc(days: MadeUpDay[]): Uint8Array {
  const tabs = days.map(({ date, rows }) => {
    const header = row(['ASSIGNED PERSON', 'TASKS', 'TIME', 'STATUS'].map(paragraph));
    const body = rows.map((r) => row([paragraph(r.person), bullet(r.task), paragraph(r.time), paragraph(r.status)]));
    return `${paragraph(date)}<w:tbl>${header}${body.join('')}</w:tbl><w:p><w:pPr><w:sectPr/></w:pPr></w:p>`;
  });
  return zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${tabs.join('')}</w:body></w:document>`),
  });
}
