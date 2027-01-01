import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, PenLine, RotateCcw, Sparkles, X } from 'lucide-react';
import { CHANNELS, postText, type Campaign, type DraftPost } from '@marketing-core/marketingBrain';
import { logoFor, type KitAsset } from '@marketing-core/marketingAssets';
import { trackAction } from '../lib/analytics';
import type { ScheduledPost } from '../lib/marketingSchedule';
import ScheduleBox, { autopostVisible } from './MarketingScheduleBox';

// Stage 2 of the Marketing Brain: Claude drafts each post; a person edits, approves or rejects it.
// Flagged drafts need an explicit "I've checked it" to approve. Approved Facebook posts can be scheduled here
// (stage 3); nothing goes out unless posting is switched on in the Posting tab.

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/admin/marketing${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as T;
}

const STATUS: Record<DraftPost['status'], { label: string; cls: string }> = {
  draft: { label: 'To review', cls: 'bg-slate-800 text-slate-300' },
  approved: { label: 'Approved', cls: 'bg-emerald-500/20 text-emerald-300' },
  rejected: { label: 'Rejected', cls: 'bg-rose-500/15 text-rose-300' }
};
const input = 'w-full bg-slate-950 border border-slate-700 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';

export default function MarketingDrafts({ campaign, initial, showToast, assets }: { campaign: Campaign; initial: DraftPost[]; showToast: (m: string) => void; assets?: KitAsset[] }) {
  const [drafts, setDrafts] = useState<DraftPost[]>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | DraftPost['status']>('all');
  const [schedule, setSchedule] = useState<Record<number, ScheduledPost>>({});
  const [postingOn, setPostingOn] = useState(false);
  useEffect(() => {
    call<{ items: ScheduledPost[] }>(`/campaigns/${encodeURIComponent(campaign.slug)}/schedule`).then(r => setSchedule(Object.fromEntries(r.items.map(i => [i.n, i])))).catch(() => {});
    call<{ posting: { enabled: boolean } }>('/social').then(r => setPostingOn(r.posting.enabled)).catch(() => {});
  }, [campaign.slug]);
  const slug = encodeURIComponent(campaign.slug);
  const total = campaign.posts.length;
  const counts = { draft: 0, approved: 0, rejected: 0, ...Object.fromEntries((['draft', 'approved', 'rejected'] as const).map(s => [s, drafts.filter(d => d.status === s).length])) } as Record<DraftPost['status'], number>;
  const missing = total - drafts.length;

  // Drafts the remaining posts batch by batch, so each request stays short and progress shows.
  const draftAll = async () => {
    setProblem(null);
    try {
      let left = missing || total;
      while (left > 0) {
        setBusy(`Claude is writing posts… ${total - left} of ${total} done`);
        const r = await call<{ drafts: DraftPost[]; remaining: number; written: number }>(`/campaigns/${slug}/drafts`, { method: 'POST', body: '{}' });
        setDrafts(r.drafts);
        if (!r.written) break;
        left = r.remaining;
      }
      trackAction('marketing_drafts_written');
    } catch (e: any) { setProblem(e.message); } finally { setBusy(null); }
  };
  const redo = async (n: number, note?: string) => {
    setBusy(`Rewriting post ${n}…`); setProblem(null);
    try { const r = await call<{ drafts: DraftPost[] }>(`/campaigns/${slug}/drafts`, { method: 'POST', body: JSON.stringify({ redo: [n], note }) }); setDrafts(r.drafts); trackAction('marketing_draft_redone'); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(null); }
  };
  const save = async (n: number, patch: Partial<DraftPost> & { checked?: boolean }) => {
    try {
      const r = await call<{ draft: DraftPost }>(`/campaigns/${slug}/drafts/${n}`, { method: 'PATCH', body: JSON.stringify(patch) });
      setDrafts(list => list.map(d => d.n === n ? r.draft : d));
      if (patch.status) trackAction(`marketing_draft_${patch.status}`);
      return true;
    } catch (e: any) { showToast(e.message); return false; }
  };

  const approved = drafts.filter(d => d.status === 'approved');
  const approvedText = approved.map(d => {
    const p = campaign.posts.find(x => x.n === d.n)!;
    return `### ${p.n}. ${p.date} · ${CHANNELS[p.channel].name} ${p.format.label} (${p.format.ratio})\n\n${postText(d, p)}\n\nAlt text: ${d.altText}${logoFor(assets, p.format.ratio) ? `\n${logoFor(assets, p.format.ratio)}` : ''}`;
  }).join('\n\n---\n\n');
  const shown = drafts.filter(d => filter === 'all' || d.status === filter);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3" data-testid="marketing-drafts">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-slate-100 flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-sky-300" /> Drafts</p>
          <p className="text-xs text-slate-400">Claude writes each post from the brand kit; you check, edit and approve. Flagged posts need a closer look. Copy each approved post and post it yourself, then mark it as posted.</p>
        </div>
        {approved.length > 0 && (
          <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(approvedText); showToast(`${approved.length} approved post${approved.length === 1 ? '' : 's'} copied.`); trackAction('marketing_copy_approved'); } catch {} }}
            className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Copy className="w-3.5 h-3.5" /> Copy {approved.length} approved</button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {([['all', `All ${drafts.length}/${total}`], ['draft', `To review ${counts.draft}`], ['approved', `Approved ${counts.approved}`], ['rejected', `Rejected ${counts.rejected}`]] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setFilter(id)} className={`px-2.5 py-1.5 rounded-lg font-bold cursor-pointer ${filter === id ? 'bg-sky-500 text-slate-950' : 'bg-slate-950 border border-slate-800 text-slate-300'}`}>{label}</button>
        ))}
      </div>

      {(missing > 0 || !drafts.length) && (
        <button type="button" disabled={!!busy} onClick={draftAll} className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50">
          <Sparkles className="w-3.5 h-3.5" /> {drafts.length ? `Draft the other ${missing} posts` : `Draft all ${total} posts with Claude`}
        </button>
      )}
      {busy && <p className="text-xs text-sky-300 animate-pulse" role="status">{busy}</p>}
      {problem && <p className="text-xs text-rose-300">{problem}</p>}

      <div className="space-y-2.5">
        {shown.map(d => <React.Fragment key={`${d.n}-${d.updatedAt}`}><DraftCard d={d} campaign={campaign} disabled={!!busy} onSave={save} onRedo={redo} slug={campaign.slug} item={schedule[d.n]} postingOn={postingOn} onItem={i => setSchedule(m => ({ ...m, [i.n]: i }))} showToast={showToast} /></React.Fragment>)}
      </div>
    </div>
  );
}

function DraftCard({ d, campaign, disabled, onSave, onRedo, slug, item, postingOn, onItem, showToast }: { d: DraftPost; campaign: Campaign; disabled: boolean; onSave: (n: number, p: any) => Promise<boolean>; onRedo: (n: number, note?: string) => void; slug: string; item?: ScheduledPost; postingOn: boolean; onItem: (i: ScheduledPost) => void; showToast: (m: string) => void }) {
  const p = campaign.posts.find(x => x.n === d.n)!;
  const [copy, setCopy] = useState(d.copy);
  const [tags, setTags] = useState(d.hashtags.join(' '));
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState('');
  const [showRedo, setShowRedo] = useState(false);
  const dirty = copy !== d.copy || tags !== d.hashtags.join(' ');
  const limit = CHANNELS[p.channel].copyLimit;
  const st = STATUS[d.status];
  const patch = () => ({ copy, hook: copy.split('\n')[0] || d.hook, hashtags: tags.split(/[\s,]+/).filter(Boolean) });

  return (
    <div className={`bg-slate-950 border rounded-2xl p-3.5 space-y-2.5 ${d.flags.length && d.status !== 'rejected' ? 'border-amber-500/40' : 'border-slate-800'}`} data-testid={`draft-${d.n}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-slate-100">{d.n}.</span>
        <span className="font-mono text-slate-400">{p.date}</span>
        <span className="text-slate-200">{CHANNELS[p.channel].name} {p.format.label} <span className="text-slate-500">({p.format.ratio})</span></span>
        <span className="text-slate-500">· {p.angle}</span>
        <span className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}{d.edited ? ' · edited' : ''}</span>
      </div>
      {d.flags.length > 0 && (
        <ul className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 space-y-1">
          {d.flags.map((f, i) => <li key={i} className="flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />{f}</li>)}
        </ul>
      )}
      <textarea aria-label={`Post ${d.n} copy`} rows={Math.min(10, Math.max(4, Math.ceil(copy.length / 70)))} className={input} value={copy} onChange={e => setCopy(e.target.value)} />
      <div className="flex items-center justify-between text-[10px] text-slate-500">
        <span className={copy.length > limit ? 'text-amber-300 font-bold' : ''}>{copy.length}/{limit} characters</span>
        <span className="truncate ml-2">+ link added to the post</span>
      </div>
      <div className="flex items-center gap-2">
        <input readOnly aria-label={`Post ${d.n} tracking link`} value={p.link} onFocus={e => e.currentTarget.select()} className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-[11px] text-slate-400 font-mono" />
        <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(p.link); } catch { /* the field above can be selected and copied by hand */ } }} className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"><Copy className="w-3.5 h-3.5" /> Copy link</button>
      </div>
      <input aria-label={`Post ${d.n} hashtags`} className={input} value={tags} onChange={e => setTags(e.target.value)} />
      <p className="text-[11px] text-slate-400"><span className="text-slate-500">Alt text:</span> {d.altText || '—'}</p>

      {d.flags.length > 0 && d.status !== 'approved' && (
        <label className="flex items-center gap-2 text-[11px] text-slate-300"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} /> I've checked the flagged points and this post is accurate</label>
      )}
      <div className="flex flex-wrap gap-1.5">
        {dirty && <button type="button" disabled={disabled} onClick={() => onSave(d.n, patch())} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"><PenLine className="w-3.5 h-3.5" /> Save edits</button>}
        {d.status !== 'approved' && (
          <button type="button" disabled={disabled || (d.flags.length > 0 && !checked && !dirty)} onClick={() => onSave(d.n, { ...(dirty ? patch() : {}), status: 'approved', checked })}
            className="px-3 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"><Check className="w-3.5 h-3.5" /> Approve</button>
        )}
        {d.status === 'approved' && <button type="button" disabled={disabled} onClick={() => onSave(d.n, { status: 'draft' })} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer">Unapprove</button>}
        {d.status !== 'rejected' && <button type="button" disabled={disabled} onClick={() => onSave(d.n, { status: 'rejected' })} className="px-3 py-2 rounded-lg bg-slate-800 text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" /> Reject</button>}
        <button type="button" disabled={disabled} onClick={() => setShowRedo(v => !v)} className="px-3 py-2 rounded-lg bg-slate-800 text-sky-300 text-xs font-bold flex items-center gap-1 cursor-pointer"><RotateCcw className="w-3.5 h-3.5" /> Redraft</button>
        {d.status === 'approved' && <button type="button" disabled={disabled} onClick={() => onSave(d.n, { posted: !d.postedAt })} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${d.postedAt ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-200'}`}><Check className="w-3.5 h-3.5" /> {d.postedAt ? `Posted ${d.postedAt.slice(0, 10)}` : 'Mark as posted'}</button>}
        {d.status === 'approved' && <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(postText({ copy: d.copy, hashtags: d.hashtags }, p)); } catch {} }} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"><Copy className="w-3.5 h-3.5" /> Copy post</button>}
      </div>
      {autopostVisible() && <ScheduleBox slug={slug} draft={d} planned={p} item={item} postingOn={postingOn} onItem={onItem} showToast={showToast} />}
      {showRedo && (
        <div className="flex flex-col sm:flex-row gap-2">
          <input aria-label="What to change" className={input} value={note} onChange={e => setNote(e.target.value)} placeholder="What to change (optional), e.g. shorter, more about M-PAiSA" />
          <button type="button" disabled={disabled} onClick={() => { setShowRedo(false); onRedo(d.n, note || undefined); }} className="px-3 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold shrink-0 cursor-pointer">Rewrite</button>
        </div>
      )}
    </div>
  );
}
