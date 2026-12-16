import React, { useMemo, useState } from 'react';
import TypedDateInput from '../TypedDateInput';
import { ChevronLeft, ChevronRight, Lock, Plus, X } from 'lucide-react';
import { bookingSummary, dayCells, kindInfo, quoteBooking, slotsOn, type EngineBooking, type Resource } from '../../lib/bookingEngine';
import { addDays } from '../../lib/marketplaceRental';
import { engine, EngineApiError, type EngineState } from '../../lib/bookingEngineClient';
import { appConfirm } from '../../lib/appConfirm';
import { PACK_CURRENCY } from '../../lib/countryPack';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STATUS_STYLE: Record<string, string> = { pending: 'bg-amber-100 text-amber-800', confirmed: 'bg-emerald-100 text-emerald-800', cancelled: 'bg-slate-100 text-slate-500', completed: 'bg-sky-100 text-sky-800' };

/** The owner's calendar: a month grid, the day's bookings with actions, and manual bookings and blocks. */
export default function BookingCalendar({ state, month, onMonth, onChanged, readOnly = false }: { state: EngineState; month: string; onMonth: (m: string) => void; onChanged: () => void; readOnly?: boolean }) {
  const [filter, setFilter] = useState('all');
  const [day, setDay] = useState(state.today);
  const [form, setForm] = useState<null | 'booking' | 'block'>(null);
  const [problem, setProblem] = useState('');
  const resources = state.resources;
  const byId = useMemo(() => Object.fromEntries(resources.map(r => [r.id, r])), [resources]);
  const shown = state.bookings.filter(b => filter === 'all' || b.resourceId === filter);

  const first = `${month}-01`;
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(offset).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const shift = (n: number) => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + n, 1)); onMonth(d.toISOString().slice(0, 7)); };

  const on = (d: string) => shown.filter(b => b.status !== 'cancelled' && (b.block || byId[b.resourceId]?.mode !== 'nightly' ? b.from <= d && b.to >= d : b.from <= d && b.to > d));
  const dayList = shown.filter(b => b.from <= day && b.to >= day).sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || '')));

  const [note, setNote] = useState('');
  const act = async (fn: () => Promise<unknown>) => { setProblem(''); setNote(''); try { await fn(); onChanged(); } catch (err) { setProblem(err instanceof EngineApiError ? err.message : 'Something went wrong.'); } };
  const name = (b: EngineBooking) => byId[b.resourceId]?.name || 'Removed item';

  if (!resources.length) return <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-2xl p-5">Add something to book first, in the "Things to book" tab. Then your calendar fills in here.</p>;

  return (
    <div className="grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-4">
      <section className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4" aria-label="Month calendar">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => shift(-1)} aria-label="Previous month" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><ChevronLeft className="w-4 h-4" /></button>
            <h3 className="text-sm font-black text-slate-800 w-36 text-center">{MONTHS[Number(month.slice(5)) - 1]} {month.slice(0, 4)}</h3>
            <button type="button" onClick={() => shift(1)} aria-label="Next month" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><ChevronRight className="w-4 h-4" /></button>
          </div>
          <select aria-label="Show" value={filter} onChange={e => setFilter(e.target.value)} className="bg-white border border-slate-200 rounded-lg py-1 px-2 text-xs text-slate-700 max-w-[10rem]">
            <option value="all">Everything</option>{resources.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-slate-400 mb-1">{WEEKDAYS.map(w => <span key={w}>{w}</span>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((d, i) => {
            if (!d) return <span key={`e${i}`} />;
            const here = on(d);
            const blocks = here.filter(b => b.block).length, pending = here.filter(b => b.status === 'pending').length, confirmed = here.filter(b => !b.block && b.status !== 'pending').length;
            const closed = filter !== 'all' && byId[filter] && !dayCells(byId[filter], [], d, d)[0].open;
            return (
              <button key={d} type="button" onClick={() => setDay(d)} aria-label={`${d}: ${here.length} booking${here.length === 1 ? '' : 's'}`} aria-pressed={day === d}
                className={`min-h-[3.4rem] rounded-xl border p-1 text-left cursor-pointer transition ${day === d ? 'border-sky-500 bg-sky-50' : 'border-slate-200 hover:border-slate-300'} ${closed ? 'bg-slate-50 text-slate-400' : ''}`}>
                <span className={`text-xs font-bold ${d === state.today ? 'text-sky-700' : 'text-slate-700'}`}>{Number(d.slice(8))}</span>
                <span className="flex flex-wrap gap-0.5 mt-0.5">
                  {confirmed > 0 && <span className="text-[9px] font-bold bg-emerald-500 text-white rounded px-1">{confirmed}</span>}
                  {pending > 0 && <span className="text-[9px] font-bold bg-amber-400 text-white rounded px-1">{pending}</span>}
                  {blocks > 0 && <span className="text-[9px] font-bold bg-slate-400 text-white rounded px-1"><Lock className="inline w-2 h-2" /></span>}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-slate-500 mt-2 flex gap-3"><span><b className="text-emerald-600">●</b> confirmed</span><span><b className="text-amber-500">●</b> waiting for you</span><span><b className="text-slate-400">●</b> blocked</span></p>
      </section>

      <section className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3" aria-label={`Bookings on ${day}`}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-black text-slate-800">{new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</h3>
          {!readOnly && <div className="flex gap-1.5">
            <button type="button" onClick={() => setForm('booking')} className="px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"><Plus className="w-3 h-3" /> Booking</button>
            <button type="button" onClick={() => setForm('block')} className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"><Lock className="w-3 h-3" /> Block</button>
          </div>}
        </div>
        {problem && <p className="text-xs font-bold text-rose-600" role="alert">{problem}</p>}
        {note && <p className="text-xs font-bold text-emerald-700" role="status">{note}</p>}
        {dayList.length === 0 ? <p className="text-xs text-slate-500">Nothing on this day.</p> : (
          <ul className="space-y-2">
            {dayList.map(b => (
              <li key={b.id} className="rounded-xl border border-slate-200 p-2.5 text-xs space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800">{b.block ? 'Blocked' : b.customer?.name} · {name(b)}</p>
                    <p className="text-slate-500">{bookingSummary(b, byId[b.resourceId])}{b.quantity > 1 && !b.block ? ` · ${b.quantity}` : ''}{b.total ? ` · FJD ${b.total.toFixed(2)}` : ''}</p>
                    {b.quote?.pickup?.name && b.quote.pickup.kind !== 'arrange' && <p className="text-slate-500">{kindInfo(byId[b.resourceId]?.kind).start}: {b.quote.pickup.name}{b.quote.returnTo && b.quote.returnTo.name !== b.quote.pickup.name ? ` · ${kindInfo(byId[b.resourceId]?.kind).end}: ${b.quote.returnTo.name}` : ''}</p>}
                    {b.customer?.phone && <p className="text-slate-500">{b.customer.phone}{b.customer.email ? ` · ${b.customer.email}` : ''}</p>}
                    {b.note && <p className="text-slate-600 italic">{b.note}</p>}
                  </div>
                  <span className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${b.block ? 'bg-slate-200 text-slate-600' : STATUS_STYLE[b.status]}`}>{b.block ? 'block' : b.status}</span>
                </div>
                {b.changeRequest && (
                  <div className="rounded-lg bg-sky-50 p-2 text-sky-900">
                    <p className="font-bold">Asked to change to {b.changeRequest.from === b.changeRequest.to ? b.changeRequest.from : `${b.changeRequest.from} to ${b.changeRequest.to}`}{b.changeRequest.startTime ? ` at ${b.changeRequest.startTime}` : ''} · {state.currency || PACK_CURRENCY} {b.changeRequest.total.toFixed(2)}</p>
                    {!readOnly && <div className="flex gap-1.5 pt-1"><button type="button" onClick={() => act(() => engine.answerChange(b.id, 'approve'))} className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Approve</button><button type="button" onClick={() => act(() => engine.answerChange(b.id, 'decline'))} className="px-2 py-1 rounded-lg bg-white text-slate-700 font-bold cursor-pointer">Decline</button></div>}
                  </div>
                )}
                {!readOnly && <div className="flex flex-wrap gap-1.5">
                  {b.block ? <button type="button" onClick={() => act(() => engine.removeBlock(b.id))} className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold cursor-pointer">Remove block</button> : (
                    <>
                      {b.status === 'pending' && <button type="button" onClick={() => act(() => engine.setStatus(b.id, 'confirmed'))} className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Confirm</button>}
                      {b.status === 'confirmed' && <button type="button" onClick={() => act(() => engine.setStatus(b.id, 'completed'))} className="px-2 py-1 rounded-lg bg-sky-100 text-sky-800 font-bold cursor-pointer">Mark done</button>}
                      {(b.status === 'confirmed' || b.status === 'completed') && b.quote && (
                        b.invoiceId ? <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-500 font-bold">Invoice drafted</span> : <>
                          <button type="button" onClick={() => act(async () => { const r = await engine.invoice(b.id, 'full'); setNote(`Draft invoice ${r.document.documentNumber || ''} made. Review and send it from Billing.`); })} className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold cursor-pointer">Draft invoice</button>
                          {b.quote.deposit.kind === 'upfront' && b.quote.deposit.amount > 0 && <button type="button" onClick={() => act(async () => { const r = await engine.invoice(b.id, 'deposit'); setNote(`Draft deposit invoice ${r.document.documentNumber || ''} made. Review and send it from Billing.`); })} className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold cursor-pointer">Deposit invoice</button>}
                        </>
                      )}
                      {(b.status === 'pending' || b.status === 'confirmed') && <button type="button" onClick={async () => { if ((await appConfirm('Cancel this booking? The dates become free again.'))) act(() => engine.setStatus(b.id, 'cancelled')); }} className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold cursor-pointer">Cancel</button>}
                    </>
                  )}
                </div>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {form && <BookingForm state={state} date={day} block={form === 'block'} resourceId={filter !== 'all' ? filter : resources[0].id} onClose={() => setForm(null)} onSaved={() => { setForm(null); onChanged(); }} />}
    </div>
  );
}

/** A phone or walk-in booking, or a block (maintenance, personal use). The server works out the price and checks availability. */
function BookingForm({ state, date, block, resourceId, onClose, onSaved }: { state: EngineState; date: string; block: boolean; resourceId: string; onClose: () => void; onSaved: () => void }) {
  const [rid, setRid] = useState(resourceId);
  const r = state.resources.find(x => x.id === rid) as Resource;
  const info = kindInfo(r.kind);
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState(r.mode === 'nightly' && !block ? addDays(date, 1) : date);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [qty, setQty] = useState(1);
  const [pickup, setPickup] = useState(r.rental.places[0]?.id || '');
  const [returnTo, setReturnTo] = useState('');
  const [addOns, setAddOns] = useState<Record<string, number>>({});
  const [cust, setCust] = useState({ name: '', email: '', phone: '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const slots = r.mode === 'slot' ? slotsOn(r, from, state.bookings) : [];
  const req = { from, to: r.mode === 'slot' ? from : to, pickupTime: startTime || undefined, returnTime: endTime || undefined, quantity: qty, pickup: pickup || undefined, returnTo: returnTo || undefined, addOns };
  const preview = block ? null : quoteBooking(r, req);

  const pick = (id: string) => { const n = state.resources.find(x => x.id === id)!; setRid(id); setPickup(n.rental.places[0]?.id || ''); setReturnTo(''); setAddOns({}); setStartTime(''); setEndTime(''); setTo(n.mode === 'nightly' && !block ? addDays(from, 1) : from); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setProblem('');
    try {
      const body = { resourceId: rid, from, to: r.mode === 'slot' ? from : to, startTime: startTime || undefined, endTime: endTime || undefined, quantity: qty, pickup: pickup || undefined, returnTo: returnTo || undefined, addOns, customer: cust, note };
      if (block) await engine.block({ resourceId: rid, from, to, note }); else await engine.book(body);
      onSaved();
    } catch (err) { setProblem(err instanceof EngineApiError ? err.message : 'Could not save.'); } finally { setBusy(false); }
  };

  const input = 'w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200';
  const label = 'block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1';
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={block ? 'Block dates' : 'New booking'}>
      <form onSubmit={submit} className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between"><h3 className="text-sm font-black text-slate-800">{block ? 'Block dates' : 'New booking'}</h3><button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button></div>
        <label className="block"><span className={label}>What</span><select className={input} value={rid} onChange={e => pick(e.target.value)}>{state.resources.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block"><span className={label}>{block ? 'From' : info.start} date</span><TypedDateInput required className={input} value={from} onChange={e => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label>
          {r.mode !== 'slot' && <label className="block"><span className={label}>{block ? 'To (last day blocked)' : `${info.end} date`}</span><TypedDateInput required className={input} min={from} value={to} onChange={e => setTo(e.target.value)} /></label>}
        </div>
        {!block && r.mode === 'slot' && (
          <label className="block"><span className={label}>{info.start} at</span>
            <select className={input} value={startTime} onChange={e => setStartTime(e.target.value)} required><option value="">Choose a time</option>{slots.map(s => <option key={s.start} value={s.start} disabled={s.free < qty}>{s.start} to {s.end} · {s.free} seat{s.free === 1 ? '' : 's'} left</option>)}</select>
          </label>
        )}
        {!block && r.mode === 'daily' && (
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block"><span className={label}>{info.start} time{r.rate.unit === 'hour' ? '' : ' (optional)'}</span><input type="time" className={input} required={r.rate.unit === 'hour'} value={startTime} onChange={e => setStartTime(e.target.value)} /></label>
            <label className="block"><span className={label}>{info.end} time{r.rate.unit === 'hour' ? '' : ' (optional)'}</span><input type="time" className={input} required={r.rate.unit === 'hour'} value={endTime} onChange={e => setEndTime(e.target.value)} /></label>
          </div>
        )}
        {!block && (
          <>
            {r.rental.quantity > 1 && <label className="block"><span className={label}>{r.mode === 'slot' ? 'People' : 'How many'}</span><input type="number" min={1} max={r.rental.quantity} className={input} value={qty} onChange={e => setQty(Math.max(1, Number(e.target.value) || 1))} /></label>}
            {r.rental.places.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block"><span className={label}>{info.start} at</span><select className={input} value={pickup} onChange={e => setPickup(e.target.value)}>{r.rental.places.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}{r.rental.delivery.offered && <option value="delivery">Delivery</option>}</select></label>
                {r.rental.returnElsewhere && <label className="block"><span className={label}>{info.end} at</span><select className={input} value={returnTo} onChange={e => setReturnTo(e.target.value)}><option value="">Same place</option>{r.rental.places.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
              </div>
            )}
            {r.rental.addOns.length > 0 && (
              <div className="space-y-1"><span className={label}>Add-ons</span>
                {r.rental.addOns.map(a => <label key={a.id} className="flex items-center justify-between text-xs text-slate-700"><span>{a.name}{a.price > 0 ? ` (FJD ${a.price.toFixed(2)})` : ' (free)'}</span><input type="number" min={0} max={a.max} className="w-16 bg-white border border-slate-200 rounded-lg py-1 px-2" value={addOns[a.id] || 0} onChange={e => setAddOns({ ...addOns, [a.id]: Number(e.target.value) || 0 })} /></label>)}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block col-span-2 sm:col-span-1"><span className={label}>Customer name</span><input className={input} required maxLength={80} value={cust.name} onChange={e => setCust({ ...cust, name: e.target.value })} /></label>
              <label className="block col-span-2 sm:col-span-1"><span className={label}>Phone</span><input className={input} maxLength={30} value={cust.phone} onChange={e => setCust({ ...cust, phone: e.target.value })} /></label>
              <label className="block col-span-2"><span className={label}>Email (optional)</span><input type="email" className={input} maxLength={120} value={cust.email} onChange={e => setCust({ ...cust, email: e.target.value })} /></label>
            </div>
          </>
        )}
        <label className="block"><span className={label}>Note (only you see it)</span><input className={input} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder={block ? 'e.g. Service due' : ''} /></label>
        {!block && (typeof preview === 'string' ? <p className="text-[11px] text-slate-500">{preview}</p> : preview && <p className="text-sm font-black text-slate-800">Total FJD {preview.total.toFixed(2)}{preview.deposit.amount > 0 && <span className="ml-2 text-[11px] font-semibold text-slate-500">{preview.deposit.label}: FJD {preview.deposit.amount.toFixed(2)}</span>}</p>)}
        {problem && <p className="text-xs font-bold text-rose-600" role="alert">{problem}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50">{busy ? 'Saving…' : block ? 'Block dates' : 'Confirm booking'}</button></div>
      </form>
    </div>
  );
}
