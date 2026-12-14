import { InternProfile } from '../types';

export function isLegacyOrBelow90EmployeeNo(
  profile: Pick<InternProfile, 'employee_no' | 'source'>
): boolean {
  if (profile.source === 'legacy') return true;
  const raw = (profile.employee_no || '').trim().toUpperCase();
  if (!raw || raw.startsWith('LEGACY-')) return true;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return false;
  const num = parseInt(digits, 10);
  return !Number.isNaN(num) && num <= 89;
}

export function getFirstName(fullName: string): string {
  const trimmed = (fullName || '').trim();
  if (!trimmed) return '';
  return trimmed.split(/\s+/)[0].toUpperCase();
}

let historicalAliases: Record<string, string> = {};

/** Old first names and nicknames → employee number. Loaded with the records from the server; none in the code. */
export function setHistoricalAliases(aliases: Record<string, string>): void {
  historicalAliases = { ...aliases };
}

export function getHistoricalAliases(): Record<string, string> {
  return { ...historicalAliases };
}

export function getHistoricalAliasesForEmpNo(employeeNo: string): string[] {
  const target = (employeeNo || '').trim().toUpperCase();
  if (!target) return [];
  return Object.entries(historicalAliases)
    .filter(([, emp]) => emp.toUpperCase() === target)
    .map(([alias]) => alias);
}

export function formatTitleCaseName(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (word.length <= 2 && /^[A-Z]+$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

export function formatInternApgId(yearInput: string | number | undefined, empNoInput: string): string {
  const cleanYear = String(yearInput ?? '2026').replace(/\D/g, '') || '2026';
  const cleanEmp = (empNoInput || '').trim().replace(/^APG-\d{4}-/i, '');
  return cleanEmp ? `APG-${cleanYear}-${cleanEmp}` : `APG-${cleanYear}-`;
}

export function parseInternApgId(
  profile?: Pick<InternProfile, 'employee_no' | 'user_id'> | null
): { year: string; empNo: string; formattedId: string } {
  if (!profile) {
    return { year: '2026', empNo: '', formattedId: '' };
  }
  const rawUserId = (profile.user_id || '').trim();
  const userMatch = rawUserId.match(/^APG-(\d{1,4})-(.*)$/i);
  const rawEmp = (profile.employee_no || '').trim();
  const empMatch = rawEmp.match(/^APG-(\d{1,4})-(.*)$/i);

  const year = userMatch ? userMatch[1] : empMatch ? empMatch[1] : '2026';
  const empNo = empMatch ? empMatch[2] : rawEmp;
  const formattedId = empNo ? `APG-${year}-${empNo}` : '';
  return { year, empNo, formattedId };
}

export function findInternByEmployeeNo(
  directory: InternProfile[],
  employeeNo: string
): InternProfile | undefined {
  const target = (employeeNo || '').trim().toUpperCase();
  if (!target) return undefined;
  return directory.find(
    (p) =>
      p.employee_no.trim().toUpperCase() === target ||
      (p.user_id && p.user_id.trim().toUpperCase() === target)
  );
}

export function findInternByDisplayName(
  directory: InternProfile[],
  displayName: string
): InternProfile | undefined {
  const target = (displayName || '').trim().toUpperCase();
  if (!target) return undefined;
  return directory.find((p) => p.display_name.trim().toUpperCase() === target);
}

export function findInternProfile(
  directory: InternProfile[],
  identifier: string
): InternProfile | undefined {
  const target = (identifier || '').trim().toUpperCase();
  if (!target) return undefined;
  return (
    directory.find((p) => p.employee_no.trim().toUpperCase() === target) ||
    directory.find((p) => p.user_id && p.user_id.trim().toUpperCase() === target) ||
    directory.find((p) => p.display_name.trim().toUpperCase() === target) ||
    directory.find((p) => p.full_name.trim().toUpperCase() === target)
  );
}

export function getNextLegacyPlaceholderId(directory: InternProfile[]): string {
  const usedNumbers = new Set<number>();
  for (const p of directory) {
    const raw = p.employee_no.trim().toUpperCase();
    if (!raw || raw.startsWith('LEGACY-')) continue;
    const digits = raw.replace(/\D/g, '');
    if (!digits) continue;
    const n = parseInt(digits, 10);
    if (!Number.isNaN(n)) {
      usedNumbers.add(n);
    }
  }
  let candidate = 89;
  while (candidate >= 1 && usedNumbers.has(candidate)) {
    candidate--;
  }
  if (candidate >= 1) {
    return String(candidate);
  }
  return getNextNumericEmployeeNo(directory);
}

export function getNextNumericEmployeeNo(directory: InternProfile[]): string {
  let maxNum = 126;
  for (const p of directory) {
    const raw = p.employee_no.trim().toUpperCase();
    if (raw.startsWith('LEGACY-')) continue;
    const digits = raw.replace(/\D/g, '');
    const parsed = parseInt(digits, 10);
    if (!Number.isNaN(parsed) && parsed > maxNum && parsed < 10000) {
      maxNum = parsed;
    }
  }
  return String(maxNum + 1);
}
