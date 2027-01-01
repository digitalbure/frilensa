import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Star } from 'lucide-react';
import type { BrandKit } from '@marketing-core/marketingBrain';
import { kitFeatureList } from '@marketing-core/marketingBrain';
import type { CatalogEntry, FeatureReview } from '@marketing-core/marketingFeatures';
import { socialCall } from './MarketingPosting';

// Admin → Marketing → Brand kit → Features. docs/FEATURES.md says what exists; here an admin decides which features
// may be promoted, the wording customers see, and which audiences, tags and plan each fits. Features nobody has
// reviewed start from a default (internal, admin-only and security items are held back). Only promoted features reach
// the brand kit, the prompts and the campaign planner.

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const input = 'w-full bg-slate-950 border border-slate-700 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';
const chip = (on: boolean) => `px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${on ? 'bg-sky-500 text-slate-950 border-sky-500' : 'border-slate-700 text-slate-400'}`;

type Loaded = { entries: CatalogEntry[]; orphans: FeatureReview[]; core: string[]; reviewedAt: string; tags: string[]; audiences: { id: string; name: string }[]; plans: { id: string; name: string; price: number }[] };
type Row = { promote: boolean; text: string; tags: string[]; audiences: string[]; minPlan: string };

export default function FeaturesTab({ showToast, onSaved }: { showToast: (m: string) => void; onSaved: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [core, setCore] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<'all' | 'promoted' | 'held' | 'new'>('all');

  const load = (r: Loaded) => {
    setData(r); setCore(r.core);
    setRows(Object.fromEntries(r.entries.map(e => [e.id, { promote: e.promote, text: e.text === e.source ? '' : e.text, tags: e.tags, audiences: e.audiences, minPlan: e.minPlan || '' }])));
  };
  useEffect(() => { socialCall<Loaded>('/features').then(load).catch(e => setProblem(e.message)); }, []);

  const save = async () => {
    if (!data) return;
    setBusy(true); setProblem(null);
    try {
      const reviews = data.entries.map(e => ({ id: e.id, ...rows[e.id], minPlan: rows[e.id].minPlan || undefined }));
      const r = await socialCall<Loaded>('/features', { method: 'PUT', body: JSON.stringify({ reviews, core: core.filter(id => rows[id]?.promote) }) });
      load({ ...data, ...r }); onSaved(); showToast('Features saved.');
    } catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };

  const counts = useMemo(() => ({ promoted: data?.entries.filter(e => rows[e.id]?.promote).length || 0, held: data?.entries.filter(e => rows[e.id] && !rows[e.id].promote).length || 0, fresh: data?.entries.filter(e => e.isNew).length || 0 }), [data, rows]);
  if (!data) return <p className="text-xs text-slate-400">{problem || 'Loading…'}</p>;
  const set = (id: string, patch: Partial<Row>) => setRows(r => ({ ...r, [id]: { ...r[id], ...patch } }));
  const toggle = (list: string[], v: string) => list.includes(v) ? list.filter(x => x !== v) : [...list, v];
  const areas = [...new Set(data.entries.map(e => e.area))];

  return (
    <div className="space-y-3" data-testid="marketing-features">
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">Which features to promote</p>
        <p className="text-xs text-slate-400">docs/FEATURES.md lists what exists. Tick what may appear in campaigns, and change the wording to plain words customers would use. Held-back features never reach the brand kit, the prompts or the planner.
          {data.reviewedAt ? ` Last reviewed ${data.reviewedAt.slice(0, 10)}.` : ' Nothing has been reviewed yet: these are the defaults.'}</p>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {([['all', `All ${data.entries.length}`], ['promoted', `Promoted ${counts.promoted}`], ['held', `Held back ${counts.held}`], ...(counts.fresh ? [['new', `New since last review ${counts.fresh}`] as const] : [])] as const).map(([id, name]) => (
            <button key={id} type="button" onClick={() => setShow(id)} aria-pressed={show === id} className={chip(show === id)}>{name}</button>
          ))}
        </div>
        {data.orphans.length > 0 && (
          <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />{data.orphans.length} earlier choice{data.orphans.length === 1 ? '' : 's'} no longer match any feature ({data.orphans.slice(0, 3).map(o => `"${o.was.slice(0, 40)}"`).join(', ')}{data.orphans.length > 3 ? '…' : ''}). Saving removes {data.orphans.length === 1 ? 'it' : 'them'}.</p>
        )}
      </div>
      {areas.map(area => {
        const list = data.entries.filter(e => e.area === area && (show === 'all' || (show === 'promoted' && rows[e.id]?.promote) || (show === 'held' && !rows[e.id]?.promote) || (show === 'new' && e.isNew)));
        if (!list.length) return null;
        return (
          <div key={area} className={box}>
            <p className="text-xs font-bold text-slate-200">{area}</p>
            <div className="divide-y divide-slate-800">
              {list.map(e => {
                const r = rows[e.id];
                return (
                  <div key={e.id} className="py-2.5 space-y-1.5" data-testid={`feature-${e.id}`}>
                    <label className="flex items-start gap-2 text-xs text-slate-100">
                      <input type="checkbox" className="mt-0.5" checked={r.promote} onChange={ev => set(e.id, { promote: ev.target.checked })} aria-label={`Promote: ${e.source.slice(0, 60)}`} />
                      <span className="flex-1 min-w-0"><span className="block">{e.source}</span>
                        {!e.review && !e.fallback.promote && <span className="block text-[10px] text-slate-500">Held back by default: {e.fallback.reason}</span>}
                        {!e.review && e.fallback.seeded && e.fallback.promote && <span className="block text-[10px] text-slate-500">{e.fallback.reason}</span>}
                      </span>
                      {e.isNew && <span className="text-[10px] font-bold bg-emerald-500/20 text-emerald-300 rounded px-1.5 py-0.5 shrink-0">New</span>}
                    </label>
                    {r.promote && (
                      <div className="pl-6 space-y-1.5">
                        <input aria-label="Wording customers see" className={input} value={r.text} placeholder={e.text === e.source ? 'Wording customers see (empty: as written above)' : e.text} onChange={ev => set(e.id, { text: ev.target.value })} maxLength={280} />
                        <div className="flex flex-wrap gap-1 items-center"><span className="text-[10px] text-slate-500 mr-1">Tags</span>
                          {data.tags.map(t => <button key={t} type="button" aria-pressed={r.tags.includes(t)} onClick={() => set(e.id, { tags: toggle(r.tags, t) })} className={chip(r.tags.includes(t))}>{t}</button>)}</div>
                        <div className="flex flex-wrap gap-1 items-center"><span className="text-[10px] text-slate-500 mr-1">Best for</span>
                          {data.audiences.map(a => <button key={a.id} type="button" aria-pressed={r.audiences.includes(a.id)} onClick={() => set(e.id, { audiences: toggle(r.audiences, a.id) })} className={chip(r.audiences.includes(a.id))}>{a.name}</button>)}
                          <select aria-label="Smallest plan" className="ml-auto bg-slate-950 border border-slate-700 rounded-lg py-1 px-2 text-[11px] text-slate-200" value={r.minPlan} onChange={ev => set(e.id, { minPlan: ev.target.value })}>
                            <option value="">Plan: worked out from its limits</option>
                            {data.plans.map(p => <option key={p.id} value={p.id}>{p.name} or higher</option>)}
                          </select>
                          <button type="button" aria-pressed={core.includes(e.id)} onClick={() => setCore(c => toggle(c, e.id))} className={`${chip(core.includes(e.id))} flex items-center gap-1`} title="Core features win ties when features fit equally"><Star className="w-3 h-3" />{core.includes(e.id) ? `Core ${core.indexOf(e.id) + 1}` : 'Core'}</button></div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {problem && <p className="text-xs text-rose-300" role="alert">{problem}</p>}
      <button type="button" disabled={busy} onClick={save} className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50">{busy ? 'Saving…' : 'Save features'}</button>
    </div>
  );
}

/** "Features to show": pick promoted features for a campaign. Empty means the planner picks the ones that fit. */
export function FeaturePicker({ kit, value, onChange }: { kit: BrandKit | null; value: string[]; onChange: (ids: string[]) => void }) {
  const list = kit ? kitFeatureList(kit) : [];
  const areas = [...new Set(list.map(f => f.area))];
  if (!list.length) return null;
  return (
    <details className="sm:col-span-2">
      <summary className="text-[10px] font-bold uppercase tracking-wider text-slate-400 cursor-pointer py-1">Features to show ({value.length ? `${value.length} chosen` : 'the planner picks what fits'})</summary>
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-2 max-h-64 overflow-y-auto">
        {areas.map(a => (
          <div key={a}><p className="text-[10px] font-bold text-slate-500 mb-1">{a}</p>
            {list.filter(f => f.area === a).map(f => (
              <label key={f.id} className="flex items-start gap-2 text-[11px] text-slate-300 py-0.5">
                <input type="checkbox" className="mt-0.5" checked={value.includes(f.id)} onChange={() => onChange(value.includes(f.id) ? value.filter(x => x !== f.id) : [...value, f.id].slice(0, 12))} />
                <span>{f.text.length > 120 ? `${f.text.slice(0, 120)}…` : f.text}</span>
              </label>
            ))}</div>
        ))}
        {value.length > 0 && <button type="button" onClick={() => onChange([])} className="text-[11px] text-sky-300 cursor-pointer">Let the planner pick</button>}
      </div>
    </details>
  );
}
