import React, { useEffect, useState } from 'react';
import { Boxes } from 'lucide-react';
import { engine, EngineApiError, type GearOption } from '../../lib/bookingEngineClient';

// Bookings → Things to book: items synced from another app (Packer Tools) that can become bookable things. The
// other app keeps what exists and when it is away; the price and hours can be changed after.

export default function GearPicker({ onAdded }: { onAdded: () => void }) {
  const [gear, setGear] = useState<GearOption[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { engine.gear().then(d => setGear(d.gear)).catch(() => setGear([])); }, []);
  const left = gear.filter(g => !g.resourceId);
  if (!left.length) return null;
  const add = async (g: GearOption) => {
    setBusy(g.id); setMsg('');
    try { await engine.gearToResource(g.id); setGear(gear.map(x => x.id === g.id ? { ...x, resourceId: 'made' } : x)); onAdded(); }
    catch (e) { setMsg(e instanceof EngineApiError ? e.message : 'Something went wrong.'); } finally { setBusy(''); }
  };
  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
      <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2"><Boxes className="w-4 h-4 text-sky-600" /> From your gear</h3>
      <p className="text-xs text-slate-500">Gear synced from {left[0].sourceName}. Add an item to take bookings for it. Dates it is away in {left[0].sourceName} close here automatically.</p>
      <ul className="divide-y divide-slate-100">
        {left.slice(0, 50).map(g => (
          <li key={g.id} className="flex items-center gap-2 py-2 text-xs">
            <div className="flex-1 min-w-0"><p className="font-bold text-slate-800 truncate">{g.brand && !g.name.toLowerCase().startsWith(g.brand.toLowerCase()) ? `${g.brand} ${g.name}` : g.name}</p><p className="text-slate-500">{g.category || 'Gear'} · {g.quantity} unit{g.quantity === 1 ? '' : 's'}{g.dayRate ? ` · ${g.currency} ${g.dayRate.toFixed(2)} a day` : ''}</p></div>
            <button type="button" disabled={!!busy} onClick={() => add(g)} className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-[11px] font-extrabold cursor-pointer disabled:opacity-50">{busy === g.id ? 'Adding…' : 'Make bookable'}</button>
          </li>
        ))}
      </ul>
      {left.length > 50 && <p className="text-[11px] text-slate-400">Showing the first 50.</p>}
      {msg && <p className="text-xs font-bold text-rose-600" role="alert">{msg}</p>}
    </section>
  );
}
