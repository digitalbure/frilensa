// The public landing page at "/" (server/landing.ts renders it). Content and rules live here, as plain data, so the
// words can be reviewed in one place and the routing rules tested.
//
// Nothing here talks about plans or prices: Frilensa is in private beta. Claims are limited to what the app does today.

/** Query keys that still show the landing page (campaign tags and the persona headline). Any other key means the
 *  visitor is on their way somewhere in the app (a sign-up link, a shared document, a portal, a sign-in link…). */
export const LANDING_KEYS = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'for', 'ref']);

/** True when "/" with this query should show the landing page rather than the app. */
export function showsLanding(query: Record<string, unknown>): boolean {
  return Object.keys(query || {}).every(k => LANDING_KEYS.has(k));
}

export interface Persona {
  id: string;
  /** In the list, e.g. "Tour and dive operators". */
  name: string;
  /** The headline when a campaign link says ?for=id. */
  headline: string;
  /** One line under the name. */
  line: string;
  /** What they use it for: short and concrete. */
  uses: string[];
  /** A real moment from their week. */
  moment: string;
}

export const PERSONAS: Persona[] = [
  {
    id: 'tourism', name: 'Tour, dive and hire operators',
    headline: 'Quotes, bookings and deposits for operators who live by the tide.',
    line: 'Dive shops, charters, tours, boat and gear hire',
    uses: [
      'A booking page and rate card guests can use any time, with seasonal rates and add-ons priced on the server',
      'Quotes that turn into invoices, with a deposit up front and the balance later',
      'Gear lists that keep your services current when you use Packer Tools'
    ],
    moment: 'A group of six asks for a quote at 9pm. It is priced, sent and waiting for a deposit before you close the laptop.'
  },
  {
    id: 'freelance', name: 'Freelancers and creatives',
    headline: 'Invoice like a studio, even if it is just you and a laptop.',
    line: 'Photographers, designers, writers, video and music',
    uses: [
      'Quotes and invoices in your own branding, shared as a link or emailed',
      'Track what a client has been billed, paid and still owes, in one statement',
      'Record the tax a client withheld from you, so your books match what you were really paid'
    ],
    moment: 'A client asks "did I already pay for the March shoot?" You send their statement instead of searching WhatsApp.'
  },
  {
    id: 'consulting', name: 'Consultants and trainers',
    headline: 'Professional paperwork for people who sell their time.',
    line: 'Advisers, coaches, trainers and specialists',
    uses: [
      'Projects and tasks next to the invoices they produce',
      'A client portal where clients see quotes and invoices without an account',
      'Reminders that chase late invoices politely, so you do not have to'
    ],
    moment: 'Three invoices are 30 days late. Reminders go out in your name; you only hear back from the ones who reply.'
  },
  {
    id: 'trades', name: 'Trades and contractors',
    headline: 'Quote the job, buy the materials, get paid, know what is left.',
    line: 'Builders, electricians, mechanics, cleaners, landscapers',
    uses: [
      'Quotes with materials and labour, then an invoice from the same page',
      'Supplier bills with due dates, so nothing is paid late or twice',
      'Contractor payments with the provisional tax worked out for you'
    ],
    moment: 'The supplier invoice is due Friday. It shows on Home on Wednesday, with what the job still has to earn.'
  },
  {
    id: 'shops', name: 'Shops, cafés and studios',
    headline: 'Close the till, then close the books before the month ends.',
    line: 'Retail, food, salons, studios and small teams',
    uses: [
      'Daily takings counted into the VAT return',
      'Payroll with PAYE and FNPF worked out, and pay runs recorded',
      'Money accounts for the till, bank and M-PAiSA, with balances you can trust'
    ],
    moment: 'VAT return day. The sales, the VAT on purchases and the amount to pay are already added up.'
  },
  {
    id: 'bookkeepers', name: 'Bookkeepers and accountants',
    headline: 'Clean books from your clients, without the chasing.',
    line: 'People who keep other people’s books',
    uses: [
      'Invite your clients’ books as an accountant, with view or edit access',
      'A balanced double-entry journal built from every invoice, payment and expense',
      'Trial balance, profit and loss and ledger reports, ready to export'
    ],
    moment: 'A client says "everything is in Frilensa". You open their books and the journal already balances.'
  }
];

export const personaFor = (id: unknown): Persona | undefined => PERSONAS.find(p => p.id === id);

/** Names the landing page may count (the server accepts only these; names only, never who). */
export const LANDING_EVENTS = ['view', 'cta_join', 'cta_signin', 'cta_updates', 'persona_open', 'updates_sent', 'scroll_end'] as const;
export type LandingEvent = typeof LANDING_EVENTS[number];
export const isLandingEvent = (v: unknown): v is LandingEvent => (LANDING_EVENTS as readonly string[]).includes(v as string);

/** The example invoice drawn in the hero. It is arithmetic on invented figures, with the VAT rate Frilensa is set to. */
export function exampleInvoice(vatRate: number) {
  const lines = [
    { what: 'Two-tank dive, group of six', qty: 6, rate: 180 },
    { what: 'Equipment hire', qty: 6, rate: 35 },
    { what: 'Boat charter, half day', qty: 1, rate: 650 }
  ].map(l => ({ ...l, amount: l.qty * l.rate }));
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const vat = Math.round(subtotal * vatRate) / 100;
  return { lines, subtotal, vat, total: Math.round((subtotal + vat) * 100) / 100, vatRate };
}

export const fjd = (n: number) => `F$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
