// Review screen for moving the old "No VAT" tick boxes (services and rate conditions) to VAT codes. Frilensa suggests Zero-rated for
// overseas work and Exempt otherwise; the owner changes any and presses Confirm. Nothing is saved before that, and no price or total changes.
import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { applyVatCodes, vatCodeProposals, VAT_CODES, VAT_CODE_LABEL, type VatCode } from '../lib/vatCodes';
import { showToast } from '../lib/toast';

export default function VatCodeReviewModal({ data, onClose, onUpdateData }: { data: CRMData; onClose: () => void; onUpdateData: (d: CRMData) => void }) {
  const proposals = useMemo(() => vatCodeProposals(data, data.activeBusinessId), [data]);
  const [codes, setCodes] = useState<Record<string, VatCode>>(() => Object.fromEntries(proposals.map(p => [p.id, p.suggested])));
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(proposals.map(p => [p.id, true])));
  const chosen = proposals.filter(p => on[p.id]);

  const confirm = () => {
    const picked: Record<string, VatCode> = {};
    for (const p of chosen) picked[p.id] = codes[p.id];
    onUpdateData(applyVatCodes(data, picked));
    showToast(`Set a VAT code on ${chosen.length} item${chosen.length === 1 ? '' : 's'}.`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Choose VAT codes" data-testid="vat-review">
      <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">Choose VAT codes</h2>
            <p className="text-xs text-slate-500 mt-0.5">These were marked "No VAT" or made with tax off. Pick Zero-rated (a sale at 0%, such as work for overseas clients), Exempt or Out of scope. Nothing is saved until you press Confirm, and no price or total changes. Documents from 2025 are filed and are never changed.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 overflow-y-auto">
          {proposals.length === 0 ? <p className="text-sm text-slate-500" data-testid="review-empty">Nothing to review: every item already has a VAT code.</p> : (
            <ul className="divide-y divide-slate-100" data-testid="review-rows">
              {proposals.map(p => (
                <li key={p.id} className="py-2 grid grid-cols-[auto_1fr] gap-x-2 items-start">
                  <input type="checkbox" checked={!!on[p.id]} onChange={e => setOn({ ...on, [p.id]: e.target.checked })} aria-label={`Include ${p.name}`} className="mt-1" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{p.name} <span className="text-[10px] font-bold text-slate-400 uppercase">{p.kind === 'service' ? 'item' : p.kind === 'document' ? 'document' : 'rate condition'}</span></p>
                    <p className="text-[11px] text-slate-400">Suggested because: {p.why}.</p>
                    <select value={codes[p.id]} onChange={e => setCodes({ ...codes, [p.id]: e.target.value as VatCode })} aria-label={`VAT code for ${p.name}`} className="mt-1 border border-slate-200 rounded-lg py-1 px-1.5 text-xs">
                      {VAT_CODES.map(c => <option key={c} value={c}>{VAT_CODE_LABEL[c]}</option>)}
                    </select>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {proposals.length > 0 && (
          <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">{chosen.length} of {proposals.length} included</span>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
              <button type="button" onClick={confirm} disabled={!chosen.length} data-testid="vat-review-confirm" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">Confirm</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
