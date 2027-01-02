import React, { useEffect, useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Copy, Folder as FolderIcon, FolderPlus, Megaphone, Plus, Search, Trash2 } from 'lucide-react';
import { CHANNELS, GOALS, type CampaignBrief } from '@marketing-core/marketingBrain';
import {
  NO_FOLDER, STATUSES, STATUS_NAMES, allTags, effectiveStatus, filterCampaigns, folderCounts, folderOrder, folderPath, sortCampaigns,
  type BulkAction, type Folder, type OrgFilter, type OrgRow, type OrgSort
} from '@marketing-core/marketingOrganise';
import { appConfirm } from '../lib/appConfirm';

// Admin → Marketing → Campaigns: folders, working status, tags, search, archive, duplicate and bulk changes.
// Everything here is organisation only; plans, copy and schedules are untouched (see server/marketingOrganise.ts).

export type SavedCampaign = OrgRow & { brief: CampaignBrief; createdBy: string; signups: { total: number; byChannel: Record<string, number> } };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/admin/marketing${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as T;
}

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2';
const field = 'bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-100';
const STATUS_STYLE: Record<string, string> = { idea: 'bg-slate-800 text-slate-300', planned: 'bg-sky-500/15 text-sky-300', in_progress: 'bg-amber-500/15 text-amber-300', live: 'bg-emerald-500/15 text-emerald-300', done: 'bg-slate-800 text-slate-400' };

export default function MarketingCampaigns({ saved, setSaved, reload, onOpen, onNew, showToast }: {
  saved: SavedCampaign[] | null; setSaved: (f: (l: SavedCampaign[] | null) => SavedCampaign[] | null) => void; reload: () => Promise<unknown>;
  onOpen: (slug: string) => void; onNew: () => void; showToast: (m: string) => void;
}) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [filter, setFilter] = useState<OrgFilter>({ archived: 'active' });
  const [sort, setSort] = useState<OrgSort>('newest');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const loadFolders = () => call<{ folders: Folder[] }>('/folders').then(r => setFolders(r.folders)).catch(e => showToast(e.message));
  useEffect(() => { loadFolders(); }, []);

  const rows = saved || [];
  const shown = useMemo(() => sortCampaigns(filterCampaigns(rows, filter, folders), sort) as SavedCampaign[], [rows, filter, folders, sort]);
  const counts = useMemo(() => folderCounts(rows, folders), [rows, folders]);
  const tags = useMemo(() => allTags(rows), [rows]);
  const ordered = useMemo(() => folderOrder(folders), [folders]);
  const archivedCount = rows.filter(r => r.archivedAt).length;
  const set = (p: Partial<OrgFilter>) => { setFilter(f => ({ ...f, ...p })); setPicked(new Set()); };

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) showToast(ok); await reload(); } catch (e: any) { showToast(e.message); } finally { setBusy(false); }
  };
  const one = (slug: string, action: 'archive' | 'unarchive' | 'duplicate', ok: string) => run(() => call(`/campaigns/${encodeURIComponent(slug)}/${action}`, { method: 'POST', body: '{}' }), ok);
  const organise = (slug: string, body: Record<string, unknown>) => run(() => call(`/campaigns/${encodeURIComponent(slug)}/organise`, { method: 'PATCH', body: JSON.stringify(body) }));
  const bulk = (action: BulkAction, extra: Record<string, unknown> = {}) => run(async () => {
    const r = await call<{ done: string[]; skipped: { slug: string; reason: string }[] }>('/campaigns/bulk', { method: 'POST', body: JSON.stringify({ slugs: [...picked], action, ...extra }) });
    setPicked(new Set(r.skipped.map(s => s.slug)));
    showToast(r.skipped.length ? `${r.done.length} done, ${r.skipped.length} skipped: ${r.skipped[0].reason}` : `${r.done.length} updated.`);
  });

  const newFolder = async (parentId?: string) => {
    const name = window.prompt(parentId ? 'Name of the folder inside this one' : 'Name of the new folder');
    if (!name) return;
    await run(() => call('/folders', { method: 'POST', body: JSON.stringify({ name, parentId }) }).then(loadFolders), 'Folder made.');
  };
  const renameFolder = async (f: Folder) => {
    const name = window.prompt('New name', f.name);
    if (!name || name === f.name) return;
    await run(() => call(`/folders/${f.id}`, { method: 'PATCH', body: JSON.stringify({ name }) }).then(loadFolders));
  };
  const removeFolder = async (f: Folder) => {
    if (!(await appConfirm(`Delete the folder "${f.name}"? Its campaigns are kept and become unfiled.`))) return;
    await run(() => call(`/folders/${f.id}`, { method: 'DELETE' }).then(loadFolders), 'Folder deleted.');
  };

  const allPicked = shown.length > 0 && shown.every(r => picked.has(r.slug));
  const current = filter.folder && filter.folder !== NO_FOLDER ? folders.find(f => f.id === filter.folder) : undefined;

  return (
    <div className="grid gap-4 md:grid-cols-[13rem_1fr]" data-testid="marketing-campaigns">
      <aside className="space-y-1 text-xs" aria-label="Folders">
        {([['', 'All campaigns'], [NO_FOLDER, 'Not in a folder']] as const).map(([id, name]) => (
          <button key={id || 'all'} type="button" onClick={() => set({ folder: id })} className={`w-full flex justify-between px-2.5 py-2 rounded-lg cursor-pointer ${(filter.folder || '') === id ? 'bg-sky-500 text-slate-950 font-bold' : 'text-slate-300 hover:bg-slate-800'}`}><span>{name}</span><span className="font-mono">{counts[id] ?? 0}</span></button>
        ))}
        {ordered.map(f => (
          <button key={f.id} type="button" onClick={() => set({ folder: f.id })} className={`w-full flex items-center justify-between gap-2 py-2 rounded-lg cursor-pointer ${f.parentId ? 'pl-6 pr-2.5' : 'px-2.5'} ${filter.folder === f.id ? 'bg-sky-500 text-slate-950 font-bold' : 'text-slate-300 hover:bg-slate-800'}`}><span className="flex items-center gap-1.5 min-w-0"><FolderIcon className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{f.name}</span></span><span className="font-mono">{counts[f.id] ?? 0}</span></button>
        ))}
        <button type="button" onClick={() => newFolder()} className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-slate-400 hover:text-slate-200 cursor-pointer"><FolderPlus className="w-3.5 h-3.5" /> New folder</button>
        <button type="button" onClick={() => set({ archived: filter.archived === 'archived' ? 'active' : 'archived' })} className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg cursor-pointer ${filter.archived === 'archived' ? 'bg-slate-700 text-slate-100 font-bold' : 'text-slate-400 hover:bg-slate-800'}`}><span className="flex items-center gap-1.5"><Archive className="w-3.5 h-3.5" /> Archive</span><span className="font-mono">{archivedCount}</span></button>
      </aside>

      <div className="space-y-2 min-w-0">
        <div className="flex flex-wrap gap-2">
          <label className="relative flex-1 min-w-[10rem]"><Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" /><input aria-label="Search campaigns" placeholder="Search name, notes, tag or folder" value={filter.query || ''} onChange={e => set({ query: e.target.value })} className={`${field} w-full pl-8`} /></label>
          <select aria-label="Status" value={filter.status || ''} onChange={e => set({ status: e.target.value as any })} className={field}><option value="">Any status</option>{STATUSES.map(s => <option key={s} value={s}>{STATUS_NAMES[s]}</option>)}</select>
          <select aria-label="Channel" value={filter.channel || ''} onChange={e => set({ channel: e.target.value })} className={field}><option value="">Any channel</option>{Object.entries(CHANNELS).map(([id, c]) => <option key={id} value={id}>{c.name}</option>)}</select>
          {tags.length > 0 && <select aria-label="Tag" value={filter.tag || ''} onChange={e => set({ tag: e.target.value })} className={field}><option value="">Any tag</option>{tags.map(t => <option key={t} value={t}>{t}</option>)}</select>}
          <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value as OrgSort)} className={field}><option value="newest">Newest</option><option value="start">Start date</option><option value="name">Name</option><option value="signups">Sign-ups</option></select>
        </div>
        {current && (
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <span>{folderPath(folders, current.id)}</span>
            <button type="button" onClick={() => renameFolder(current)} className="underline cursor-pointer">Rename</button>
            {!current.parentId && <button type="button" onClick={() => newFolder(current.id)} className="underline cursor-pointer">New folder inside</button>}
            <button type="button" onClick={() => removeFolder(current)} className="underline text-rose-300 cursor-pointer">Delete folder</button>
          </div>
        )}

        {picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-800 rounded-xl px-3 py-2 text-xs" data-testid="bulk-bar">
            <b>{picked.size} chosen</b>
            <select aria-label="Move to folder" value="" disabled={busy} onChange={e => { if (e.target.value) bulk('move', { folderId: e.target.value === NO_FOLDER ? null : e.target.value }); }} className={field}><option value="">Move to…</option><option value={NO_FOLDER}>No folder</option>{ordered.map(f => <option key={f.id} value={f.id}>{folderPath(folders, f.id)}</option>)}</select>
            <select aria-label="Set status" value="" disabled={busy} onChange={e => { if (e.target.value) bulk('status', { status: e.target.value }); }} className={field}><option value="">Set status…</option>{STATUSES.map(s => <option key={s} value={s}>{STATUS_NAMES[s]}</option>)}</select>
            <button type="button" disabled={busy} onClick={() => { const t = window.prompt('Tag to add'); if (t) bulk('tag', { tag: t }); }} className="px-2.5 py-1.5 rounded-lg bg-slate-700 cursor-pointer">Add tag</button>
            {filter.archived === 'archived'
              ? <button type="button" disabled={busy} onClick={() => bulk('unarchive')} className="px-2.5 py-1.5 rounded-lg bg-slate-700 cursor-pointer">Restore</button>
              : <button type="button" disabled={busy} onClick={() => bulk('archive')} className="px-2.5 py-1.5 rounded-lg bg-slate-700 cursor-pointer">Archive</button>}
            <button type="button" onClick={() => setPicked(new Set())} className="ml-auto underline cursor-pointer">Clear</button>
          </div>
        )}

        {!saved && <p className="text-xs text-slate-400">Loading…</p>}
        {saved && !rows.length && (
          <div className={box}>
            <p className="text-sm text-slate-200 font-semibold flex items-center gap-2"><Megaphone className="w-4 h-4 text-sky-300" /> No campaigns yet</p>
            <p className="text-xs text-slate-400">Plan one: pick a goal, an audience and the channels, and get a posting plan with copy and design prompts on brand.</p>
            <button type="button" onClick={onNew} className="px-3 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Plus className="w-3.5 h-3.5" /> New campaign</button>
          </div>
        )}
        {saved && rows.length > 0 && !shown.length && <p className="text-xs text-slate-400 py-6 text-center">Nothing matches. {filter.archived === 'active' && archivedCount > 0 ? 'Archived campaigns are in the Archive.' : ''}</p>}
        {shown.length > 0 && <label className="flex items-center gap-2 text-[11px] text-slate-500"><input type="checkbox" checked={allPicked} onChange={e => setPicked(e.target.checked ? new Set(shown.map(r => r.slug)) : new Set())} /> Choose all {shown.length}</label>}

        {shown.map(c => {
          const status = effectiveStatus(c);
          return (
            <div key={c.slug} data-testid={`campaign-${c.slug}`} className={`bg-slate-900 border rounded-2xl p-3.5 flex gap-3 ${picked.has(c.slug) ? 'border-sky-500' : 'border-slate-800'} ${c.archivedAt ? 'opacity-70' : ''}`}>
              <input type="checkbox" aria-label={`Choose ${c.brief.name}`} checked={picked.has(c.slug)} onChange={e => setPicked(p => { const n = new Set(p); e.target.checked ? n.add(c.slug) : n.delete(c.slug); return n; })} className="mt-1" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <button type="button" onClick={() => onOpen(c.slug)} className="block text-left cursor-pointer">
                  <span className="block text-sm font-semibold text-slate-100">{c.brief.name}</span>
                  <span className="block text-[11px] text-slate-400">{GOALS[c.brief.goal as keyof typeof GOALS]} · from {c.brief.startDate} for {c.brief.weeks} week{c.brief.weeks === 1 ? '' : 's'} · {c.brief.channels.map(ch => CHANNELS[ch as keyof typeof CHANNELS]?.name || ch).join(', ')}</span>
                </button>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <select aria-label={`Status of ${c.brief.name}`} value={status} disabled={busy} onChange={e => organise(c.slug, { status: e.target.value })} className={`rounded-full px-2 py-0.5 font-bold cursor-pointer border-0 ${STATUS_STYLE[status]}`}>{STATUSES.map(s => <option key={s} value={s}>{STATUS_NAMES[s]}</option>)}</select>
                  <select aria-label={`Folder of ${c.brief.name}`} value={c.folderId && folders.some(f => f.id === c.folderId) ? c.folderId : ''} disabled={busy} onChange={e => organise(c.slug, { folderId: e.target.value || null })} className="rounded-full px-2 py-0.5 bg-slate-800 text-slate-300 cursor-pointer border-0"><option value="">No folder</option>{ordered.map(f => <option key={f.id} value={f.id}>{folderPath(folders, f.id)}</option>)}</select>
                  {(c.tags || []).map(t => <button key={t} type="button" onClick={() => set({ tag: t })} className="rounded-full px-2 py-0.5 bg-slate-800 text-slate-400 cursor-pointer">#{t}</button>)}
                  <button type="button" onClick={() => { const v = window.prompt('Tags, separated by commas', (c.tags || []).join(', ')); if (v !== null) organise(c.slug, { tags: v }); }} className="text-slate-500 underline cursor-pointer">Tags</button>
                  {c.archivedAt && <span className="text-slate-500">Archived {c.archivedAt.slice(0, 10)}</span>}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-center"><span className="block text-lg font-black text-slate-100 font-mono" data-testid={`signups-${c.slug}`}>{c.signups.total}</span><span className="block text-[9px] uppercase text-slate-500">sign-ups</span></span>
                <button type="button" disabled={busy} onClick={() => { const d = window.prompt('Start date for the copy (YYYY-MM-DD)', c.brief.startDate); if (d) run(() => call(`/campaigns/${encodeURIComponent(c.slug)}/duplicate`, { method: 'POST', body: JSON.stringify({ startDate: d }) }), 'Copy made. Change its name and details when you open it.'); }} aria-label={`Duplicate ${c.brief.name}`} title="Use as a template" className="p-2 rounded-lg text-slate-500 hover:text-slate-200 cursor-pointer"><Copy className="w-4 h-4" /></button>
                {c.archivedAt
                  ? <button type="button" disabled={busy} onClick={() => one(c.slug, 'unarchive', 'Restored.')} aria-label={`Restore ${c.brief.name}`} title="Restore" className="p-2 rounded-lg text-slate-500 hover:text-slate-200 cursor-pointer"><ArchiveRestore className="w-4 h-4" /></button>
                  : <button type="button" disabled={busy} onClick={() => one(c.slug, 'archive', 'Archived. Find it in the Archive.')} aria-label={`Archive ${c.brief.name}`} title="Archive" className="p-2 rounded-lg text-slate-500 hover:text-slate-200 cursor-pointer"><Archive className="w-4 h-4" /></button>}
                <button type="button" onClick={async () => { if (await appConfirm('Delete this campaign for good? Its links keep working, but its results disappear from here. Archive it instead to keep it.')) run(async () => { await call(`/campaigns/${encodeURIComponent(c.slug)}`, { method: 'DELETE' }); setSaved(l => (l || []).filter(x => x.slug !== c.slug)); }); }} aria-label={`Delete ${c.brief.name}`} className="p-2 rounded-lg text-slate-500 hover:text-rose-300 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
