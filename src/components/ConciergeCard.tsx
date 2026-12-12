import React, { useCallback, useEffect, useState } from 'react';
import TypedDateInput from './TypedDateInput';
import { ConciergeBell, ShieldCheck } from 'lucide-react';
import { CONCIERGE_KINDS, CONCIERGE_KIND_IDS, STATUS_LABEL, canDo, isOpen, type ConciergeEvent, type ConciergeKind, type ConciergeStatus, type Quote } from '../lib/concierge';
import { trackAction } from '../lib/analytics';
import { appConfirm } from '../lib/appConfirm';

// Settings → Concierge: ask the Frilensa team to do a job for you. They quote it, you accept (that is your permission
// for them to work in your books, for a limited time you can end), they deliver, you check it. Payment is arranged by hand.

export interface MyRequest {
  id: string; kind: ConciergeKind; title: string; details: string; from?: string; to?: string; urgency: 'normal' | 'soon';
  status: ConciergeStatus; quote?: Quote; deliveredNote?: string; events: ConciergeEvent[]; createdAt: string;
  paid?: { at: string; amount: number; method: string }; teamAccess?: { until: string }; assignedName?: string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/concierge${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as T;
}

const input = 'w-full bg-white border border-slate-300 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200';
const label = 'block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1';
const primary = 'px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer disabled:opacity-50';
const quiet = 'px-3 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50';
const CHIP: Partial<Record<ConciergeStatus, string>> = { quoted: 'bg-sky-100 text-sky-800', delivered: 'bg-amber-100 text-amber-800', completed: 'bg-emerald-100 text-emerald-800', in_progress: 'bg-indigo-100 text-indigo-800' };

export default function ConciergeCard() {
  const [list, setList] = useState<MyRequest[] | null>(null);
  const [meta, setMeta] = useState<{ accessDays: number; requirePaymentFirst: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => call<{ requests: MyRequest[]; accessDays: number; requirePaymentFirst: boolean }>('/').then(r => { setList(r.requests); setMeta(r); setError(null); }).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const replace = (r: MyRequest) => setList(l => (l || []).map(x => x.id === r.id ? r : x));

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3" data-testid="concierge">
      <div className="flex items-start gap-2">
        <ConciergeBell className="w-5 h-5 text-sky-600 mt-0.5 shrink-0" />
        <div className="flex-1">
          <h3 className="text-sm font-black text-slate-900">Concierge: we do it for you</h3>
          <p className="text-xs text-slate-500">Ask the Frilensa team to do a job in your books. You get a quote first. Nothing starts until you accept, and you can stop the team's access any time.</p>
        </div>
        {!creating && <button type="button" className={primary} onClick={() => setCreating(true)}>New request</button>}
      </div>
      {error && <p className="text-xs text-rose-600" role="alert">{error}</p>}
      {creating && <NewRequest onCancel={() => setCreating(false)} onSent={r => { setList(l => [r, ...(l || [])]); setCreating(false); }} />}
      {list && !list.length && !creating && <p className="text-xs text-slate-500">No requests yet.</p>}
      {(list || []).map(r => <div key={r.id}><Row r={r} accessDays={meta?.accessDays || 30} onChange={replace} /></div>)}
    </section>
  );
}

function NewRequest({ onSent, onCancel }: { onSent: (r: MyRequest) => void; onCancel: () => void }) {
  const [f, setF] = useState({ kind: '' as ConciergeKind | '', title: '', details: '', from: '', to: '', urgency: 'normal' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setProblem(null);
    try { const r = await call<{ request: MyRequest }>('/', { method: 'POST', body: JSON.stringify(f) }); trackAction('concierge_request'); onSent(r.request); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="border border-slate-200 rounded-xl p-3 space-y-3 bg-slate-50">
      <div className="grid sm:grid-cols-2 gap-2" role="radiogroup" aria-label="What do you need?">
        {CONCIERGE_KIND_IDS.map(k => (
          <button key={k} type="button" role="radio" aria-checked={f.kind === k} onClick={() => setF({ ...f, kind: k })}
            className={`text-left rounded-xl border p-2.5 cursor-pointer ${f.kind === k ? 'border-sky-500 bg-sky-50' : 'border-slate-200 bg-white'}`}>
            <span className="block text-xs font-bold text-slate-900">{CONCIERGE_KINDS[k].name}</span>
            <span className="block text-[11px] text-slate-500">{CONCIERGE_KINDS[k].blurb}</span>
          </button>
        ))}
      </div>
      <div><label className={label} htmlFor="cc-title">Short title</label><input id="cc-title" maxLength={100} className={input} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="e.g. Catch up July to September" /></div>
      <div><label className={label} htmlFor="cc-details">What do you need?</label>
        <textarea id="cc-details" rows={4} maxLength={2000} className={input} value={f.details} onChange={e => setF({ ...f, details: e.target.value })} placeholder={f.kind ? CONCIERGE_KINDS[f.kind].ask : 'Tell us what you need done'} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0"><label className={label} htmlFor="cc-from">Period from (optional)</label><TypedDateInput id="cc-from" className={input} value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></div>
        <div className="min-w-0"><label className={label} htmlFor="cc-to">to</label><TypedDateInput id="cc-to" className={input} value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></div>
      </div>
      <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={f.urgency === 'soon'} onChange={e => setF({ ...f, urgency: e.target.checked ? 'soon' : 'normal' })} /> I need it soon</label>
      {problem && <p className="text-xs text-rose-600" role="alert">{problem}</p>}
      <div className="flex gap-2"><button type="button" className={primary} disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send request'}</button><button type="button" className={quiet} onClick={onCancel}>Cancel</button></div>
      <p className="text-[11px] text-slate-500">Sending a request gives the team no access to your books. You will get a quote to accept or decline first.</p>
    </div>
  );
}

function Row({ r, accessDays, onChange }: { r: MyRequest; accessDays: number; onChange: (r: MyRequest) => void }) {
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (path: string, confirmText?: string) => {
    if (confirmText && !(await appConfirm(confirmText))) return;
    setBusy(true); setProblem(null);
    try { onChange((await call<{ request: MyRequest }>(`/${r.id}/${path}`, { method: 'POST', body: '{}' })).request); trackAction(`concierge_${path.replace('-', '_')}`); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="border border-slate-200 rounded-xl p-3 space-y-2" data-testid={`concierge-${r.id}`}>
      <div className="flex items-start gap-2 flex-wrap">
        <div className="flex-1 min-w-[180px]">
          <p className="text-sm font-bold text-slate-900">{r.title}</p>
          <p className="text-[11px] text-slate-500">{CONCIERGE_KINDS[r.kind].name} · asked {r.createdAt.slice(0, 10)}{r.assignedName ? ` · ${r.assignedName}` : ''}</p>
        </div>
        <span className={`text-[10px] font-bold rounded px-2 py-1 ${CHIP[r.status] || 'bg-slate-100 text-slate-700'}`}>{STATUS_LABEL[r.status]}</span>
      </div>
      <p className="text-xs text-slate-600 whitespace-pre-wrap">{r.details}</p>

      {r.quote && (r.status === 'quoted' || r.status === 'accepted' || r.status === 'in_progress' || r.status === 'delivered') && (
        <div className="bg-sky-50 border border-sky-100 rounded-xl p-3 space-y-1.5">
          <p className="text-sm font-black text-slate-900">{r.quote.currency} {r.quote.amount.toFixed(2)} <span className="text-xs font-semibold text-slate-500">· about {r.quote.etaDays} day{r.quote.etaDays === 1 ? '' : 's'}</span>{r.paid && <span className="ml-2 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded px-1.5 py-0.5">Paid</span>}</p>
          <p className="text-xs text-slate-700 whitespace-pre-wrap">{r.quote.note}</p>
        </div>
      )}
      {r.status === 'quoted' && canDo('accept', r.status, 'customer') && (
        <div className="space-y-2">
          <label className="flex items-start gap-2 text-[11px] text-slate-700"><input type="checkbox" className="mt-0.5" checked={agree} onChange={e => setAgree(e.target.checked)} />
            <span>I agree the Frilensa team may open and change my books for this job, for up to {accessDays} days or until they deliver. I can stop their access at any time.</span></label>
          <div className="flex gap-2"><button type="button" className={primary} disabled={busy || !agree} onClick={() => run('accept')}>Accept the quote</button><button type="button" className={quiet} disabled={busy} onClick={() => run('decline')}>Decline</button></div>
        </div>
      )}
      {r.status === 'accepted' && <p className="text-xs text-slate-600">Accepted. The team will start soon. They only get access when they start.</p>}
      {r.teamAccess && (
        <div className="flex items-center gap-2 flex-wrap bg-indigo-50 border border-indigo-100 rounded-xl p-2.5">
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
          <span className="flex-1 min-w-[160px] text-xs text-indigo-900">{r.assignedName || 'The team'} can work in your books until {r.teamAccess.until.slice(0, 10)}.</span>
          <button type="button" className={quiet} disabled={busy} onClick={() => run('stop-access', 'Stop the team working in your books now? The job goes back to waiting.')}>Stop access</button>
        </div>
      )}
      {r.status === 'delivered' && (
        <div className="space-y-2">
          {r.deliveredNote && <div className="bg-amber-50 border border-amber-100 rounded-xl p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">From the team</p><p className="text-xs text-slate-800 whitespace-pre-wrap">{r.deliveredNote}</p></div>}
          <p className="text-[11px] text-slate-500">The team's access has ended. Look it over in your books, then mark it complete.</p>
          <button type="button" className={primary} disabled={busy} onClick={() => run('complete')}>Mark complete</button>
        </div>
      )}
      {problem && <p className="text-xs text-rose-600" role="alert">{problem}</p>}
      <details className="text-[11px] text-slate-500">
        <summary className="cursor-pointer font-bold">History</summary>
        <ul className="mt-1 space-y-0.5">{r.events.map((e, i) => <li key={i}><span className="font-mono">{e.at.slice(0, 16).replace('T', ' ')}</span> · {e.by === 'team' ? 'Frilensa team' : 'You'}: {e.text}</li>)}</ul>
      </details>
      {isOpen(r.status) && r.status !== 'delivered' && <button type="button" className="text-[11px] font-bold text-rose-600 cursor-pointer" disabled={busy} onClick={() => run('cancel', 'Cancel this request? Any team access ends now.')}>Cancel request</button>}
    </div>
  );
}
