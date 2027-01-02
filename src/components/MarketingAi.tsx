import React, { useEffect, useState } from 'react';
import { KIND_NAMES, type Caps, type Kind } from '@marketing-core/marketingOrchestrator';

// Admin → Marketing → AI: which AI providers the Marketing Brain may use, what one job and one month may cost, this
// month's spend and the record of jobs (names and numbers only, never what was asked or made). Plans and copy still
// need a person's approval; nothing here publishes.

interface Overview {
  providers: { id: string; name: string; kinds: Kind[]; enabled: boolean; ready: Kind[]; callable: boolean; configured: boolean; priced: boolean; callableKinds: Kind[]; builtIn: { models: Partial<Record<Kind, string>>; costMicro: Partial<Record<Kind, number>> }; models: Partial<Record<Kind, string>>; costMicro: Partial<Record<Kind, number>> }[];
  caps: Caps; spentMicro: number;
  audit: { at: string; actor: string; kind: Kind; provider: string; model: string; estimateMicro: number; outcome: string; note?: string }[];
}
const usd = (micro: number) => `US$${(micro / 1_000_000).toFixed(2)}`;

export default function MarketingAi({ showToast }: { showToast: (m: string) => void }) {
  const [o, setO] = useState<Overview | null>(null);
  const [perJob, setPerJob] = useState(''); const [month, setMonth] = useState('');
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const apply = (v: Overview) => { setFields(Object.fromEntries(v.providers.flatMap(p => p.callableKinds.flatMap(k => [[`${p.id}.${k}.model`, p.models[k] || ''], [`${p.id}.${k}.cost`, p.costMicro[k] !== undefined ? String(p.costMicro[k]! / 1_000_000) : '']])))); setO(v); setPerJob(String(v.caps.perJobMicro / 1_000_000)); setMonth(String(v.caps.monthMicro / 1_000_000)); };
  const call = async (init?: RequestInit) => { const r = await fetch('/api/admin/marketing/ai', { ...init, headers: { 'Content-Type': 'application/json' } }); const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b?.error || 'Request failed'); return b as Overview; };
  useEffect(() => { call().then(apply).catch(e => showToast(e.message)); }, []);
  if (!o) return <p className="text-xs text-slate-400">Loading…</p>;

  const save = async (providers: Record<string, { enabled: boolean; models?: object; costMicro?: object }>) => {
    setBusy(true);
    try { apply(await call({ method: 'PUT', body: JSON.stringify({ providers, caps: { perJobMicro: Math.round(Number(perJob) * 1_000_000), monthMicro: Math.round(Number(month) * 1_000_000) } }) })); showToast('Saved.'); }
    catch (e: any) { showToast(e.message); } finally { setBusy(false); }
  };
  // Every provider's switch, plus the model name and cost per job typed for the ones that can be called.
  const current = () => Object.fromEntries(o.providers.map(p => [p.id, {
    enabled: p.enabled,
    models: Object.fromEntries(p.callableKinds.map(k => [k, (fields[`${p.id}.${k}.model`] || '').trim()]).filter(([k, m]) => m && m !== p.builtIn.models[k as Kind])),
    costMicro: Object.fromEntries(p.callableKinds.map(k => [k, (fields[`${p.id}.${k}.cost`] ?? '').trim()]).filter(([, c]) => c !== '' && Number.isFinite(Number(c)) && Number(c) >= 0).map(([k, c]) => [k, Math.round(Number(c) * 1_000_000)]).filter(([k, c]) => c !== p.builtIn.costMicro[k as Kind]))
  }]));
  const pct = o.caps.monthMicro ? Math.min(100, Math.round(o.spentMicro / o.caps.monthMicro * 100)) : 0;

  return (
    <div className="space-y-4" data-testid="marketing-ai">
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-100">AI providers</h3>
        <p className="text-[11px] text-slate-400">Writing uses Claude, or a ChatGPT-style service once you enter its model name, a cost per job and a price in AI usage (and its key is on the server); pictures use Gemini. The model name is yours to type, so a new model is a setting, not an update. The others are planned: they show here so you can see what is coming, and switch on once they are connected. Every job is priced first and refused if it would pass a limit below.</p>
        <ul className="space-y-2">
          {o.providers.map(p => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 text-xs" data-testid={`provider-${p.id}`}>
              <input type="checkbox" aria-label={p.name} checked={p.enabled} disabled={busy || !p.callable} onChange={e => save({ ...current(), [p.id]: { ...current()[p.id], enabled: e.target.checked } })} />
              <span className="font-semibold text-slate-100 w-44">{p.name}</span>
              <span className="text-slate-400">{p.kinds.map(k => KIND_NAMES[k]).join(', ')}</span>
              {!p.callable && <span className="ml-auto text-[10px] uppercase text-slate-500">Not connected yet</span>}
              {p.callable && !p.configured && <span className="ml-auto text-[10px] uppercase text-amber-400">Needs its key on the server</span>}
              {p.callable && p.configured && !p.priced && <span className="ml-auto text-[10px] uppercase text-amber-400">Needs a price in AI usage</span>}
              {p.callable && p.callableKinds.map(k => (
                <span key={k} className="basis-full flex flex-wrap items-end gap-2 pl-7">
                  <label className="text-[10px] text-slate-400">Model for {KIND_NAMES[k].toLowerCase()}<input aria-label={`${p.name} model for ${KIND_NAMES[k].toLowerCase()}`} value={fields[`${p.id}.${k}.model`] ?? ''} onChange={e => setFields({ ...fields, [`${p.id}.${k}.model`]: e.target.value })} placeholder={p.id === 'openai' ? 'e.g. Astra 6.3 light' : 'built-in'} className="block w-52 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-100" /></label>
                  <label className="text-[10px] text-slate-400">Cost per job (US$)<input aria-label={`${p.name} cost per job`} type="number" min={0} step="0.01" value={fields[`${p.id}.${k}.cost`] ?? ''} onChange={e => setFields({ ...fields, [`${p.id}.${k}.cost`]: e.target.value })} className="block w-24 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-100" /></label>
                </span>
              ))}
            </li>
          ))}
        </ul>
        <button type="button" disabled={busy} onClick={() => save(current())} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-100 text-xs font-bold cursor-pointer disabled:opacity-50">Save models and costs</button>
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-100">Limits</h3>
        <div className="flex flex-wrap gap-3 text-xs text-slate-300">
          <label className="space-y-1 block">One job (US$)<input aria-label="One job limit" type="number" min={0} step="0.5" value={perJob} onChange={e => setPerJob(e.target.value)} className="block w-28 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-slate-100" /></label>
          <label className="space-y-1 block">Each month (US$)<input aria-label="Monthly limit" type="number" min={0} step="5" value={month} onChange={e => setMonth(e.target.value)} className="block w-28 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-slate-100" /></label>
          <button type="button" disabled={busy} onClick={() => save(current())} className="self-end px-3 py-2 rounded-lg bg-sky-500 text-slate-950 font-bold cursor-pointer disabled:opacity-50">Save limits</button>
        </div>
        <div>
          <div className="h-2 bg-slate-800 rounded-full overflow-hidden"><div className={`h-full ${pct >= 90 ? 'bg-rose-400' : 'bg-sky-400'}`} style={{ width: `${pct}%` }} /></div>
          <p className="text-[11px] text-slate-400 mt-1" data-testid="ai-spend">{usd(o.spentMicro)} of {usd(o.caps.monthMicro)} used this month (an estimate, from the AI usage totals)</p>
        </div>
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
        <h3 className="text-sm font-bold text-slate-100">Recent jobs</h3>
        {!o.audit.length && <p className="text-[11px] text-slate-500">None yet. Each job shows what made it and the estimate, never what was asked or made.</p>}
        {o.audit.map((a, i) => <p key={i} className="text-[11px] text-slate-400"><span className="text-slate-500">{new Date(a.at).toLocaleString()}</span> · {KIND_NAMES[a.kind]}{a.note ? ` (${a.note})` : ''} · {a.provider} · {usd(a.estimateMicro)} · {a.outcome}</p>)}
      </section>
    </div>
  );
}
