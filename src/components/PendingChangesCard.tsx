import { useEffect, useState } from 'react';
import { ClipboardCheck, ChevronDown } from 'lucide-react';
import { listPendingChanges, decidePendingChange, type PendingChangeView } from '../lib/api';
import { appConfirm } from '../lib/appConfirm';
import { showToast } from '../lib/toast';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SHOW = ['date', 'description', 'amount', 'category', 'vatAmount', 'accountId', 'status', 'amountPaid', 'balanceDue', 'reference', 'method', 'paidBy'];

/** Home: changes an assistant asked for, waiting for you. Nothing changes until you press Approve. */
export default function PendingChangesCard({ onApproved }: { onApproved?: () => Promise<void> | void }) {
  const [items, setItems] = useState<PendingChangeView[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => listPendingChanges('pending').then(r => setItems(Array.isArray(r) ? r : [])).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  if (!items.length) return null;

  const decide = async (c: PendingChangeView, decision: 'approve' | 'reject') => {
    if (decision === 'approve' && !(await appConfirm(`${c.summary}. ${c.effects.recordsChanged} record${c.effects.recordsChanged === 1 ? '' : 's'} will change. Approve it?`, { confirmLabel: 'Approve', danger: false, title: 'Approve this change' }))) return;
    setBusy(c.id);
    try {
      await decidePendingChange(c.id, decision);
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
            <li key={c.id} className="rounded-xl border border-slate-200 p-3">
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
              {isOpen && (
                <div className="mt-2 space-y-2">
                  {c.changes.map(ch => {
                    const keys = SHOW.filter(k => (ch.before?.[k] ?? null) !== (ch.after?.[k] ?? null));
                    return (
                      <div key={`${ch.list}-${ch.id}`} className="text-[11px] bg-slate-50 rounded-lg p-2">
                        <p className="font-semibold text-slate-800">{ch.label} <span className="font-normal text-slate-500">({ch.before ? (ch.after ? 'changed' : 'removed') : 'new'})</span></p>
                        {(ch.before ? keys : SHOW.filter(k => ch.after?.[k] !== undefined)).map(k => (
                          <p key={k} className="text-slate-600"><span className="text-slate-500">{k}:</span> {ch.before ? <>{String(ch.before?.[k] ?? '—')} → </> : null}<span className="font-medium">{String(ch.after?.[k] ?? '—')}</span></p>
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
