import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { findHomeAmountDifferences, fixHomeAmounts } from '../lib/ledgerGaps';
import { showToast } from '../lib/toast';
import { PACK_CURRENCY } from '../lib/countryPack';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Payments whose home amount differs from their Ledger line. The Ledger line is what reached the account, so the payment is brought in line with it (ticked lines only). */
export default function HomeAmountsModal({ data, onUpdateData, onClose }: { data: CRMData; onUpdateData: (d: CRMData) => void; onClose: () => void }) {
  const lines = useMemo(() => findHomeAmountDifferences(data, data.activeBusinessId), [data]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const key = (l: { docId: string; paymentId: string }) => `${l.docId}:${l.paymentId}`;
  const chosen = lines.filter(l => !off.has(key(l)));
  const toggle = (k: string) => setOff(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const apply = () => {
    const r = fixHomeAmounts(data, chosen.map(key));
    onUpdateData(r.data);
    showToast(`Fixed ${r.fixed} home amount${r.fixed === 1 ? '' : 's'}.`);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="home-amts-title" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl" data-testid="home-amounts">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div>
            <h2 id="home-amts-title" className="text-lg font-semibold text-slate-900">Fix home amounts</h2>
            <p className="text-sm text-slate-500 mt-1">These payments show a {home} amount that differs from their Ledger line. The Ledger line is what reached the account, so the payment is brought in line with it. Ledger lines are not changed.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5">
          {lines.length === 0 ? <p className="text-sm text-slate-600">Nothing to fix.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-2 pr-2 w-8"><span className="sr-only">Include</span></th><th className="py-2 pr-3">Invoice</th><th className="py-2 pr-3">Date</th><th className="py-2 pr-3 text-right">On the payment</th><th className="py-2 text-right">In the Ledger</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map(l => (
                    <tr key={key(l)}>
                      <td className="py-2 pr-2"><input type="checkbox" aria-label={`Fix ${l.number} on ${l.paymentDate}`} checked={!off.has(key(l))} onChange={() => toggle(key(l))} /></td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{l.number}{l.client && <span className="block text-[11px] font-normal text-slate-500">{l.client}</span>}</td>
                      <td className="py-2 pr-3 text-slate-600">{l.paymentDate}</td>
                      <td className="py-2 pr-3 text-right num text-rose-700">{home} {money(l.onPayment)}</td>
                      <td className="py-2 text-right num font-medium text-emerald-700">{home} {money(l.inLedger)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
            <button type="button" disabled={!chosen.length} onClick={apply} className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer">Fix {chosen.length} amount{chosen.length === 1 ? '' : 's'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
