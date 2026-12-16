import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, CalendarDays, ListChecks, Package, MapPin, Plus, Trash2 } from 'lucide-react';
import BookingReport from './BookingReport';
import CalendarSync from './CalendarSync';
import GearPicker from './GearPicker';
import ListingLink from './ListingLink';
import Waitlist from './Waitlist';
import BookingSetup from './BookingSetup';
import BookingCalendar from './BookingCalendar';
import ResourceEditor from './ResourceEditor';
import WeekHours from './WeekHours';
import { kindInfo, type Resource } from '../../lib/bookingEngine';
import { Copy, Globe } from 'lucide-react';
import { sharedWorkspace } from '../../lib/db';
import { engine, EngineApiError, fijiToday, newPlaceId, type EngineState } from '../../lib/bookingEngineClient';
import { addDays } from '../../lib/marketplaceRental';
import { appConfirm } from '../../lib/appConfirm';
import { PACK_CURRENCY } from '../../lib/countryPack';

type Tab = 'calendar' | 'things' | 'places' | 'reports' | 'waitlist';

/** The Bookings tab: first-time setup, then the calendar, the things people can book, and the places and hours. */
export default function BookingsView() {
  const [state, setState] = useState<EngineState | null>(null);
  const [problem, setProblem] = useState('');
  const [tab, setTab] = useState<Tab>('calendar');
  const [month, setMonth] = useState(() => fijiToday().slice(0, 7));
  const [editing, setEditing] = useState<Resource | 'new' | null>(null);

  const load = useCallback(async (m = month) => {
    const from = addDays(`${m}-01`, -7), to = addDays(`${m}-01`, 40);
    try { setState(await engine.state(from, to)); setProblem(''); }
    catch (err) { setProblem(err instanceof EngineApiError ? err.message : 'Could not load your bookings.'); }
  }, [month]);
  useEffect(() => { load(month); }, [month]);

  if (problem && !state) return <p className="text-sm text-rose-600 bg-white border border-rose-200 rounded-2xl p-4" role="alert">{problem}</p>;
  if (!state) return <p className="text-sm text-slate-500 p-4">Loading…</p>;
  const member = sharedWorkspace();
  const readOnly = member?.role === 'viewer';
  if (member && !state.profile?.setupDone) return <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-2xl p-5">{member.ownerName || 'The owner'} hasn't set up Bookings yet.</p>;
  if (!state.profile?.setupDone) return <BookingSetup state={state} onDone={() => load()} />;

  const lite = state.plan === 'free';
  const tabBtn = (id: Tab, label: string, Icon: typeof CalendarDays) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${tab === id ? 'bg-sky-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-300'}`}><Icon className="w-3.5 h-3.5" /> {label}</button>
  );
  const waiting = state.bookings.filter(b => b.status === 'pending' && !b.block).length;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-black text-slate-900">Bookings</h2>
          <p className="text-xs text-slate-500">{waiting > 0 ? `${waiting} waiting for you · ` : ''}{state.used.bookingsThisMonth} booking{state.used.bookingsThisMonth === 1 ? '' : 's'} this month{state.limits.bookingsPerMonth >= 0 ? ` of ${state.limits.bookingsPerMonth}` : ''}{lite ? ' · lite version' : ''}</p>
        </div>
        <div role="tablist" className="flex gap-1.5">{tabBtn('calendar', 'Calendar', CalendarDays)}{!member && tabBtn('things', 'Things to book', Package)}{!member && tabBtn('places', 'Places and hours', MapPin)}{tabBtn('waitlist', 'Waitlist', ListChecks)}{tabBtn('reports', 'Reports', BarChart3)}</div>
      </header>

      {tab === 'calendar' && <BookingCalendar state={state} month={month} onMonth={setMonth} onChanged={() => load()} readOnly={readOnly} />}

      {tab === 'things' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">{state.used.resources} of {state.limits.resources < 0 ? 'unlimited' : state.limits.resources} things{lite ? '. Pro adds deposits, add-ons, delivery, accommodation and more.' : ''}</p>
            <button type="button" onClick={() => setEditing('new')} className="px-3 py-2 rounded-xl bg-sky-600 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> Add</button>
          </div>
          {state.resources.length === 0 ? <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-2xl p-5">Nothing to book yet. Add your first thing.</p> : (
            <ul className="grid sm:grid-cols-2 gap-2.5">
              {state.resources.map(r => (
                <li key={r.id} className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><p className="text-sm font-black text-slate-800 truncate">{r.name}</p><p className="text-[11px] text-slate-500">{kindInfo(r.kind).label} · {state.currency || PACK_CURRENCY} {r.rate.amount.toFixed(2)} {r.rate.unit === 'person' ? 'per person' : `per ${r.rate.unit}`} · {r.rental.quantity} {r.mode === 'slot' ? 'seat' : 'unit'}{r.rental.quantity === 1 ? '' : 's'}</p></div>
                    {!r.active && <span className="text-[9px] font-bold uppercase bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded">Off</span>}
                  </div>
                  {r.rental.places.length > 0 && <p className="text-[11px] text-slate-500">{kindInfo(r.kind).start}: {r.rental.places.map(p => p.name).join(', ')}</p>}
                  <ListingLink resource={r} onChanged={() => load()} />
                  <div className="flex gap-1.5 pt-1">
                    <button type="button" onClick={() => setEditing(r)} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer">Change</button>
                    <button type="button" onClick={async () => { if (!(await appConfirm(`Remove ${r.name}? Its past bookings are removed too.`))) return; try { await engine.deleteResource(r.id); await load(); } catch (e) { setProblem(e instanceof EngineApiError ? e.message : 'Could not remove it.'); } }} aria-label={`Remove ${r.name}`} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {problem && <p className="text-xs font-bold text-rose-600" role="alert">{problem}</p>}
          <GearPicker onAdded={() => load()} />
        </section>
      )}

      {tab === 'places' && <div className="space-y-4"><PagePanel state={state} onSaved={() => load()} /><CalendarSync state={state} onChanged={() => load()} /><PlacesAndHours state={state} onSaved={() => load()} /></div>}
      {tab === 'waitlist' && <Waitlist readOnly={readOnly} />}
      {tab === 'reports' && <BookingReport currency={state.currency || PACK_CURRENCY} />}

      {editing && <ResourceEditor state={state} existing={editing === 'new' ? undefined : editing} profile={state.profile} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

/** Your usual pick-up and drop-off points and opening hours, used when adding new things. */
function PlacesAndHours({ state, onSaved }: { state: EngineState; onSaved: () => void }) {
  const p = state.profile!;
  const [address, setAddress] = useState(p.address || '');
  const [places, setPlaces] = useState(p.places || []);
  const [week, setWeek] = useState(p.week);
  const [msg, setMsg] = useState('');
  const input = 'w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200';
  const save = async () => { try { await engine.saveProfile({ address, places: places.filter(x => x.name.trim()), week }); setMsg('Saved. New things start with these.'); onSaved(); } catch (e) { setMsg(e instanceof EngineApiError ? e.message : 'Could not save.'); } };
  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4 max-w-2xl">
      <p className="text-xs text-slate-500">These are the starting points for new things. Each thing keeps its own places and hours once it is made (change them under "Things to book").</p>
      <label className="block"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Business address</span><input className={input} value={address} maxLength={200} onChange={e => setAddress(e.target.value)} /></label>
      <div className="space-y-2">
        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Pick-up and drop-off points</span>
        {places.map((x, i) => (
          <div key={x.id} className="flex gap-2">
            <input className={input} aria-label="Place name" value={x.name} maxLength={80} onChange={e => setPlaces(places.map((y, j) => j === i ? { ...y, name: e.target.value } : y))} />
            <input className={input} aria-label="Address or directions" value={x.address} maxLength={200} onChange={e => setPlaces(places.map((y, j) => j === i ? { ...y, address: e.target.value } : y))} />
            <button type="button" aria-label="Remove place" onClick={() => setPlaces(places.filter((_, j) => j !== i))} className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        {places.length < 10 && <button type="button" onClick={() => setPlaces([...places, { id: newPlaceId(), name: '', address: '' }])} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> Add a point</button>}
      </div>
      <div className="space-y-1.5"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Opening hours</span><WeekHours value={week} onChange={setWeek} /></div>
      <div className="flex items-center gap-3"><button type="button" onClick={save} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-extrabold cursor-pointer">Save</button>{msg && <span className="text-xs text-slate-600" role="status">{msg}</span>}</div>
    </section>
  );
}

function PagePanel({ state, onSaved }: { state: EngineState; onSaved: () => void }) {
  const cur = state.profile?.page;
  const [page, setPage] = useState({ enabled: cur?.enabled ?? false, slug: cur?.slug || '', name: cur?.name || '', intro: cur?.intro || '', ackEmail: cur?.ackEmail ?? true });
  const [msg, setMsg] = useState('');
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://frilensa.com';
  const url = page.slug ? `${origin}/reserve/${page.slug}` : '';
  const input = 'w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200';
  const save = async (enabled: boolean) => {
    try { const r = await engine.savePage({ ...page, enabled, slug: page.slug.trim().toLowerCase() }); setPage({ ...page, ...r.page }); setMsg(enabled ? 'Your booking page is on.' : 'Saved. The page is off.'); onSaved(); }
    catch (e) { setMsg(e instanceof EngineApiError ? e.message : 'Could not save.'); }
  };
  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 max-w-2xl">
      <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2"><Globe className="w-4 h-4 text-sky-600" /> Online booking page</h3>
      <p className="text-xs text-slate-500">Customers pick a thing and dates, see the price and send a booking. {state.features.instant ? 'Things set to instant booking confirm themselves when free.' : 'Requests wait for you to confirm them (instant booking is on Pro).'}</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Name customers see</span><input className={input} value={page.name} maxLength={80} onChange={e => setPage({ ...page, name: e.target.value })} /></label>
        <label className="block"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Web address</span><span className="flex items-center border border-slate-200 rounded-xl overflow-hidden"><span className="px-2 text-[11px] text-slate-400 bg-slate-50 py-2 border-r border-slate-200">/reserve/</span><input className="flex-1 py-2 px-2 text-xs focus:outline-none" value={page.slug} maxLength={40} onChange={e => setPage({ ...page, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></span></label>
      </div>
      <label className="block"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Short welcome (optional)</span><textarea rows={2} className={input} value={page.intro} maxLength={600} onChange={e => setPage({ ...page, intro: e.target.value })} /></label>
      <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={page.ackEmail} onChange={e => setPage({ ...page, ackEmail: e.target.checked })} /> Email customers a confirmation of what they booked</label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => save(true)} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-extrabold cursor-pointer">{page.enabled ? 'Save' : 'Turn on booking page'}</button>
        {page.enabled && <button type="button" onClick={() => save(false)} className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer">Turn off</button>}
        {page.enabled && url && <button type="button" onClick={() => navigator.clipboard?.writeText(url).then(() => setMsg('Link copied.'))} className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"><Copy className="w-3.5 h-3.5" /> Copy link</button>}
        {msg && <span className="text-xs text-slate-600" role="status">{msg}</span>}
      </div>
      {page.enabled && url && <p className="text-[11px] text-slate-500 break-all">{url}. On your own website, add <code>data-page="reserve"</code> to the booking widget snippet to open this page in a pop-up.</p>}
    </section>
  );
}
