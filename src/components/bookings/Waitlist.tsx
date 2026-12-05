import React, { useCallback, useEffect, useState } from 'react';
import { engine, EngineApiError, type WaitingPerson } from '../../lib/bookingEngineClient';

// Bookings → Waitlist: people who asked for dates or a time that were taken. Nothing is emailed by itself: when a
// cancellation makes their request fit, "Tell them" emails that one address once.

export default function Waitlist({ onCount, readOnly = false }: { onCount?: (n: number) => void; readOnly?: boolean }) {
  const [rows, setRows] = useState<WaitingPerson[] | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => engine.waitlist().then(d => { setRows(d.waitlist); onCount?.(d.waitlist.filter(w => w.fits).length); }).catch(() => setRows([])), [onCount]);
  useEffect(() => { load(); }, [load]);
  const act = async (id: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(id); setMsg('');
    try { await fn(); setMsg(done); await load(); } catch (e) { setMsg(e instanceof EngineApiError ? e.message : 'Something went wrong.'); } finally { setBusy(''); }
  };
  if (!rows) return <p className="text-sm text-slate-400">Loading…</p>;
  const when = (w: WaitingPerson) => `${w.from === w.to ? w.from : `${w.from} to ${w.to}`}${w.startTime ? ` at ${w.startTime}` : ''}`;
  return (
    <section className="space-y-3 max-w-2xl">
      <p className="text-xs text-slate-500">People who asked for dates or times that were taken. When a cancellation makes one fit, tell them: it emails only that person, once.</p>
      {rows.length === 0 ? <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-2xl p-5">No one is waiting.</p> : (
        <ul className="space-y-2">
          {rows.map(w => (
            <li key={w.id} className="bg-white border border-slate-200 rounded-2xl p-3.5 flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-48">
                <p className="text-sm font-black text-slate-800">{w.name} <span className="font-normal text-slate-500 text-xs">{w.email}{w.phone ? ` · ${w.phone}` : ''}</span></p>
                <p className="text-xs text-slate-600">{w.resourceName}: {when(w)}{w.quantity > 1 ? ` (${w.quantity})` : ''}</p>
                {w.status === 'told' ? <p className="text-[11px] font-bold text-slate-400">Told</p> : w.fits ? <p className="text-[11px] font-bold text-emerald-600">Free now</p> : <p className="text-[11px] text-slate-400">Still taken</p>}
              </div>
              {!readOnly && w.status === 'waiting' && <button type="button" disabled={!w.fits || busy === w.id} onClick={() => act(w.id, () => engine.tellWaiting(w.id), 'Email sent.')} className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-[11px] font-extrabold cursor-pointer disabled:opacity-40">Tell them</button>}
              {!readOnly && <button type="button" disabled={busy === w.id} onClick={() => act(w.id, () => engine.removeWaiting(w.id), 'Removed.')} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-bold cursor-pointer">Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="text-xs text-slate-600" role="status">{msg}</p>}
    </section>
  );
}
