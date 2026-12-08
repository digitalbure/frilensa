// Search from anywhere: clients, documents, projects, services, screens, Finance screens and Settings sections.
// Pure and local (it searches what is already in the workspace on the device; nothing is sent anywhere), so it can be tested.
// A result only says where to go. The screens open the item themselves, and what you may see is already decided by the
// walkthrough, modules and shared books, which the caller passes in as `tabs`.

import { FINANCE_GROUPS } from './financeTabs';

export type ResultKind = 'client' | 'document' | 'project' | 'service' | 'screen' | 'setting';
export type SearchTab = 'dashboard' | 'billing' | 'clients' | 'projects' | 'bookings' | 'catalogue' | 'services' | 'marketplace' | 'directory' | 'assistant' | 'settings';

export interface SearchResult {
  key: string;
  kind: ResultKind;
  title: string;
  subtitle: string;
  tab: SearchTab;
  /** A document id for Billing. */
  docId?: string;
  /** A form or item the target screen opens on arrival (client:<id>, project:<id>, finance:<tab>). */
  launch?: string;
  /** A Settings section id. */
  section?: string;
  score: number;
}

/** Settings sections people look for. Keep in step with SettingsView's sections (a test checks every id exists there). */
export const SETTINGS_ENTRIES: Array<{ id: string; label: string; words: string }> = [
  { id: 'profile', label: 'Profile and tax', words: 'vat tin tax currency name email phone notifications' },
  { id: 'team', label: 'Team and accountant', words: 'accountant invite viewer editor share books' },
  { id: 'features', label: 'My features', words: 'hide show tabs walkthrough focus' },
  { id: 'plan', label: 'Plan and usage', words: 'subscription upgrade billing renewal limits ai usage' },
  { id: 'businesses', label: 'Businesses and branding', words: 'logo colour business details tin address transfer' },
  { id: 'documents', label: 'Document numbers', words: 'prefix invoice number numbering quote receipt' },
  { id: 'fees', label: 'Fees and taxes', words: 'vat ecal stt surcharge levy tax' },
  { id: 'payments', label: 'Pay now', words: 'paypal card online payment bank m-paisa mycash' },
  { id: 'automation', label: 'Reminders and automation', words: 'reminder overdue recurring retainer chase' },
  { id: 'email', label: 'Email', words: 'sender smtp send email domain' },
  { id: 'api', label: 'API and AI assistants', words: 'api key mcp claude chatgpt token' },
  { id: 'webhooks', label: 'Webhooks', words: 'webhook notify events' },
  { id: 'data', label: 'Sync and backups', words: 'backup export download restore import sync' },
  { id: 'help', label: 'Help', words: 'help how to article guide support' },
  { id: 'updates', label: 'Release notes', words: 'release notes changelog what is new version' },
  { id: 'account', label: 'Delete account', words: 'delete close account remove' }
];

const SCREENS: Array<{ tab: SearchTab; label: string; words: string }> = [
  { tab: 'dashboard', label: 'Home', words: 'dashboard overview today' },
  { tab: 'billing', label: 'Billing', words: 'invoices quotes receipts credit notes documents' },
  { tab: 'clients', label: 'Clients', words: 'customers contacts' },
  { tab: 'projects', label: 'Projects', words: 'jobs tasks timer' },
  { tab: 'bookings', label: 'Bookings', words: 'reserve calendar hire rental' },
  { tab: 'catalogue', label: 'Services', words: 'catalogue prices rates products rate card' },
  { tab: 'services', label: 'Finance', words: 'bookkeeping expenses money accounts' },
  { tab: 'marketplace', label: 'Marketplace', words: 'rent list gear listings' },
  { tab: 'directory', label: 'Directory', words: 'find businesses listing' },
  { tab: 'assistant', label: 'Assistant', words: 'ai chat ask help' },
  { tab: 'settings', label: 'Settings', words: 'preferences account' }
];

const norm = (s: unknown) => (typeof s === 'string' || typeof s === 'number' ? String(s) : '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const digits = (s: string) => s.replace(/\D/g, '');

/** How well a query matches a title and some extra text. 0 means no match. Every word of the query must match. */
export function scoreMatch(query: string, title: string, extra: string[] = []): number {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return 0;
  const t = norm(title);
  const hay = [t, ...extra.map(norm)].join(' \u0001 ');
  const hayDigits = digits(hay);
  let score = 0;
  for (const w of words) {
    const isNumber = /^[\d+\-()]+$/.test(w) && digits(w).length >= 3;
    if (!hay.includes(w) && !(isNumber && hayDigits.includes(digits(w)))) return 0;
    if (t === w) score += 100;
    else if (t.startsWith(w)) score += 60;
    else if (t.split(/[\s\-_/.,()]+/).some(p => p.startsWith(w))) score += 40;
    else if (t.includes(w)) score += 25;
    else score += 10;
  }
  return score;
}

interface SearchData {
  clients?: Array<{ id: string; name?: string; contactPerson?: string; contactName?: string; email?: string; phone?: string; tin?: string }>;
  documents?: Array<{ id: string; type?: string; documentNumber?: string; clientId?: string; businessId?: string; status?: string; total?: number; currency?: string; issueDate?: string; items?: Array<{ description?: string }> }>;
  projects?: Array<{ id: string; name?: string; description?: string; clientId?: string; status?: string }>;
  services?: Array<{ id?: string; name?: string; description?: string; category?: string }>;
  businesses?: Array<{ id: string; name?: string }>;
}

export interface SearchOptions {
  /** Screens the person can see. A result for any other screen is left out. */
  tabs: string[];
  /** False in someone else's books: Settings entries are left out. */
  settings?: boolean;
  /** Most results to return. */
  limit?: number;
}

const DOC_NAMES: Record<string, string> = { quote: 'Quote', invoice: 'Invoice', receipt: 'Receipt', credit_note: 'Credit note' };
const STATUS_NAMES: Record<string, string> = { draft: 'Draft', sent: 'Sent', partial: 'Part paid', paid: 'Paid', cancelled: 'Cancelled', accepted: 'Accepted' };

export function searchAll(data: SearchData | undefined, query: string, opts: SearchOptions): SearchResult[] {
  const q = (query || '').trim();
  if (q.length < 1 || !data) return [];
  const on = new Set(opts.tabs);
  const out: SearchResult[] = [];
  const add = (r: Omit<SearchResult, 'score'>, score: number) => { if (score > 0 && on.has(r.tab)) out.push({ ...r, score }); };
  const clientName = new Map((data.clients || []).map(c => [c.id, c.name || '']));

  for (const c of data.clients || []) {
    const s = scoreMatch(q, c.name || '', [c.contactPerson || '', c.contactName || '', c.email || '', c.phone || '', c.tin || '']);
    add({ key: `client:${c.id}`, kind: 'client', title: c.name || 'Unnamed client', subtitle: [c.contactPerson || c.contactName, c.email || c.phone].filter(Boolean).join(' · ') || 'Client', tab: 'clients', launch: `client:${c.id}` }, s ? s + 5 : 0);
  }
  for (const d of data.documents || []) {
    const cn = d.clientId ? clientName.get(d.clientId) || '' : '';
    const s = scoreMatch(q, d.documentNumber || '', [cn, DOC_NAMES[d.type || ''] || '', STATUS_NAMES[d.status || ''] || '', d.total != null ? String(d.total) : '', ...(d.items || []).slice(0, 8).map(i => i.description || '')]);
    const money = d.total != null ? `${d.currency || ''} ${d.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim() : '';
    add({ key: `doc:${d.id}`, kind: 'document', title: d.documentNumber || DOC_NAMES[d.type || ''] || 'Document', subtitle: [DOC_NAMES[d.type || ''], cn, money, STATUS_NAMES[d.status || '']].filter(Boolean).join(' · '), tab: 'billing', docId: d.id }, s);
  }
  for (const p of data.projects || []) {
    const cn = p.clientId ? clientName.get(p.clientId) || '' : '';
    add({ key: `project:${p.id}`, kind: 'project', title: p.name || 'Untitled project', subtitle: [cn, p.status ? p.status.replace(/_/g, ' ') : ''].filter(Boolean).join(' · ') || 'Project', tab: 'projects', launch: `project:${p.id}` }, scoreMatch(q, p.name || '', [p.description || '', cn]));
  }
  const seenService = new Set<string>();
  for (const sv of data.services || []) {
    const name = sv.name || '';
    if (!name || seenService.has(norm(name))) continue;
    seenService.add(norm(name));
    add({ key: `service:${sv.id || name}`, kind: 'service', title: name, subtitle: sv.category ? `Service · ${sv.category}` : 'Service', tab: 'catalogue' }, scoreMatch(q, name, [sv.description || '', sv.category || '']));
  }
  for (const sc of SCREENS) add({ key: `screen:${sc.tab}`, kind: 'screen', title: sc.label, subtitle: 'Screen', tab: sc.tab }, scoreMatch(q, sc.label, [sc.words]) * 0.9);
  for (const g of FINANCE_GROUPS) for (const t of g.tabs) {
    add({ key: `finance:${t.id}`, kind: 'screen', title: t.label, subtitle: `Finance · ${g.label}`, tab: 'services', launch: `finance:${t.id}` }, scoreMatch(q, t.label, [g.label, 'finance']) * 0.9);
  }
  if (opts.settings !== false) for (const e of SETTINGS_ENTRIES) {
    add({ key: `setting:${e.id}`, kind: 'setting', title: e.label, subtitle: 'Settings', tab: 'settings', section: e.id }, scoreMatch(q, e.label, [e.words]) * 0.8);
  }

  out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return out.slice(0, opts.limit ?? 24);
}

/** Screens to suggest before anything is typed. */
export function suggestedScreens(tabs: string[]): SearchResult[] {
  const on = new Set(tabs);
  return SCREENS.filter(s => on.has(s.tab)).map(s => ({ key: `screen:${s.tab}`, kind: 'screen' as const, title: s.label, subtitle: 'Screen', tab: s.tab, score: 0 }));
}
