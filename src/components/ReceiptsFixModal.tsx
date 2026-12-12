import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { findReceiptMismatches, regenerateReceipts } from '../lib/paymentEdits';
import { showToast } from '../lib/toast';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Receipts that differ from their payment, with a tick per receipt. Only ticked receipts are rewritten, and only after you press the button. */
export default function ReceiptsFixModal({ data, onUpdateData, onClose }: { data: CRMData; onUpdateData: (d: CRMData) => void; onClose: () => void }) {
  const rows = useMemo(() => findReceiptMismatches(data, data.activeBusinessId), [data]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const chosen = rows.filter(r => !off.has(r.receiptId));
  const toggle = (id: string) => setOff(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const apply = () => { const r = regenerateReceipts(data, chosen.map(c => c.receiptId)); onUpdateData(r.data); showToast(`Updated ${r.fixed} receipt${r.fixed === 1 ? '' : 's'}.`); onClose(); };
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="rec-fix-title" data-testid="receipts-fix" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div>
            <h2 id="rec-fix-title" className="text-lg font-semibold text-slate-900">Make receipts match their payments</h2>
            <p className="text-sm text-slate-500 mt-1">Each receipt is rewritten from its payment. Receipt numbers stay. Untick a receipt to leave it as it is.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5">
          {rows.length === 0 ? <p className="text-sm text-slate-600">Every receipt matches its payment.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-2 pr-2 w-8"><span className="sr-only">Include</span></th><th className="py-2 pr-3">Receipt</th><th className="py-2 pr-3 text-right">Receipt says</th><th className="py-2 text-right">Payment says</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(r => (
                  <tr key={r.receiptId}>
                    <td className="py-2 pr-2"><input type="checkbox" aria-label={`Fix ${r.receiptNumber}`} checked={!off.has(r.receiptId)} onChange={() => toggle(r.receiptId)} /></td>
                    <td className="py-2 pr-3 font-medium text-slate-900">{r.receiptNumber}<span className="block text-[11px] font-normal text-slate-500">for {r.number}</span></td>
                    <td className="py-2 pr-3 text-right num text-rose-700">{r.currency} {money(r.receiptTotal)}</td>
                    <td className="py-2 text-right num text-emerald-700 font-medium">{r.currency} {money(r.paymentAmount)} · {r.paymentDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
            <button type="button" disabled={!chosen.length} onClick={apply} className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer">Update {chosen.length} receipt{chosen.length === 1 ? '' : 's'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
