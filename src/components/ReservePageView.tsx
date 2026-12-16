import { formatMoney } from '../lib/format';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import { kindInfo, type Resource } from '../lib/bookingEngine';
import { addDays, type RentalQuote } from '../lib/marketplaceRental';
import { PACK_CURRENCY } from '../lib/countryPack';

// Public page for the Bookings module at /reserve/<slug> (and inside the website widget with ?embed=1).
// Shows free and busy days only. The price is shown from the server's own quote, and checked again when sent.

type PublicResource = Pick<Resource, 'id' | 'kind' | 'mode' | 'name' | 'description' | 'rate' | 'rental' | 'week' | 'leadDays' | 'maxAdvanceDays' | 'slot' | 'instant'>;
interface PageInfo { currency: string; name: string; intro: string; address: string; places: { id: string; name: string; address: string }[]; today: string; resources: PublicResource[]; formToken: string; turnstileSiteKey: string | null }
interface Cell { date: string; open: boolean; free: number; total: number }

const fmt = (currency: string, n: number) => formatMoney(n, currency);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const api = async (url: string, body?: unknown) => {
  const r = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
  return d;
};

export default function ReservePageView({ slug, embed, host }: { slug: string; embed: boolean; host?: string | null }) {
  const base = `/api/public/reserve/${encodeURIComponent(slug)}`;
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [error, setError] = useState('');
  const [rid, setRid] = useState('');
  const [month, setMonth] = useState('');
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [slots, setSlots] = useState<{ start: string; end: string; free: number }[]>([]);
  const [start, setStart] = useState('');
  const [qty, setQty] = useState(1);
  const [hire, setHire] = useState<'dry' | 'wet'>('dry');
  const [addOns, setAddOns] = useState<Record<string, number>>({});
  const [pickup, setPickup] = useState('');
  const [returnTo, setReturnTo] = useState('');
  const [delivery, setDelivery] = useState('');
  const [times, setTimes] = useState({ a: '', b: '' });
  const [quote, setQuote] = useState<RentalQuote | null>(null);
  const [quoteMsg, setQuoteMsg] = useState('');
  const [who, setWho] = useState({ name: '', email: '', phone: '', note: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [sent, setSent] = useState<{ ref: string; status: string } | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api(base).then((p: PageInfo) => { setInfo(p); setMonth(p.today.slice(0, 7)); document.title = `Book with ${p.name}`; if (p.resources.length === 1) setRid(p.resources[0].id); })
      .catch(e => setError(e.message));
  }, [base]);

  useEffect(() => {
    const key = info?.turnstileSiteKey;
    if (!key || !turnstileRef.current) return;
    const render = () => (window as any).turnstile?.render(turnstileRef.current, { sitekey: key, callback: (t: string) => setTurnstileToken(t) });
    if ((window as any).turnstile) { render(); return; }
    const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js'; s.async = true; s.onload = render; document.head.appendChild(s);
  }, [info, rid]);

  const r = info?.resources.find(x => x.id === rid);
  const kind = r ? kindInfo(r.kind) : null;
  const slotMode = r?.mode === 'slot';
  const reset = () => { setFrom(''); setTo(''); setStart(''); setSlots([]); setQuote(null); setQuoteMsg(''); setQty(1); setAddOns({}); setPickup(r?.rental.places[0]?.id || ''); setReturnTo(''); setDelivery(''); setHire('dry'); };
  useEffect(reset, [rid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Free and busy days for the month shown.
  useEffect(() => {
    if (!r || !month) return;
    const first = `${month}-01`;
    api(`${base}/availability?resourceId=${r.id}&from=${first}&to=${addDays(first, 41)}`).then(d => setCells(Object.fromEntries((d.cells as Cell[]).map(c => [c.date, c])))).catch(() => setCells({}));
  }, [r?.id, month, base]); // eslint-disable-line react-hooks/exhaustive-deps

  // Start times for a chosen day.
  useEffect(() => {
    if (!r || !slotMode || !from) return;
    setStart('');
    api(`${base}/availability?resourceId=${r.id}&date=${from}&from=${from}&to=${from}`).then(d => setSlots(d.slots)).catch(() => setSlots([]));
  }, [r?.id, slotMode, from, base]); // eslint-disable-line react-hooks/exhaustive-deps

  const body = useMemo(() => r && from ? ({
    resourceId: r.id, from, to: slotMode ? from : to || from, startTime: slotMode ? start : times.a, endTime: times.b, quantity: qty, hire, addOns, pickup, returnTo, deliveryAddress: delivery
  }) : null, [r, from, to, start, times, qty, hire, addOns, pickup, returnTo, delivery, slotMode]);
  const ready = !!body && (r!.mode === 'nightly' ? !!to && to > from : true) && (!slotMode || !!start);

  useEffect(() => {
    if (!body || !ready) { setQuote(null); setQuoteMsg(''); return; }
    const t = setTimeout(() => {
      api(`${base}/quote`, body).then(d => { setQuote(d.quote); setQuoteMsg(d.unavailable || ''); }).catch(e => { setQuote(null); setQuoteMsg(e.message); });
    }, 300);
    return () => clearTimeout(t);
  }, [body, ready, base]);

  const [y, m] = month ? month.split('-').map(Number) : [0, 0];
  const lead = month ? (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7 : 0;
  const days = month ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 0;
  const shift = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`); };
  const pick = (date: string) => {
    if (slotMode) { setFrom(date); return; }
    if (!from || to || date <= from) { setFrom(date); setTo(''); } else setTo(date);
  };

  const [waited, setWaited] = useState(false);
  const [waitError, setWaitError] = useState('');
  const join = async () => {
    if (!body || !info) return;
    setBusy(true); setWaitError('');
    try { await api(`${base}/waitlist`, { ...body, customer: { name: who.name, email: who.email, phone: who.phone }, website: who.website, formToken: info.formToken, turnstileToken }); setWaited(true); }
    catch (err: any) { setWaitError(err.message); } finally { setBusy(false); }
  };
  useEffect(() => { setWaited(false); setWaitError(''); }, [from, to, start, qty, rid]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body || !info) return;
    setBusy(true); setFormError('');
    try {
      const d = await api(`${base}/book`, { ...body, customer: { name: who.name, email: who.email, phone: who.phone }, note: who.note, website: who.website, formToken: info.formToken, turnstileToken, embed, hostUrl: host || undefined });
      setSent({ ref: d.ref, status: d.status });
      try { window.parent?.postMessage({ type: 'frilensa:booking', ref: d.ref, slug }, '*'); } catch { /* not framed */ }
    } catch (err: any) { setFormError(err.message); } finally { setBusy(false); }
  };

  const money = (n: number) => fmt(info?.currency || PACK_CURRENCY, n);
  const brand = '#0284c7';
  if (error) return <div className="min-h-screen bg-slate-50 grid place-items-center p-6"><p className="text-sm text-slate-600 max-w-sm text-center flex gap-2"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{error}</p></div>;
  if (!info) return <div className="min-h-screen bg-slate-50 grid place-items-center text-sm text-slate-400">Loading…</div>;
  if (sent) return (
    <div className={`${embed ? '' : 'min-h-screen'} bg-slate-50 grid place-items-center p-6`}>
      <div className="bg-white rounded-3xl border border-slate-200 p-8 max-w-md text-center shadow-sm">
        <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
        <h1 className="mt-3 text-xl font-bold text-slate-900">{sent.status === 'confirmed' ? "You're booked" : 'Request sent'}</h1>
        <p className="mt-2 text-sm text-slate-600">{sent.status === 'confirmed' ? `${info.name} has your booking.` : `${info.name} will confirm your booking soon.`} Your reference is <b>{sent.ref}</b>.</p>
      </div>
    </div>
  );

  const field = 'w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white';
  const label = 'block text-xs font-semibold text-slate-500 mb-1';
  const pretty = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

  return (
    <div className={`${embed ? '' : 'min-h-screen'} bg-slate-50 text-slate-900 select-text`}>
      <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-5">
        <header className="pt-2">
          <h1 className="text-2xl font-bold tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>{info.name}</h1>
          {info.intro && <p className="mt-1 text-sm text-slate-600 whitespace-pre-line">{info.intro}</p>}
          {info.address && <p className="mt-1 text-xs text-slate-400">{info.address}</p>}
        </header>

        <section aria-label="What would you like to book?" className="grid gap-2 sm:grid-cols-2">
          {info.resources.map(x => (
            <button key={x.id} type="button" onClick={() => setRid(x.id)} aria-pressed={rid === x.id}
              className={`text-left rounded-2xl border p-4 bg-white cursor-pointer transition ${rid === x.id ? 'border-sky-500 ring-2 ring-sky-200' : 'border-slate-200 hover:border-slate-300'}`}>
              <span className="block font-bold text-sm">{x.name}</span>
              <span className="block text-xs text-slate-500 mt-0.5">{kindInfo(x.kind).label} · {money(x.rate.amount)} / {x.rate.unit}</span>
              {x.description && <span className="block text-xs text-slate-500 mt-1 line-clamp-2">{x.description}</span>}
            </button>
          ))}
          {info.resources.length === 0 && <p className="text-sm text-slate-500">Nothing is open for booking right now.</p>}
        </section>

        {r && kind && (
          <form onSubmit={send} className="space-y-5">
            <section className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="flex items-center justify-between mb-2">
                <h2 className="font-bold text-sm">{slotMode ? 'Choose a day' : r.mode === 'nightly' ? `Choose ${kind.start.toLowerCase()} and ${kind.end.toLowerCase()}` : 'Choose your dates'}</h2>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><ChevronLeft className="w-4 h-4" /></button>
                  <span className="text-sm font-semibold w-32 text-center">{MONTHS[m - 1]} {y}</span>
                  <button type="button" aria-label="Next month" onClick={() => shift(1)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><ChevronRight className="w-4 h-4" /></button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-400 mb-1">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d}>{d}</span>)}</div>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: lead }).map((_, i) => <span key={`b${i}`} />)}
                {Array.from({ length: days }).map((_, i) => {
                  const date = `${month}-${String(i + 1).padStart(2, '0')}`;
                  const c = cells[date];
                  const past = date < info.today || date < addDays(info.today, r.leadDays) || date > addDays(info.today, r.maxAdvanceDays);
                  const busyDay = !c || !c.open || c.free <= 0;
                  const off = past || (busyDay && !(r.mode === 'nightly' && from && !to && date > from));
                  const inRange = from && date >= from && date <= (to || from);
                  return (
                    <button key={date} type="button" disabled={off} onClick={() => pick(date)} aria-pressed={!!inRange}
                      className={`aspect-square rounded-xl text-sm font-semibold ${inRange ? 'text-white' : off ? 'text-slate-300 line-through' : 'bg-slate-50 hover:bg-sky-50 text-slate-800 cursor-pointer'}`}
                      style={inRange ? { backgroundColor: brand } : undefined}>{i + 1}</button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-slate-400">{from ? `${pretty(from)}${to ? ` to ${pretty(to)}` : slotMode || r.mode === 'nightly' ? '' : ''}` : 'Struck-out days are booked, closed or outside the booking window.'}</p>

              {slotMode && from && (
                <div className="mt-3">
                  <span className={label}>Start time</span>
                  <div className="flex flex-wrap gap-2">
                    {slots.map(s => <button key={s.start} type="button" disabled={s.free <= 0} onClick={() => setStart(s.start)} aria-pressed={start === s.start}
                      className={`px-3 py-2 rounded-xl text-sm font-semibold border ${start === s.start ? 'text-white border-transparent' : s.free <= 0 ? 'text-slate-300 border-slate-100 line-through' : 'border-slate-200 bg-white cursor-pointer hover:border-sky-300'}`}
                      style={start === s.start ? { backgroundColor: brand } : undefined}>{s.start}<span className="block text-[10px] font-normal opacity-80">{s.free} left</span></button>)}
                    {slots.length === 0 && <p className="text-xs text-slate-500">Nothing runs that day.</p>}
                  </div>
                </div>
              )}
              {!slotMode && r.rate.unit === 'hour' && from && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <label><span className={label}>{kind.start} time</span><input type="time" className={field} value={times.a} onChange={e => setTimes({ ...times, a: e.target.value })} /></label>
                  <label><span className={label}>{kind.end} time</span><input type="time" className={field} value={times.b} onChange={e => setTimes({ ...times, b: e.target.value })} /></label>
                </div>
              )}
            </section>

            {ready && (
              <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <h2 className="font-bold text-sm">Options</h2>
                <label className="block"><span className={label}>{slotMode ? 'Seats' : 'How many'}</span>
                  <input type="number" min={1} max={r.rental.quantity} className={field} value={qty} onChange={e => setQty(Math.max(1, Math.min(r.rental.quantity, Number(e.target.value) || 1)))} /></label>
                {r.rental.hire.wet && <div className="flex gap-4 text-sm">{(['dry', 'wet'] as const).map(h => <label key={h} className="flex items-center gap-2"><input type="radio" name="hire" checked={hire === h} onChange={() => setHire(h)} />{h === 'dry' ? 'Self-drive / equipment only' : 'With driver / operator'}</label>)}</div>}
                {r.rental.places.length > 0 && !slotMode && (
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label><span className={label}>{kind.start} place</span>
                      <select className={field} value={pickup} onChange={e => setPickup(e.target.value)}>
                        {r.rental.places.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        {r.rental.delivery.offered && <option value="delivery">Deliver to me ({money(r.rental.delivery.fee)})</option>}
                      </select></label>
                    {r.rental.returnElsewhere && r.rental.places.length > 1 && <label><span className={label}>{kind.end} place</span>
                      <select className={field} value={returnTo} onChange={e => setReturnTo(e.target.value)}><option value="">Same as {kind.start.toLowerCase()}</option>{r.rental.places.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
                  </div>
                )}
                {pickup === 'delivery' && <label className="block"><span className={label}>Delivery address</span><input className={field} value={delivery} onChange={e => setDelivery(e.target.value)} maxLength={200} /></label>}
                {r.rental.addOns.length > 0 && <div><span className={label}>Extras</span><div className="space-y-1.5">
                  {r.rental.addOns.map(a => <label key={a.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>{a.name} <span className="text-xs text-slate-400">{a.price > 0 ? `${money(a.price)} ${a.per === 'period' ? `/ ${r.rate.unit}` : ''}` : 'free'}</span></span>
                    <input type="number" min={0} max={a.max} className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-sm" value={addOns[a.id] || 0} onChange={e => setAddOns({ ...addOns, [a.id]: Math.max(0, Math.min(a.max, Number(e.target.value) || 0)) })} /></label>)}
                </div></div>}
              </section>
            )}

            {ready && (
              <section className="bg-white rounded-2xl border border-slate-200 p-4" aria-live="polite">
                <h2 className="font-bold text-sm mb-2">Your price</h2>
                {quote ? <>
                  {quote.lines.map((l, i) => <div key={i} className="flex justify-between text-sm py-1 border-b border-slate-100"><span>{l.label}</span><span className="tabular-nums">{money(l.amount)}</span></div>)}
                  <div className="flex justify-between font-bold pt-2"><span>Total</span><span className="tabular-nums">{money(quote.total)}</span></div>
                  {quote.deposit.amount > 0 && <p className="text-xs text-slate-500 mt-1">{quote.deposit.label}: {money(quote.deposit.amount)}</p>}
                  {quote.included.length > 0 && <p className="text-xs text-slate-500 mt-1">Included: {quote.included.join(', ')}</p>}
                </> : <p className="text-sm text-slate-500">{quoteMsg || 'Working out your price…'}</p>}
                {quote && quoteMsg && <p className="mt-2 text-sm text-rose-600 flex gap-1.5"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{quoteMsg}</p>}
                {quote && quoteMsg && body && (
                  waited ? <p className="mt-3 text-sm text-emerald-700 flex gap-1.5"><CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />You're on the waitlist. {info.name} can email you if it frees up.</p> : (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <p className="text-xs font-semibold text-slate-600">Want us to tell you if it frees up?</p>
                      <div className="grid sm:grid-cols-2 gap-2">
                        <input aria-label="Your name" placeholder="Name" className={field} value={who.name} onChange={e => setWho({ ...who, name: e.target.value })} maxLength={80} autoComplete="name" />
                        <input aria-label="Your email" type="email" placeholder="Email" className={field} value={who.email} onChange={e => setWho({ ...who, email: e.target.value })} maxLength={120} autoComplete="email" />
                      </div>
                      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] w-px h-px opacity-0" value={who.website} onChange={e => setWho({ ...who, website: e.target.value })} />
                      {waitError && <p className="text-xs text-rose-600">{waitError}</p>}
                      <button type="button" disabled={busy || !who.name || !who.email || (!!info.turnstileSiteKey && !turnstileToken)} onClick={join} className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50">Join the waitlist</button>
                    </div>
                  )
                )}
              </section>
            )}

            {quote && !quoteMsg && (
              <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <h2 className="font-bold text-sm">Your details</h2>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label><span className={label}>Name</span><input required className={field} value={who.name} onChange={e => setWho({ ...who, name: e.target.value })} maxLength={80} autoComplete="name" /></label>
                  <label><span className={label}>Email</span><input required type="email" className={field} value={who.email} onChange={e => setWho({ ...who, email: e.target.value })} maxLength={120} autoComplete="email" /></label>
                  <label><span className={label}>Phone (optional)</span><input className={field} value={who.phone} onChange={e => setWho({ ...who, phone: e.target.value })} maxLength={30} autoComplete="tel" /></label>
                </div>
                <label className="block"><span className={label}>Anything we should know? (optional)</span><textarea rows={2} className={field} value={who.note} onChange={e => setWho({ ...who, note: e.target.value })} maxLength={500} /></label>
                <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] w-px h-px opacity-0" value={who.website} onChange={e => setWho({ ...who, website: e.target.value })} />
                {info.turnstileSiteKey && <div ref={turnstileRef} />}
                {formError && <p className="text-sm text-rose-600 flex gap-1.5"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{formError}</p>}
                <button type="submit" disabled={busy || (!!info.turnstileSiteKey && !turnstileToken)} className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-white text-sm font-bold cursor-pointer disabled:opacity-60" style={{ backgroundColor: brand }}>
                  {busy ? 'Sending…' : r.instant ? 'Book now' : 'Send booking request'}
                </button>
                {!r.instant && <p className="text-xs text-slate-400">This sends a request. {info.name} confirms it before it is held for you. You won't be charged now.</p>}
              </section>
            )}
          </form>
        )}
        <p className="text-center text-[11px] text-slate-400 pb-4">Booking by Frilensa</p>
      </div>
    </div>
  );
}
