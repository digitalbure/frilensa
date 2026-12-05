import type { CRMData } from '../types';
import { focusActive } from './focusProfile';

// The first-week checklist on Home: a few first steps, each ticked off by what is actually in the books
// (never by hand), shown for the first three weeks or until everything is done or the person hides it.
// It only suggests; nothing here grants or removes access.

export type FirstWeekTab = 'billing' | 'clients' | 'catalogue' | 'services' | 'settings';
export interface FirstWeekItem { id: string; label: string; hint: string; done: boolean; tab: FirstWeekTab; docId?: string }
export interface FirstWeekState { startedAt?: string; dismissed?: boolean }

export const FIRST_WEEK_DAYS = 21;
/** Someone who already has this many steps done when the card would first appear is not new: hide it. */
export const ESTABLISHED_AT = 4;

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.floor((Date.parse(to) - Date.parse(from)) / DAY);

/** Steps, filtered to the parts of the app the person chose in the walkthrough (everything when they didn't). */
export function firstWeekItems(data: CRMData): FirstWeekItem[] {
  const biz = data.businesses?.find(b => b.id === data.activeBusinessId) || data.businesses?.[0];
  const docs = data.documents || [];
  const invoices = docs.filter(d => d.type === 'invoice');
  const items: (FirstWeekItem & { feature: string })[] = [
    { id: 'business', feature: '', label: 'Fill in your business details', hint: 'Name, address and TIN show on every invoice.', tab: 'settings',
      done: !!biz && !!biz.name?.trim() && !!biz.address?.trim() && !!(biz.tin?.trim() || data.userProfile?.tin?.trim()) },
    { id: 'client', feature: 'clients', label: 'Add your first client', hint: 'A name and an email is enough.', tab: 'clients', done: (data.clients || []).length > 0 },
    { id: 'service', feature: 'services', label: 'Add a service to your price list', hint: 'So invoices fill in with one tap.', tab: 'catalogue', done: (data.services || []).length > 0 },
    { id: 'payment', feature: 'invoices', label: 'Choose how clients pay you', hint: 'Bank details, M-PAiSA, MyCash or PayPal.', tab: 'settings',
      done: !!biz && (!!biz.bankDetails?.trim() || !!data.userProfile?.bankDetails?.trim() || !!biz.mPaisaId?.trim() || !!biz.myCashId?.trim() || Object.values(biz.payNow || {}).some(v => v === true)) },
    { id: 'invoice', feature: 'invoices', label: 'Send your first invoice', hint: 'Draft it, then send it as a link or an email.', tab: 'billing', docId: 'NEW_INVOICE', done: invoices.some(d => d.status !== 'draft' && d.status !== 'cancelled') },
    { id: 'paid', feature: 'invoices', label: 'Get paid and mark it paid', hint: 'Your sales, VAT and books update by themselves.', tab: 'billing', done: invoices.some(d => d.status === 'paid') },
    { id: 'expense', feature: 'finance', label: 'Record an expense', hint: 'Snap a receipt so claimable VAT is counted.', tab: 'services', done: (data.expenses || []).length > 0 }
  ];
  const focus = data.userProfile?.focus;
  return items.filter(i => !i.feature || !focusActive(focus) || focus!.features.includes(i.feature)).map(({ feature, ...rest }) => rest);
}

/**
 * What to show. `start` is true the first time (the caller saves `startedAt` once); `dismiss` is true when the person
 * already has the basics done, so the card never appears for them.
 */
export function firstWeek(data: CRMData, state: FirstWeekState | undefined, today: string) {
  const items = firstWeekItems(data);
  const done = items.filter(i => i.done).length;
  const complete = items.length > 0 && done === items.length;
  const start = !state?.startedAt;
  const dismiss = start && done >= Math.min(ESTABLISHED_AT, items.length);
  const age = state?.startedAt ? daysBetween(state.startedAt, today) : 0;
  const show = items.length > 0 && !state?.dismissed && !dismiss && !complete && age <= FIRST_WEEK_DAYS;
  return { items, done, complete, show, start, dismiss, next: items.find(i => !i.done) };
}
