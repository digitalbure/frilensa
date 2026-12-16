import { useEffect, useState } from 'react';
import { ClipboardCheck, ChevronDown } from 'lucide-react';
import { listPendingChanges, decidePendingChange, type PendingChangeView } from '../lib/api';
import { appConfirm } from '../lib/appConfirm';
import { showToast } from '../lib/toast';
import { openOwnFile } from '../lib/files';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const HIDE = ['editHistory', 'updatedAt', 'receiptImage', 'receiptFile', 'items', 'claimableAmount'];
const SHOW = ['date', 'description', 'amount', 'category', 'vatAmount', 'accountId', 'status', 'amountPaid', 'balanceDue', 'reference', 'method', 'paidBy'];

/** The file a proposal attaches: a thumbnail for a photo, an icon for a PDF, and a button to open it. */
function FileChip({ file }: { file: NonNullable<PendingChangeView['file']> }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    if (file.type.startsWith('image/') && file.type !== 'image/heic' && file.type !== 'image/heif') {
      fetch(`/api/files/${encodeURIComponent(file.id)}`).then(r => r.ok ? r.blob() : null).then(b => { if (b) { url = URL.createObjectURL(b); setSrc(url); } }).catch(() => {});
    }
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [file.id, file.type]);
  return (
    <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1.5" data-testid="file-chip">
      {src ? <img src={src} alt={file.name} className="w-12 h-12 rounded object-cover border border-slate-200" /> : <div className="w-12 h-12 rounded bg-white border border-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-500">{file.type === 'application/pdf' ? 'PDF' : 'FILE'}</div>}
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold text-slate-800 truncate" title={file.name}>{file.name}</p>
        <p className="text-[10px] text-slate-500">{(file.size / 1024).toFixed(0)} KB · only you can see it</p>
      </div>
      <button type="button" onClick={() => openOwnFile(file.id).catch(err => showToast(err.message || 'The file could not be opened.'))} className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 cursor-pointer">Open</button>
    </div>
  );
}

const groupByCategory = (rows: { category: string }[]): [string, number[]][] => {
  const g: Record<string, number[]> = {};
  rows.forEach((r, i) => { (g[r.category || 'No category'] ||= []).push(i); });
  return Object.entries(g);
};

/** Home: changes an assistant asked for, waiting for you. Nothing changes until you press Approve. */
export default function PendingChangesCard({ onApproved }: { onApproved?: () => Promise<void> | void }) {
  const [items, setItems] = useState<PendingChangeView[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Rate card proposals: rows left out and prices or names changed in the table before approving.
  const [skip, setSkip] = useState<Record<string, Set<number>>>({});
  const [edits, setEdits] = useState<Record<string, Record<number, { rate?: string; name?: string; unit?: string }>>>({});
  const selectionFor = (c: PendingChangeView) => (c.services || []).map((r, index) => ({ r, index })).filter(x => !skip[c.id]?.has(x.index)).map(({ index }) => {
    const e = edits[c.id]?.[index] || {};
    return { index, ...(e.name ? { name: e.name } : {}), ...(e.unit ? { unit: e.unit } : {}), ...(e.rate !== undefined && e.rate !== '' && Number.isFinite(Number(e.rate)) ? { rate: Number(e.rate) } : {}) };
  });
  // 2025 is filed with FRCS: a change dated then needs its own tick before Approve works.
  const [ack, setAck] = useState<Record<string, boolean>>({});
  const load = () => listPendingChanges('pending').then(r => setItems(Array.isArray(r) ? r : [])).catch(() => setItems([]));
  useEffect(() => {
    load();
    // approveUrl from an assistant: /?tab=dashboard&pending=<id> opens that change.
    try { const id = new URLSearchParams(location.search).get('pending'); if (id) { setOpen(id); setTimeout(() => document.getElementById(`pending-${id}`)?.scrollIntoView({ block: 'center' }), 400); } } catch { /* ignore */ }
  }, []);
  if (!items.length) return null;

  const decide = async (c: PendingChangeView, decision: 'approve' | 'reject') => {
    const sel = c.kind === 'service_add' && c.services ? selectionFor(c) : undefined;
    if (sel && decision === 'approve' && !sel.length) { showToast('Tick at least one item, or decline the request.'); return; }
    if (decision === 'approve' && !(await appConfirm(sel ? `Add ${sel.length} of ${c.services!.length} item${c.services!.length === 1 ? '' : 's'} to your rate card?` : `${c.summary}. ${c.effects.recordsChanged} record${c.effects.recordsChanged === 1 ? '' : 's'} will change. Approve it?`, { confirmLabel: 'Approve', danger: false, title: 'Approve this change' }))) return;
    if (decision === 'approve' && c.warnings?.includes('before_2026') && !ack[c.id]) { showToast("Tick the box to confirm this date in 2025, which you've filed with FRCS."); return; }
    setBusy(c.id);
    try {
      await decidePendingChange(c.id, decision, decision === 'approve' ? sel : undefined, decision === 'approve' && ack[c.id]);
      showToast(decision === 'approve' ? 'Change approved and saved.' : 'Change rejected.');
      if (decision === 'approve') await onApproved?.();
    } catch (err: any) {
      showToast(err?.message || 'That change could not be saved.');
    } finally { setBusy(null); load(); }
  };

  return (
    <section aria-label="Waiting for your approval" data-testid="pending-changes" className="bg-white rounded-2xl border border-indigo-200 shadow-xs p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <ClipboardCheck className="w-4 h-4 text-indigo-600" /> Waiting for your approval <span className="text-xs font-bold text-indigo-600">{items.length}</span>
      </h2>
      <p className="text-xs text-slate-500 mt-0.5">An assistant asked for these. Your books stay as they are until you approve.</p>
      <ul className="mt-3 space-y-2">
        {items.map(c => {
          const isOpen = open === c.id;
          const moved = c.effects.ledgerNet.after - c.effects.ledgerNet.before;
          return (
            <li key={c.id} id={`pending-${c.id}`} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{c.summary}</p>
                  <p className="text-[11px] text-slate-500">
                    Asked by {c.createdBy.name} · {new Date(c.createdAt).toLocaleDateString()} · {c.effects.recordsChanged} record{c.effects.recordsChanged === 1 ? '' : 's'}
                    {moved !== 0 && <> · Ledger total {moved > 0 ? '+' : '−'}{money(Math.abs(moved))}</>}
                  </p>
                  {c.reason && <p className="text-xs text-slate-600 mt-1">“{c.reason}”</p>}
                  {(c.effects as any).figures && (
                    <p className="text-[11px] text-slate-600 mt-0.5" data-testid="pending-figures">
                      {([['Owner\'s account', 'ownerBalance'], ['Money in', 'moneyIn'], ['Expenses', 'expenses'], ['VAT claimed', 'vatClaimed']] as const).map(([label, k]) => `${label} ${money((c.effects as any).figures.before[k])} → ${money((c.effects as any).figures.after[k])}`).join(' · ')}
                    </p>
                  )}
                  {c.warnings?.includes('before_2026') && (
                    <label data-testid="warn-2025" className="mt-1.5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] font-semibold text-red-800 cursor-pointer">
                      <input type="checkbox" checked={!!ack[c.id]} onChange={e => setAck(p => ({ ...p, [c.id]: e.target.checked }))} className="mt-0.5" />
                      This date is in 2025, which you've filed with FRCS. Tick to approve it anyway.
                    </label>
                  )}
                  {c.warnings?.includes('possible_duplicate') && <p data-testid="warn-duplicate" className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] font-semibold text-amber-900">Possible duplicate of {c.duplicateOf || 'a record already saved'}. The assistant was told it is not; check before approving.</p>}
                  {c.file && <FileChip file={c.file} />}
                  {c.effects.accounts?.map(a => <p key={a.id} className="text-[11px] text-slate-600 mt-0.5">{a.name}: {money(a.before)} → {money(a.after)}</p>)}
                  {c.effects.invoices.map(i => (
                    <p key={i.number} className="text-[11px] text-slate-600 mt-0.5">{i.number}: paid {money(i.paidBefore)} → {money(i.paidAfter)}, balance {money(i.balanceBefore)} → {money(i.balanceAfter)}</p>
                  ))}
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button type="button" disabled={busy === c.id} onClick={() => decide(c, 'reject')} className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-60">Reject</button>
                  <button type="button" disabled={busy === c.id} onClick={() => decide(c, 'approve')} className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer disabled:opacity-60">Approve</button>
                </div>
              </div>
              <button type="button" onClick={() => setOpen(isOpen ? null : c.id)} className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-indigo-700 cursor-pointer" aria-expanded={isOpen}>
                <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} /> {isOpen ? 'Hide' : 'See'} before and after
              </button>
              {c.kind === 'service_add' && c.services && (
                <div className="mt-2 overflow-x-auto" data-testid="services-table">
                  {groupByCategory(c.services).map(([cat, idx]) => (
                    <table key={cat} className="w-full text-[11px] mb-2">
                      <caption className="text-left font-semibold text-slate-800 pb-1">{cat}</caption>
                      <thead><tr className="text-slate-500 text-left"><th className="w-6"></th><th>Item</th><th className="w-24">Price</th><th className="w-20">Unit</th></tr></thead>
                      <tbody>
                        {idx.map(i => { const r = c.services![i]; const on = !skip[c.id]?.has(i); const e = edits[c.id]?.[i] || {}; return (
                          <tr key={i} className={on ? '' : 'opacity-40'}>
                            <td><input type="checkbox" aria-label={`Add ${r.name}`} checked={on} onChange={() => setSkip(p => { const s = new Set(p[c.id] || []); s.has(i) ? s.delete(i) : s.add(i); return { ...p, [c.id]: s }; })} /></td>
                            <td className="pr-2"><input value={e.name ?? r.name} onChange={ev => setEdits(p => ({ ...p, [c.id]: { ...p[c.id], [i]: { ...e, name: ev.target.value } } }))} className="w-full border border-slate-200 rounded px-1.5 py-0.5" aria-label="Item name" /></td>
                            <td className="pr-2"><input inputMode="decimal" value={e.rate ?? String(r.rate)} onChange={ev => setEdits(p => ({ ...p, [c.id]: { ...p[c.id], [i]: { ...e, rate: ev.target.value } } }))} className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right" aria-label={`Price of ${r.name}`} /></td>
                            <td><input value={e.unit ?? r.unit} onChange={ev => setEdits(p => ({ ...p, [c.id]: { ...p[c.id], [i]: { ...e, unit: ev.target.value } } }))} className="w-full border border-slate-200 rounded px-1.5 py-0.5" aria-label="Unit" /></td>
                          </tr>); })}
                      </tbody>
                    </table>
                  ))}
                  <p className="text-[11px] text-slate-500">Untick what you don't want and change a price or name if needed. Approve adds the ticked items; Reject adds none.</p>
                </div>
              )}
              {isOpen && (
                <div className="mt-2 space-y-2">
                  {c.changes.length < c.effects.recordsChanged && <p className="text-[11px] text-slate-500" data-testid="pending-more">Showing the first {c.changes.length} of {c.effects.recordsChanged} records. Approve applies all {c.effects.recordsChanged}; the totals above cover all of them.</p>}
                  {c.changes.map(ch => {
                    const keys = ch.before && ch.after ? Array.from(new Set([...Object.keys(ch.before), ...Object.keys(ch.after)])).filter(k => !HIDE.includes(k) && JSON.stringify(ch.before?.[k] ?? null) !== JSON.stringify(ch.after?.[k] ?? null)).slice(0, 14) : SHOW.filter(k => (ch.before?.[k] ?? null) !== (ch.after?.[k] ?? null));
                    return (
                      <div key={`${ch.list}-${ch.id}`} className="text-[11px] bg-slate-50 rounded-lg p-2">
                        <p className="font-semibold text-slate-800">{ch.label} <span className="font-normal text-slate-500">({ch.before ? (ch.after ? 'changed' : 'removed') : 'new'})</span></p>
                        {(ch.before ? keys : SHOW.filter(k => ch.after?.[k] !== undefined)).map(k => (
                          <p key={k} className="text-slate-600"><span className="text-slate-500">{k}:</span> {ch.before ? <>{(typeof ch.before?.[k] === 'object' ? JSON.stringify(ch.before?.[k]) : String(ch.before?.[k] ?? '—'))} → </> : null}<span className="font-medium">{String(ch.after?.[k] ?? '—')}</span></p>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
