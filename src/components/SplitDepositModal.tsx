import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { planDeposit, applyDeposit } from '../lib/depositSplit';
import { balanceDueOf, withPaymentTotals } from '../lib/documentPayments';
import { showToast } from '../lib/toast';
import { PACK_CURRENCY } from '../lib/countryPack';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const METHODS = ['Bank Transfer', 'Overseas Telegraphic Transfer (TT)', 'Cash', 'M-PAiSA', 'MyCash'];

/** One bank deposit that paid several invoices: share the FJD received over them at the bank's real rate, before anything is saved. */
export default function SplitDepositModal({ data, startDocId, onUpdateData, onClose }: { data: CRMData; startDocId?: string; onUpdateData: (d: CRMData) => void; onClose: () => void }) {
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const open = useMemo(() => data.documents.filter(d => d.type === 'invoice' && d.status !== 'draft' && d.status !== 'cancelled' && d.status !== 'paid'
    && (!data.activeBusinessId || d.businessId === data.activeBusinessId))
    .sort((a, b) => (a.issueDate || '').localeCompare(b.issueDate || '')), [data]);
  const [picked, setPicked] = useState<Record<string, string>>(startDocId ? { [startDocId]: '' } : {});
  const [received, setReceived] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState('Bank Transfer');
  const [reference, setReference] = useState('');
  const [accountId, setAccountId] = useState('');
  const accounts = data.bankAccounts || [];

  const items = Object.entries(picked).map(([documentId, a]) => {
    const doc = data.documents.find(d => d.id === documentId)!;
    const balance = balanceDueOf(withPaymentTotals(doc));
    return { documentId, amount: a === '' ? balance : Number(a) };
  });
  const input = { receivedHome: Number(received), date, method, reference: reference.trim() || undefined, accountId: accountId || undefined, items };
  const plan = useMemo(() => items.length >= 2 && Number(received) > 0 ? planDeposit(data, input) : null, [data, picked, received, date, method, reference, accountId]);

  const save = () => {
    const r = applyDeposit(data, input);
    if (r.error) { showToast(r.error); return; }
    onUpdateData(r.data);
    showToast(`Recorded ${r.plan.parts.length} payments from one deposit.`);
    onClose();
  };
  const field = 'w-full h-10 border border-slate-300 rounded-lg px-3 text-sm bg-white';
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="dep-title" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl" data-testid="split-deposit">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div>
            <h2 id="dep-title" className="text-lg font-semibold text-slate-900">One deposit, several invoices</h2>
            <p className="text-sm text-slate-500 mt-1">Pick the invoices the deposit paid and what reached your account. The {home} is shared out by each invoice's amount at the bank's actual rate, and each invoice gets its own payment and Ledger line.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-600">Invoices paid by this deposit</p>
            {open.length === 0 && <p className="text-sm text-slate-500">No unpaid invoices in this business.</p>}
            {open.map(d => {
              const on = d.id in picked;
              const balance = balanceDueOf(withPaymentTotals(d));
              return (
                <div key={d.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" id={`dep-${d.id}`} checked={on} onChange={e => setPicked(p => { const n = { ...p }; if (e.target.checked) n[d.id] = ''; else delete n[d.id]; return n; })} />
                  <label htmlFor={`dep-${d.id}`} className="flex-1 min-w-0 truncate cursor-pointer">{d.documentNumber} · balance {d.currency || home} {money(balance)}</label>
                  {on && <input type="number" step="0.01" aria-label={`Amount paid on ${d.documentNumber}`} value={picked[d.id]} placeholder={balance.toFixed(2)} onChange={e => setPicked(p => ({ ...p, [d.id]: e.target.value }))} className="w-32 h-9 border border-slate-300 rounded-lg px-2 text-sm text-right" />}
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-slate-600">Received in your account ({home})<input type="number" step="0.01" value={received} onChange={e => setReceived(e.target.value)} className={`${field} mt-1 text-right`} /></label>
            <label className="text-xs font-semibold text-slate-600">Date of the deposit<input type="date" value={date} onChange={e => setDate(e.target.value)} className={`${field} mt-1`} /></label>
            <label className="text-xs font-semibold text-slate-600">Method<select value={method} onChange={e => setMethod(e.target.value)} className={`${field} mt-1`}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-600">Money went into<select value={accountId} onChange={e => setAccountId(e.target.value)} className={`${field} mt-1`}><option value="">Not assigned</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Reference<input value={reference} onChange={e => setReference(e.target.value)} className={`${field} mt-1`} /></label>
          </div>
          {plan?.error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{plan.error}</p>}
          {plan && !plan.error && (
            <div className="rounded-lg border border-slate-200 overflow-hidden" data-testid="deposit-preview">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="text-left p-2">Invoice</th><th className="text-right p-2">Paid</th><th className="text-right p-2">Ledger ({home})</th></tr></thead>
                <tbody>{plan.parts.map(p => <tr key={p.documentId} className="border-t border-slate-100"><td className="p-2">{p.number}</td><td className="p-2 text-right tabular-nums">{p.currency} {money(p.amount)}</td><td className="p-2 text-right tabular-nums">{money(p.home)}</td></tr>)}</tbody>
              </table>
              {plan.rate && <p className="text-xs text-slate-500 p-2 border-t border-slate-100">Bank rate: 1 {plan.foreignCurrency} = {home} {plan.rate.toFixed(4)}. Any rounding difference is on the last {plan.foreignCurrency} invoice.</p>}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer">Cancel</button>
            <button type="button" disabled={!plan || !!plan.error} onClick={save} className="h-10 px-4 rounded-lg bg-slate-900 disabled:opacity-50 text-white text-sm font-medium cursor-pointer">Record the payments</button>
          </div>
        </div>
      </div>
    </div>
  );
}
