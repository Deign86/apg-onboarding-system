/**
 * The address an intern signs in with, as the link document keeps it and Keystone's rules compare it with the signed-in
 * account's: trimmed and in lower case, or null when the record has none that could receive a sign-in link.
 */
export function linkEmail(email: string | null | undefined): string | null {
  const address = String(email ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address) && address.length <= 254 ? address : null;
}
