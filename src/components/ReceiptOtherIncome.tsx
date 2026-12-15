import { useState } from 'react';
import type { CRMData, CRMDocument } from '../types';
import { addOtherIncome, receiptReceivedTotal, OTHER_INCOME_LABEL, type OtherIncomeType } from '../lib/otherIncome';
import { changeProblems } from '../lib/periodLocks';
import { showToast } from '../lib/toast';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** On a receipt: money received with it that is not a sale. Each line is a Ledger entry with no VAT; the receipt's own total and VAT do not change. */
export default function ReceiptOtherIncome({ doc, data, onUpdateData }: { doc: CRMDocument; data: CRMData; onUpdateData: (d: CRMData) => void }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<OtherIncomeType>('reimbursement');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const lines = doc.otherIncome || [];
  const save = () => {
    const r = addOtherIncome(data, { receiptId: doc.id, lines: [{ type, description, amount: Number(amount) }] });
    if (r.error) { showToast(r.error); return; }
    const lock = changeProblems(data.periodLocks, data, r.data)[0];
    if (lock) { showToast(lock); return; }
    onUpdateData(r.data);
    setDescription(''); setAmount(''); setOpen(false);
    showToast('Added to the Ledger and this receipt.');
  };
  if (doc.status === 'cancelled') return null;
  return (
    <div data-testid="receipt-other-income" className="rounded-xl border border-slate-200 p-3 space-y-2">
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Also received (not a sale, no VAT)</p>
      {lines.map(l => <p key={l.id} className="text-xs text-slate-700 flex justify-between gap-3"><span>{OTHER_INCOME_LABEL[l.type]}: {l.description}</span><span className="font-medium">{money(l.amount)}</span></p>)}
      {lines.length > 0 && <p className="text-xs font-semibold text-slate-900 flex justify-between"><span>Total received</span><span data-testid="received-total">{money(receiptReceivedTotal(doc))}</span></p>}
      {open ? (
        <div className="space-y-2">
          <select value={type} onChange={e => setType(e.target.value as OtherIncomeType)} aria-label="Type" className="border border-slate-300 rounded-lg px-2 py-1 text-xs">
            <option value="reimbursement">Reimbursement</option><option value="other_income">Other income</option>
          </select>
          <input value={description} onChange={e => setDescription(e.target.value)} placeholder="What it was for" aria-label="Description" className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs" />
          <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" placeholder="Amount" aria-label="Amount" className="w-28 border border-slate-300 rounded-lg px-2 py-1 text-xs text-right" />
          <div className="flex gap-2">
            <button type="button" data-testid="other-income-save" onClick={save} className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer">Add</button>
            <button type="button" onClick={() => setOpen(false)} className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">Cancel</button>
          </div>
        </div>
      ) : <button type="button" data-testid="other-income-open" onClick={() => setOpen(true)} className="text-xs font-semibold text-indigo-700 cursor-pointer">Add reimbursement or other income</button>}
    </div>
  );
}
