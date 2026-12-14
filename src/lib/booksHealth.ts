import { findReceiptMismatches } from './paymentEdits';
import { findPaymentLinkProposals, findHomeAmountDifferences } from './ledgerGaps';
import type { CRMData } from '../types';
import { findLedgerGaps, findPaymentVatMismatches, findLedgerMismatches } from './ledgerGaps';
import { latestUnfiledPeriod } from './vatFilings';

// "Books health" on Home: the gaps in this business's books, in plain words, each with one button.
// `fix` gaps are changed by the app only after the person confirms; `open` gaps take them to the place to look.
// Nothing here changes data by itself.

export type HealthTab = 'billing' | 'services' | 'settings';
export interface HealthGap {
  id: string;
  title: string;
  detail: string;
  count: number;
  /** Specific records behind the gap, each with a way to open it. */
  items?: { label: string; docId?: string; canSplit?: boolean }[];
  action: { kind: 'fix'; label: string } | { kind: 'review'; label: string } | { kind: 'open'; label: string; tab: HealthTab };
}

export const RECEIPT_MIN_AMOUNT = 100;

/** How urgent a gap is: figures that are probably wrong, then things not yet connected, then reminders. */
export type HealthUrgency = 'wrong' | 'links' | 'warning';
export const URGENCY_ORDER: HealthUrgency[] = ['wrong', 'links', 'warning'];
export const URGENCY_TITLE: Record<HealthUrgency, { title: string; help: string }> = {
  wrong: { title: 'Money that looks wrong', help: 'Amounts that disagree with each other. Your totals can be off until these are sorted.' },
  links: { title: 'Things not connected yet', help: 'Records that should be tied together, or are missing a line. Totals are mostly right, but reports are less complete.' },
  warning: { title: 'Worth a look', help: 'Reminders and missing details. Nothing is wrong with your figures.' }
};
const URGENCY_OF: Record<string, HealthUrgency> = {
  mismatch: 'wrong', vatMissed: 'wrong', homeAmounts: 'wrong', paymentVat: 'wrong', receipts_mismatch: 'wrong', ledgerMatch: 'wrong',
  ledger: 'links', paymentLinks: 'links', accounts: 'links',
  details: 'warning', receipts: 'warning', overdue: 'warning', vat: 'warning'
};
export const urgencyOf = (id: string): HealthUrgency => URGENCY_OF[id] || 'warning';
/** The gaps grouped by urgency (most urgent first, empty groups left out). */
export function groupByUrgency<T extends { id: string }>(gaps: T[]): { urgency: HealthUrgency; gaps: T[] }[] {
  return URGENCY_ORDER.map(urgency => ({ urgency, gaps: gaps.filter(g => urgencyOf(g.id) === urgency) })).filter(g => g.gaps.length);
}

export function booksHealth(data: CRMData, businessId: string | undefined, today: string): HealthGap[] {
  if (!businessId) return [];
  const biz = data.businesses.find(b => b.id === businessId);
  const gaps: HealthGap[] = [];

  const allGaps = findLedgerGaps(data, businessId);
  const withMatch = allGaps.filter(g => g.matches.length);
  const ledger = allGaps.filter(g => !g.matches.length);
  if (ledger.length) gaps.push({ id: 'ledger', count: ledger.length,
    title: `${ledger.length} paid invoice${ledger.length === 1 ? ' is' : 's are'} not in your Ledger`,
    detail: 'The money is recorded as received but your balances and reports leave it out. Each line below shows what the invoice\'s payments add up to and what the Ledger holds for it.',
    items: ledger.slice(0, 8).map(g => ({ label: `${g.number}${g.client ? ` · ${g.client}` : ''}: paid ${g.currency} ${g.paid.toLocaleString('en-US', { minimumFractionDigits: 2 })}, in the Ledger ${g.inLedger.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, docId: g.docId })),
    action: { kind: 'fix', label: ledger.length === 1 ? 'Add it to the Ledger' : `Add all ${ledger.length} to the Ledger` } });
  if (withMatch.length) gaps.push({ id: 'ledgerMatch', count: withMatch.length,
    title: `${withMatch.length} paid invoice${withMatch.length === 1 ? ' may' : 's may'} already be in your Ledger`,
    detail: 'A Ledger line you entered by hand looks like the same payment. Link it instead of adding another, or the money is counted twice.',
    items: withMatch.map(g => ({ label: `${g.number}${g.client ? ` · ${g.client}` : ''}`, docId: g.docId })),
    action: { kind: 'review', label: 'Review the matches' } });

  const vatBad = findPaymentVatMismatches(data);
  if (vatBad.length) gaps.push({ id: 'paymentVat', count: vatBad.length,
    title: `${vatBad.length} payment${vatBad.length === 1 ? ' shows' : 's show'} too much VAT`,
    detail: 'Part payments carry the whole invoice\'s VAT instead of their share. You see each line before anything changes.',
    action: { kind: 'review', label: 'Review the lines' } });

  const unlinked = findPaymentLinkProposals(data, businessId);
  if (unlinked.length) gaps.push({ id: 'paymentLinks', count: unlinked.length,
    title: `${unlinked.length} payment${unlinked.length === 1 ? ' has' : 's have'} a Ledger line that isn't linked`,
    detail: 'The Ledger line for the payment is there, but the payment window says there is none. Linking changes no amounts.',
    items: unlinked.slice(0, 8).map(u => ({ label: `${u.number}: ${u.paymentDate} · ${u.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} → ${u.txDescription || 'Ledger line'}`, docId: u.docId })),
    action: { kind: 'fix', label: 'Link them' } });

  const homeDiff = findHomeAmountDifferences(data, businessId);
  if (homeDiff.length) gaps.push({ id: 'homeAmounts', count: homeDiff.length,
    title: `${homeDiff.length} payment${homeDiff.length === 1 ? ' shows' : 's show'} a different amount from ${homeDiff.length === 1 ? 'its' : 'their'} Ledger line`,
    detail: 'The Ledger line is what reached the account. Client totals and Collected use it, so fix the payment to match. You see each one first.',
    items: homeDiff.slice(0, 8).map(h => ({ label: `${h.number}: payment ${h.onPayment.toLocaleString('en-US', { minimumFractionDigits: 2 })} vs Ledger ${h.inLedger.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, docId: h.docId })),
    action: { kind: 'review', label: 'Review the amounts' } });

  const recMis = findReceiptMismatches(data, businessId);
  if (recMis.length) gaps.push({ id: 'receipts_mismatch', count: recMis.length,
    title: `${recMis.length} receipt${recMis.length === 1 ? " doesn't" : "s don't"} match ${recMis.length === 1 ? 'its' : 'their'} payment`,
    detail: 'A receipt should say what the payment says. Making it match changes only the receipt (its number stays). You see each one first.',
    items: recMis.slice(0, 8).map(r => ({ label: `${r.receiptNumber}: receipt ${r.currency} ${r.receiptTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} vs payment ${r.paymentAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${r.number})`, docId: r.docId })),
    action: { kind: 'review', label: 'Review the receipts' } });

  const missed = (data.documents || []).filter(d => d.businessId === businessId && d.vatMissed && d.status !== 'draft' && d.status !== 'cancelled');
  if (missed.length) gaps.push({ id: 'vatMissed', count: missed.length,
    title: `${missed.length} sale${missed.length === 1 ? ' was' : 's were'} marked "VAT was missed"`,
    detail: 'VAT should have been charged. The fix is a credit note for the invoice and a corrected invoice, made by you. Frilensa never makes them or emails the client. Nothing on the sale was changed.',
    items: missed.slice(0, 8).map(d => ({ label: `${d.documentNumber}: ${d.issueDate}`, docId: d.id })),
    action: { kind: 'open', label: 'Open the first invoice', tab: 'billing' } });

  const mismatch = findLedgerMismatches(data, businessId);
  if (mismatch.length) gaps.push({ id: 'mismatch', count: mismatch.length,
    title: `${mismatch.length} invoice${mismatch.length === 1 ? '' : 's'} where the Ledger doesn't match what was received`,
    detail: 'The Ledger lines linked to the invoice add up to more or less than its payments. Check for a typo or a double entry.',
    items: mismatch.map(m => ({ label: `${m.number}: Ledger ${m.currency} ${m.inLedger.toLocaleString('en-US', { minimumFractionDigits: 2 })} vs received ${m.currency} ${m.received.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, docId: m.docId, canSplit: m.kind === 'over' })),
    action: { kind: 'open', label: 'Open the first invoice', tab: 'billing' } });

  if (biz && (!biz.name?.trim() || !biz.address?.trim() || !(biz.tin?.trim() || data.userProfile?.tin?.trim()))) gaps.push({ id: 'details', count: 1,
    title: 'Your business details are incomplete',
    detail: 'Name, address and TIN appear on every invoice and VAT return.',
    action: { kind: 'open', label: 'Fill them in', tab: 'settings' } });

  const accounts = (data.bankAccounts || []).filter(a => !a.archived && (!a.businessId || a.businessId === businessId));
  if (!accounts.length && (data.documents || []).some(d => d.businessId === businessId)) gaps.push({ id: 'accounts', count: 1,
    title: 'No bank, cash or mobile-money account set up',
    detail: 'Add where your money sits so balances and the journal can show it.',
    action: { kind: 'open', label: 'Add an account', tab: 'services' } });

  const noReceipt = (data.expenses || []).filter(e => e.businessId === businessId && Math.abs(e.amount) >= RECEIPT_MIN_AMOUNT && !e.receiptImage && !e.receiptFile && !e.bill && e.isVatClaimable !== false);
  if (noReceipt.length) gaps.push({ id: 'receipts', count: noReceipt.length,
    title: `${noReceipt.length} expense${noReceipt.length === 1 ? '' : 's'} claiming VAT without a receipt`,
    detail: `FRCS can ask for the receipt behind any VAT you claim. Shown for expenses of ${RECEIPT_MIN_AMOUNT} or more.`,
    action: { kind: 'open', label: 'Add receipts', tab: 'services' } });

  const overdue = (data.documents || []).filter(d => d.businessId === businessId && d.type === 'invoice' && (d.status === 'sent' || d.status === 'partial') && d.dueDate && d.dueDate < today);
  if (overdue.length) gaps.push({ id: 'overdue', count: overdue.length,
    title: `${overdue.length} invoice${overdue.length === 1 ? ' is' : 's are'} overdue`,
    detail: 'Past the due date and not fully paid.',
    action: { kind: 'open', label: 'See overdue invoices', tab: 'billing' } });

  const vatRegistered = (data.userProfile?.defaultVatRate ?? 0) > 0;
  const unfiled = vatRegistered ? latestUnfiledPeriod(data, businessId, today) : null;
  if (unfiled) gaps.push({ id: 'vat', count: 1,
    title: 'A VAT period is not marked as filed',
    detail: `${unfiled.from} to ${unfiled.to}. Open the VAT return, check the figures and mark it filed once you've filed with FRCS.`,
    action: { kind: 'open', label: 'Open the VAT return', tab: 'services' } });

  return gaps;
}
