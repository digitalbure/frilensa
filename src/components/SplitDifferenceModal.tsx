import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { EXTRA_KINDS, splitLedgerDifference, type ExtraKind } from '../lib/ledgerGaps';
import { showToast } from '../lib/toast';
import { PACK_CURRENCY } from '../lib/countryPack';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** An invoice's Ledger line is larger than what was received: shows the line before and after, and what the extra is, before anything changes. */
export default function SplitDifferenceModal({ data, docId, onUpdateData, onClose }: { data: CRMData; docId: string; onUpdateData: (d: CRMData) => void; onClose: () => void }) {
  const [kind, setKind] = useState<ExtraKind>('expense_refund');
  const doc = data.documents.find(d => d.id === docId);
  const preview = useMemo(() => splitLedgerDifference(data, docId, kind), [data, docId, kind]);
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const before = (data.transactions || []).find(t => (t.documentId || '').split(',').map(x => x.trim()).includes(docId) && t.category !== 'Provisional Tax Withheld');
  const apply = () => {
    if (preview.error) return;
    onUpdateData(preview.data);
    showToast(`Split ${home} ${money(preview.difference || 0)} into its own Ledger line.`);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="split-title" className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-xl" data-testid="split-difference">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div>
            <h2 id="split-title" className="text-lg font-semibold text-slate-900">Split the difference on {doc?.documentNumber}</h2>
            <p className="text-sm text-slate-500 mt-1">The Ledger line is more than the invoice. The invoice keeps its amount and the extra becomes its own line.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3 text-sm">
          <label className="block font-medium text-slate-700">What is the extra?
            <select value={kind} onChange={e => setKind(e.target.value as ExtraKind)} className="mt-1 w-full h-10 border border-slate-300 rounded-lg px-3 bg-white">
              {EXTRA_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </label>
          {preview.error ? <p className="text-rose-700">{preview.error}</p> : (
            <table className="w-full">
              <tbody className="divide-y divide-slate-100">
                <tr><td className="py-1.5 text-slate-600">Now: one line</td><td className="py-1.5 text-right num">{home} {money(before?.amount || 0)}</td></tr>
                <tr><td className="py-1.5 text-slate-600">After: the invoice's line</td><td className="py-1.5 text-right num">{home} {money((before?.amount || 0) - (preview.difference || 0))}</td></tr>
                <tr><td className="py-1.5 text-slate-600">After: a new line for the extra, no VAT</td><td className="py-1.5 text-right num">{home} {money(preview.difference || 0)}</td></tr>
              </tbody>
            </table>
          )}
        </div>
        <div className="p-5 border-t border-slate-200 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg border border-slate-300 text-slate-700 cursor-pointer">Cancel</button>
          <button type="button" disabled={!!preview.error} onClick={apply} className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-medium disabled:opacity-50 cursor-pointer">Split it</button>
        </div>
      </div>
    </div>
  );
}
