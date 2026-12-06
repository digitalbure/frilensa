// Concierge Mode: a done-for-you service. A customer asks for a job, the Frilensa team quotes it, and once the
// customer accepts, a team member works inside the customer's books (through Team access, for a limited time, which
// the customer can stop at any time) and delivers. Payment is arranged and recorded by hand. Shared by the app and the server.

export type ConciergeKind = 'bookkeeping' | 'invoicing' | 'vat' | 'payroll' | 'catalogue' | 'bookings';

export const CONCIERGE_KINDS: Record<ConciergeKind, { name: string; blurb: string; ask: string }> = {
  bookkeeping: { name: 'Bookkeeping catch-up', blurb: 'We enter and sort your receipts, expenses and bank items, then reconcile your books.', ask: 'Which months, and what do you have (receipts, bank statements, M-PAiSA records)?' },
  invoicing: { name: 'Invoicing and chasing', blurb: 'We prepare your invoices from your job notes and get your payment reminders ready. You review and send them.', ask: 'Which jobs or clients, and how should we word reminders?' },
  vat: { name: 'VAT and tax filing prep', blurb: 'We prepare your VAT return and provisional tax summary for you to approve and file.', ask: 'Which VAT period or tax year?' },
  payroll: { name: 'Payroll runs', blurb: 'We prepare your PAYE and FNPF pay run each period for you to approve.', ask: 'Pay period, how often you pay, and who is on your payroll?' },
  catalogue: { name: 'Products and services setup', blurb: 'We set up and tidy your services, products and rates in your books.', ask: 'What do you sell, and where are your current prices written down?' },
  bookings: { name: 'Bookings setup help', blurb: 'We work out what can be booked, its hours and prices, and give you step-by-step setup. The booking page stays in your hands, so you switch it on.', ask: 'What do customers book, and when are you available?' }
};
export const CONCIERGE_KIND_IDS = Object.keys(CONCIERGE_KINDS) as ConciergeKind[];

export type ConciergeStatus = 'requested' | 'quoted' | 'accepted' | 'in_progress' | 'delivered' | 'completed' | 'declined' | 'cancelled';

export const STATUS_LABEL: Record<ConciergeStatus, string> = {
  requested: 'Waiting for a quote', quoted: 'Quote ready', accepted: 'Accepted: waiting to start', in_progress: 'In progress',
  delivered: 'Delivered: please check', completed: 'Completed', declined: 'Quote declined', cancelled: 'Cancelled'
};
export const OPEN_STATUSES: ConciergeStatus[] = ['requested', 'quoted', 'accepted', 'in_progress', 'delivered'];
export const isOpen = (s: ConciergeStatus) => OPEN_STATUSES.includes(s);

export type Actor = 'customer' | 'team';
/** What each side may do from each status. The server enforces this; the app uses it to show the right buttons. */
export const ACTIONS: Record<string, { from: ConciergeStatus[]; to: ConciergeStatus; by: Actor }> = {
  quote: { from: ['requested', 'quoted'], to: 'quoted', by: 'team' },
  accept: { from: ['quoted'], to: 'accepted', by: 'customer' },
  decline: { from: ['quoted'], to: 'declined', by: 'customer' },
  start: { from: ['accepted'], to: 'in_progress', by: 'team' },
  deliver: { from: ['in_progress'], to: 'delivered', by: 'team' },
  complete: { from: ['delivered'], to: 'completed', by: 'customer' },
  cancel: { from: ['requested', 'quoted', 'accepted', 'in_progress', 'delivered'], to: 'cancelled', by: 'customer' },
  close: { from: ['requested', 'quoted', 'accepted', 'in_progress', 'delivered'], to: 'cancelled', by: 'team' }
};
export const canDo = (action: keyof typeof ACTIONS, status: ConciergeStatus, by: Actor) => ACTIONS[action].by === by && ACTIONS[action].from.includes(status);

export interface Quote { amount: number; currency: string; etaDays: number; note: string; quotedAt: string }
export interface ConciergeEvent { at: string; by: Actor; text: string }
export interface RequestInput { kind: ConciergeKind; title: string; details: string; from?: string; to?: string; urgency: 'normal' | 'soon' }

const text = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '';
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Cleans a new request. Returns it, or what is wrong. */
export function cleanRequest(raw: any): RequestInput | string {
  const kind = raw?.kind as ConciergeKind;
  if (!CONCIERGE_KIND_IDS.includes(kind)) return 'Choose what you need help with.';
  const title = text(raw?.title, 100);
  if (!title) return 'Give the job a short title.';
  const details = text(raw?.details, 2000);
  if (details.length < 10) return 'Tell us a little more about what you need.';
  const from = isDate(raw?.from) ? raw.from : undefined, to = isDate(raw?.to) ? raw.to : undefined;
  if (from && to && to < from) return 'The end date is before the start date.';
  return { kind, title, details, ...(from ? { from } : {}), ...(to ? { to } : {}), urgency: raw?.urgency === 'soon' ? 'soon' : 'normal' };
}

/** Cleans a quote from the team. Returns it, or what is wrong. */
export function cleanQuote(raw: any, currency: string, now: string): Quote | string {
  const amount = Math.round(Number(raw?.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return 'Enter the price.';
  const etaDays = Math.round(Number(raw?.etaDays));
  if (!Number.isFinite(etaDays) || etaDays < 1 || etaDays > 120) return 'Enter how many days it will take (1 to 120).';
  const note = text(raw?.note, 1000);
  if (!note) return 'Say what the price includes and how to pay.';
  return { amount, currency, etaDays, note, quotedAt: now };
}

/** When team access to the customer's books ends if nobody ends it sooner. */
export const accessExpiry = (nowMs: number, days: number) => new Date(nowMs + Math.max(1, Math.min(90, Math.round(days) || 30)) * 86_400_000).toISOString();
export const accessExpired = (until: string | undefined, nowMs: number) => !!until && Date.parse(until) <= nowMs;
