import React, { useMemo, useRef, useState } from 'react';
import { Building2, Check, Pencil, Trash2 } from 'lucide-react';
import type { CRMData } from '../types';
import DeleteBusinessPanel from './DeleteBusinessPanel';
import { plural } from '../lib/plural';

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


export default function BusinessListCard({ data, selectedId, onEdit, onUpdateData, onDone, readOnly }: Props) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  // The list keeps the order it was first shown in while anything is ticked (and after), so rows never
  // jump under the pointer when the workspace re-renders or the "In use" business changes.
  const orderRef = useRef<string[]>([]);
  const rows = useMemo(() => {
    const byId = new Map(data.businesses.map(b => [b.id, b]));
    const kept = orderRef.current.filter(id => byId.has(id));
    const added = data.businesses.map(b => b.id).filter(id => !kept.includes(id));
    orderRef.current = [...kept, ...added];
    return orderRef.current.map(id => byId.get(id)!);
  }, [data.businesses]);
  const nameOf = (id: string) => data.businesses.find(b => b.id === id)?.name || 'Unnamed business';

  const toggle = (id: string) => {
    setConfirming(false);
    setPicked(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  };

  const leftOver = data.businesses.length - picked.size;

  return (
    <div className="bg-white rounded-xl p-5 border border-zinc-100 shadow-xs space-y-3 text-xs text-zinc-600" data-testid="business-list">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Building2 className="w-4 h-4 text-zinc-500" />
          <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">Your {data.businesses.length === 1 ? 'business' : 'businesses'} ({data.businesses.length})</span>
        </div>
        {!readOnly && data.businesses.length > 1 && (
          <span className="text-[10px] text-zinc-400">Tick any you don't need, then delete</span>
        )}
      </div>

      <ul className="divide-y divide-zinc-100 border border-zinc-100 rounded-lg overflow-hidden">
        {rows.map(b => {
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

      {/* The button's place is always reserved, so ticking a box never moves the list or what is below it. */}
      {!confirming && (
        <div className="h-9">
          {picked.size > 0 && (
            <button type="button" onClick={() => setConfirming(true)} disabled={leftOver < 1}
              className="w-full h-9 flex items-center justify-center gap-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" /> {leftOver < 1 ? 'Keep at least one business' : `Delete ${plural(picked.size, 'business', 'businesses')}`}
            </button>
          )}
        </div>
      )}

      {confirming && (
        <DeleteBusinessPanel
          data={data}
          ids={rows.filter(b => picked.has(b.id)).map(b => b.id)}
          onCancel={() => setConfirming(false)}
          onError={msg => onDone(msg, 'error')}
          onDeleted={(next, names) => {
            onUpdateData(next);
            const wasSelected = picked.has(selectedId);
            setPicked(new Set()); setConfirming(false);
            if (wasSelected) onEdit(next.activeBusinessId);
            onDone(names.length === 1 ? `${names[0]} deleted.` : `${names.join(', ')} deleted.`, 'success');
          }}
        />
      )}
    </div>
  );
}
