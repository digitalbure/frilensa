import React, { useEffect, useState } from 'react';
import { Check, Facebook, Link2Off, Power } from 'lucide-react';
import { trackAction } from '../lib/analytics';
import { appConfirm } from '../lib/appConfirm';

// Admin → Marketing → Posting (Marketing Brain stage 3): connect the Facebook Page posts are sent to, and switch
// posting on or off. The Page token is sent to the server once and kept encrypted there; it is never shown again.

export interface SocialState { configured: boolean; posting: { enabled: boolean; dailyCap: number }; facebook: { pageId: string; pageName: string; connectedAt: string; connectedBy: string; problem: string } | null }

export async function socialCall<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/admin/marketing${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as T;
}

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const input = 'w-full bg-slate-950 border border-slate-700 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';

export default function MarketingPosting({ showToast }: { showToast: (m: string) => void }) {
  const [state, setState] = useState<SocialState | null>(null);
  const [pageId, setPageId] = useState('');
  const [token, setToken] = useState('');
  const [cap, setCap] = useState(3);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const apply = (s: SocialState) => { setState(s); setCap(s.posting.dailyCap); };
  useEffect(() => { socialCall<SocialState>('/social').then(apply).catch(e => setProblem(e.message)); }, []);

  const act = async (fn: () => Promise<SocialState>, done: string) => {
    setBusy(true); setProblem(null);
    try { apply(await fn()); showToast(done); } catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  const connect = () => act(async () => { const s = await socialCall<SocialState>('/social/facebook', { method: 'PUT', body: JSON.stringify({ pageId, token }) }); setToken(''); trackAction('marketing_facebook_connected'); return s; }, 'Facebook Page connected.');
  const disconnect = async () => { if ((await appConfirm('Disconnect the Facebook Page? Posts still scheduled will wait until a Page is connected again.'))) act(() => socialCall<SocialState>('/social/facebook', { method: 'DELETE' }), 'Page disconnected.'); };
  const setPosting = (enabled: boolean) => act(() => socialCall<SocialState>('/social/posting', { method: 'PUT', body: JSON.stringify({ enabled, dailyCap: cap }) }), enabled ? 'Posting is on.' : 'Posting is off.');

  if (!state) return <p className="text-xs text-slate-400">{problem || 'Loading…'}</p>;
  const fb = state.facebook;
  return (
    <div className="space-y-3" data-testid="marketing-posting">
      <div className={box}>
        <p className="text-sm font-bold text-slate-100 flex items-center gap-1.5"><Facebook className="w-4 h-4 text-sky-300" /> Facebook Page</p>
        {fb ? (
          <>
            <p className="text-xs text-slate-300">Connected to <b>{fb.pageName}</b> <span className="text-slate-500 font-mono">({fb.pageId})</span></p>
            {fb.problem && <p className="text-xs text-amber-300">{fb.problem}</p>}
            <button type="button" disabled={busy} onClick={disconnect} className="px-3 py-2 rounded-lg bg-slate-800 text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Link2Off className="w-3.5 h-3.5" /> Disconnect</button>
          </>
        ) : (
          <p className="text-xs text-slate-400">Not connected. Posts are sent to a Page you manage, using a Page access token from a Meta developer app (steps in docs/MARKETING_BRAIN.md).</p>
        )}
        {(!fb || fb.problem) && (
          <div className="space-y-2 pt-1">
            {!state.configured && <p className="text-xs text-amber-300">The server can't store the token yet (PAYMENT_SECRETS_KEY isn't set).</p>}
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block" htmlFor="fb-page-id">Page id</label>
            <input id="fb-page-id" className={input} inputMode="numeric" value={pageId} onChange={e => setPageId(e.target.value)} placeholder="From the Page's About section" />
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block" htmlFor="fb-token">Page access token</label>
            <input id="fb-token" className={input} type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} placeholder="Kept encrypted on the server; never shown again" />
            <button type="button" disabled={busy || !pageId || !token} onClick={connect} className="px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"><Check className="w-3.5 h-3.5" /> Check and connect</button>
          </div>
        )}
      </div>

      <div className={box}>
        <p className="text-sm font-bold text-slate-100 flex items-center gap-1.5"><Power className="w-4 h-4 text-sky-300" /> Posting</p>
        <p className="text-xs text-slate-400">Off by default. When on, approved posts you have scheduled go out at their time, as long as they are still exactly as approved. A post that is more than 12 hours late is held, not sent.</p>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1" htmlFor="fb-cap">Most posts per day</label>
            <input id="fb-cap" type="number" min={1} max={20} className={`${input} w-24`} value={cap} onChange={e => setCap(Number(e.target.value))} /></div>
          <button type="button" disabled={busy || (!fb && !state.posting.enabled)} onClick={() => setPosting(!state.posting.enabled)}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${state.posting.enabled ? 'bg-rose-500 text-white' : 'bg-emerald-500 text-slate-950'}`}>{state.posting.enabled ? 'Turn posting off' : 'Turn posting on'}</button>
          {state.posting.enabled && cap !== state.posting.dailyCap && <button type="button" disabled={busy} onClick={() => setPosting(true)} className="px-3 py-2.5 rounded-xl bg-slate-800 text-slate-100 text-xs font-bold cursor-pointer">Save limit</button>}
        </div>
        <p className={`text-xs font-bold ${state.posting.enabled ? 'text-emerald-300' : 'text-slate-500'}`} role="status">{state.posting.enabled ? 'Posting is on.' : 'Posting is off.'}</p>
      </div>
      {problem && <p className="text-xs text-rose-300">{problem}</p>}
    </div>
  );
}
