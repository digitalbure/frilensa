import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Cpu, RefreshCw, Save } from 'lucide-react';
import { AI_PLANS, dollars, type AiLimits, type MeterReport, type ModelPrice, type PriceTable, type Tally } from '../lib/aiCost';
import { trackAction } from '../lib/analytics';

// Admin → AI usage: what the platform's AI calls (Claude and Gemini) use and cost. Counts and names only. Costs are
// ESTIMATES from the price table below, which the admin keeps in line with the real bill.

interface Data {
  report: MeterReport;
  users: { uid: string; email: string; calls: number; tokens: number; costMicro: number }[];
  settings: { monthlyBudgetUsd: number; pauseWhenOver: boolean; prices: PriceTable; limits: AiLimits };
  defaults: PriceTable;
  unpriced: string[];
  configured: { claude: boolean; gemini: boolean };
}

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const input = 'bg-slate-950 border border-slate-700 rounded-lg py-1.5 px-2 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';
const usd = (micro: number) => { const d = dollars(micro); return d >= 100 ? `$${Math.round(d).toLocaleString()}` : d >= 1 ? `$${d.toFixed(2)}` : `$${d.toFixed(3)}`; };
const num = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));
const avgMs = (t: Tally) => t.calls ? `${(t.ms / t.calls / 1000).toFixed(1)}s` : '–';
const pretty = (s: string) => s.replace(/_/g, ' ');

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/admin/ai-usage${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as T;
}

export default function AdminAiUsageView({ showToast }: { showToast: (m: string) => void }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = () => { setLoading(true); call<Data>(`?days=${days}`).then(d => { setData(d); setProblem(null); }).catch(e => setProblem(e.message)).finally(() => setLoading(false)); };
  useEffect(load, [days]);

  if (!data) return <p className="text-xs text-slate-400">{problem || 'Loading…'}</p>;
  const { report: r, settings } = data;
  const budget = settings.monthlyBudgetUsd;
  const usedPct = budget > 0 ? dollars(r.month.costMicro) / budget * 100 : 0;
  const maxDay = Math.max(1, ...r.days.map(d => d.costMicro));
  const errRate = r.total.calls ? Math.round(r.total.errors / r.total.calls * 100) : 0;

  return (
    <div className="space-y-4" data-testid="admin-ai-usage">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-bold text-slate-100 flex items-center gap-1.5 mr-auto"><Cpu className="w-4 h-4 text-sky-300" /> AI usage and cost</p>
        {[7, 30, 90].map(d => <button key={d} type="button" onClick={() => setDays(d)} className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${days === d ? 'bg-sky-500 text-slate-950' : 'bg-slate-900 border border-slate-800 text-slate-300'}`}>{d} days</button>)}
        <button type="button" onClick={load} aria-label="Refresh" className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 cursor-pointer"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>
      {problem && <p className="text-xs text-rose-300">{problem}</p>}
      {!data.configured.claude && <p className="text-xs text-amber-300">The Claude API key isn't set on the server, so the assistant, marketing drafts and ideas are off.</p>}
      {data.unpriced.length > 0 && (
        <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> No price for {data.unpriced.join(', ')}: their cost shows as $0. Add a price row below.</p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Stat label={`Spent in ${r.month.month}`} value={usd(r.month.costMicro)} sub={`about ${usd(r.month.projectedMicro)} by month end`} />
        <Stat label={`Last ${days} days`} value={usd(r.total.costMicro)} sub={`${num(r.total.calls)} calls`} />
        <Stat label="Tokens" value={num(r.total.inTokens + r.total.outTokens + r.total.cacheRead + r.total.cacheWrite)} sub={`${num(r.total.inTokens + r.total.cacheRead + r.total.cacheWrite)} in · ${num(r.total.outTokens)} out`} />
        <Stat label="Failed calls" value={`${errRate}%`} sub={`${num(r.total.errors)} of ${num(r.total.calls)} · ${avgMs(r.total)} average`} warn={errRate >= 10} />
      </div>
      {r.total.searches > 0 && <p className="text-[11px] text-slate-400">{num(r.total.searches)} web searches in this period (billed at about $10 per 1,000).</p>}

      {budget > 0 && (
        <div className={box}>
          <p className="text-xs text-slate-300">Monthly budget <b className="text-slate-100">${budget.toFixed(2)}</b>: {usedPct.toFixed(0)}% used{settings.pauseWhenOver ? ' · AI pauses when it is used up' : ''}</p>
          <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden"><div className={`h-full ${usedPct >= 100 ? 'bg-rose-500' : usedPct >= 80 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, usedPct)}%` }} /></div>
          {dollars(r.month.projectedMicro) > budget && usedPct < 100 && <p className="text-[11px] text-amber-300">At this pace the month will end around {usd(r.month.projectedMicro)}, over budget.</p>}
        </div>
      )}

      <div className={box}>
        <p className="text-xs font-bold text-slate-200">Cost per day (estimate)</p>
        <div className="flex items-end gap-px h-24" role="img" aria-label="Daily AI cost">
          {r.days.map(d => <div key={d.date} title={`${d.date}: ${usd(d.costMicro)}, ${d.calls} calls`} className="flex-1 bg-sky-500/70 rounded-t-sm min-h-px" style={{ height: `${Math.max(1, d.costMicro / maxDay * 100)}%` }} />)}
        </div>
        <div className="flex justify-between text-[10px] text-slate-500 font-mono"><span>{r.days[0]?.date}</span><span>{r.days[r.days.length - 1]?.date}</span></div>
      </div>

      <Breakdown title="By feature" rows={r.byFeature} total={r.total.costMicro} />
      <Breakdown title="By model" rows={r.byModel} total={r.total.costMicro} mono />

      <div className={box}>
        <p className="text-xs font-bold text-slate-200">Heaviest users this month</p>
        {!data.users.length ? <p className="text-xs text-slate-400">No one has used the assistant or the AI tools this month yet.</p> : (
          <table className="w-full text-xs"><thead><tr className="text-left text-[10px] uppercase text-slate-500"><th className="py-1">Account</th><th>Calls</th><th>Tokens</th><th className="text-right">Cost</th></tr></thead>
            <tbody>{data.users.map(u => <tr key={u.uid} className="border-t border-slate-800 text-slate-300"><td className="py-1.5 truncate max-w-[12rem]">{u.email || u.uid}</td><td className="font-mono">{u.calls}</td><td className="font-mono">{num(u.tokens)}</td><td className="font-mono text-right">{usd(u.costMicro)}</td></tr>)}</tbody></table>
        )}
      </div>

      <Limits data={data} onSaved={st => { setData({ ...data, settings: st }); showToast('Saved.'); }} showToast={showToast} />
      <Budget data={data} onSaved={s => { setData({ ...data, settings: s }); showToast('Saved.'); load(); }} showToast={showToast} />
    </div>
  );
}

function Stat({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3"><p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p><p className={`text-xl font-black font-mono ${warn ? 'text-amber-300' : 'text-slate-100'}`}>{value}</p>{sub && <p className="text-[10px] text-slate-400">{sub}</p>}</div>;
}

function Breakdown({ title, rows, total, mono }: { title: string; rows: ({ name: string } & Tally)[]; total: number; mono?: boolean }) {
  return (
    <div className={box}>
      <p className="text-xs font-bold text-slate-200">{title}</p>
      {!rows.length ? <p className="text-xs text-slate-400">Nothing yet.</p> : (
        <div className="overflow-x-auto"><table className="w-full text-xs min-w-[34rem]"><thead><tr className="text-left text-[10px] uppercase text-slate-500"><th className="py-1">Name</th><th>Calls</th><th>In</th><th>Out</th><th>Cached</th><th>Failed</th><th>Avg time</th><th className="text-right">Cost</th></tr></thead>
          <tbody>{rows.map(t => (
            <tr key={t.name} className="border-t border-slate-800 text-slate-300">
              <td className={`py-1.5 ${mono ? 'font-mono' : ''}`}>{pretty(t.name)}{total > 0 && t.costMicro > 0 && <span className="text-slate-500"> · {Math.round(t.costMicro / total * 100)}%</span>}</td>
              <td className="font-mono">{num(t.calls)}</td><td className="font-mono">{num(t.inTokens)}</td><td className="font-mono">{num(t.outTokens)}</td><td className="font-mono">{num(t.cacheRead + t.cacheWrite)}</td>
              <td className={`font-mono ${t.errors ? 'text-amber-300' : ''}`}>{t.errors}</td><td className="font-mono">{avgMs(t)}</td><td className="font-mono text-right text-slate-100">{usd(t.costMicro)}</td>
            </tr>))}</tbody></table></div>
      )}
    </div>
  );
}

function Limits({ data, onSaved, showToast }: { data: Data; onSaved: (s: Data['settings']) => void; showToast: (m: string) => void }) {
  const l = data.settings.limits;
  const [enabled, setEnabled] = useState(l.enabled);
  const [allowance, setAllowance] = useState<Record<string, string>>(() => Object.fromEntries(AI_PLANS.map(p => [p, String(l.allowanceUsd[p])])));
  const [caps, setCaps] = useState<[string, string][]>(() => Object.entries(l.featureCaps).map(([k, v]) => [k, String(v)]));
  const [down, setDown] = useState(String(l.downshiftPercent));
  const [newFeature, setNewFeature] = useState('');
  const [busy, setBusy] = useState(false);
  const known = useMemo(() => data.report.byFeature.map(f => f.name).filter(n => !caps.some(([k]) => k === n)), [data, caps]);
  const save = async () => {
    setBusy(true);
    try {
      const limits = { enabled, allowanceUsd: Object.fromEntries(AI_PLANS.map(p => [p, Number(allowance[p]) || 0])), featureCaps: Object.fromEntries(caps.map(([k, v]) => [k, Number(v) || 0])), downshiftPercent: Number(down) || 0 };
      const r = await call<{ settings: Data['settings'] }>('/settings', { method: 'PUT', body: JSON.stringify({ limits }) });
      trackAction('ai_limits_saved'); onSaved(r.settings);
    } catch (e: any) { showToast(e.message); } finally { setBusy(false); }
  };
  return (
    <div className={box}>
      <p className="text-xs font-bold text-slate-200">Limits per person</p>
      <label className="flex items-center gap-1.5 text-xs text-slate-300"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Limit each person's AI use by plan</label>
      <p className="text-[11px] text-slate-400">Each person has a monthly allowance, an estimate in US$ worked out from the price table below, by the plan they are on. When it is used up their AI features stop until next month (receipt scanning and categorising fall back to the basic reader). People see a percentage, never dollars. The platform budget below still applies on top.</p>
      <div className="flex flex-wrap items-end gap-3">
        {AI_PLANS.map(p => <label key={p} className="text-[10px] text-slate-400 capitalize">{p} (US$ a month)<input aria-label={`${p} allowance`} inputMode="decimal" className={`${input} block w-28`} value={allowance[p]} onChange={e => setAllowance(a => ({ ...a, [p]: e.target.value }))} /></label>)}
        <label className="text-[10px] text-slate-400">Cheaper model from (% used, 0 = never)<input aria-label="Cheaper model from" inputMode="numeric" className={`${input} block w-28`} value={down} onChange={e => setDown(e.target.value)} /></label>
      </div>
      <p className="text-[11px] text-slate-400">From that share of the allowance the assistant answers with the cheaper Claude model and the scanning tools try the lighter Gemini model first.</p>
      <p className="text-[10px] uppercase tracking-wider text-slate-500">Uses per person per month, by feature (empty or 0 = no cap of its own)</p>
      <div className="flex flex-wrap gap-2">
        {caps.map(([k, v], i) => (
          <label key={k} className="text-[10px] text-slate-400 font-mono">{pretty(k)}
            <span className="flex gap-1"><input aria-label={`${k} cap`} inputMode="numeric" className={`${input} block w-20`} value={v} onChange={e => setCaps(c => c.map((x, j) => j === i ? [x[0], e.target.value] : x))} />
              <button type="button" aria-label={`Remove ${k} cap`} onClick={() => setCaps(c => c.filter((_, j) => j !== i))} className="px-2 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer">×</button></span>
          </label>))}
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <input aria-label="Feature name" list="ai-features" className={`${input} w-44`} placeholder="Add a feature, e.g. assistant" value={newFeature} onChange={e => setNewFeature(e.target.value)} />
        <datalist id="ai-features">{known.map(n => <option key={n} value={n} />)}</datalist>
        <button type="button" disabled={!newFeature.trim()} onClick={() => { const k = newFeature.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_'); if (k && !caps.some(([x]) => x === k)) setCaps(c => [...c, [k, '100']]); setNewFeature(''); }} className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-100 text-xs font-bold cursor-pointer disabled:opacity-40">Add cap</button>
        <button type="button" disabled={busy} onClick={save} className="ml-auto px-4 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"><Save className="w-3.5 h-3.5" /> Save limits</button>
      </div>
    </div>
  );
}

function Budget({ data, onSaved, showToast }: { data: Data; onSaved: (s: Data['settings']) => void; showToast: (m: string) => void }) {
  const [budget, setBudget] = useState(String(data.settings.monthlyBudgetUsd || ''));
  const [pause, setPause] = useState(data.settings.pauseWhenOver);
  const keys = useMemo(() => [...new Set([...Object.keys(data.defaults), ...Object.keys(data.settings.prices)])], [data]);
  const [prices, setPrices] = useState<PriceTable>(() => Object.fromEntries(keys.map(k => [k, data.settings.prices[k] || data.defaults[k] || { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }])));
  const [newKey, setNewKey] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, f: keyof ModelPrice, v: string) => setPrices(p => ({ ...p, [k]: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, ...p[k], [f]: Number(v) || 0 } }));
  const save = async () => {
    setBusy(true);
    try {
      // Only rows that differ from the built-in estimates are stored as the admin's own.
      const own: PriceTable = {};
      for (const [k, v] of Object.entries(prices) as [string, ModelPrice][]) { const d = data.defaults[k]; if (!d || (['in', 'out', 'cacheRead', 'cacheWrite'] as const).some(f => v[f] !== d[f])) own[k] = v; }
      const r = await call<{ settings: Data['settings'] }>('/settings', { method: 'PUT', body: JSON.stringify({ monthlyBudgetUsd: Number(budget) || 0, pauseWhenOver: pause, prices: own }) });
      trackAction('ai_usage_settings_saved'); onSaved(r.settings);
    } catch (e: any) { showToast(e.message); } finally { setBusy(false); }
  };
  return (
    <div className={box}>
      <p className="text-xs font-bold text-slate-200">Budget and prices</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[10px] text-slate-400">Monthly AI budget (US$, 0 = none)<input aria-label="Monthly budget" inputMode="decimal" className={`${input} block w-32`} value={budget} onChange={e => setBudget(e.target.value)} /></label>
        <label className="flex items-center gap-1.5 text-xs text-slate-300 pb-1.5"><input type="checkbox" checked={pause} onChange={e => setPause(e.target.checked)} /> Pause AI features when the budget is used up</label>
      </div>
      <p className="text-[11px] text-slate-400">Admins are emailed at 80% and 100% of the budget. Pausing stops the assistant, receipt scanning, categorising and the marketing tools until you raise the budget or the month ends (receipt scanning falls back to its basic reader).</p>
      <p className="text-[11px] text-slate-400">Prices are US$ per million tokens. They start as estimates, so check them against your Anthropic and Google bills. A change applies to calls made from now on.</p>
      <div className="overflow-x-auto"><table className="w-full text-xs min-w-[28rem]"><thead><tr className="text-left text-[10px] uppercase text-slate-500"><th className="py-1">Model contains</th><th>Input</th><th>Output</th><th>Cache read</th><th>Cache write</th></tr></thead>
        <tbody>{Object.keys(prices).map(k => <tr key={k} className="border-t border-slate-800"><td className="py-1 font-mono text-slate-300">{k}</td>
          {(['in', 'out', 'cacheRead', 'cacheWrite'] as const).map(f => <td key={f}><input aria-label={`${k} ${f}`} inputMode="decimal" className={`${input} w-20`} value={prices[k][f]} onChange={e => set(k, f, e.target.value)} /></td>)}</tr>)}</tbody></table></div>
      <div className="flex flex-wrap gap-2 items-center">
        <input aria-label="New model name" className={`${input} w-44`} placeholder="Add a model, e.g. gemini-3" value={newKey} onChange={e => setNewKey(e.target.value)} />
        <button type="button" disabled={!newKey.trim()} onClick={() => { const k = newKey.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-'); if (k) setPrices(p => ({ ...p, [k]: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 } })); setNewKey(''); }} className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-100 text-xs font-bold cursor-pointer disabled:opacity-40">Add row</button>
        <button type="button" disabled={busy} onClick={save} className="ml-auto px-4 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"><Save className="w-3.5 h-3.5" /> Save</button>
      </div>
    </div>
  );
}
