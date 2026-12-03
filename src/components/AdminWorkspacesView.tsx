import React, { useEffect, useRef, useState } from 'react';
import { Search, RefreshCw } from 'lucide-react';

export interface AdminWorkspace {
  uid: string; name: string; email: string; plan: 'free' | 'pro' | 'premium' | string; businesses: string[];
  clients: number; documents: number; projects: number; updatedAt: string; signedUpAt: string; lastSignInAt: string; disabled: boolean;
}

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const when = (iso: string) => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const PAGE = 50;

async function fetchPage(params: { q: string; sort: string; cursor?: string | null }) {
  const qs = new URLSearchParams({ limit: String(PAGE), sort: params.sort, ...(params.q ? { q: params.q } : {}), ...(params.cursor ? { cursor: params.cursor } : {}) });
  const r = await fetch(`/api/admin/workspaces?${qs}`);
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as { workspaces: AdminWorkspace[]; next: string | null };
}

/**
 * Admin panel → Workspaces. Loads 50 at a time from the server (newest activity first, or every account by id)
 * and searches by email on the server, so it stays quick with ten accounts or millions.
 */
export default function AdminWorkspacesView({ showToast }: { showToast: (msg: string) => void }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'recent' | 'id'>('recent');
  const [rows, setRows] = useState<AdminWorkspace[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const load = async (reset: boolean) => {
    const mine = ++seq.current;
    setBusy(true); setError(null);
    try {
      const page = await fetchPage({ q: q.trim().toLowerCase(), sort, cursor: reset ? null : next });
      if (mine !== seq.current) return;
      setRows(prev => reset ? page.workspaces : [...(prev || []), ...page.workspaces]);
      setNext(page.next);
    } catch (err: any) {
      if (mine === seq.current) setError(err.message);
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  };
  // Search as the admin types (after a short pause), and when the order changes.
  useEffect(() => {
    const t = setTimeout(() => load(true), q ? 350 : 0);
    return () => clearTimeout(t);
  }, [q, sort]);

  const changePlan = async (w: AdminWorkspace, plan: string) => {
    const r = await fetch(`/api/admin/workspaces/${encodeURIComponent(w.uid)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan }) });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) return showToast(b?.error || "Couldn't change the plan.");
    setRows(list => (list || []).map(x => x.uid === w.uid ? { ...x, plan } : x));
    showToast(`${w.name || w.email} is now on ${plan === 'free' ? 'Free' : plan === 'pro' ? 'Pro' : 'Premium'}.`);
  };

  return (
    <div className="space-y-3" data-testid="admin-workspaces">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sticky top-0 z-10 bg-slate-950/95 backdrop-blur py-1">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Email, or the start of one" aria-label="Search workspaces by email"
            className="w-full bg-slate-900 border border-slate-800 rounded-xl py-2.5 pl-9 pr-4 text-sm sm:text-xs text-slate-200 focus:outline-none focus:border-sky-500" />
        </div>
        <div className="flex gap-2">
          <select value={sort} onChange={e => setSort(e.target.value as any)} disabled={!!q.trim()} aria-label="Order"
            className="flex-1 sm:flex-none bg-slate-900 border border-slate-800 rounded-xl py-2.5 sm:py-2 px-3 text-xs text-slate-200 disabled:opacity-50">
            <option value="recent">Recently active</option>
            <option value="id">All accounts</option>
          </select>
          <button type="button" onClick={() => load(true)} className="px-3 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer" aria-label="Refresh"><RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /><span className="hidden sm:inline">Refresh</span></button>
        </div>
      </div>
      <p className="text-[10px] text-slate-500">
        {q.trim() ? 'Matching emails, A–Z.' : sort === 'recent' ? 'Most recently active first.' : 'Every account, including ones never saved with a date.'} Showing {rows?.length ?? 0}{next ? '+' : ''}.
      </p>

      {error && <p className="text-xs text-rose-300">{error}</p>}
      {!rows && !error && <p className="text-xs text-slate-400">Loading workspaces…</p>}
      {rows && rows.length === 0 && !busy && <p className="text-xs text-slate-400 bg-slate-900 border border-slate-800 rounded-2xl p-5">{q.trim() ? 'No account email starts with that.' : 'No workspaces yet.'}</p>}

      <div className="space-y-2">
        {(rows || []).map(w => (
          <div key={w.uid} className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-slate-100">{w.name || w.email || 'Unnamed workspace'}</span>
                {w.disabled && <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-rose-950 text-rose-300">Account disabled</span>}
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 break-all">{w.email}</p>
              <p className="text-[11px] text-slate-400 mt-1">
                {w.businesses.length ? w.businesses.slice(0, 3).join(', ') + (w.businesses.length > 3 ? ` and ${w.businesses.length - 3} more` : '') : 'No business yet'}
              </p>
              <p className="text-[10px] text-slate-500 mt-1">
                {n(w.clients, 'client', 'clients')} · {n(w.documents, 'document', 'documents')} · {n(w.projects, 'project', 'projects')} · Joined {when(w.signedUpAt)} · Last signed in {when(w.lastSignInAt)} · Last saved {when(w.updatedAt)}
              </p>
            </div>
            <label className="flex items-center gap-2 self-stretch sm:self-center text-[10px] text-slate-400 shrink-0">
              Plan
              <select value={w.plan} onChange={e => changePlan(w, e.target.value)} className="flex-1 sm:flex-none bg-slate-950 border border-slate-800 rounded-lg py-2 sm:py-1 px-2 text-[11px] text-slate-200">
                <option value="free">Free</option>
                <option value="pro">Pro</option>
                <option value="premium">Premium</option>
              </select>
            </label>
          </div>
        ))}
      </div>
      {next && (
        <button type="button" disabled={busy} onClick={() => load(false)} className="w-full py-3 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50">
          {busy ? 'Loading…' : `Load ${PAGE} more`}
        </button>
      )}
    </div>
  );
}
