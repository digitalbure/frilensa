import React, { useState } from 'react';
import { X } from 'lucide-react';
import RentalOptionsEditor from '../marketplace/RentalOptionsEditor';
import WeekHours from './WeekHours';
import { DEFAULT_RENTAL } from '../../lib/marketplaceRental';
import { KINDS, kindInfo, weekOf, type Resource, type ResourceKind } from '../../lib/bookingEngine';
import { engine, EngineApiError, type EngineProfile, type EngineState } from '../../lib/bookingEngineClient';

/** Add or change one bookable thing. The server checks it again and applies the plan. */
export default function ResourceEditor({ state, existing, profile, onClose, onSaved }: {
  state: EngineState; existing?: Resource; profile: EngineProfile | null; onClose: () => void; onSaved: () => void;
}) {
  const [kind, setKind] = useState<ResourceKind>(existing?.kind || 'item');
  const info = kindInfo(kind);
  const start = (k: ResourceKind): Resource => {
    const i = kindInfo(k);
    return {
      id: '', kind: k, mode: i.mode, name: '', description: '', rate: { amount: i.defaults.rate, unit: i.unit },
      rental: { ...DEFAULT_RENTAL, quantity: i.defaults.quantity, places: i.places ? (profile?.places || []).map(p => ({ ...p })) : [], hours: { open: i.defaults.open, close: i.defaults.close } },
      week: profile?.week || weekOf(i.defaults.open, i.defaults.close, [0]), leadDays: 0, maxAdvanceDays: 365, slot: { minutes: 60, every: 60 }, instant: false, active: true
    };
  };
  const [r, setR] = useState<Resource>(existing || start('item'));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (patch: Partial<Resource>) => setR(prev => ({ ...prev, ...patch }));
  const f = state.features;

  const pickKind = (k: ResourceKind) => {
    if (existing) return;
    const keep = { name: r.name, description: r.description };
    setKind(k); setR({ ...start(k), ...keep });
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setProblem('');
    try {
      const body = { ...r, kind, rental: { ...r.rental, hours: r.week.find(Boolean) || r.rental.hours } };
      if (existing) await engine.updateResource(existing.id, body); else await engine.createResource(body);
      onSaved();
    } catch (err) { setProblem(err instanceof EngineApiError ? err.message : 'Could not save.'); } finally { setBusy(false); }
  };

  const input = 'w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200';
  const label = 'block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1';
  const units = r.mode === 'nightly' ? ['night'] : r.mode === 'slot' ? ['person'] : kind === 'venue' ? ['hour', 'day'] : ['hour', 'day', 'week', 'month'];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={existing ? 'Change bookable thing' : 'Add something to book'}>
      <form onSubmit={save} className="bg-white w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-800">{existing ? 'Change' : 'Add something to book'}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        {!existing && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="radiogroup" aria-label="What kind of thing">
            {KINDS.map(k => (
              <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} onClick={() => pickKind(k.id)} className={`text-left px-2.5 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${kind === k.id ? 'bg-sky-50 border-sky-400 text-sky-900' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>{k.label}</button>
            ))}
          </div>
        )}
        <p className="text-[11px] text-slate-500">{info.hint}</p>
        <label className="block"><span className={label}>Name</span><input className={input} required maxLength={80} value={r.name} onChange={e => set({ name: e.target.value })} placeholder={kind === 'vehicle' ? 'Toyota Corolla' : kind === 'stay' ? 'Beachfront bure' : kind === 'ride' ? 'Reef tour' : 'Name'} /></label>
        <label className="block"><span className={label}>Description (optional)</span><textarea className={input} rows={2} maxLength={500} value={r.description} onChange={e => set({ description: e.target.value })} /></label>

        <div className="grid grid-cols-3 gap-2.5">
          <label className="block"><span className={label}>Price (FJD)</span><input type="number" min={0} step="0.01" className={input} required value={r.rate.amount} onChange={e => set({ rate: { ...r.rate, amount: Number(e.target.value) } })} /></label>
          <label className="block"><span className={label}>Charged</span>
            <select className={input} value={r.rate.unit} onChange={e => set({ rate: { ...r.rate, unit: e.target.value } })}>{units.map(u => <option key={u} value={u}>{u === 'person' ? 'per person' : `per ${u}`}</option>)}</select>
          </label>
          <label className="block"><span className={label}>{info.quantityLabel}</span><input type="number" min={1} max={100} className={input} value={r.rental.quantity} onChange={e => set({ rental: { ...r.rental, quantity: Number(e.target.value) || 1 } })} /></label>
        </div>

        {r.mode === 'slot' && (
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block"><span className={label}>Length (minutes)</span><input type="number" min={10} max={1440} className={input} value={r.slot.minutes} onChange={e => set({ slot: { ...r.slot, minutes: Number(e.target.value) || 60 } })} /></label>
            <label className="block"><span className={label}>A trip starts every (minutes)</span><input type="number" min={10} max={1440} className={input} value={r.slot.every} onChange={e => set({ slot: { ...r.slot, every: Number(e.target.value) || 60 } })} /></label>
          </div>
        )}

        <div>
          <span className={label}>Opening hours{r.mode === 'nightly' ? ' (check-in times)' : ''}</span>
          <WeekHours value={r.week} onChange={week => set({ week })} />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block"><span className={label}>Book at least (days ahead)</span><input type="number" min={0} max={365} className={input} value={r.leadDays} onChange={e => set({ leadDays: Number(e.target.value) || 0 })} /></label>
          <label className="block"><span className={label}>Bookable up to (days ahead)</span><input type="number" min={1} max={730} className={input} value={r.maxAdvanceDays} onChange={e => set({ maxAdvanceDays: Number(e.target.value) || 365 })} /></label>
        </div>

        {r.mode === 'daily' && (
          <details className="rounded-xl border border-slate-200 p-3">
            <summary className="text-xs font-bold text-slate-700 cursor-pointer">Pick-up and drop-off points, deposit, add-ons, delivery{!f.deposits && ' (deposit, add-ons and delivery are on Pro)'}</summary>
            <div className="mt-3"><RentalOptionsEditor value={r.rental} onChange={rental => set({ rental })} category={info.category} unit={r.rate.unit} /></div>
          </details>
        )}
        {r.mode === 'slot' && info.places && (
          <details className="rounded-xl border border-slate-200 p-3">
            <summary className="text-xs font-bold text-slate-700 cursor-pointer">Meeting and pick-up points</summary>
            <div className="mt-3"><RentalOptionsEditor value={r.rental} onChange={rental => set({ rental })} category={info.category} unit="person" /></div>
          </details>
        )}

        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs font-semibold text-slate-700">
          <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={r.active} onChange={e => set({ active: e.target.checked })} /> Available to book</label>
          <label className={`flex items-center gap-1.5 ${f.instant ? 'cursor-pointer' : 'opacity-60'}`}><input type="checkbox" disabled={!f.instant} checked={r.instant} onChange={e => set({ instant: e.target.checked })} /> Confirm requests automatically{!f.instant && ' (Pro)'}</label>
        </div>

        {problem && <p className="text-xs font-bold text-rose-600" role="alert">{problem}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
          <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}
