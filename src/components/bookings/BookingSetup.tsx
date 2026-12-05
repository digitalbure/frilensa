import React, { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import WeekHours from './WeekHours';
import { KINDS, kindInfo, weekOf, type ResourceKind } from '../../lib/bookingEngine';
import { engine, EngineApiError, newPlaceId, type EngineState } from '../../lib/bookingEngineClient';

const STEPS = ['What', 'Where and when', 'How', 'First things', 'Done'];

/** The first time the module opens: what they will book, where and when, how people book, and the first things. */
export default function BookingSetup({ state, onDone }: { state: EngineState; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [kinds, setKinds] = useState<ResourceKind[]>([]);
  const [address, setAddress] = useState('');
  const [places, setPlaces] = useState<{ id: string; name: string; address: string }[]>([]);
  const [week, setWeek] = useState(weekOf('08:00', '17:00', [0]));
  const [instant, setInstant] = useState(false);
  const [things, setThings] = useState<Record<string, { name: string; price: string; qty: string }>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const needsPlaces = kinds.some(k => kindInfo(k).places);
  const f = state.features;

  const toggle = (k: ResourceKind) => setKinds(prev => prev.includes(k) ? prev.filter(x => x !== k) : [...prev, k]);
  const thing = (k: ResourceKind) => things[k] || { name: '', price: String(kindInfo(k).defaults.rate), qty: String(kindInfo(k).defaults.quantity) };
  const setThing = (k: ResourceKind, patch: Partial<{ name: string; price: string; qty: string }>) => setThings(prev => ({ ...prev, [k]: { ...thing(k), ...patch } }));

  const finish = async (skip = false) => {
    setBusy(true); setProblem('');
    try {
      const resources = skip ? [] : kinds.map(k => {
        const t = thing(k), i = kindInfo(k);
        return { kind: k, name: t.name.trim() || i.label, rate: { amount: Number(t.price) || 0, unit: i.unit }, rental: { quantity: Number(t.qty) || 1 } };
      });
      await engine.setup({ kinds, address, places: places.filter(p => p.name.trim()), week, instant: f.instant && instant, resources });
      onDone();
    } catch (err) { setProblem(err instanceof EngineApiError ? err.message : 'Could not finish setting up.'); } finally { setBusy(false); }
  };

  const input = 'w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200';
  const label = 'block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1';
  const next = 'px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer';
  const canNext = step === 0 ? kinds.length > 0 : true;

  return (
    <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5">
      <ol className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" aria-label="Setup steps">
        {STEPS.map((s, i) => <li key={s} className={`flex-1 pb-1.5 border-b-2 ${i <= step ? 'border-sky-500 text-sky-700' : 'border-slate-200 text-slate-400'}`} aria-current={i === step ? 'step' : undefined}>{i + 1}. {s}</li>)}
      </ol>

      {step === 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-black text-slate-900">What will people book from you?</h2>
          <p className="text-sm text-slate-500">Choose everything that applies. You can add more any time.</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {KINDS.map(k => (
              <button key={k.id} type="button" aria-pressed={kinds.includes(k.id)} onClick={() => toggle(k.id)} className={`text-left p-3 rounded-xl border cursor-pointer ${kinds.includes(k.id) ? 'bg-sky-50 border-sky-400' : 'border-slate-200 hover:border-slate-300'}`}>
                <span className="flex items-center justify-between text-sm font-bold text-slate-800">{k.label}{kinds.includes(k.id) && <Check className="w-4 h-4 text-sky-600" />}</span>
                <span className="block text-xs text-slate-500 mt-0.5">{k.hint}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="space-y-4">
          <h2 className="text-xl font-black text-slate-900">Where and when?</h2>
          <label className="block"><span className={label}>Your business address (optional)</span><input className={input} value={address} onChange={e => setAddress(e.target.value)} maxLength={200} placeholder="Wailoaloa Beach Rd, Nadi" /></label>
          {needsPlaces && (
            <div className="space-y-2">
              <span className={label}>Pick-up and drop-off points</span>
              {places.map((p, i) => (
                <div key={p.id} className="flex gap-2">
                  <input className={input} aria-label="Place name" placeholder="Nadi Airport" value={p.name} maxLength={80} onChange={e => setPlaces(places.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  <input className={input} aria-label="Address or directions" placeholder="Arrivals, door 3" value={p.address} maxLength={200} onChange={e => setPlaces(places.map((x, j) => j === i ? { ...x, address: e.target.value } : x))} />
                  <button type="button" aria-label="Remove place" onClick={() => setPlaces(places.filter((_, j) => j !== i))} className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
              {places.length < 10 && <button type="button" onClick={() => setPlaces([...places, { id: newPlaceId(), name: '', address: '' }])} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> Add a point</button>}
              <p className="text-[11px] text-slate-500">Leave empty if people collect from your address or arrange it with you.</p>
            </div>
          )}
          <div className="space-y-1.5"><span className={label}>Opening hours</span><WeekHours value={week} onChange={setWeek} /></div>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-3">
          <h2 className="text-xl font-black text-slate-900">How should people book?</h2>
          <label className="flex items-start gap-2 p-3 rounded-xl border border-slate-200"><input type="radio" checked={!instant} onChange={() => setInstant(false)} className="mt-1" /><span><b className="text-sm text-slate-800">I approve each request</b><span className="block text-xs text-slate-500">Requests wait for you. Dates are held only once you confirm.</span></span></label>
          <label className={`flex items-start gap-2 p-3 rounded-xl border border-slate-200 ${f.instant ? '' : 'opacity-60'}`}><input type="radio" disabled={!f.instant} checked={instant} onChange={() => setInstant(true)} className="mt-1" /><span><b className="text-sm text-slate-800">Confirm automatically when it is free</b>{!f.instant && <span className="ml-1 text-[10px] font-bold uppercase bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">Pro</span>}<span className="block text-xs text-slate-500">Good for busy places. You can still cancel.</span></span></label>
          {state.plan === 'free' && <p className="text-xs text-slate-500">You are on the lite version: up to {state.limits.resources} things and {state.limits.bookingsPerMonth} bookings a month. Pro adds deposits, add-ons, delivery, accommodation and more.</p>}
        </section>
      )}

      {step === 3 && (
        <section className="space-y-4">
          <h2 className="text-xl font-black text-slate-900">Your first things</h2>
          <p className="text-sm text-slate-500">One of each to start. You can change or add more later.</p>
          {kinds.map(k => {
            const i = kindInfo(k), t = thing(k);
            return (
              <div key={k} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <p className="text-xs font-black uppercase tracking-wider text-slate-600">{i.label}</p>
                <div className="grid grid-cols-6 gap-2">
                  <label className="col-span-6 sm:col-span-3"><span className={label}>Name</span><input className={input} value={t.name} maxLength={80} placeholder={i.label} onChange={e => setThing(k, { name: e.target.value })} /></label>
                  <label className="col-span-3 sm:col-span-2"><span className={label}>Price {i.unitWord} (FJD)</span><input type="number" min={0} className={input} value={t.price} onChange={e => setThing(k, { price: e.target.value })} /></label>
                  <label className="col-span-3 sm:col-span-1"><span className={label}>{k === 'ride' ? 'Seats' : 'How many'}</span><input type="number" min={1} max={100} className={input} value={t.qty} onChange={e => setThing(k, { qty: e.target.value })} /></label>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {step === 4 && (
        <section className="space-y-3">
          <h2 className="text-xl font-black text-slate-900">Ready</h2>
          <ul className="text-sm text-slate-700 space-y-1 list-disc pl-5">
            {kinds.map(k => <li key={k}>{thing(k).name.trim() || kindInfo(k).label}: FJD {Number(thing(k).price || 0).toFixed(2)} {kindInfo(k).unitWord}, {thing(k).qty}</li>)}
            {places.filter(p => p.name.trim()).length > 0 && <li>Points: {places.filter(p => p.name.trim()).map(p => p.name).join(', ')}</li>}
            <li>Requests: {instant && f.instant ? 'confirmed automatically' : 'you approve each one'}</li>
          </ul>
          <p className="text-xs text-slate-500">Your calendar opens next. You can add bookings, block dates and change anything.</p>
          {problem && <p className="text-xs font-bold text-rose-600" role="alert">{problem}</p>}
        </section>
      )}

      <div className="flex items-center justify-between pt-1">
        <div className="flex gap-3">
          {step > 0 && <button type="button" onClick={() => setStep(step - 1)} className="text-sm font-bold text-slate-600 hover:text-slate-900 cursor-pointer">Back</button>}
          <button type="button" disabled={busy} onClick={() => finish(true)} className="text-sm text-slate-400 hover:text-slate-600 cursor-pointer">Skip setup</button>
        </div>
        {step < 4 ? <button type="button" disabled={!canNext} onClick={() => setStep(step + 1)} className={next}>Continue</button>
          : <button type="button" disabled={busy} onClick={() => finish(false)} className={next}>{busy ? 'Setting up…' : 'Open my calendar'}</button>}
      </div>
    </div>
  );
}
