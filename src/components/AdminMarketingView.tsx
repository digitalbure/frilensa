import React, { useEffect, useMemo, useState } from 'react';
import TypedDateInput from './TypedDateInput';
import { Check, Copy, Download, Megaphone, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { CHANNELS, GOALS, kitAsText, type BrandKit, type Campaign, type CampaignBrief, type Channel, type Goal, type MarketingProfile } from '@marketing-core/marketingBrain';
import { trackAction } from '../lib/analytics';
import MarketingDrafts from './MarketingDrafts';
import MarketingPosting, { socialCall } from './MarketingPosting';
import MarketingIdeas from './MarketingIdeas';
import { briefFromIdea, type Idea } from '@marketing-core/marketingIdeas';
import { autopostVisible, setAutopostVisible } from './MarketingScheduleBox';
import type { ConceptEdit, DraftPost } from '@marketing-core/marketingBrain';
import { CampaignDetails, ConceptList } from './MarketingEditor';
import { appConfirm } from '../lib/appConfirm';
import { AssetsTab, DownloadSkillButton, PlaybookTab } from './MarketingBrandFiles';
import FeaturesTab, { FeaturePicker } from './MarketingFeatures';
import { audienceFlags } from '@marketing-core/marketingIdeas';

// Admin → Marketing (the Marketing Brain). Campaign plans and ready-to-use prompts built from the live brand
// kit. The admin copies the prompts into Claude (with Higgsfield, Adobe Express, Canva…), reviews every post, and
// publishes it themselves or, for Facebook, schedules it from here (Posting tab; off until switched on). Campaign links credit the sign-ups they bring.

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/admin/marketing${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as T;
}

type Saved = { slug: string; brief: CampaignBrief; createdAt: string; createdBy: string; signups: { total: number; byChannel: Record<string, number> } };

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const input = 'w-full bg-slate-950 border border-slate-700 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';
const label = 'text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1';

function CopyButton({ text, what, big }: { text: string; what: string; big?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); trackAction(`marketing_copy_${what}`); setTimeout(() => setDone(false), 1500); } catch {} }}
      className={`${big ? 'px-3 py-2 text-xs' : 'px-2 py-1 text-[10px]'} rounded-lg font-bold flex items-center gap-1 shrink-0 cursor-pointer ${done ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'}`}>
      {done ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{done ? 'Copied' : 'Copy'}
    </button>
  );
}

export default function AdminMarketingView({ showToast, onOpenBranding }: { showToast: (msg: string) => void; onOpenBranding?: () => void }) {
  const [tab, setTab] = useState<'campaigns' | 'ideas' | 'new' | 'kit' | 'posting'>('campaigns');
  const [prefill, setPrefill] = useState<{ brief: Partial<CampaignBrief>; ideaId: string; title: string } | null>(null);
  const [autopost, setAutopost] = useState(autopostVisible());
  const [kit, setKit] = useState<BrandKit | null>(null);
  const [saved, setSaved] = useState<Saved[] | null>(null);
  const [open, setOpen] = useState<{ campaign: Campaign; signups?: Saved['signups']; drafts?: DraftPost[]; concepts?: Record<string, ConceptEdit> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadKit = () => call<{ kit: BrandKit }>('/kit').then(r => setKit(r.kit)).catch(e => setError(e.message));
  const loadSaved = () => call<{ campaigns: Saved[] }>('/campaigns').then(r => setSaved(r.campaigns)).catch(e => setError(e.message));
  useEffect(() => { loadKit(); loadSaved(); }, []);

  const openSaved = async (slug: string) => {
    try { const r = await call<{ campaign: Campaign; signups: Saved['signups']; drafts: DraftPost[]; concepts: Record<string, ConceptEdit> }>(`/campaigns/${encodeURIComponent(slug)}`); setOpen(r); }
    catch (e: any) { showToast(e.message); }
  };
  const remove = async (slug: string) => {
    if (!(await appConfirm('Delete this campaign? Its links keep working, but its results disappear from here.'))) return;
    await call(`/campaigns/${encodeURIComponent(slug)}`, { method: 'DELETE' }).catch(() => {});
    setSaved(list => (list || []).filter(c => c.slug !== slug)); if (open?.campaign.slug === slug) setOpen(null);
  };

  if (open) return <CampaignView campaign={open.campaign} kit={kit} signups={open.signups} drafts={open.drafts || []} concepts={open.concepts || {}} showToast={showToast} onBack={() => setOpen(null)} />;

  return (
    <div className="space-y-4" data-testid="admin-marketing">
      <div className="flex gap-1.5 bg-slate-900 border border-slate-800 rounded-xl p-1 w-full sm:w-fit">
        {([['campaigns', 'Campaigns'], ['ideas', 'Ideas'], ['new', 'New campaign'], ['kit', 'Brand kit'], ...(autopost ? [['posting', 'Posting'] as const] : [])] as const).map(([id, name]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`flex-1 sm:flex-none px-3 py-2 rounded-lg text-xs font-bold cursor-pointer ${tab === id ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'}`}>{name}</button>
        ))}
      </div>
      {error && <p className="text-xs text-rose-300">{error}</p>}

      {tab === 'campaigns' && (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-400">Each campaign has its own links; sign-ups that arrive through them are counted here.</p>
          {!saved && <p className="text-xs text-slate-400">Loading…</p>}
          {saved && !saved.length && (
            <div className={box}>
              <p className="text-sm text-slate-200 font-semibold flex items-center gap-2"><Megaphone className="w-4 h-4 text-sky-300" /> No campaigns yet</p>
              <p className="text-xs text-slate-400">Plan one: pick a goal, an audience and the channels, and get a posting plan with copy and design prompts on brand.</p>
              <button type="button" onClick={() => setTab('new')} className="px-3 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Plus className="w-3.5 h-3.5" /> New campaign</button>
            </div>
          )}
          {(saved || []).map(c => (
            <div key={c.slug} className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
              <button type="button" onClick={() => openSaved(c.slug)} className="flex-1 min-w-0 text-left cursor-pointer">
                <span className="block text-sm font-semibold text-slate-100">{c.brief.name}</span>
                <span className="block text-[11px] text-slate-400">{GOALS[c.brief.goal]} · from {c.brief.startDate} for {c.brief.weeks} week{c.brief.weeks === 1 ? '' : 's'} · {c.brief.channels.map(ch => CHANNELS[ch].name).join(', ')}</span>
              </button>
              <div className="flex items-center gap-3">
                <span className="text-center"><span className="block text-lg font-black text-slate-100 font-mono" data-testid={`signups-${c.slug}`}>{c.signups.total}</span><span className="block text-[9px] uppercase text-slate-500">sign-ups</span></span>
                <button type="button" onClick={() => remove(c.slug)} aria-label={`Delete ${c.brief.name}`} className="p-2 rounded-lg text-slate-500 hover:text-rose-300 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'ideas' && <MarketingIdeas kit={kit} showToast={showToast} onPlan={(idea: Idea) => { if (!kit) return; setPrefill({ brief: briefFromIdea(idea, kit, new Date().toISOString().slice(0, 10)), ideaId: idea.id, title: idea.title }); setTab('new'); }} />}
      {tab === 'new' && (kit ? <NewCampaign kit={kit} initial={prefill?.brief} fromIdea={prefill ? prefill.title : undefined} onSaved={c => { if (prefill) socialCall(`/ideas/${encodeURIComponent(prefill.ideaId)}`, { method: 'PATCH', body: JSON.stringify({ status: 'used', campaignSlug: c.slug }) }).catch(() => {}); setPrefill(null); loadSaved(); setOpen({ campaign: c, signups: { total: 0, byChannel: {} }, drafts: [] }); showToast('Campaign saved.'); }} /> : <p className="text-xs text-slate-400">Loading the brand kit…</p>)}
      {tab === 'posting' && autopost && <MarketingPosting showToast={showToast} />}
      {tab === 'kit' && (kit ? <KitView kit={kit} showToast={showToast} onOpenBranding={onOpenBranding} onSaved={p => { setKit({ ...kit, profile: p }); showToast('Brand voice saved.'); }} onReload={loadKit} /> : <p className="text-xs text-slate-400">Loading the brand kit…</p>)}
      <label className="flex items-center gap-2 text-[11px] text-slate-500 pt-2"><input type="checkbox" checked={autopost} onChange={e => { setAutopostVisible(e.target.checked); setAutopost(e.target.checked); if (!e.target.checked && tab === 'posting') setTab('campaigns'); }} /> Show auto-posting to Facebook (off: posts are copied and posted by hand)</label>
    </div>
  );
}

function NewCampaign({ kit, initial, fromIdea, onSaved }: { kit: BrandKit; initial?: Partial<CampaignBrief>; fromIdea?: string; onSaved: (c: Campaign) => void }) {
  const nextMonday = useMemo(() => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return d.toISOString().slice(0, 10); }, []);
  const [brief, setBrief] = useState<CampaignBrief>({ name: '', goal: 'signups', audienceId: kit.profile.audiences[0]?.id || '', channels: ['facebook', 'instagram'], startDate: nextMonday, weeks: 2, ...initial });
  const [preview, setPreview] = useState<Campaign | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<CampaignBrief>) => { setBrief(b => ({ ...b, ...patch })); setPreview(null); };
  const features = kit.features.flatMap(g => g.items.map(i => ({ area: g.area, text: i })));

  const run = async (save: boolean) => {
    setBusy(true); setProblem(null);
    try {
      if (save) { const r = await call<{ campaign: Campaign }>('/campaigns', { method: 'POST', body: JSON.stringify({ brief }) }); trackAction('marketing_campaign_saved'); onSaved(r.campaign); }
      else { const r = await call<{ campaign: Campaign }>('/campaigns/preview', { method: 'POST', body: JSON.stringify({ brief }) }); setPreview(r.campaign); }
    } catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className={box}>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><label className={label} htmlFor="mk-name">Campaign name</label>
            <input id="mk-name" className={input} value={brief.name} onChange={e => set({ name: e.target.value })} placeholder="e.g. Get paid before Christmas" /></div>
          <div><label className={label} htmlFor="mk-goal">Goal</label>
            <select id="mk-goal" className={input} value={brief.goal} onChange={e => set({ goal: e.target.value as Goal })}>{Object.entries(GOALS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label className={label} htmlFor="mk-aud">Audience</label>
            <select id="mk-aud" className={`${input} ${fromIdea ? 'border-amber-500/60' : ''}`} value={brief.audienceId} onChange={e => set({ audienceId: e.target.value })}>{kit.profile.audiences.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
          {fromIdea && (
            <div className="sm:col-span-2 text-[11px] bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 text-amber-100" data-testid="confirm-audience">
              <b>Confirm the audience.</b> The idea “{fromIdea}” was given <b>{kit.profile.audiences.find(a => a.id === brief.audienceId)?.name || 'no audience'}</b>; everything in the campaign is written for them.
              {audienceFlags({ title: brief.name, why: brief.notes || '', hook: '', audienceId: brief.audienceId }, kit).map((f, i) => <span key={i} className="block mt-1 text-amber-200">{f}</span>)}
            </div>
          )}
          {brief.goal === 'feature' && (
            <div className="sm:col-span-2"><label className={label} htmlFor="mk-focus">Feature to push</label>
              <select id="mk-focus" className={input} value={brief.focus || ''} onChange={e => set({ focus: e.target.value })}>
                <option value="">Choose a feature</option>
                {features.map((f, i) => <option key={i} value={f.text}>{f.area}: {f.text.length > 90 ? `${f.text.slice(0, 90)}…` : f.text}</option>)}
              </select></div>
          )}
          {brief.goal === 'release' && (
            <div className="sm:col-span-2"><label className={label} htmlFor="mk-rel">Version</label>
              <select id="mk-rel" className={input} value={brief.releaseVersion || ''} onChange={e => set({ releaseVersion: e.target.value })}>
                <option value="">Choose a version</option>
                {kit.releases.map(r => <option key={r.version} value={r.version}>{r.version} ({r.date})</option>)}
              </select></div>
          )}
          <FeaturePicker kit={kit} value={brief.features || []} onChange={ids => set({ features: ids.length ? ids : undefined })} />
          <div className="sm:col-span-2"><span className={label}>Channels</span>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(CHANNELS) as Channel[]).map(c => {
                const on = brief.channels.includes(c);
                return <button key={c} type="button" aria-pressed={on} onClick={() => set({ channels: on ? brief.channels.filter(x => x !== c) : [...brief.channels, c] })}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${on ? 'bg-sky-500 text-slate-950 border-sky-500' : 'border-slate-700 text-slate-300'}`}>{CHANNELS[c].name}</button>;
              })}
            </div></div>
          <div><label className={label} htmlFor="mk-start">Starts</label>
            <TypedDateInput id="mk-start" className={input} value={brief.startDate} onChange={e => set({ startDate: e.target.value })} /></div>
          <div><label className={label} htmlFor="mk-weeks">Weeks</label>
            <input id="mk-weeks" type="number" min={1} max={12} className={input} value={brief.weeks} onChange={e => set({ weeks: Number(e.target.value) })} /></div>
          <div className="sm:col-span-2"><label className={label} htmlFor="mk-offer">Offer (only if it's real and approved)</label>
            <input id="mk-offer" className={input} value={brief.offer || ''} onChange={e => set({ offer: e.target.value || undefined })} placeholder="Leave empty for none" /></div>
          <div className="sm:col-span-2"><label className={label} htmlFor="mk-notes">Notes for the writer (optional)</label>
            <textarea id="mk-notes" rows={2} className={input} value={brief.notes || ''} onChange={e => set({ notes: e.target.value || undefined })} placeholder="e.g. tie it to the end of the tax year" /></div>
        </div>
        {problem && <p className="text-xs text-rose-300">{problem}</p>}
        <div className="flex flex-col sm:flex-row gap-2">
          <button type="button" disabled={busy} onClick={() => run(false)} className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"><Sparkles className="w-3.5 h-3.5" /> Preview the plan</button>
          <button type="button" disabled={busy} onClick={() => run(true)} className="px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"><Check className="w-3.5 h-3.5" /> Save campaign</button>
        </div>
      </div>
      {preview && <CampaignBody campaign={preview} kit={kit} />}
    </div>
  );
}

function CampaignView({ campaign: first, kit, signups, drafts, concepts: firstConcepts, showToast, onBack }: { campaign: Campaign; kit: BrandKit | null; signups?: Saved['signups']; drafts: DraftPost[]; concepts: Record<string, ConceptEdit>; showToast: (m: string) => void; onBack: () => void }) {
  const [campaign, setCampaign] = useState(first);
  const [concepts, setConcepts] = useState(firstConcepts);
  return (
    <div className="space-y-3" data-testid="marketing-campaign">
      <button type="button" onClick={onBack} className="text-xs font-bold text-sky-300 cursor-pointer">‹ All campaigns</button>
      <div className={box}>
        <p className="text-base font-bold text-slate-100">{campaign.brief.name}</p>
        <p className="text-[11px] text-slate-400">{GOALS[campaign.brief.goal]} · {campaign.audience.name} · from {campaign.brief.startDate} for {campaign.brief.weeks} week{campaign.brief.weeks === 1 ? '' : 's'}</p>
        {signups && (
          <div className="flex flex-wrap gap-2">
            <span className="text-xs bg-slate-800 rounded-lg px-2.5 py-1.5"><b className="text-slate-100 font-mono">{signups.total}</b> sign-ups</span>
            {Object.entries(signups.byChannel).map(([c, n]) => <span key={c} className="text-xs bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">{CHANNELS[c as Channel]?.name || c}: <b className="font-mono">{n}</b></span>)}
          </div>
        )}
      </div>
      <CampaignDetails campaign={campaign} kit={kit} onChanged={setCampaign} showToast={showToast} />
      <ConceptList campaign={campaign} concepts={concepts} drafts={drafts} onChanged={r => { setCampaign(r.campaign); setConcepts(r.concepts); }} showToast={showToast} />
      <MarketingDrafts campaign={campaign} initial={drafts} showToast={showToast} assets={kit?.assets} />
      <details className="group">
        <summary className="text-xs font-bold text-slate-300 cursor-pointer py-2">Prompts, posting plan and links (to use Claude, Higgsfield or Canva yourself)</summary>
        <div className="pt-2"><CampaignBody campaign={campaign} kit={kit} /></div>
      </details>
    </div>
  );
}

function CampaignBody({ campaign, kit }: { campaign: Campaign; kit: BrandKit | null }) {
  const kitText = kit ? kitAsText(kit) : '';
  const copyAll = `${campaign.copyPrompt}\n\n${kitText}`;
  return (
    <div className="space-y-3">
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">1. Write the posts</p>
        <p className="text-xs text-slate-400">Paste into Claude. It writes every post's copy, on brand, checked against the rules. The brand kit is included.</p>
        <div className="flex flex-wrap gap-2"><CopyButton text={copyAll} what="copy_prompt" big /></div>
        <pre className="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 rounded-xl p-3 max-h-40 overflow-auto whitespace-pre-wrap">{campaign.copyPrompt.slice(0, 1500)}{campaign.copyPrompt.length > 1500 ? '…' : ''}</pre>
      </div>
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">2. Make the visuals</p>
        <p className="text-xs text-slate-400">Paste into Claude with Higgsfield, Adobe Express or Canva connected, or copy one post's prompt below into the tool directly. Nothing is published until you post it.</p>
        <div className="flex flex-wrap gap-2"><CopyButton text={campaign.creativePrompt} what="creative_prompt" big /></div>
      </div>
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">3. Posting plan ({campaign.posts.length} posts)</p>
        <div className="divide-y divide-slate-800">
          {campaign.posts.map(p => (
            <div key={p.n} className="py-2.5 flex flex-col sm:flex-row sm:items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-xs text-slate-100 font-semibold"><span className="font-mono text-slate-400">{p.date}</span> · {CHANNELS[p.channel].name} {p.format.label} <span className="text-slate-500">({p.format.ratio})</span> · {p.angle}</p>
                <p className="text-[11px] text-slate-400 truncate">{p.feature}</p>
              </div>
              <div className="flex gap-1.5"><CopyButton text={p.visualPrompt} what="visual_prompt" /><CopyButton text={p.link} what="link" /></div>
            </div>
          ))}
        </div>
      </div>
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">Links</p>
        <p className="text-xs text-slate-400">Use these in each channel's posts so sign-ups are counted for this campaign.</p>
        {Object.entries(campaign.links).map(([c, url]) => (
          <div key={c} className="flex items-center gap-2"><span className="text-xs text-slate-300 w-20 shrink-0">{CHANNELS[c as Channel].name}</span><code className="text-[10px] text-slate-400 truncate flex-1">{url}</code><CopyButton text={url} what="link" /></div>
        ))}
      </div>
    </div>
  );
}

function KitView({ kit, onSaved, onReload, showToast, onOpenBranding }: { kit: BrandKit; onSaved: (p: MarketingProfile) => void; onReload: () => void; showToast: (m: string) => void; onOpenBranding?: () => void }) {
  const [sub, setSub] = useState<'voice' | 'features' | 'assets' | 'playbook'>('voice');
  const [p, setP] = useState<MarketingProfile>(kit.profile);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const lines = (v: string[]) => v.join(', ');
  const split = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);
  const save = async () => {
    setBusy(true); setProblem(null);
    try { const r = await call<{ profile: MarketingProfile }>('/profile', { method: 'PUT', body: JSON.stringify({ profile: p }) }); setP(r.profile); onSaved(r.profile); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(kit, null, 2)], { type: 'application/json' }));
    a.download = `${kit.app.id}-brand-kit.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const featureCount = kit.features.reduce((s, g) => s + g.items.length, 0);
  return (
    <div className="space-y-3">
      <div className={box}>
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <p className="text-sm font-bold text-slate-100">What the Marketing Brain knows</p>
          <div className="flex gap-1.5">
            <CopyButton text={kitAsText(kit)} what="kit" big />
            <DownloadSkillButton showToast={showToast} />
            <button type="button" onClick={download} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 text-slate-200 flex items-center gap-1 cursor-pointer"><Download className="w-3.5 h-3.5" /> JSON</button>
            <button type="button" onClick={onReload} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 text-slate-200 flex items-center gap-1 cursor-pointer" aria-label="Refresh"><RefreshCw className="w-3.5 h-3.5" /></button>
          </div>
        </div>
        <p className="text-xs text-slate-400">Read live from the app: branding, {featureCount} done features, {kit.releases.length} recent releases, {kit.plans.length} plans, {kit.help.length} help articles{kit.proof.length ? ` and ${kit.proof.length} proof points` : ' (no usage numbers big enough to quote yet)'}. Change the app and the kit follows.</p>
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg border border-slate-700" style={{ background: kit.brand.primaryColor }} title={`Primary ${kit.brand.primaryColor}`} />
          <span className="w-8 h-8 rounded-lg border border-slate-700" style={{ background: kit.brand.accentColor }} title={`Accent ${kit.brand.accentColor}`} />
          <span className="text-xs text-slate-300 font-mono">{kit.brand.primaryColor} · {kit.brand.accentColor}</span>
        </div>
      </div>
      <div className="flex gap-1 bg-slate-900 border border-slate-800 rounded-xl p-1 w-fit" role="tablist">
        {([['voice', 'Voice and rules'], ['features', 'Features'], ['assets', 'Assets'], ['playbook', 'Playbook']] as const).map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={sub === id} onClick={() => setSub(id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${sub === id ? 'bg-sky-500 text-slate-950' : 'text-slate-300'}`}>{name}</button>
        ))}
      </div>
      {sub === 'features' && <FeaturesTab showToast={showToast} onSaved={onReload} />}
      {sub === 'assets' && <AssetsTab kit={kit} showToast={showToast} onChanged={onReload} onOpenBranding={onOpenBranding} />}
      {sub === 'playbook' && <PlaybookTab showToast={showToast} />}
      {sub === 'voice' && <>
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">Voice, audiences and style</p>
        <div><label className={label} htmlFor="kv-voice">Voice</label><textarea id="kv-voice" rows={3} className={input} value={p.voice} onChange={e => setP({ ...p, voice: e.target.value })} /></div>
        <div><label className={label} htmlFor="kv-style">Visual style</label><textarea id="kv-style" rows={3} className={input} value={p.visualStyle} onChange={e => setP({ ...p, visualStyle: e.target.value })} /></div>
        <div><label className={label} htmlFor="kv-lang">Language notes</label><textarea id="kv-lang" rows={2} className={input} value={p.languageNotes} onChange={e => setP({ ...p, languageNotes: e.target.value })} /></div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className={label} htmlFor="kv-use">Words to use (comma separated)</label><input id="kv-use" className={input} value={lines(p.wordsToUse)} onChange={e => setP({ ...p, wordsToUse: split(e.target.value) })} /></div>
          <div><label className={label} htmlFor="kv-avoid">Words to avoid</label><input id="kv-avoid" className={input} value={lines(p.wordsToAvoid)} onChange={e => setP({ ...p, wordsToAvoid: split(e.target.value) })} /></div>
          <div><label className={label} htmlFor="kv-tags">Hashtags</label><input id="kv-tags" className={input} value={lines(p.hashtags)} onChange={e => setP({ ...p, hashtags: split(e.target.value) })} /></div>
          <div><label className={label} htmlFor="kv-rules">Extra rules (comma separated)</label><input id="kv-rules" className={input} value={lines(p.extraRules)} onChange={e => setP({ ...p, extraRules: split(e.target.value) })} placeholder="e.g. Don't mention competitors" /></div>
        </div>
        <span className={label}>Audiences</span>
        {p.audiences.map((a, i) => (
          <div key={i} className="bg-slate-950 border border-slate-800 rounded-xl p-3 grid sm:grid-cols-2 gap-2">
            <input aria-label="Audience name" className={input} value={a.name} onChange={e => setP({ ...p, audiences: p.audiences.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
            <input aria-label="Who they are" className={input} value={a.who} placeholder="Who they are" onChange={e => setP({ ...p, audiences: p.audiences.map((x, j) => j === i ? { ...x, who: e.target.value } : x) })} />
            <input aria-label="Their problem" className={input} value={a.pain} placeholder="Their problem" onChange={e => setP({ ...p, audiences: p.audiences.map((x, j) => j === i ? { ...x, pain: e.target.value } : x) })} />
            <input aria-label="What we promise" className={input} value={a.promise} placeholder="What the app gives them" onChange={e => setP({ ...p, audiences: p.audiences.map((x, j) => j === i ? { ...x, promise: e.target.value } : x) })} />
            <button type="button" onClick={() => setP({ ...p, audiences: p.audiences.filter((_, j) => j !== i) })} disabled={p.audiences.length <= 1} className="text-[11px] text-rose-300 text-left disabled:opacity-40 cursor-pointer">Remove audience</button>
          </div>
        ))}
        {p.audiences.length < 8 && <button type="button" onClick={() => setP({ ...p, audiences: [...p.audiences, { id: `audience-${Date.now().toString(36)}`, name: 'New audience', who: '', pain: '', promise: '' }] })} className="text-xs font-bold text-sky-300 flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> Add audience</button>}
        {problem && <p className="text-xs text-rose-300">{problem}</p>}
        <button type="button" disabled={busy} onClick={save} className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50">{busy ? 'Saving…' : 'Save brand voice'}</button>
      </div>
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">Rules every campaign follows</p>
        <ul className="list-disc pl-4 space-y-1 text-xs text-slate-300">{kit.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
      </div>
      </>}
    </div>
  );
}
