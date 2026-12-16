import { formatMoney } from '../lib/format';
import { describeCreatedVia } from '../lib/createdVia';
import { useEffect, useMemo, useState } from 'react';
import { setOpenDialog } from '../lib/returnTo';
import { noEnterSubmit } from '../lib/enterGuard';
import { feeNote } from '../lib/paymentFee';
import TypedDateInput from './TypedDateInput';
import { X, Pencil, Trash2 } from 'lucide-react';
import type { CRMData, DocumentPayment } from '../types';
import { paymentsOf } from '../lib/documentPayments';
import { editPayment, removePayment, ledgerEntryFor } from '../lib/paymentEdits';
import { VAT_TREATMENTS, invoiceTreatment, type VatTreatment } from '../lib/vatTreatment';
import { appConfirm } from '../lib/appConfirm';
import { findLedgerCandidates, linkPaymentToLedger, unlinkPaymentFromLedger } from '../lib/ledgerGaps';
import { PACK_CURRENCY } from '../lib/countryPack';

const METHODS = ['Vodafone M-PAiSA', 'Digicel MyCash', 'Westpac Fiji Bank Transfer', 'BSP Fiji Bank Transfer', 'ANZ Fiji Bank Transfer', 'HFC Bank Transfer', 'Credit / Debit Card', 'Cash / Cheque', 'Direct Bank Deposit', 'PayPal / Payoneer'];
const fmt = (n: number, cur: string) => formatMoney(n, cur);

/** The payments on one invoice, each with Edit and Remove. Changes go through lib/paymentEdits (ledger, receipt, status and the audit log). */
export default function InvoicePaymentsModal({ data, docId, onUpdateData, onClose }: { data: CRMData; docId: string; onUpdateData: (d: CRMData) => void; onClose: () => void }) {
  const doc = data.documents.find(d => d.id === docId);
  useEffect(() => { setOpenDialog(`payments:${docId}`); return () => setOpenDialog(null); }, [docId]);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ date: '', amount: '', method: '', reference: '', accountId: '', vat: 'standard' as VatTreatment });
  const [error, setError] = useState('');
  const [showLog, setShowLog] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const home = data.userProfile.defaultCurrency || PACK_CURRENCY;
  const cur = doc?.currency || home;
  const accounts = useMemo(() => (data.bankAccounts || []).filter(a => !a.archived && (!a.businessId || a.businessId === doc?.businessId)), [data.bankAccounts, doc?.businessId]);
  if (!doc || doc.type !== 'invoice') return null;
  const payments = paymentsOf(doc).slice().sort((a, b) => a.date.localeCompare(b.date));
  const actor = data.userProfile.email || data.userProfile.name || undefined;
  const accountName = (id?: string) => accounts.find(a => a.id === id)?.name || (id ? 'Account' : 'Not assigned');

  const start = (p: DocumentPayment) => {
    const tx = ledgerEntryFor(data, doc, p);
    setError('');
    setEditing(p.id);
    setForm({ date: p.date, amount: String(p.amount), method: p.method || '', reference: p.reference || '', accountId: tx?.accountId || p.accountId || '', vat: (tx?.vatTreatment as VatTreatment) || invoiceTreatment(doc) });
  };
  const save = (p: DocumentPayment) => {
    const r = editPayment(data, doc.id, p.id, { date: form.date, amount: parseFloat(form.amount), method: form.method, reference: form.reference, accountId: form.accountId, vatTreatment: form.vat }, { by: actor });
    if (r.error) { setError(r.error); return; }
    onUpdateData(r.data);
    setEditing(null);
  };
  const remove = async (p: DocumentPayment) => {
    const ok = await appConfirm(`Remove this payment of ${fmt(p.amount, cur)} from ${p.date}? Its ledger entry is reversed, its receipt is voided and the invoice balance goes back up.`, { confirmLabel: 'Remove payment' });
    if (!ok) return;
    const r = removePayment(data, doc.id, p.id, { by: actor });
    if (r.error) { setError(r.error); return; }
    onUpdateData(r.data);
  };

  const input = 'h-10 w-full border border-slate-300 rounded-lg px-3 text-sm bg-white';
  const label = 'block text-sm font-medium text-slate-700 mb-1';
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="pay-modal-title" className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div>
            <h2 id="pay-modal-title" className="text-lg font-semibold text-slate-900">Payments on invoice {doc.documentNumber}</h2>
            <p className="text-sm text-slate-500 mt-1">Invoice total {fmt(doc.total, cur)} · paid {fmt(doc.amountPaid ?? 0, cur)} · balance due {fmt(doc.balanceDue ?? Math.max(0, doc.total - (doc.amountPaid ?? 0)), cur)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3">
          {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
          {payments.length === 0 && <p className="text-sm text-slate-500">No payments are recorded on this invoice.</p>}
          {payments.map(p => {
            const tx = ledgerEntryFor(data, doc, p);
            const receipt = p.receiptId ? data.documents.find(d => d.id === p.receiptId) : undefined;
            return (
              <div key={p.id} className="border border-slate-200 rounded-lg p-4">
                {editing === p.id ? (
                  <form onKeyDown={noEnterSubmit} onSubmit={e => { e.preventDefault(); save(p); }} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label><span className={label}>Date</span><TypedDateInput required value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className={input} /></label>
                    <label><span className={label}>Amount ({cur})</span><input type="number" step="0.01" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className={`${input} text-right`} /></label>
                    <label><span className={label}>Method</span><input list="pay-methods" value={form.method} onChange={e => setForm({ ...form, method: e.target.value })} className={input} /><datalist id="pay-methods">{METHODS.map(m => <option key={m} value={m} />)}</datalist></label>
                    <label><span className={label}>Money went into</span>
                      <select value={form.accountId} onChange={e => setForm({ ...form, accountId: e.target.value })} className={input}>
                        <option value="">Not assigned</option>
                        {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select></label>
                    <label><span className={label}>Reference</span><input value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} className={input} /></label>
                    {tx && <label><span className={label}>VAT on this payment</span>
                      <select value={form.vat} onChange={e => setForm({ ...form, vat: e.target.value as VatTreatment })} className={input}>
                        {VAT_TREATMENTS.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                      </select></label>}
                    <div className="sm:col-span-2 flex justify-end gap-2">
                      <button type="button" onClick={() => setEditing(null)} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer">Cancel</button>
                      <button type="submit" className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium cursor-pointer">Save changes</button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <p className="font-medium text-slate-900 tabular-nums">{fmt(p.amount, cur)} <span className="font-normal text-slate-500">on {p.date}</span></p>
                      <p className="text-slate-500">{p.method || 'No method'} · {accountName(tx?.accountId || p.accountId)}{p.reference ? ` · Ref ${p.reference}` : ''}</p>
                      <p className="text-slate-500">{tx ? `VAT: ${VAT_TREATMENTS.find(t => t.id === ((tx.vatTreatment as VatTreatment) || invoiceTreatment(doc)))?.label || 'Standard rate'}` : 'No ledger line, so no VAT recorded'}</p>
                      <p className="text-slate-500" data-testid="payment-ledger-state">{tx ? `In your ledger: ${(tx.date || '').slice(0, 10)} · ${home} ${tx.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${tx.description ? ` · ${tx.description}` : ''}` : 'Not in your ledger'}{receipt ? ` · Receipt ${receipt.documentNumber}${receipt.status === 'cancelled' ? ' (voided)' : ''}` : ''}</p>
                      {p.createdVia && <p data-testid="created-via" className="text-slate-500">{describeCreatedVia(p.createdVia)}</p>}
                      {tx && feeNote(tx, home) && <p className="text-slate-500" data-testid="payment-fee-note">Received: {feeNote(tx, home)} (for reference; reports are unchanged)</p>}
                      {tx ? (
                        <button type="button" onClick={() => { setError(''); onUpdateData(unlinkPaymentFromLedger(data, doc.id, p.id)); }} className="text-xs text-slate-500 underline cursor-pointer">Unlink from this ledger line</button>
                      ) : linking === p.id ? (() => {
                        const near = findLedgerCandidates(data, doc, p, 45);
                        const others = (data.transactions || []).filter(t => t.amount > 0 && !t.ownerEntry && !t.transferId && !t.expenseId && !t.documentId && !t.paymentId && (!t.businessId || t.businessId === doc.businessId) && !near.some(c => c.txId === t.id)).sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 25);
                        return (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <select aria-label="Ledger line to link" value={pick} onChange={e => setPick(e.target.value)} className="h-9 border border-slate-300 rounded-lg px-2 text-sm bg-white max-w-full">
                              <option value="">Choose a ledger line…</option>
                              {near.length > 0 && <optgroup label="Looks like this payment">{near.map(c => <option key={c.txId} value={c.txId}>{c.txDate} · {c.txAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })} · {c.txDescription.slice(0, 40)}</option>)}</optgroup>}
                              <optgroup label="Other money-in lines">{others.map(t => <option key={t.id} value={t.id}>{(t.date || '').slice(0, 10)} · {t.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} · {(t.description || '').slice(0, 40)}</option>)}</optgroup>
                            </select>
                            <button type="button" disabled={!pick} onClick={() => { const r = linkPaymentToLedger(data, doc.id, p.id, pick); if (r.error) { setError(r.error); return; } setError(''); onUpdateData(r.data); setLinking(null); setPick(''); }} className="h-9 px-3 rounded-lg bg-sky-700 disabled:opacity-50 text-white text-sm font-medium cursor-pointer">Link</button>
                            <button type="button" onClick={() => { setLinking(null); setPick(''); }} className="text-sm text-slate-500 cursor-pointer">Cancel</button>
                          </div>
                        );
                      })() : (
                        <button type="button" onClick={() => { setLinking(p.id); setPick(''); }} className="text-sm font-medium text-sky-800 cursor-pointer">Link to an existing ledger line</button>
                      )}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button type="button" onClick={() => start(p)} aria-label={`Edit payment of ${fmt(p.amount, cur)}`} className="p-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"><Pencil className="w-4 h-4" /></button>
                      <button type="button" onClick={() => remove(p)} aria-label={`Remove payment of ${fmt(p.amount, cur)}`} className="p-2 rounded-lg border border-slate-300 text-red-600 hover:bg-red-50 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {(doc.paymentLog?.length || 0) > 0 && (
            <div>
              <button type="button" onClick={() => setShowLog(s => !s)} className="text-sm font-medium text-sky-800 cursor-pointer">{showLog ? 'Hide' : 'Show'} change history ({doc.paymentLog!.length})</button>
              {showLog && (
                <ul className="mt-2 divide-y divide-slate-100 border border-slate-200 rounded-lg text-sm">
                  {doc.paymentLog!.slice().reverse().map((l, i) => (
                    <li key={i} className="px-3 py-2">
                      <p className="text-slate-900">{l.action === 'removed' ? 'Removed' : 'Edited'} a payment of {fmt(l.before.amount, cur)} from {l.before.date}{l.after && (l.after.amount !== l.before.amount || l.after.date !== l.before.date) ? `, now ${fmt(l.after.amount, cur)} on ${l.after.date}` : ''}</p>
                      <p className="text-slate-500">{l.at.slice(0, 16).replace('T', ' ')}{l.by ? ` by ${l.by}` : ''}{l.note ? ` · ${l.note}` : ''}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
