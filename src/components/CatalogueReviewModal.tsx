// One review screen for sorting the catalogue by Kind: used for items that have no Kind yet ("migrate") and for items read from a
// file ("import"). Every row shows what Frilensa would do and why; nothing is saved until Confirm, and prices are never changed.
import React, { useMemo, useState } from 'react';
import { X, Upload } from 'lucide-react';
import type { CRMData, ProductService } from '../types';
import { KINDS, type Kind } from '../lib/catalogue';
import { applyImport, applyMigration, mergeRules, migrationProposals, planImport, ruleFor, type ImportRow, type KindRule } from '../lib/catalogueMigration';
import { formatMoney } from '../lib/format';
import { showToast } from '../lib/toast';
import { PACK_CURRENCY } from '../lib/countryPack';

interface Row { id: string; name: string; sub: string; kind: Kind; category: string; reason: string; on: boolean; remember: boolean; suggested: Kind; note?: string }

export default function CatalogueReviewModal({ data, mode, onClose, onUpdateData }: { data: CRMData; mode: 'migrate' | 'import'; onClose: () => void; onUpdateData: (d: CRMData) => void }) {
  const rules: KindRule[] = data.userProfile?.catalogueRules || [];
  const currency = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportRow[] | null>(null);

  const migrate = useMemo(() => mode === 'migrate' ? migrationProposals(data.services, rules) : [], [mode, data.services, rules]);
  const [rows, setRows] = useState<Row[]>(() => migrate.map(p => ({ id: p.id, name: p.name, sub: '', kind: p.kind, category: p.category || '', reason: p.reason, on: true, remember: false, suggested: p.kind })));

  const readFile = async (f: File | undefined) => { if (f) setText(await f.text()); };
  const read = () => {
    const plan = planImport(text, data.services, 'csv', rules);
    if (plan.problem) { setProblem(plan.problem); setImported(null); return; }
    setProblem(null);
    setImported(plan.rows);
    setRows(plan.rows.map(r => ({ id: r.key, name: r.name, sub: `${r.rate > 0 ? formatMoney(r.rate, currency) : 'no price'} · ${r.unit}${r.action === 'update' ? ' · already imported, will update' : ''}`, kind: r.kind, category: r.category || '', reason: r.reason, on: true, remember: false, suggested: r.kind, note: r.problem })));
  };

  const patch = (id: string, p: Partial<Row>) => setRows(rows.map(r => r.id === id ? { ...r, ...p } : r));
  const chosen = rows.filter(r => r.on);

  const confirm = () => {
    const learned = rows.filter(r => r.on && r.remember).map(r => ruleFor(r.name, r.kind, r.category || undefined)).filter((r): r is KindRule => !!r);
    const profile = learned.length ? { ...data.userProfile, catalogueRules: mergeRules(rules, learned) } : data.userProfile;
    if (mode === 'migrate') {
      const services = applyMigration(data.services, chosen.map(r => ({ id: r.id, kind: r.kind, category: r.category })));
      onUpdateData({ ...data, services, userProfile: profile });
      showToast(`Sorted ${chosen.length} item${chosen.length === 1 ? '' : 's'}.`);
    } else if (imported) {
      const accepted = imported.filter(i => chosen.some(c => c.id === i.key)).map(i => { const c = chosen.find(x => x.id === i.key)!; return { ...i, kind: c.kind, category: c.category || undefined }; });
      let n = 0;
      const stamp = Date.now();
      const r = applyImport(data.services, accepted, 'csv', data.activeBusinessId, () => `svc-${stamp}-${n++}`);
      onUpdateData({ ...data, services: r.services as ProductService[], userProfile: profile });
      showToast(`Added ${r.added}, updated ${r.updated}.`);
    }
    onClose();
  };

  const showList = mode === 'migrate' || imported;
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={mode === 'migrate' ? 'Sort your catalogue' : 'Import items'} data-testid="catalogue-review">
      <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">{mode === 'migrate' ? 'Sort your catalogue' : 'Import items from a file'}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{mode === 'migrate'
              ? 'These items have no Kind yet. Frilensa suggests one from the name; change any you like. Nothing is saved until you press Confirm, and prices never change.'
              : 'A CSV with a header row (name, rate, unit, category, serial, sku). Items you imported before are updated, not added twice. Nothing is saved until you press Confirm.'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3">
          {mode === 'import' && !imported && (
            <div className="space-y-2">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer hover:bg-slate-50">
                <Upload className="w-3.5 h-3.5" /> Choose a CSV file
                <input type="file" accept=".csv,text/csv" className="sr-only" data-testid="import-file" onChange={e => readFile(e.target.files?.[0])} />
              </label>
              <textarea value={text} onChange={e => setText(e.target.value)} rows={6} placeholder="…or paste the rows here" data-testid="import-text" className="w-full border border-slate-200 rounded-xl p-2 text-xs font-mono" />
              {problem && <p role="alert" className="text-xs text-red-700">{problem}</p>}
              <button type="button" onClick={read} disabled={!text.trim()} data-testid="import-read" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">Read the file</button>
            </div>
          )}

          {showList && rows.length === 0 && <p className="text-sm text-slate-500" data-testid="review-empty">Nothing to sort: every item already has a Kind.</p>}
          {showList && rows.length > 0 && (
            <ul className="divide-y divide-slate-100" data-testid="review-rows">
              {rows.map(r => (
                <li key={r.id} className="py-2 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 items-start">
                  <input type="checkbox" checked={r.on} onChange={e => patch(r.id, { on: e.target.checked })} aria-label={`Include ${r.name}`} className="mt-1" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{r.name}</p>
                    {r.sub && <p className="text-[11px] text-slate-500">{r.sub}</p>}
                    <p className="text-[11px] text-slate-400">Because {r.reason}.</p>
                    {r.note && <p className="text-[11px] text-amber-700">{r.note}</p>}
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <select value={r.kind} onChange={e => patch(r.id, { kind: e.target.value as Kind })} aria-label={`Kind for ${r.name}`} className="border border-slate-200 rounded-lg py-1 px-1.5 text-xs">
                        {KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
                      </select>
                      <input value={r.category} onChange={e => patch(r.id, { category: e.target.value })} placeholder="Category" aria-label={`Category for ${r.name}`} className="border border-slate-200 rounded-lg py-1 px-1.5 text-xs w-32" />
                      {r.kind !== r.suggested && (
                        <label className="text-[11px] text-slate-600 flex items-center gap-1"><input type="checkbox" checked={r.remember} onChange={e => patch(r.id, { remember: e.target.checked })} /> Do this for similar names</label>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {showList && rows.length > 0 && (
          <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500" data-testid="review-count">{chosen.length} of {rows.length} included</span>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
              <button type="button" onClick={confirm} disabled={!chosen.length} data-testid="review-confirm" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">Confirm</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
