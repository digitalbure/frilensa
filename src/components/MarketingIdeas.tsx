import React, { useEffect, useState } from 'react';
import { AlertTriangle, Bookmark, ExternalLink, Lightbulb, Newspaper, Sparkles, X } from 'lucide-react';
import { BOLDNESS, IDEA_TYPES, type Idea, type IdeaSettings } from '@marketing-core/marketingIdeas';
import { CHANNELS, GOALS, kitFeatureList, type BrandKit } from '@marketing-core/marketingBrain';
import { trackAction } from '../lib/analytics';
import { socialCall } from './MarketingPosting';

// Admin → Marketing → Ideas. "AI recommend": ask the Brain for a round of campaign ideas, built from the calendar,
// the app's features, industry and compliance news and trends. "Auto-suggest": the Brain asks itself once a week.
// Ideas only wait here to be planned, saved or dismissed: nothing is posted and no campaign is made without a click.

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const input = 'w-full bg-slate-950 border border-slate-700 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';
const BOLD_CLS: Record<Idea['boldness'], string> = { safe: 'bg-slate-800 text-slate-300', bold: 'bg-sky-500/20 text-sky-300', outrageous: 'bg-fuchsia-500/20 text-fuchsia-300' };

export default function MarketingIdeas({ kit, onPlan, showToast }: { kit?: BrandKit | null; onPlan: (idea: Idea) => void; showToast: (m: string) => void }) {
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [settings, setSettings] = useState<IdeaSettings | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [filter, setFilter] = useState<'open' | 'saved' | 'used'>('open');

  useEffect(() => {
    socialCall<{ ideas: Idea[] }>('/ideas').then(r => setIdeas(r.ideas)).catch(e => setProblem(e.message));
    socialCall<{ settings: IdeaSettings }>('/ideas/settings').then(r => setSettings(r.settings)).catch(() => {});
  }, []);

  const saveSettings = async (patch: Partial<IdeaSettings>) => {
    try { setSettings((await socialCall<{ settings: IdeaSettings }>('/ideas/settings', { method: 'PUT', body: JSON.stringify(patch) })).settings); }
    catch (e: any) { showToast(e.message); }
  };
  const ask = async () => {
    setBusy(true); setProblem(null);
    try {
      const r = await socialCall<{ ideas: Idea[]; searched: boolean }>('/ideas/generate', { method: 'POST', body: JSON.stringify({ note }) });
      setIdeas(list => [...r.ideas, ...(list || [])]); setNote(''); trackAction('marketing_ideas_generated');
      showToast(`${r.ideas.length} new ideas${settings?.useNews && !r.searched ? ' (news search wasn\'t available, so none are checked against current news)' : ''}.`);
    } catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  const mark = async (id: string, status: Idea['status']) => {
    try { await socialCall(`/ideas/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) }); setIdeas(list => (list || []).map(i => i.id === id ? { ...i, status } : i).filter(i => i.status !== 'dismissed')); trackAction(`marketing_idea_${status}`); }
    catch (e: any) { showToast(e.message); }
  };

  const shown = (ideas || []).filter(i => filter === 'open' ? i.status === 'new' : i.status === filter);
  const counts = { open: (ideas || []).filter(i => i.status === 'new').length, saved: (ideas || []).filter(i => i.status === 'saved').length, used: (ideas || []).filter(i => i.status === 'used').length };

  return (
    <div className="space-y-3" data-testid="marketing-ideas">
      <div className={box}>
        <p className="text-sm font-bold text-slate-100 flex items-center gap-1.5"><Lightbulb className="w-4 h-4 text-amber-300" /> Ideas from the Brain</p>
        <p className="text-xs text-slate-400">The Brain thinks about the calendar (Christmas, holidays, seasons), what the app does today, your audiences, and news, rules and trends that affect solo operators and small businesses, then suggests campaigns, from safe to out of the box. You choose what to plan. Nothing is posted or planned without you.</p>
        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block" htmlFor="idea-note">Steer this round (optional)</label>
        <input id="idea-note" className={input} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. El Niño and water supply, year-end invoicing, something funny for Christmas" />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy} onClick={ask} className="px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"><Sparkles className="w-3.5 h-3.5" /> {busy ? 'The Brain is thinking…' : 'Recommend ideas'}</button>
          {settings && (
            <>
              <label className="flex items-center gap-1.5 text-xs text-slate-300"><input type="checkbox" checked={settings.useNews} onChange={e => saveSettings({ useNews: e.target.checked })} /> <Newspaper className="w-3.5 h-3.5" /> Check current news</label>
              <label className="flex items-center gap-1.5 text-xs text-slate-300"><input type="checkbox" checked={settings.autoSuggest} onChange={e => saveSettings({ autoSuggest: e.target.checked })} /> Auto-suggest every week</label>
            </>
          )}
        </div>
        {settings && (
          <div><label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1" htmlFor="idea-focus">Always keep in mind (used by every round, including Auto-suggest)</label>
            <input id="idea-focus" className={input} defaultValue={settings.focus} onBlur={e => e.target.value.trim() !== settings.focus && saveSettings({ focus: e.target.value })} placeholder="e.g. Fiji freelancers and MSMEs; keep a friendly local tone" /></div>
        )}
        {settings?.autoSuggest && <p className="text-[11px] text-emerald-300">Auto-suggest is on: a fresh round arrives in this list about once a week{settings.lastAutoRun ? ` (last: ${settings.lastAutoRun})` : ''}.</p>}
        {problem && <p className="text-xs text-rose-300">{problem}</p>}
      </div>

      <div className="flex gap-1.5 text-[11px]">
        {([['open', `New ${counts.open}`], ['saved', `Saved ${counts.saved}`], ['used', `Planned ${counts.used}`]] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setFilter(id)} className={`px-2.5 py-1.5 rounded-lg font-bold cursor-pointer ${filter === id ? 'bg-sky-500 text-slate-950' : 'bg-slate-950 border border-slate-800 text-slate-300'}`}>{label}</button>
        ))}
      </div>
      {!ideas && !problem && <p className="text-xs text-slate-400">Loading…</p>}
      {ideas && !shown.length && <p className="text-xs text-slate-400">{filter === 'open' ? 'No new ideas. Press “Recommend ideas”.' : 'Nothing here yet.'}</p>}
      {shown.map(i => <React.Fragment key={i.id}><IdeaCard idea={i} kit={kit} onPlan={() => onPlan(i)} onMark={s => mark(i.id, s)} /></React.Fragment>)}
    </div>
  );
}

function IdeaCard({ idea: i, kit, onPlan, onMark }: { idea: Idea; kit?: BrandKit | null; onPlan: () => void; onMark: (s: Idea['status']) => void }) {
  const audience = kit?.profile.audiences.find(a => a.id === i.audienceId);
  const features = kit ? kitFeatureList(kit).filter(f => i.features?.includes(f.id)) : [];
  return (
    <div className={`bg-slate-900 border rounded-2xl p-4 space-y-2.5 ${i.flags.length ? 'border-amber-500/30' : 'border-slate-800'}`} data-testid={`idea-${i.id}`}>
      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
        <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">{IDEA_TYPES[i.type]}</span>
        <span className={`px-2 py-0.5 rounded-full ${BOLD_CLS[i.boldness]}`}>{BOLDNESS[i.boldness]}</span>
        <span className="text-slate-500 font-medium">{GOALS[i.goal]} · {i.channels.map(c => CHANNELS[c].name).join(', ')}{i.suggestedStart ? ` · from ${i.suggestedStart}` : ''} · {i.weeks} week{i.weeks === 1 ? '' : 's'}</span>
      </div>
      <p className="text-sm font-bold text-slate-100">{i.title}</p>
      {audience && <p className="text-[11px] text-slate-300" data-testid={`idea-audience-${i.id}`}><span className="text-slate-500">Audience:</span> <b className="text-sky-200">{audience.name}</b></p>}
      <p className="text-xs text-slate-300">{i.why}</p>
      <p className="text-xs text-sky-200 italic">“{i.hook}”</p>
      <ul className="text-xs text-slate-300 list-disc pl-4 space-y-0.5">{i.postIdeas.map((p, k) => <li key={k}>{p}</li>)}</ul>
      {features.length > 0 && <p className="text-[11px] text-slate-400"><span className="text-slate-500">Would show:</span> {features.map(f => f.text.length > 70 ? `${f.text.slice(0, 70)}…` : f.text).join(' · ')}</p>}
      {i.visualIdea && <p className="text-[11px] text-slate-400"><span className="text-slate-500">Visual:</span> {i.visualIdea}</p>}
      {i.source && <a href={i.source.url} target="_blank" rel="noreferrer noopener" className="text-[11px] text-sky-300 flex items-center gap-1"><ExternalLink className="w-3 h-3 shrink-0" /> {i.source.title}{i.source.date ? ` (${i.source.date})` : ''}</a>}
      {i.flags.length > 0 && (
        <ul className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 space-y-1">
          {i.flags.map((f, k) => <li key={k} className="flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />{f}</li>)}
        </ul>
      )}
      {i.risk && <p className="text-[11px] text-slate-400"><span className="text-slate-500">Check:</span> {i.risk}</p>}
      <div className="flex flex-wrap gap-1.5">
        {i.status !== 'used' && <button type="button" onClick={onPlan} className="px-3 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold cursor-pointer">Plan campaign</button>}
        {i.status === 'new' && <button type="button" onClick={() => onMark('saved')} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer"><Bookmark className="w-3.5 h-3.5" /> Save</button>}
        {i.status !== 'used' && <button type="button" onClick={() => onMark('dismissed')} className="px-3 py-2 rounded-lg bg-slate-800 text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" /> Dismiss</button>}
        {i.status === 'used' && i.campaignSlug && <span className="text-[11px] text-slate-400 py-2">Campaign: {i.campaignSlug}</span>}
      </div>
    </div>
  );
}
