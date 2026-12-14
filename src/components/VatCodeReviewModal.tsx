// Review screen for moving the old "No VAT" tick boxes (services, rate conditions and issued documents made with tax off) to VAT codes.
// Frilensa suggests Zero-rated only when something points overseas; for anything else there is no default and the owner chooses. Before
// Confirm it shows what the chosen codes do to each VAT period (net VAT must not move). Documents in a filed VAT period, and anything from
// 2025, are not shown. Nothing is saved before Confirm, and no price or total changes.
import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { applyVatCodes, vatCodeReview, vatCodePreview, VAT_CODE_LABEL, MISSED_LABEL, MISSED_HINT, LOCAL_SALE_HINT, type VatChoice, type VatPreviewFigures } from '../lib/vatCodes';
import type { VatBasis } from '../lib/vatReturn';
import { showToast } from '../lib/toast';

const label = (c: VatChoice) => c === 'missed' ? MISSED_LABEL : VAT_CODE_LABEL[c];
const f2 = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COLS: { key: keyof VatPreviewFigures; name: string }[] = [
  { key: 'zeroRated', name: 'Zero-rated sales' }, { key: 'exempt', name: 'Exempt sales' }, { key: 'outOfScope', name: 'Out of scope' },
  { key: 'uncoded', name: 'Not yet coded' }, { key: 'totalSales', name: 'Total sales on the return' }, { key: 'netVat', name: 'Net VAT' }
];

export default function VatCodeReviewModal({ data, onClose, onUpdateData }: { data: CRMData; onClose: () => void; onUpdateData: (d: CRMData) => void }) {
  const review = useMemo(() => vatCodeReview(data, data.activeBusinessId), [data]);
  const proposals = review.proposals;
  const hidden = review.hiddenFiled + review.hiddenBefore2026;
  const [codes, setCodes] = useState<Record<string, VatChoice | ''>>(() => Object.fromEntries(proposals.map(p => [p.id, p.suggested || ''])));
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(proposals.map(p => [p.id, true])));
  const [basis, setBasis] = useState<VatBasis>('invoice');
  const chosen = proposals.filter(p => on[p.id]);
  const unchosen = chosen.filter(p => !codes[p.id]);

  const picked = useMemo(() => {
    const m: Record<string, VatChoice> = {};
    for (const p of proposals) if (on[p.id] && codes[p.id]) m[p.id] = codes[p.id] as VatChoice;
    return m;
  }, [proposals, on, codes]);
  const by = data.userProfile?.email || data.userProfile?.name || undefined;
  // Worked out in memory with the same function Confirm saves with; nothing is stored.
  const after = useMemo(() => applyVatCodes(data, picked, { by, screen: 'VAT code review' }), [data, picked, by]);
  const docIds = useMemo(() => proposals.filter(p => p.kind === 'document' && picked[p.id] && picked[p.id] !== 'missed').map(p => p.id), [proposals, picked]);
  const preview = useMemo(() => vatCodePreview(data, after, docIds, data.activeBusinessId, basis), [data, after, docIds, basis]);
  const moved = preview.some(r => r.netVatMoved);
  const canConfirm = chosen.length > 0 && unchosen.length === 0 && !moved;

  const confirm = () => {
    if (!canConfirm) return;
    onUpdateData(applyVatCodes(data, picked, { by, screen: 'VAT code review' }));
    const n = Object.keys(picked).length;
    showToast(`Set a VAT code on ${n} item${n === 1 ? '' : 's'}.`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Choose VAT codes" data-testid="vat-review">
      <div className="bg-white w-full sm:max-w-3xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">Choose VAT codes</h2>
            <p className="text-xs text-slate-500 mt-0.5">These were marked "No VAT" or made with tax off. Choose Zero-rated (a sale at 0%, such as work for overseas clients), Exempt or Out of scope. If VAT should have been charged on an issued document, choose "{MISSED_LABEL}": nothing is recoded. Nothing is saved until you press Confirm, and no price or total changes.</p>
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
                    <p className="text-[11px] text-slate-400">{p.suggested ? 'Suggested because' : 'No default because'}: {p.why}.</p>
                    <select value={codes[p.id] || ''} onChange={e => setCodes({ ...codes, [p.id]: e.target.value as VatChoice | '' })} aria-label={`VAT code for ${p.name}`} data-testid="review-code"
                      className={`mt-1 border rounded-lg py-1 px-1.5 text-xs ${on[p.id] && !codes[p.id] ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}>
                      <option value="">Choose</option>
                      {p.options.map(c => <option key={c} value={c}>{label(c)}</option>)}
                    </select>
                    {codes[p.id] === 'missed' ? <p className="text-[11px] text-amber-700 mt-1" data-testid="missed-hint">{MISSED_HINT}</p>
                      : !p.suggested ? <p className="text-[11px] text-slate-500 mt-1" data-testid="local-hint">{LOCAL_SALE_HINT}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {hidden > 0 && (
            <p className="mt-3 text-[11px] text-slate-500" data-testid="vat-review-hidden">
              {hidden} document{hidden === 1 ? ' in a filed VAT period is' : 's in filed VAT periods are'} not shown{review.hiddenBefore2026 > 0 ? ` (${review.hiddenBefore2026} dated 2025 or earlier, which is filed with FRCS)` : ''}. To change one, reopen its period on the VAT return page.
            </p>
          )}
          {docIds.length > 0 && (
            <div className="mt-4" data-testid="vat-preview">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-800">What this changes on your VAT returns</h3>
                <div className="flex gap-1 text-[11px]">
                  {(['invoice', 'payments'] as VatBasis[]).map(b => (
                    <button key={b} type="button" onClick={() => setBasis(b)} aria-pressed={basis === b} className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${basis === b ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>{b === 'invoice' ? 'Invoice basis' : 'Payments basis'}</button>
                  ))}
                </div>
              </div>
              {preview.length === 0 ? <p className="text-[11px] text-slate-500 mt-1">None of these fall in a month on this basis.</p> : preview.map(r => (
                <div key={r.from} className="mt-2 border border-slate-100 rounded-lg overflow-x-auto" data-testid="vat-preview-period">
                  <p className="text-[11px] font-bold text-slate-700 px-2 pt-1.5">{r.from} to {r.to}{r.filed ? <span className="ml-2 text-red-700">Filed period</span> : null}</p>
                  <table className="w-full text-[11px]">
                    <thead><tr className="text-slate-400 text-left">{COLS.map(c => <th key={c.key} className="px-2 py-1 font-semibold">{c.name}</th>)}</tr></thead>
                    <tbody><tr>{COLS.map(c => {
                      const changed = Math.abs(r.after[c.key] - r.before[c.key]) > 0.004;
                      return <td key={c.key} className={`px-2 py-1 whitespace-nowrap ${changed ? 'font-bold text-slate-900' : 'text-slate-500'}`}>{f2(r.before[c.key])} → {f2(r.after[c.key])}</td>;
                    })}</tr></tbody>
                  </table>
                </div>
              ))}
              {moved && <p role="alert" data-testid="vat-preview-error" className="mt-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">Net VAT would change for a period. A code must never change a VAT amount, so Confirm is blocked.</p>}
            </div>
          )}
        </div>
        {proposals.length > 0 && (
          <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500" data-testid="vat-review-count">{chosen.length} of {proposals.length} included{unchosen.length ? ` · ${unchosen.length} still to choose` : ''}</span>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
              <button type="button" onClick={confirm} disabled={!canConfirm} data-testid="vat-review-confirm" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">Confirm</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
