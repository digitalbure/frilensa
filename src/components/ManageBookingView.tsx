import React, { useEffect, useState } from 'react';
import TypedDateInput from './TypedDateInput';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { appConfirm } from '../lib/appConfirm';

// A customer's own booking link (/reserve/<slug>?manage=<token>), from their confirmation email: see the booking,
// cancel it, or ask for new dates. A change is only a request until the business approves it.

interface Booking { ref: string; resource: { name: string; mode: string }; status: string; from: string; to: string; startTime: string; quantity: number; total: number; currency: string; canChange: boolean; changeRequest: { from: string; to: string; startTime?: string } | null; customerName: string; manageDays: number }
const money = (c: string, n: number) => `${c} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const call = async (url: string, body?: unknown) => {
  const r = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
  return d;
};

export default function ManageBookingView({ slug, token }: { slug: string; token: string }) {
  const base = `/api/public/reserve/${encodeURIComponent(slug)}/manage/${encodeURIComponent(token)}`;
  const [data, setData] = useState<{ booking: Booking; name: string } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [dates, setDates] = useState({ from: '', to: '', startTime: '' });
  const load = () => call(base).then(setData).catch(e => setError(e.message));
  useEffect(() => { load(); }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setMsg(''); setError('');
    try { await fn(); setMsg(done); await load(); } catch (e: any) { setMsg(''); setError(e.message); } finally { setBusy(false); }
  };
  const shell = (children: React.ReactNode) => <div className="min-h-screen bg-slate-50 grid place-items-center p-4"><div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 max-w-md w-full shadow-sm space-y-4">{children}</div></div>;
  if (!data) return shell(error ? <p className="text-sm text-slate-600 flex gap-2"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{error}</p> : <p className="text-sm text-slate-400">Loading…</p>);
  const b = data.booking;
  const when = (f: string, t: string) => f === t ? f : `${f} to ${t}`;
  const slot = b.resource.mode === 'slot';
  const field = 'w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white';
  return shell(<>
    <div>
      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{data.name}</p>
      <h1 className="text-xl font-bold text-slate-900">{b.resource.name}</h1>
      <p className="text-sm text-slate-600 mt-1">{when(b.from, b.to)}{b.startTime ? ` at ${b.startTime}` : ''}{b.quantity > 1 ? ` · ${b.quantity}` : ''}</p>
      <p className="text-sm text-slate-600">{money(b.currency, b.total)} · <span className="font-bold capitalize">{b.status}</span> · {b.ref}</p>
    </div>
    {b.changeRequest && <p className="text-sm text-sky-800 bg-sky-50 rounded-xl p-3">You asked for {when(b.changeRequest.from, b.changeRequest.to)}{b.changeRequest.startTime ? ` at ${b.changeRequest.startTime}` : ''}. {data.name} will let you know.</p>}
    {b.canChange ? (
      <form className="space-y-2" onSubmit={e => { e.preventDefault(); act(() => call(`${base}/change`, dates), 'Request sent. They will let you know.'); }}>
        <p className="text-xs font-semibold text-slate-500">Need different {slot ? 'time' : 'dates'}?</p>
        <div className="grid grid-cols-2 gap-2">
          <TypedDateInput required aria-label={slot ? 'New day' : 'New first day'} className={field} value={dates.from} onChange={e => setDates({ ...dates, from: e.target.value })} />
          {slot ? <input required type="time" aria-label="New start time" className={field} value={dates.startTime} onChange={e => setDates({ ...dates, startTime: e.target.value })} /> : <TypedDateInput aria-label="New last day" className={field} value={dates.to} onChange={e => setDates({ ...dates, to: e.target.value })} />}
        </div>
        <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50">Ask for these</button>
      </form>
    ) : ['pending', 'confirmed'].includes(b.status) ? <p className="text-xs text-slate-500">Changes and cancellations online close {b.manageDays} day before the start. Please contact {data.name}.</p> : null}
    {b.canChange && <button type="button" disabled={busy} onClick={async () => { if ((await appConfirm('Cancel this booking?'))) act(() => call(`${base}/cancel`, {}), 'Your booking is cancelled.'); }} className="px-4 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer disabled:opacity-50">Cancel my booking</button>}
    {msg && <p className="text-sm text-emerald-700 flex gap-1.5"><CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />{msg}</p>}
    {error && <p className="text-sm text-rose-600 flex gap-1.5"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{error}</p>}
  </>);
}
