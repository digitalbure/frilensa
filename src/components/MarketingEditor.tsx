import React, { useState } from 'react';
import { Check, PenLine, RotateCcw, Sparkles, X } from 'lucide-react';
import { CHANNELS, draftNeedsRewrite, type Goal, type BrandKit, type Campaign, type ConceptEdit, type DraftPost, type PlannedPost } from '@marketing-core/marketingBrain';
import { trackAction } from '../lib/analytics';
import { FeaturePicker } from './MarketingFeatures';
import { socialCall as call } from './MarketingPosting';

// Admin → Marketing → a campaign: change its details, and change (or have Claude improve) each post's concept.
// Claude only suggests: nothing changes until a person applies it. Approved copy and scheduled posts are never touched by a concept edit.

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const input = 'w-full bg-slate-950 border border-slate-700 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';
const label = 'text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1';
const primary = 'px-3 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5';
const quiet = 'px-3 py-2 rounded-xl bg-slate-800 text-slate-100 text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5';

type Changed = { campaign: Campaign; concepts: Record<string, ConceptEdit> };

/** The campaign's name, audience, feature or version, offer and notes. Dates, channels and length stay as planned. */
export function CampaignDetails({ campaign, kit, onChanged, showToast }: { campaign: Campaign; kit: BrandKit | null; onChanged: (c: Campaign) => void; showToast: (m: string) => void }) {
  const b = campaign.brief;
  const [f, setF] = useState({ name: b.name, audienceId: b.audienceId, focus: b.focus || '', releaseVersion: b.releaseVersion || '', offer: b.offer || '', notes: b.notes || '', features: b.features || [] as string[] });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const features = kit ? kit.features.flatMap(g => g.items) : [];
  const save = async () => {
    setBusy(true); setProblem(null);
    try {
      const r = await call<{ campaign: Campaign }>(`/campaigns/${encodeURIComponent(campaign.slug)}`, { method: 'PATCH', body: JSON.stringify(f) });
      trackAction('marketing_campaign_edited'); onChanged(r.campaign); showToast('Campaign saved. Posts already written keep their text: rewrite them to match.');
    } catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  return (
    <details className="group">
      <summary className="text-xs font-bold text-slate-300 cursor-pointer py-2 flex items-center gap-1.5"><PenLine className="w-3.5 h-3.5" /> Edit campaign details</summary>
      <div className={box}>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><label className={label} htmlFor="ce-name">Name</label><input id="ce-name" className={input} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
          <div><label className={label} htmlFor="ce-aud">Audience</label>
            <select id="ce-aud" className={input} value={f.audienceId} onChange={e => setF({ ...f, audienceId: e.target.value })}>{(kit?.profile.audiences || [campaign.audience]).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
          {b.goal === 'feature' && (
            <div><label className={label} htmlFor="ce-focus">Feature to push</label>
              <select id="ce-focus" className={input} value={f.focus} onChange={e => setF({ ...f, focus: e.target.value })}>
                {!features.includes(f.focus) && f.focus && <option value={f.focus}>{f.focus.slice(0, 90)}</option>}
                {features.map((t, i) => <option key={i} value={t}>{t.length > 90 ? `${t.slice(0, 90)}…` : t}</option>)}
              </select></div>
          )}
          {b.goal === 'release' && (
            <div><label className={label} htmlFor="ce-rel">Version</label>
              <select id="ce-rel" className={input} value={f.releaseVersion} onChange={e => setF({ ...f, releaseVersion: e.target.value })}>{(kit?.releases || []).map(r => <option key={r.version} value={r.version}>{r.version} ({r.date})</option>)}</select></div>
          )}
          {b.goal !== 'feature' && b.goal !== 'release' && <FeaturePicker kit={kit} value={f.features} onChange={features => setF({ ...f, features })} />}
          <div className="sm:col-span-2"><label className={label} htmlFor="ce-offer">Offer (only if it's real and approved)</label>
            <input id="ce-offer" className={input} value={f.offer} onChange={e => setF({ ...f, offer: e.target.value })} placeholder="Leave empty for none" /></div>
          <div className="sm:col-span-2"><label className={label} htmlFor="ce-notes">Notes for the writer</label>
            <textarea id="ce-notes" rows={2} className={input} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></div>
        </div>
        <p className="text-[11px] text-slate-500">The start date ({b.startDate}), channels and length decide the posts and their links, so they stay as planned. To change those, plan a new campaign.</p>
        {problem && <p className="text-xs text-rose-300" role="alert">{problem}</p>}
        <button type="button" disabled={busy || !f.name.trim()} onClick={save} className={primary}>{busy ? 'Saving…' : 'Save details'}</button>
      </div>
    </details>
  );
}

/** Each post's concept (date, angle, notes, feature, visual and video idea), editable by hand or improved by Claude. */
export function ConceptList({ campaign, concepts, drafts, onChanged, showToast }: { campaign: Campaign; concepts: Record<string, ConceptEdit>; drafts: DraftPost[]; onChanged: (c: Changed) => void; showToast: (m: string) => void }) {
  const [openN, setOpenN] = useState<number | null>(null);
  return (
    <details className="group">
      <summary className="text-xs font-bold text-slate-300 cursor-pointer py-2 flex items-center gap-1.5"><PenLine className="w-3.5 h-3.5" /> Edit post ideas ({campaign.posts.length})</summary>
      <div className={box}>
        <p className="text-[11px] text-slate-400">Change what a post is about and the picture or video brief. Written copy that is approved or scheduled stays as it is; rewrite a post's copy to follow a changed idea.</p>
        <div className="divide-y divide-slate-800">
          {campaign.posts.map(p => (
            <div key={p.n} className="py-2">
              <button type="button" onClick={() => setOpenN(openN === p.n ? null : p.n)} aria-expanded={openN === p.n} className="w-full text-left flex items-center gap-2 cursor-pointer">
                <span className="flex-1 min-w-0">
                  <span className="block text-xs text-slate-100 font-semibold truncate"><span className="font-mono text-slate-400">{p.n}. {p.date}</span> · {CHANNELS[p.channel].name} · {p.angle}</span>
                  <span className="block text-[11px] text-slate-500 truncate">{p.feature}</span>
                </span>
                {p.edited && <span className="text-[10px] font-bold bg-sky-500/20 text-sky-300 rounded px-1.5 py-0.5 shrink-0">Edited</span>}
                {draftNeedsRewrite(drafts.find(d => d.n === p.n), p, concepts[p.n], campaign.brief.goal) && <span className="text-[10px] font-bold bg-amber-500/20 text-amber-300 rounded px-1.5 py-0.5 shrink-0">Copy out of date</span>}
              </button>
              {openN === p.n && <div key={`${p.n}-${concepts[p.n]?.editedAt || ''}`}><ConceptForm slug={campaign.slug} goal={campaign.brief.goal} post={p} edit={concepts[p.n]} draft={drafts.find(d => d.n === p.n)} onChanged={onChanged} showToast={showToast} onClose={() => setOpenN(null)} /></div>}
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}

function ConceptForm({ slug, goal, post, edit, draft, onChanged, showToast, onClose }: { slug: string; goal: Goal; post: PlannedPost; edit?: ConceptEdit; draft?: DraftPost; onChanged: (c: Changed) => void; showToast: (m: string) => void; onClose: () => void }) {
  type K = 'date' | 'angle' | 'angleBrief' | 'feature' | 'visualPrompt' | 'videoPrompt';
  const [f, setF] = useState<Record<K, string>>({ date: post.date, angle: post.angle, angleBrief: post.angleBrief, feature: post.feature, visualPrompt: post.visualPrompt, videoPrompt: post.videoPrompt || '' });
  const [busy, setBusy] = useState<'save' | 'reset' | 'enhance' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [flags, setFlags] = useState<string[]>([]);
  const [instruction, setInstruction] = useState('');
  const [suggestion, setSuggestion] = useState<{ fields: Partial<typeof f>; flags: string[] } | null>(null);
  const url = `/campaigns/${encodeURIComponent(slug)}/concepts/${post.n}`;
  const stale = draftNeedsRewrite(draft, post, edit, goal);

  const save = async (reset = false) => {
    setBusy(reset ? 'reset' : 'save'); setProblem(null);
    try {
      const body = reset ? { reset: true } : { ...f, ...(f.videoPrompt ? {} : { videoPrompt: undefined }) };
      const r = await call<{ campaign: Campaign; concepts: Record<string, ConceptEdit>; flags: string[] }>(url, { method: 'PUT', body: JSON.stringify(body) });
      trackAction(reset ? 'marketing_concept_reset' : 'marketing_concept_saved');
      setFlags(r.flags || []); onChanged({ campaign: r.campaign, concepts: r.concepts });
      showToast(reset ? 'Back to the plan.' : r.flags?.length ? 'Saved. Check the notes below.' : 'Post idea saved.');
      if (reset) onClose();
    } catch (e: any) { setProblem(e.message); } finally { setBusy(null); }
  };
  const enhance = async () => {
    setBusy('enhance'); setProblem(null); setSuggestion(null);
    try {
      const r = await call<{ suggestion: Partial<typeof f>; flags: string[] }>(`${url}/enhance`, { method: 'POST', body: JSON.stringify({ instruction }) });
      trackAction('marketing_concept_enhanced'); setSuggestion({ fields: r.suggestion, flags: r.flags });
    } catch (e: any) { setProblem(e.message); } finally { setBusy(null); }
  };
  const field = (k: K, name: string, rows = 0) => (
    <div><label className={label} htmlFor={`cf-${post.n}-${k}`}>{name}</label>
      {rows ? <textarea id={`cf-${post.n}-${k}`} rows={rows} className={input} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />
        : <input id={`cf-${post.n}-${k}`} type={k === 'date' ? 'date' : 'text'} className={input} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />}
    </div>
  );
  const SHOWN: [K, string][] = [['angle', 'Idea'], ['angleBrief', 'Notes'], ['feature', 'Feature'], ['visualPrompt', 'Picture or video brief'], ['videoPrompt', 'Video idea']];
  return (
    <div className="pt-3 space-y-3">
      {stale && <p className="text-[11px] text-amber-300">The copy for this post was written before this idea changed. Rewrite it in Drafts to match.</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        {field('date', 'Date')}
        {field('angle', 'Idea (short name)')}
        <div className="sm:col-span-2">{field('angleBrief', 'What it says and why it lands', 2)}</div>
        <div className="sm:col-span-2">{field('feature', 'Feature or fact it shows', 2)}</div>
        <div className="sm:col-span-2">{field('visualPrompt', 'Picture or video brief', 5)}</div>
        {post.format.ratio === '9:16' && <div className="sm:col-span-2">{field('videoPrompt', 'Video idea (optional)', 3)}</div>}
      </div>
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
        <label className={label} htmlFor={`cf-${post.n}-ask`}>Have Claude improve this idea (optional note)</label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input id={`cf-${post.n}-ask`} className={input} value={instruction} onChange={e => setInstruction(e.target.value)} maxLength={500} placeholder="e.g. make it about getting paid before Christmas" />
          <button type="button" disabled={!!busy} onClick={enhance} className={`${quiet} shrink-0`}><Sparkles className="w-3.5 h-3.5" />{busy === 'enhance' ? 'Thinking…' : 'Improve'}</button>
        </div>
        {suggestion && (
          <div className="space-y-2" data-testid="concept-suggestion">
            {SHOWN.filter(([k]) => suggestion.fields[k]).map(([k, name]) => (
              <div key={k}><span className={label}>{name}</span><p className="text-xs text-slate-200 whitespace-pre-wrap">{suggestion.fields[k]}</p></div>
            ))}
            {suggestion.flags.length > 0 && <ul className="text-[11px] text-amber-300 list-disc pl-4">{suggestion.flags.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            <div className="flex gap-2">
              <button type="button" onClick={() => { setF({ ...f, ...suggestion.fields } as typeof f); setSuggestion(null); }} className={primary}><Check className="w-3.5 h-3.5" /> Use this</button>
              <button type="button" onClick={() => setSuggestion(null)} className={quiet}><X className="w-3.5 h-3.5" /> Discard</button>
            </div>
            <p className="text-[10px] text-slate-500">"Use this" fills the boxes above. Press Save to keep it.</p>
          </div>
        )}
      </div>
      {flags.length > 0 && <ul className="text-[11px] text-amber-300 list-disc pl-4" role="status">{flags.map((x, i) => <li key={i}>{x}</li>)}</ul>}
      {problem && <p className="text-xs text-rose-300" role="alert">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!!busy} onClick={() => save(false)} className={primary}>{busy === 'save' ? 'Saving…' : 'Save idea'}</button>
        {post.edited && <button type="button" disabled={!!busy} onClick={() => save(true)} className={quiet}><RotateCcw className="w-3.5 h-3.5" /> Back to the plan</button>}
        <button type="button" onClick={onClose} className={quiet}>Close</button>
      </div>
    </div>
  );
}
