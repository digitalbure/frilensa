import React, { useEffect, useState } from 'react';
import { Globe, Download, Send } from 'lucide-react';
import { COUNTRIES, countryName } from '../lib/regions';
import { appConfirm } from '../lib/appConfirm';

interface Summary {
  total: number; confirmed: number; pending: number; unsubscribed: number;
  byCountry: Record<string, { confirmed: number; pending: number; unsubscribed: number }>;
  bySource: Record<string, number>;
  recent: { name: string; email: string; country: string; role: string; status: string; createdAt: string; campaign: string }[];
  truncated?: boolean;
}

async function json<T>(r: Response): Promise<T> {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as any).error || 'Something went wrong.');
  return d as T;
}
const send = (url: string, method: string, body: unknown) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Admin → Access → Regions and the "Get updates" list. */
export default function AdminRegionsSection({ onNote }: { onNote: (m: string) => void }) {
  const [enabled, setEnabled] = useState<string[] | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    fetch('/api/admin/regions').then(r => json<{ enabled: string[] }>(r)).then(d => setEnabled(d.enabled)).catch(e => setProblem(e.message));
    fetch('/api/admin/updates').then(r => json<Summary>(r)).then(setSum).catch(e => setProblem(e.message));
  };
  useEffect(load, []);

  const toggle = async (code: string) => {
    if (!enabled || code === 'XX') return;
    const next = enabled.includes(code) ? enabled.filter(c => c !== code) : [...enabled, code];
    if (!next.length) { setProblem('Keep at least one country open.'); return; }
    setBusy(true); setProblem(null);
    try { const d = await json<{ enabled: string[] }>(await send('/api/admin/regions', 'PUT', { enabled: next })); setEnabled(d.enabled); onNote('Regions saved.'); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };

  const notify = async (code: string) => {
    const n = sum?.byCountry[code]?.confirmed || 0;
    if (!(await appConfirm(`Email the ${n} people waiting for ${countryName(code)} that Frilensa is now open there? This can only be sent once to each person.`))) return;
    setBusy(true); setProblem(null);
    try { const d = await json<{ sent: number; failed: number; more: boolean }>(await send('/api/admin/updates/notify', 'POST', { country: code })); onNote(`Sent ${d.sent}${d.failed ? `, ${d.failed} failed` : ''}${d.more ? '. Press again to send the next batch.' : '.'}`); load(); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };

  const exportCsv = async () => {
    try {
      const r = await fetch('/api/admin/updates/export');
      if (!r.ok) throw new Error('Could not export.');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = 'frilensa-updates.csv'; a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { setProblem(e.message); }
  };

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
      <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2"><Globe className="w-4 h-4 text-sky-400" /> Regions and the updates list</h3>
      <p className="text-[11px] text-slate-400">Sign-up is open only in the countries ticked here. People elsewhere are told Frilensa isn't there yet and can ask to hear when it opens (they confirm by email first). Where someone says they are based is self-declared. Invites you send always work.</p>
      {problem && <p className="text-xs text-rose-300">{problem}</p>}
      {!enabled ? <p className="text-xs text-slate-500">Loading…</p> : (
        <ul className="divide-y divide-slate-800 border border-slate-800 rounded-xl">
          {COUNTRIES.filter(c => c.code !== 'XX').map(c => {
            const on = enabled.includes(c.code);
            const s = sum?.byCountry[c.code];
            return (
              <li key={c.code} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={on} disabled={busy} onChange={() => toggle(c.code)} /> {c.name}
                </label>
                <span className="flex items-center gap-2 text-slate-500">
                  {s ? `${s.confirmed} waiting${s.pending ? ` · ${s.pending} unconfirmed` : ''}` : ''}
                  {on && !!s?.confirmed && c.code !== 'FJ' && (
                    <button type="button" disabled={busy} onClick={() => notify(c.code)} className="px-2 py-1 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"><Send className="w-3 h-3" /> Tell them</button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {sum && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-400">{sum.confirmed} confirmed · {sum.pending} waiting to confirm · {sum.unsubscribed} unsubscribed{sum.truncated ? ' (first 20,000 only)' : ''}</p>
            <button type="button" onClick={exportCsv} className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"><Download className="w-3 h-3" /> Download emails (CSV)</button>
          </div>
          {Object.keys(sum.bySource).length > 0 && <p className="text-[11px] text-slate-500">From: {Object.entries(sum.bySource).map(([k, v]) => `${k} (${v})`).join(', ')}</p>}
          {sum.recent.length > 0 && (
            <ul className="divide-y divide-slate-800 border border-slate-800 rounded-xl">
              {sum.recent.slice(0, 10).map(r => (
                <li key={r.email} className="px-3 py-2 text-[11px] flex flex-wrap justify-between gap-1">
                  <span className="text-slate-200 break-all">{r.name ? `${r.name} · ` : ''}{r.email}</span>
                  <span className="text-slate-500">{countryName(r.country)} · {r.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
