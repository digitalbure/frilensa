// Direct links into the app: /finance, /finance/ledger, /invoices/<id>, /clients, ... and the older
// /?tab=services&open=<id> form. Reading a link and writing one live here so a refresh or a pasted link
// opens the same screen. Public pages (/docs, /book, /reserve, /privacy, /terms, /marketplace, /oauth) are never touched.
import { isFinanceTab, type FinanceTab } from './financeTabs';

export type AppTab = 'dashboard' | 'directory' | 'billing' | 'clients' | 'services' | 'catalogue' | 'marketplace' | 'settings' | 'projects' | 'assistant' | 'bookings';
export const APP_TABS: AppTab[] = ['dashboard', 'directory', 'marketplace', 'billing', 'clients', 'catalogue', 'services', 'settings', 'projects', 'assistant', 'bookings'];

export interface DeepLink { tab: AppTab; docId?: string; financeTab?: FinanceTab }

// Words people (and other apps) use, mapped to the app's own screens. Finance is the "services" screen.
const WORDS: Record<string, AppTab> = {
  home: 'dashboard', dashboard: 'dashboard',
  finance: 'services', books: 'services', bookkeeping: 'services', services: 'services',
  invoices: 'billing', invoice: 'billing', billing: 'billing', quotes: 'billing', documents: 'billing',
  clients: 'clients', projects: 'projects', catalogue: 'catalogue', settings: 'settings',
  assistant: 'assistant', bookings: 'bookings'
};

const ID = /^[A-Za-z0-9_-]{1,200}$/;

/** What a link means, or null when it is not an in-app link (so nothing is changed). */
export function parseDeepLink(pathname: string, search: string): DeepLink | null {
  const params = new URLSearchParams(search);
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  let tab: AppTab | undefined;
  let docId: string | undefined;
  let financeTab: FinanceTab | undefined;

  if (parts.length) {
    tab = WORDS[parts[0].toLowerCase()];
    if (!tab) return null;
    const rest = parts[1];
    if (rest) {
      if (tab === 'services' && isFinanceTab(rest.toLowerCase())) financeTab = rest.toLowerCase() as FinanceTab;
      else if (tab === 'billing' && ID.test(rest)) docId = rest;
    }
  } else {
    const q = params.get('tab');
    if (q) tab = WORDS[q.toLowerCase()] ?? (APP_TABS.includes(q as AppTab) ? q as AppTab : undefined);
  }
  const open = params.get('open');
  if (open && ID.test(open)) { docId = open; tab = tab ?? 'billing'; }
  const fin = params.get('finance');
  if (fin && isFinanceTab(fin.toLowerCase())) { financeTab = fin.toLowerCase() as FinanceTab; tab = tab ?? 'services'; }
  return tab ? { tab, ...(docId ? { docId } : {}), ...(financeTab ? { financeTab } : {}) } : null;
}

/** The address for a screen (and open document), as it is shown in the address bar. */
export function deepLinkPath(tab: AppTab, docId?: string | null): string {
  if (tab === 'dashboard') return '/?app=1';
  if (tab === 'services') return '/finance';
  if (tab === 'billing') return docId && ID.test(docId) ? `/invoices/${docId}` : '/invoices';
  return `/${tab}`;
}

/** Pages the address bar may be rewritten on: the home address and our own deep links. Anything else is a public page or flow. */
export const canRewriteAddress = (pathname: string): boolean => {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  return parts.length === 0 || !!WORDS[parts[0].toLowerCase()];
};
