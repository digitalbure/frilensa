import React, { useMemo, useState } from 'react';
import { Building2, Check, Pencil, Trash2, AlertTriangle } from 'lucide-react';
import type { CRMData } from '../types';
import { businessFootprint, removeBusiness } from '../lib/removeBusiness';

// Every business in the workspace, with a way to edit one or delete several at once (sample businesses
// from older versions, ventures that closed). Deleting takes the business's documents, services,
// expenses and other records with it, plus clients only it worked with; at least one business stays.

interface Props {
  data: CRMData;
  selectedId: string;
  onEdit: (id: string) => void;
  onUpdateData: (next: CRMData) => void;
  onDone: (message: string, type: 'success' | 'error') => void;
  readOnly?: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function BusinessListCard({ data, selectedId, onEdit, onUpdateData, onDone, readOnly }: Props) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');

  const toggle = (id: string) => {
    setConfirming(false);
    setPicked(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  };

  const summary = useMemo(() => {
    const totals = { clients: 0, documents: 0, other: 0, issued: 0 };
    picked.forEach(id => {
      const f = businessFootprint(data, id);
      totals.clients += f.clients; totals.documents += f.documents; totals.other += f.other; totals.issued += f.issued;
    });
    return totals;
  }, [picked, data]);

  const leftOver = data.businesses.length - picked.size;
  const word = 'DELETE';

  const remove = () => {
    if (leftOver < 1) { onDone('Keep at least one business.', 'error'); return; }
    let next = data;
    const names: string[] = [];
    try {
      for (const id of picked) {
        names.push(next.businesses.find(b => b.id === id)?.name || 'Business');
        next = removeBusiness(next, id);
      }
    } catch (err: any) {
      onDone(err?.message || 'Could not delete.', 'error');
      return;
    }
    onUpdateData(next);
    // Take them out of the public directory too, if listed there.
    picked.forEach(id => fetch(`/api/directory/listing?businessId=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {}));
    setPicked(new Set()); setConfirming(false); setTyped('');
    if (picked.has(selectedId)) onEdit(next.activeBusinessId);
    onDone(names.length === 1 ? `${names[0]} deleted.` : `${names.length} businesses deleted.`, 'success');
  };

  return (
    <div className="bg-white rounded-xl p-5 border border-zinc-100 shadow-xs space-y-3 text-xs text-zinc-600" data-testid="business-list">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Building2 className="w-4 h-4 text-zinc-500" />
          <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">Your businesses ({data.businesses.length})</span>
        </div>
        {!readOnly && data.businesses.length > 1 && (
          <span className="text-[10px] text-zinc-400">Tick any you don't need, then delete</span>
        )}
      </div>

      <ul className="divide-y divide-zinc-100 border border-zinc-100 rounded-lg overflow-hidden">
        {data.businesses.map(b => {
          const on = picked.has(b.id);
          return (
            <li key={b.id} className={`flex items-center gap-3 px-3 py-2.5 ${on ? 'bg-rose-50' : b.id === selectedId ? 'bg-zinc-50' : ''}`}>
              {!readOnly && data.businesses.length > 1 && (
                <input type="checkbox" checked={on} onChange={() => toggle(b.id)} aria-label={`Select ${b.name}`}
                  className="w-4 h-4 accent-rose-600 cursor-pointer shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-zinc-900 truncate flex items-center gap-1.5">
                  {b.name || 'Unnamed business'}
                  {b.isPrimary && <span className="text-[8px] font-extrabold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-full px-1.5 py-0.5">Primary</span>}
                  {b.id === data.activeBusinessId && <span className="text-[8px] font-extrabold uppercase tracking-wider bg-sky-50 text-sky-700 border border-sky-100 rounded-full px-1.5 py-0.5">In use</span>}
                </p>
                <p className="text-[11px] text-zinc-400 font-mono truncate">{b.tin ? `TIN ${b.tin}` : 'No TIN'}</p>
              </div>
              <button type="button" onClick={() => onEdit(b.id)}
                className={`shrink-0 flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border cursor-pointer ${b.id === selectedId ? 'bg-zinc-900 text-white border-zinc-900' : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'}`}>
                {b.id === selectedId ? <Check className="w-3 h-3" /> : <Pencil className="w-3 h-3" />}{b.id === selectedId ? 'Editing' : 'Edit'}
              </button>
            </li>
          );
        })}
      </ul>

      {picked.size > 0 && !confirming && (
        <button type="button" onClick={() => setConfirming(true)} disabled={leftOver < 1}
          className="w-full flex items-center justify-center gap-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold py-2 rounded-lg cursor-pointer">
          <Trash2 className="w-3.5 h-3.5" /> {leftOver < 1 ? 'Keep at least one business' : `Delete ${plural(picked.size, 'business', 'businesses')}`}
        </button>
      )}

      {confirming && (
        <div className="border border-rose-200 bg-rose-50 rounded-lg p-3 space-y-2" role="alertdialog" aria-label="Confirm delete">
          <p className="font-semibold text-rose-800 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> This can't be undone</p>
          <p className="text-rose-900">
            Deletes {plural(picked.size, 'business', 'businesses')}
            {summary.documents ? `, ${plural(summary.documents, 'quote, invoice or receipt', 'quotes, invoices and receipts')}` : ''}
            {summary.other ? `, ${plural(summary.other, 'other record')} (services, expenses, payments and so on)` : ''}
            {summary.clients ? ` and ${plural(summary.clients, 'client')} only ${picked.size === 1 ? 'it' : 'they'} worked with` : ''}.
            {' '}Clients you also work with in another business are kept.
          </p>
          {summary.issued > 0 && (
            <p className="text-rose-900 font-medium">{plural(summary.issued, 'document has', 'documents have')} been issued and may be tax records. Download any you need first.</p>
          )}
          <label className="block text-[11px] text-rose-900">Type <b>{word}</b> to confirm
            <input value={typed} onChange={e => setTyped(e.target.value)} autoFocus aria-label={`Type ${word} to confirm`}
              className="mt-1 w-full bg-white border border-rose-200 rounded-lg py-1.5 px-3 text-xs font-mono focus:outline-none focus:border-rose-500" />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setConfirming(false); setTyped(''); }} className="flex-1 border border-zinc-200 bg-white text-zinc-700 font-semibold py-2 rounded-lg cursor-pointer">Cancel</button>
            <button type="button" onClick={remove} disabled={typed.trim().toUpperCase() !== word}
              className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-semibold py-2 rounded-lg cursor-pointer">Delete for good</button>
          </div>
        </div>
      )}
    </div>
  );
}
