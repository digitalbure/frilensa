import React, { useState } from 'react';
import { CalendarSync as SyncIcon, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { engine, EngineApiError, type EngineState } from '../../lib/bookingEngineClient';
import { appConfirm } from '../../lib/appConfirm';

// Bookings → Places and hours: the private calendar feed for Google or Apple Calendar, and other calendars
// (Airbnb, Booking.com, Google) read in so their bookings close the same dates here. Pro.

export default function CalendarSync({ state, onChanged }: { state: EngineState; onChanged: () => void }) {
  const p = state.profile!;
  const pro = state.features.ical;
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState({ resourceId: state.resources[0]?.id || '', name: '', url: '' });
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://frilensa.com';
  const feed = p.icalToken ? `${origin}/api/public/reserve/feed/${p.icalToken}.ics` : '';
  const input = 'w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200';
  const run = async (key: string, fn: () => Promise<unknown>, done = '') => {
    setBusy(key); setMsg('');
    try { await fn(); if (done) setMsg(done); onChanged(); } catch (e) { setMsg(e instanceof EngineApiError ? e.message : 'Something went wrong.'); } finally { setBusy(''); }
  };
  const nameOf = (id: string) => state.resources.find(r => r.id === id)?.name || 'a removed item';

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4 max-w-2xl">
      <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2"><SyncIcon className="w-4 h-4 text-sky-600" /> Calendar sync {!pro && <span className="text-[10px] font-bold uppercase bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">Pro</span>}</h3>
      {!pro && <p className="text-xs text-slate-500">Show your bookings in Google or Apple Calendar, and stop double bookings from other sites by reading their calendars in. Available on Pro and Premium.</p>}
      {pro && (
        <>
          <div className="space-y-1.5">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Your calendar feed</span>
            <p className="text-xs text-slate-500">Add this address to Google Calendar, Apple Calendar or Outlook ("subscribe from URL"). It shows confirmed bookings with customer names and your blocked days, so keep it private.</p>
            {feed ? (
              <div className="flex flex-wrap items-center gap-2">
                <input readOnly aria-label="Calendar feed address" className={`${input} flex-1 min-w-48`} value={feed} onFocus={e => e.currentTarget.select()} />
                <button type="button" onClick={() => navigator.clipboard?.writeText(feed).then(() => setMsg('Feed address copied.'))} className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"><Copy className="w-3.5 h-3.5" /> Copy</button>
                <button type="button" disabled={!!busy} onClick={async () => { if ((await appConfirm('Make a new address? Calendars using the old one stop updating.'))) run('feed', () => engine.newFeed(), 'New address made. Update your calendar app.'); }} className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer">New address</button>
                <button type="button" disabled={!!busy} onClick={() => run('stop', () => engine.stopFeed(), 'Feed turned off.')} className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer">Turn off</button>
              </div>
            ) : <button type="button" disabled={!!busy} onClick={() => run('feed', () => engine.newFeed())} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-extrabold cursor-pointer">Make my calendar feed</button>}
          </div>

          <div className="space-y-2">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Calendars from other sites</span>
            <p className="text-xs text-slate-500">Paste the calendar (.ics) address from Airbnb, Booking.com or Google. Its bookings block the same dates here, and refresh every day or when you press Sync.</p>
            {(p.imports || []).map(i => (
              <div key={i.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                <div className="flex-1 min-w-40">
                  <p className="font-bold text-slate-800">{i.name} <span className="font-normal text-slate-500">for {nameOf(i.resourceId)}</span></p>
                  <p className={i.lastError ? 'text-rose-600' : 'text-slate-500'}>{i.lastError ? i.lastError : i.lastSyncedAt ? `${i.count ?? 0} booked period${i.count === 1 ? '' : 's'}, synced ${new Date(i.lastSyncedAt).toLocaleString()}` : 'Not synced yet'}</p>
                </div>
                <button type="button" aria-label={`Sync ${i.name} now`} disabled={!!busy} onClick={() => run(`s${i.id}`, () => engine.syncImport(i.id), 'Synced.')} className="p-2 rounded-lg hover:bg-slate-200 cursor-pointer"><RefreshCw className={`w-4 h-4 ${busy === `s${i.id}` ? 'animate-spin' : ''}`} /></button>
                <button type="button" aria-label={`Unlink ${i.name}`} disabled={!!busy} onClick={async () => { if ((await appConfirm('Unlink this calendar? Its blocked days are removed.'))) run(`r${i.id}`, () => engine.unlinkImport(i.id), 'Calendar unlinked.'); }} className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
            {state.resources.length > 0 && (
              <form className="grid sm:grid-cols-[1fr_1fr] gap-2" onSubmit={e => { e.preventDefault(); run('add', async () => { await engine.addImport(form); setForm({ ...form, name: '', url: '' }); }, 'Calendar linked and synced.'); }}>
                <select aria-label="Which thing is it for" className={input} value={form.resourceId} onChange={e => setForm({ ...form, resourceId: e.target.value })}>{state.resources.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                <input aria-label="Name" className={input} placeholder="Name, e.g. Airbnb" maxLength={60} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                <input aria-label="Calendar address" className={`${input} sm:col-span-2`} placeholder="https://…/calendar.ics" required maxLength={1000} value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} />
                <div className="sm:col-span-2"><button type="submit" disabled={!!busy} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50">{busy === 'add' ? 'Linking…' : 'Link calendar'}</button></div>
              </form>
            )}
          </div>
        </>
      )}
      {msg && <p className="text-xs text-slate-600" role="status">{msg}</p>}
    </section>
  );
}
