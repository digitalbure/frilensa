import { formatMoney } from '../lib/format';
import { useMemo } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { findLedgerGaps, findLedgerCandidates, linkPaymentToLedger, addMissingLedgerEntries } from '../lib/ledgerGaps';
import { paymentsOf } from '../lib/documentPayments';
import { showToast } from '../lib/toast';
import { PACK_CURRENCY } from '../lib/countryPack';

const fmt = (n: number, cur: string) => formatMoney(n, cur);

/**
 * Paid invoices with no Ledger line, one payment at a time. When a Ledger line you entered by hand looks like the
 * same money (amount, date, client), it is shown as a possible match: link it, or add a new line only if it is not.
 * Nothing is added without a press, and nothing is added on top of a possible match by "Add all".
 */
export default function LedgerReviewModal({ data, businessId, onUpdateData, onClose }: { data: CRMData; businessId?: string | null; onUpdateData: (d: CRMData) => void; onClose: () => void }) {
  const gaps = useMemo(() => findLedgerGaps(data, businessId), [data, businessId]);
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;

  const link = (docId: string, paymentId: string, txId: string) => {
    const r = linkPaymentToLedger(data, docId, paymentId, txId);
    if (r.error) { showToast(r.error); return; }
    onUpdateData(r.data);
    showToast('Linked. No amounts changed.');
  };
  const addNew = (docId: string, paymentId: string) => {
    const r = addMissingLedgerEntries(data, [docId], { addAnyway: [paymentId] });
    onUpdateData(r.data);
    showToast(r.added ? 'Added a new Ledger line.' : 'Nothing to add.');
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="ledger-review-title" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl" data-testid="ledger-review">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div>
            <h2 id="ledger-review-title" className="text-lg font-semibold text-slate-900">Paid invoices missing from your Ledger</h2>
            <p className="text-sm text-slate-500 mt-1">Where a Ledger line you entered by hand looks like the same payment, link it instead of adding another, or the money would be counted twice.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          {gaps.length === 0 && <p className="text-sm text-slate-600">Nothing left to review.</p>}
          {gaps.map(g => {
            const doc = data.documents.find(d => d.id === g.docId)!;
            const unledgered = paymentsOf(doc).filter(p => !p.transactionId && p.amount > 0);
            return (
              <div key={g.docId} className="border border-slate-200 rounded-lg p-4 space-y-3">
                <p className="text-sm font-semibold text-slate-900">{g.number}{g.client ? <span className="font-normal text-slate-500"> · {g.client}</span> : null}</p>
                {unledgered.map(p => {
                  const cands = findLedgerCandidates(data, doc, p);
                  return (
                    <div key={p.id} className="text-sm space-y-1.5">
                      <p className="text-slate-700">Payment of {fmt(p.amount, g.currency)} on {p.date} has no Ledger line.</p>
                      {cands.length > 0 ? cands.map(c => (
                        <div key={c.txId} className="rounded-lg bg-amber-50 border border-amber-200 p-3 space-y-2">
                          <p className="text-amber-900">Possible match already in your Ledger: <strong>{fmt(c.txAmount, home)}</strong> on {c.txDate}{c.txDescription ? ` · ${c.txDescription}` : ''}{c.client === 'yes' ? ' · same client' : ' · no client on the line'}</p>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => link(g.docId, p.id, c.txId)} className="h-9 px-3 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium cursor-pointer">Link to this line</button>
                          </div>
                        </div>
                      )) : <p className="text-slate-500">No existing line looks like it.</p>}
                      <button type="button" onClick={() => addNew(g.docId, p.id)} className="h-9 px-3 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">{cands.length ? 'It is a different payment: add a new line' : 'Add a Ledger line'}</button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
