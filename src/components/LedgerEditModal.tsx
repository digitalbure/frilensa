import { useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData, Transaction } from '../types';
import TypedDateInput from './TypedDateInput';
import { VAT_TREATMENTS, treatmentOf, type VatTreatment } from '../lib/vatTreatment';
import { editLedgerLine } from '../lib/ledgerEdit';
import { noEnterSubmit } from '../lib/enterGuard';
import { PACK_CURRENCY, PACK_VAT_RATE } from '../lib/countryPack';

/** Edit one Ledger line: date, amount, category, account, VAT and description. The change is recorded in History by the caller, so it can be undone. */
export default function LedgerEditModal({ data, tx, categories, onSave, onClose }: {
  data: CRMData; tx: Transaction; categories: string[];
  onSave: (next: CRMData, changes: string[], before: Transaction) => void; onClose: () => void;
}) {
  const [date, setDate] = useState(tx.date.slice(0, 10));
  const [amount, setAmount] = useState(String(Math.abs(tx.amount)));
  const [category, setCategory] = useState(tx.category);
  const [accountId, setAccountId] = useState(tx.accountId || '');
  const [vat, setVat] = useState<VatTreatment>(treatmentOf(tx));
  const [description, setDescription] = useState(tx.description);
  const [error, setError] = useState('');
  const accounts = (data.bankAccounts || []).filter(a => !a.archived && (!a.businessId || a.businessId === tx.businessId));
  const rate = data.userProfile.defaultVatRate ?? PACK_VAT_RATE;
  const home = data.userProfile.defaultCurrency || PACK_CURRENCY;
  const sign = tx.amount < 0 ? -1 : 1;
  const preview = editLedgerLine(data, tx.id, { date, amount: sign * (parseFloat(amount) || 0), category, accountId, vatTreatment: vat, description }, rate);
  const nextTx = preview.data.transactions.find(t => t.id === tx.id);
  const linked = Boolean(tx.documentId || tx.expenseId);

  const save = () => {
    if (preview.error) { setError(preview.error); return; }
    if (!preview.changes.length) { onClose(); return; }
    onSave(preview.data, preview.changes, tx);
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="ledger-edit-title" data-testid="ledger-edit" className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-200">
          <div>
            <h2 id="ledger-edit-title" className="text-lg font-semibold text-slate-900">Edit Ledger line</h2>
            {linked && <p className="text-sm text-slate-500 mt-1">This line stays linked to its {tx.expenseId ? 'bill' : 'invoice'}. If it records a payment, the payment's {home} amount follows it.</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <form onKeyDown={noEnterSubmit} onSubmit={e => { e.preventDefault(); save(); }} className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <label className="block"><span className="text-slate-700 font-medium">Date</span>
            <TypedDateInput value={date} onChange={e => setDate(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg h-10 px-3" /></label>
          <label className="block"><span className="text-slate-700 font-medium">Amount ({home}, {tx.amount < 0 ? 'money out' : 'money in'})</span>
            <input type="number" step="0.01" min="0" value={amount} onChange={e => setAmount(e.target.value)} aria-label="Amount" className="mt-1 w-full border border-slate-300 rounded-lg h-10 px-3 text-right num" /></label>
          <label className="block"><span className="text-slate-700 font-medium">Category</span>
            <select value={category} onChange={e => setCategory(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg h-10 px-2">
              {[...new Set([tx.category, ...categories])].map(c => <option key={c} value={c}>{c}</option>)}
            </select></label>
          <label className="block"><span className="text-slate-700 font-medium">Money went into</span>
            <select value={accountId} onChange={e => setAccountId(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg h-10 px-2">
              <option value="">Not assigned</option>
              {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select></label>
          <label className="block"><span className="text-slate-700 font-medium">VAT</span>
            <select value={vat} onChange={e => setVat(e.target.value as VatTreatment)} className="mt-1 w-full border border-slate-300 rounded-lg h-10 px-2">
              {VAT_TREATMENTS.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
            <span className="text-xs text-slate-600 block mt-1" data-testid="ledger-edit-vat">VAT counted: {home} {(nextTx?.vatAmount ?? 0).toFixed(2)}</span></label>
          <label className="block sm:col-span-2"><span className="text-slate-700 font-medium">Description</span>
            <input type="text" value={description} onChange={e => setDescription(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg h-10 px-3" /></label>
          {(error || preview.error) && <p role="alert" className="sm:col-span-2 text-sm text-rose-700">{error || preview.error}</p>}
          {preview.changes.length > 0 && !preview.error && <p className="sm:col-span-2 text-xs text-slate-600">Will change: {preview.changes.join('; ')}. It is recorded in History, where you can undo it.</p>}
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
            <button type="button" onClick={save} className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium cursor-pointer">Save changes</button>
          </div>
        </form>
      </div>
    </div>
  );
}
