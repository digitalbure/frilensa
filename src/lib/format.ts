// Display-only helpers: one way to show money and dates on every screen.
// Nothing here changes stored values or any bookkeeping maths.

const nf = new Intl.NumberFormat('en-FJ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1250 -> "1,250.00" (no symbol; use under an "FJD" column header). */
export function formatAmount(n: number | null | undefined): string {
  const v = Number.isFinite(n as number) ? (n as number) : 0;
  return nf.format(Math.abs(v) < 0.005 ? 0 : v);
}

/** 1250 -> "FJD 1,250.00"; negatives -> "-FJD 1,250.00"; brackets for reports. */
export function formatMoney(n: number | null | undefined, currency = 'FJD', opts: { brackets?: boolean } = {}): string {
  const v = Number.isFinite(n as number) ? (n as number) : 0;
  const body = `${currency} ${formatAmount(Math.abs(v))}`;
  if (v < -0.004) return opts.brackets ? `(${body})` : `-${body}`;
  return body;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-11" (or an ISO timestamp) -> "11 Dec 2026". Anything unreadable is returned as typed. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] || m[2]} ${m[1]}`;
}

const dayNumber = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : NaN;
};

/** Days from today to a date: positive = in the future. */
export function daysUntil(iso: string, today = new Date().toISOString().slice(0, 10)): number {
  return dayNumber(iso) - dayNumber(today);
}

/** "Due today", "Due in 5 days", "3 days overdue". */
export function relativeDue(iso: string | null | undefined, today?: string): string {
  if (!iso) return '';
  const d = daysUntil(iso, today);
  if (!Number.isFinite(d)) return '';
  if (d === 0) return 'Due today';
  if (d === 1) return 'Due tomorrow';
  if (d > 1) return `Due in ${d} days`;
  return d === -1 ? '1 day overdue' : `${-d} days overdue`;
}
