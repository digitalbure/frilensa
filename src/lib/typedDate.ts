// Dates people type as dd/mm/yyyy (Fiji order). The value stored everywhere stays YYYY-MM-DD.

const pad = (n: number) => String(n).padStart(2, '0');

function valid(y: number, m: number, d: number): string | null {
  if (!(y >= 1900 && y <= 2200) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Reads what was typed: dd/mm/yyyy, d/m/yy, dd-mm-yyyy, dd.mm.yyyy, or an ISO yyyy-mm-dd. A two-digit year means 20yy.
 * Returns YYYY-MM-DD, or null when it isn't a real date (31/02/2026, 13/13/2026, half-typed).
 */
export function parseTypedDate(text: string): string | null {
  const t = (text || '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[\/.\-\s](\d{1,2})[\/.\-\s](\d{2}|\d{4})$/);
  if (m) return valid(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = t.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (m) return valid(+m[3], +m[2], +m[1]);
  return null;
}

/** YYYY-MM-DD as dd/mm/yyyy; anything else comes back as typed. */
export function formatTypedDate(iso: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || '');
}
