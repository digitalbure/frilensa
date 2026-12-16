import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { addMissingLedgerEntries, previewMissingLedgerLines } from '../lib/ledgerGaps';
import { showToast } from '../lib/toast';
import { PACK_CURRENCY } from '../lib/countryPack';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Shows each Ledger line that would be added for a paid invoice, with a tick per line. Only ticked lines are added, and only after you press the button. */
export default function AddLedgerLinesModal({ data, onUpdateData, onClose }: { data: CRMData; onUpdateData: (d: CRMData) => void; onClose: () => void }) {
  const lines = useMemo(() => previewMissingLedgerLines(data), [data]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const chosen = lines.filter(l => !off.has(l.txId));
  const toggle = (id: string) => setOff(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const apply = () => {
    const r = addMissingLedgerEntries(data, Array.from(new Set<string>(chosen.map(l => l.docId))));
    onUpdateData(r.data);
    showToast(`Added ${r.added} Ledger line${r.added === 1 ? '' : 's'}.`);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="add-lines-title" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl" data-testid="add-ledger-lines">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div>
            <h2 id="add-lines-title" className="text-lg font-semibold text-slate-900">Add these lines to your Ledger</h2>
            <p className="text-sm text-slate-500 mt-1">Each line is dated on the day the payment was recorded. Untick a line to leave it out. Nothing is saved until you press the button.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5">
          {lines.length === 0 ? <p className="text-sm text-slate-600">Nothing to add.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-2 pr-2 w-8"><span className="sr-only">Include</span></th><th className="py-2 pr-3">Invoice</th><th className="py-2 pr-3">Date</th><th className="py-2 pr-3 text-right">Paid</th><th className="py-2 text-right">Ledger line ({home})</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map(l => (
                    <tr key={l.txId}>
                      <td className="py-2 pr-2"><input type="checkbox" aria-label={`Add ${l.number} on ${l.date}`} checked={!off.has(l.txId)} onChange={() => toggle(l.txId)} /></td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{l.number}{l.client && <span className="block text-[11px] font-normal text-slate-500">{l.client}</span>}</td>
                      <td className="py-2 pr-3 text-slate-600">{l.date}</td>
                      <td className="py-2 pr-3 text-right num">{l.currency} {money(l.original)}</td>
                      <td className="py-2 text-right num font-medium text-emerald-700">{money(l.amount)}{l.estimated && <span className="block text-[11px] font-normal text-amber-700">Uses the app's estimated rate</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
            <button type="button" disabled={!chosen.length} onClick={apply} className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer">Add {chosen.length} line{chosen.length === 1 ? '' : 's'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
