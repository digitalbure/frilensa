import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { CRMData } from '../types';
import { businessFootprint, removeBusiness } from '../lib/removeBusiness';
import { plural } from '../lib/plural';

// The one "delete a business" confirmation, used by Settings → Businesses (one or several) and by the Edit
// business window. It names every business, says what goes with it, and needs DELETE typed.

interface Props {
  data: CRMData;
  ids: string[];
  onCancel: () => void;
  onDeleted: (next: CRMData, names: string[]) => void;
  onError: (message: string) => void;
}

const WORD = 'DELETE';

export default function DeleteBusinessPanel({ data, ids, onCancel, onDeleted, onError }: Props) {
  const [typed, setTyped] = useState('');
  const names = ids.map(id => data.businesses.find(b => b.id === id)?.name || 'Unnamed business');
  const leftOver = data.businesses.length - ids.length;

  const summary = useMemo(() => {
    const totals = { clients: 0, documents: 0, other: 0, issued: 0 };
    ids.forEach(id => {
      const f = businessFootprint(data, id);
      totals.clients += f.clients; totals.documents += f.documents; totals.other += f.other; totals.issued += f.issued;
    });
    return totals;
  }, [ids, data]);

  const remove = () => {
    if (leftOver < 1) { onError('Keep at least one business.'); return; }
    let next = data;
    try {
      for (const id of ids) next = removeBusiness(next, id);
    } catch (err: any) {
      onError(err?.message || 'Could not delete.');
      return;
    }
    // Take them out of the public directory too, if listed there.
    ids.forEach(id => fetch(`/api/directory/listing?businessId=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {}));
    onDeleted(next, names);
  };

  return (
    <div className="border border-rose-200 bg-rose-50 rounded-lg p-3 space-y-2 text-xs" role="alertdialog" aria-label="Confirm delete">
      <p className="font-semibold text-rose-800 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> This can't be undone</p>
      <ul className="text-rose-900 font-semibold list-disc pl-5" aria-label="Businesses to delete">
        {names.map((n, i) => <li key={ids[i]}>{n}</li>)}
      </ul>
      <p className="text-rose-900">
        Deletes {plural(ids.length, 'business', 'businesses')}
        {summary.documents ? `, ${plural(summary.documents, 'quote, invoice or receipt', 'quotes, invoices and receipts')}` : ''}
        {summary.other ? `, ${plural(summary.other, 'other record')} (services, expenses, payments and so on)` : ''}
        {summary.clients ? ` and ${plural(summary.clients, 'client')} only ${ids.length === 1 ? 'it' : 'they'} worked with` : ''}.
        {' '}Clients you also work with in another business are kept.
      </p>
      {summary.issued > 0 && (
        <p className="text-rose-900 font-medium">{plural(summary.issued, 'document has', 'documents have')} been issued and may be tax records. Download any you need first.</p>
      )}
      <label className="block text-[11px] text-rose-900">Type <b>{WORD}</b> to confirm
        <input value={typed} onChange={e => setTyped(e.target.value)} autoFocus aria-label={`Type ${WORD} to confirm`}
          className="mt-1 w-full bg-white border border-rose-200 rounded-lg py-1.5 px-3 text-xs font-mono focus:outline-none focus:border-rose-500" />
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 border border-zinc-200 bg-white text-zinc-700 font-semibold py-2 rounded-lg cursor-pointer">Cancel</button>
        <button type="button" onClick={remove} disabled={typed.trim().toUpperCase() !== WORD}
          className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-semibold py-2 rounded-lg cursor-pointer">Delete for good</button>
      </div>
    </div>
  );
}
