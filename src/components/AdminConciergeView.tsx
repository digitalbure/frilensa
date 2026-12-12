import React, { useCallback, useEffect, useState } from 'react';
import { CONCIERGE_KINDS, STATUS_LABEL, canDo, isOpen, type ConciergeEvent, type ConciergeKind, type ConciergeStatus, type Quote } from '../lib/concierge';
import { appConfirm } from '../lib/appConfirm';

// Admin → Concierge: the team's queue. Quote a request, start work (which gives you Team access to the customer's books
// for a limited time: open them from Settings → Team and accountant → Books shared with you), deliver, record payment.

interface Req {
  id: string; uid: string; email: string; name: string; businessName: string; kind: ConciergeKind; title: string; details: string; from?: string; to?: string; urgency: 'normal' | 'soon';
  status: ConciergeStatus; quote?: Quote; consentAt?: string; assignedTo?: { email: string; name: string }; access?: { until: string; endedAt?: string; endedBy?: string };
  paid?: { at: string; method: string; ref: string; amount: number }; deliveredNote?: string; internalNote?: string; events: ConciergeEvent[]; createdAt: string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/admin/concierge${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as T;
}
const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const input = 'w-full bg-slate-950 border border-slate-700 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';
const label = 'text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1';
const primary = 'px-3 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50';
const quiet = 'px-3 py-2 rounded-xl bg-slate-800 text-slate-100 text-xs font-bold cursor-pointer disabled:opacity-50';

export default function AdminConciergeView({ showToast }: { showToast: (m: string) => void }) {
  const [list, setList] = useState<Req[] | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => call<{ requests: Req[] }>('/').then(r => { setList(r.requests); setError(null); }).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const replace = (r: Req) => setList(l => (l || []).map(x => x.id === r.id ? r : x));
  const shown = (list || []).filter(r => filter === 'all' || isOpen(r.status));
  const waiting = (list || []).filter(r => r.status === 'requested' || r.status === 'accepted').length;

  return (
    <div className="space-y-3" data-testid="admin-concierge">
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-xs text-slate-300 flex-1">{waiting ? `${waiting} waiting for you` : 'Nothing waiting'}. Requests come from Settings → Concierge. Switch the module on in Admin → Modules.</p>
        <div className="flex gap-1 bg-slate-900 border border-slate-800 rounded-xl p-1">
          {(['open', 'all'] as const).map(f => <button key={f} type="button" onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${filter === f ? 'bg-sky-500 text-slate-950' : 'text-slate-300'}`}>{f === 'open' ? 'Open' : 'All'}</button>)}
        </div>
      </div>
      {error && <p className="text-xs text-rose-300" role="alert">{error}</p>}
      {list && !shown.length && <p className="text-xs text-slate-400">No requests.</p>}
      {shown.map(r => <div key={r.id}><Item r={r} onChange={replace} showToast={showToast} /></div>)}
    </div>
  );
}

function Item({ r, onChange, showToast }: { r: Req; onChange: (r: Req) => void; showToast: (m: string) => void }) {
  const [open, setOpen] = useState(r.status === 'requested' || r.status === 'accepted');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [q, setQ] = useState({ amount: r.quote ? String(r.quote.amount) : '', etaDays: r.quote ? String(r.quote.etaDays) : '', note: r.quote?.note || '' });
  const [note, setNote] = useState('');
  const [internal, setInternal] = useState(r.internalNote || '');
  const [pay, setPay] = useState({ method: 'bank', ref: '' });
  const post = async (path: string, body: object, done: string) => {
    setBusy(true); setProblem(null);
    try { onChange((await call<{ request: Req }>(`/${r.id}/${path}`, { method: 'POST', body: JSON.stringify(body) })).request); showToast(done); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  const who = r.businessName || r.name || r.email;
  return (
    <div className={box}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full text-left flex items-start gap-2 cursor-pointer">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-slate-100">{r.title}{r.urgency === 'soon' && <span className="ml-2 text-[10px] font-bold bg-amber-500/20 text-amber-300 rounded px-1.5 py-0.5">Soon</span>}</span>
          <span className="block text-[11px] text-slate-400">{who} · {CONCIERGE_KINDS[r.kind].name} · {r.createdAt.slice(0, 10)}</span>
        </span>
        <span className="text-[10px] font-bold bg-slate-800 text-slate-200 rounded px-2 py-1 shrink-0">{STATUS_LABEL[r.status]}{r.paid ? ' · paid' : ''}</span>
      </button>
      {open && (
        <div className="space-y-3">
          <p className="text-xs text-slate-300 whitespace-pre-wrap">{r.details}</p>
          <p className="text-[11px] text-slate-500">{r.email}{r.from || r.to ? ` · period ${r.from || '…'} to ${r.to || '…'}` : ''}</p>

          {canDo('quote', r.status, 'team') && (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
              <span className={label}>{r.quote ? 'Change the quote' : 'Quote it'}</span>
              <div className="grid grid-cols-2 gap-2">
                <div className="min-w-0"><label className={label} htmlFor={`q-a-${r.id}`}>Price (FJD)</label><input id={`q-a-${r.id}`} type="number" min={1} step="0.01" className={input} value={q.amount} onChange={e => setQ({ ...q, amount: e.target.value })} /></div>
                <div className="min-w-0"><label className={label} htmlFor={`q-d-${r.id}`}>Days</label><input id={`q-d-${r.id}`} type="number" min={1} max={120} className={input} value={q.etaDays} onChange={e => setQ({ ...q, etaDays: e.target.value })} /></div>
              </div>
              <div><label className={label} htmlFor={`q-n-${r.id}`}>What it includes and how to pay</label><textarea id={`q-n-${r.id}`} rows={3} className={input} value={q.note} onChange={e => setQ({ ...q, note: e.target.value })} placeholder="e.g. Sorting and reconciling July to September. Pay by bank transfer to … or M-PAiSA …" /></div>
              <button type="button" className={primary} disabled={busy} onClick={() => post('quote', q, 'Quote sent.')}>{r.quote ? 'Update quote' : 'Send quote'}</button>
            </div>
          )}
          {r.quote && <p className="text-xs text-slate-300">Quote: {r.quote.currency} {r.quote.amount.toFixed(2)}, {r.quote.etaDays} days{r.consentAt ? ` · accepted ${r.consentAt.slice(0, 10)}` : ''}</p>}

          {canDo('start', r.status, 'team') && (
            <div className="space-y-1"><button type="button" className={primary} disabled={busy} onClick={() => post('start', {}, 'Started. Open their books from Settings → Team and accountant.')}>Start work (get access to their books)</button>
              <p className="text-[11px] text-slate-500">This gives your account editor access to {who}'s books until delivery or the time limit. Open them from Settings → Team and accountant → Books shared with you.</p></div>
          )}
          {r.access && !r.access.endedAt && <p className="text-xs text-indigo-300">{r.assignedTo?.name} has access until {r.access.until.slice(0, 10)}.</p>}
          {canDo('deliver', r.status, 'team') && (
            <div className="space-y-2"><label className={label} htmlFor={`d-${r.id}`}>Tell the customer what was done and what to check</label>
              <textarea id={`d-${r.id}`} rows={3} className={input} value={note} onChange={e => setNote(e.target.value)} />
              <button type="button" className={primary} disabled={busy || !note.trim()} onClick={() => post('deliver', { note }, 'Delivered. Your access has ended.')}>Deliver and end access</button></div>
          )}
          {r.deliveredNote && <p className="text-[11px] text-slate-400">Delivered: {r.deliveredNote}</p>}

          {r.quote && (
            <div className="flex items-end gap-2 flex-wrap">
              {r.paid ? <><span className="text-xs text-emerald-300 flex-1">Paid {r.paid.at.slice(0, 10)} · {r.paid.method}{r.paid.ref ? ` · ${r.paid.ref}` : ''}</span><button type="button" className={quiet} disabled={busy} onClick={() => post('paid', { paid: false }, 'Payment record removed.')}>Undo</button></>
                : <>
                  <div className="min-w-0"><label className={label} htmlFor={`p-m-${r.id}`}>Payment</label><select id={`p-m-${r.id}`} className={input} value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })}>{['bank', 'mpaisa', 'mycash', 'cash', 'other'].map(m => <option key={m}>{m}</option>)}</select></div>
                  <div className="min-w-0 flex-1"><label className={label} htmlFor={`p-r-${r.id}`}>Reference</label><input id={`p-r-${r.id}`} className={input} value={pay.ref} onChange={e => setPay({ ...pay, ref: e.target.value })} /></div>
                  <button type="button" className={quiet} disabled={busy} onClick={() => post('paid', pay, 'Payment recorded.')}>Mark paid</button></>}
            </div>
          )}

          <div><label className={label} htmlFor={`i-${r.id}`}>Private note (the customer never sees this)</label>
            <textarea id={`i-${r.id}`} rows={2} className={input} value={internal} onChange={e => setInternal(e.target.value)} onBlur={() => internal !== (r.internalNote || '') && call<{ request: Req }>(`/${r.id}/note`, { method: 'POST', body: JSON.stringify({ note: internal }) }).then(x => onChange(x.request)).catch(e => setProblem(e.message))} /></div>
          {problem && <p className="text-xs text-rose-300" role="alert">{problem}</p>}
          <details className="text-[11px] text-slate-500"><summary className="cursor-pointer font-bold">History</summary>
            <ul className="mt-1 space-y-0.5">{r.events.map((e, i) => <li key={i}><span className="font-mono">{e.at.slice(0, 16).replace('T', ' ')}</span> · {e.by === 'team' ? 'Team' : 'Customer'}: {e.text}</li>)}</ul></details>
          {canDo('close', r.status, 'team') && <button type="button" className="text-[11px] font-bold text-rose-300 cursor-pointer" disabled={busy} onClick={async () => (await appConfirm('Close this request? The customer is told and any access ends.')) && post('close', {}, 'Closed.')}>Close request</button>}
        </div>
      )}
    </div>
  );
}
