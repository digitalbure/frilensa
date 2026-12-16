import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { findPaymentVatMismatches, fixPaymentLineVat } from '../lib/ledgerGaps';
import { showToast } from '../lib/toast';
import { PACK_CURRENCY } from '../lib/countryPack';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Each payment line with too much VAT: its current VAT and the proposed VAT, with a tick per line. Only ticked lines change. */
export default function PaymentVatFixModal({ data, onUpdateData, onClose }: { data: CRMData; onUpdateData: (d: CRMData) => void; onClose: () => void }) {
  const lines = useMemo(() => findPaymentVatMismatches(data), [data]);
  const [off, setOff] = useState<Set<string>>(() => new Set(findPaymentVatMismatches(data).filter(m => m.review).map(m => m.txId)));
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const chosen = lines.filter(l => !off.has(l.txId));
  const toggle = (id: string) => setOff(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const apply = () => {
    const r = fixPaymentLineVat(data, chosen.map(l => l.txId));
    onUpdateData(r.data);
    showToast(`Corrected VAT on ${r.fixed} payment line${r.fixed === 1 ? '' : 's'}.`);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="vat-fix-title" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl" data-testid="vat-fix">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div>
            <h2 id="vat-fix-title" className="text-lg font-semibold text-slate-900">Correct VAT on payment lines</h2>
            <p className="text-sm text-slate-500 mt-1">Each payment should carry only its share of the invoice's VAT. Untick a line to leave it as it is. Invoices and your VAT return are not changed.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5">
          {lines.length === 0 ? <p className="text-sm text-slate-600">Nothing to correct.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-2 pr-2 w-8"><span className="sr-only">Include</span></th><th className="py-2 pr-3">Invoice</th><th className="py-2 pr-3">Date</th><th className="py-2 pr-3 text-right">Payment</th><th className="py-2 pr-3 text-right">VAT now</th><th className="py-2 text-right">VAT proposed</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map(l => (
                    <tr key={l.txId}>
                      <td className="py-2 pr-2"><input type="checkbox" aria-label={`Correct ${l.number} on ${l.date}`} checked={!off.has(l.txId)} onChange={() => toggle(l.txId)} /></td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{l.number}{l.review && <span className="block text-[11px] font-normal text-amber-700">{l.review === 'over_invoice' ? 'Bigger than the invoice: check it first' : 'Would raise VAT: check it first'}</span>}</td>
                      <td className="py-2 pr-3 text-slate-600">{l.date}</td>
                      <td className="py-2 pr-3 text-right num">{home} {money(l.amount)}</td>
                      <td className="py-2 pr-3 text-right num text-rose-700">{money(l.recorded)}</td>
                      <td className="py-2 text-right num text-emerald-700 font-medium">{money(l.correct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
            <button type="button" disabled={!chosen.length} onClick={apply} className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer">Correct {chosen.length} line{chosen.length === 1 ? '' : 's'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
