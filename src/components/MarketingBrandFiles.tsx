import React, { useEffect, useRef, useState } from 'react';
import { Download, Eye, EyeOff, FileText, Film, Trash2, Upload } from 'lucide-react';
import { ASSET_ROLES, formatBytes, type AssetMeta as StoredAsset } from '@marketing-core/marketingAssets';
import { MAX_PLAYBOOK_CHARS, playbookTokens, type ImportPreview, type Playbook, type PlaybookSection } from '@marketing-core/marketingPlaybook';
import { STARTER_SECTIONS } from '@marketing-core/marketingSkillSeed';
import { appConfirm } from '../lib/appConfirm';
import { trackAction } from '../lib/analytics';
import type { BrandKit } from '@marketing-core/marketingBrain';

// Admin → Marketing → Brand kit → Assets and Playbook, and the "Download skill" button. Server: server/marketingAssets.ts.

/** What the server lists: the stored record plus its public address (empty when admin-only). */
type AssetMeta = StoredAsset & { url: string };

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const input = 'w-full bg-slate-950 border border-slate-700 rounded-xl py-2 px-3 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';
const btn = 'px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 text-slate-200 flex items-center gap-1 cursor-pointer disabled:opacity-50';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/admin/marketing${path}`, { ...init, headers: { ...(init?.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(init?.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `Request failed (${r.status})`);
  return b as T;
}

/** Saves a file the server sends (the browser adds the sign-in to the request, so this can't be a plain link). */
async function saveFromServer(path: string, fallbackName: string) {
  const r = await fetch(`/api/admin/marketing${path}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Request failed (${r.status})`);
  const name = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function DownloadSkillButton({ showToast }: { showToast: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className={btn} data-testid="download-skill"
      onClick={async () => { setBusy(true); try { await saveFromServer('/skill.zip', 'marketing-skill.zip'); trackAction('marketing_skill_download'); showToast('Skill downloaded. Upload it in Claude (Skills) or ChatGPT (Skills → Upload).'); } catch (e: any) { showToast(e.message); } finally { setBusy(false); } }}>
      <Download className="w-3.5 h-3.5" /> {busy ? 'Building…' : 'Download skill'}
    </button>
  );
}

// ---------- Assets ----------

const ACCEPT: Record<string, string> = { svg: '.svg,image/svg+xml', png: '.png,image/png', pdf: '.pdf,application/pdf', eps: '.eps,.ps,application/postscript', mp4: '.mp4,video/mp4', jpg: '.jpg,.jpeg,image/jpeg' };

function Slot({ role, variant, label, formats, assets, onChanged, showToast }: { role: string; variant: string; label: string; formats: string[]; assets: AssetMeta[]; onChanged: () => void; showToast: (m: string) => void } & React.Attributes) {
  const [busy, setBusy] = useState<string | null>(null);
  const refs = useRef<Record<string, HTMLInputElement | null>>({});
  const put = async (format: string, file: File) => {
    setBusy(format);
    try {
      await call(`/assets/${role}/${variant}/${format}`, { method: 'PUT', body: file, headers: { 'Content-Type': 'application/octet-stream' } });
      onChanged(); showToast(`${label} ${format.toUpperCase()} saved.`);
    } catch (e: any) { showToast(e.message); } finally { setBusy(null); if (refs.current[format]) refs.current[format]!.value = ''; }
  };
  const remove = async (a: AssetMeta) => {
    if (!(await appConfirm(`Remove the ${label} ${a.format.toUpperCase()} file?`, { confirmLabel: 'Remove' }))) return;
    try { await call(`/assets/${a.id}`, { method: 'DELETE' }); onChanged(); } catch (e: any) { showToast(e.message); }
  };
  const toggle = async (a: AssetMeta) => {
    try { await call(`/assets/${a.id}`, { method: 'PATCH', body: JSON.stringify({ public: !a.public }) }); onChanged(); } catch (e: any) { showToast(e.message); }
  };
  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5" data-testid={`asset-slot-${role}-${variant}`}>
      <p className="text-xs font-bold text-slate-200">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {formats.map(f => {
          const a = assets.find(x => x.role === role && x.variant === variant && x.format === f);
          return (
            <div key={f} className="flex items-center gap-1 text-[11px]">
              <input ref={el => { refs.current[f] = el; }} type="file" accept={ACCEPT[f]} className="hidden" aria-label={`${label} ${f.toUpperCase()}`} onChange={e => e.target.files?.[0] && put(f, e.target.files[0])} />
              {a ? (
                <span className="flex items-center gap-1 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-2 py-1 text-emerald-200">
                  {f === 'mp4' ? <Film className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                  {a.url ? <a href={a.url} target="_blank" rel="noreferrer" className="font-bold underline">{f.toUpperCase()}</a> : <button type="button" onClick={() => saveFromServer(`/assets/${a.id}/file?download=1`, `${a.id}.${f}`).catch(e => showToast(e.message))} className="font-bold underline cursor-pointer">{f.toUpperCase()}</button>}
                  <span className="text-emerald-300/70">{formatBytes(a.size)}{a.width ? ` · ${a.width}×${a.height}` : ''}</span>
                  <button type="button" title={a.public ? 'Public: anyone with the address can open it. Click to make it admin-only.' : 'Admin-only. Click to make it public.'} aria-label={a.public ? 'Make admin-only' : 'Make public'} onClick={() => toggle(a)} className="cursor-pointer">{a.public ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}</button>
                  <button type="button" disabled={busy === f} onClick={() => refs.current[f]?.click()} className="underline cursor-pointer">{busy === f ? '…' : 'Replace'}</button>
                  <button type="button" aria-label={`Remove ${f.toUpperCase()}`} onClick={() => remove(a)} className="text-rose-300 cursor-pointer"><Trash2 className="w-3 h-3" /></button>
                </span>
              ) : (
                <button type="button" disabled={busy === f} onClick={() => refs.current[f]?.click()} className="flex items-center gap-1 border border-dashed border-slate-600 rounded-lg px-2 py-1 text-slate-400 hover:text-slate-200 cursor-pointer"><Upload className="w-3 h-3" /> {busy === f ? 'Uploading…' : f.toUpperCase()}</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AssetsTab({ kit, showToast, onChanged, onOpenBranding }: { kit: BrandKit; showToast: (m: string) => void; onChanged: () => void; onOpenBranding?: () => void }) {
  const [assets, setAssets] = useState<AssetMeta[] | null>(null);
  const [storage, setStorage] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [otherLabel, setOtherLabel] = useState('');
  const otherRef = useRef<HTMLInputElement>(null);
  const load = () => call<{ assets: AssetMeta[]; storage: boolean }>('/assets').then(r => { setAssets(r.assets); setStorage(r.storage); }).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);
  const changed = () => { load(); onChanged(); };
  if (error) return <p className="text-xs text-rose-300">{error}</p>;
  if (!assets) return <p className="text-xs text-slate-400">Loading…</p>;
  const list = assets;
  const others = list.filter(a => a.role === 'other');
  const addOther = async (file: File) => {
    const ext = file.name.toLowerCase().match(/\.(svg|png|pdf|mp4|jpe?g)$/)?.[1]?.replace('jpeg', 'jpg');
    if (!ext || !otherLabel.trim()) { showToast('Give the file a name and choose an SVG, PNG, JPG, PDF or MP4.'); return; }
    try {
      await call(`/assets/other/new/${ext}?label=${encodeURIComponent(otherLabel.trim())}`, { method: 'PUT', body: file, headers: { 'Content-Type': 'application/octet-stream' } });
      setOtherLabel(''); changed(); showToast('File saved.');
    } catch (e: any) { showToast(e.message); } finally { if (otherRef.current) otherRef.current.value = ''; }
  };
  return (
    <div className="space-y-3" data-testid="marketing-assets">
      {!storage && <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">File storage isn't set up (FILES_BUCKET), so brand files can't be kept yet.</p>}
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">The app's own logo</p>
        <p className="text-xs text-slate-400">Read-only here. The app's main logo, wordmark and icon are set in {onOpenBranding ? <button type="button" onClick={onOpenBranding} className="underline font-bold text-sky-300 cursor-pointer">Admin → Branding</button> : 'Admin → Branding'}, so there is only one copy.</p>
        <div className="flex items-center gap-3">
          {kit.brand.logoUrl ? <img src={kit.brand.logoUrl} alt="App logo" className="w-12 h-12 object-contain rounded-lg bg-slate-950 border border-slate-800" /> : <span className="text-xs text-slate-500">No logo uploaded.</span>}
          {kit.brand.iconUrl && <img src={kit.brand.iconUrl} alt="App icon" className="w-12 h-12 object-contain rounded-lg bg-slate-950 border border-slate-800" />}
        </div>
      </div>
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">Brand files</p>
        <p className="text-xs text-slate-400">Each version can hold SVG, PNG, PDF and EPS. Logos, icons and the profile picture are public (anyone with the address can open them, like the app's logo); the eye icon switches a file between public and admin-only. Claude's prompts name the right file for each post, from the public ones.</p>
        {Object.entries(ASSET_ROLES).filter(([r]) => r !== 'other' && r !== 'logo-reveal').map(([role, def]) => (
          <div key={role} className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{def.label}</p>
            <div className="grid sm:grid-cols-2 gap-1.5">
              {Object.entries(def.variants!).map(([v, l]) => <Slot key={v} role={role} variant={v} label={l} formats={def.formats} assets={list} onChanged={changed} showToast={showToast} />)}
            </div>
          </div>
        ))}
      </div>
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">Logo reveal videos</p>
        <p className="text-xs text-slate-400">MP4, up to {ASSET_ROLES['logo-reveal'].maxMb} MB each. Admin-only unless you make one public (then prompts can name it for video end cards).</p>
        <div className="grid sm:grid-cols-2 gap-1.5">
          {Object.entries(ASSET_ROLES['logo-reveal'].variants!).map(([v, l]) => <Slot key={v} role="logo-reveal" variant={v} label={l} formats={['mp4']} assets={list} onChanged={changed} showToast={showToast} />)}
        </div>
      </div>
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">Other files</p>
        <p className="text-xs text-slate-400">For example the brand bible PDF. Admin-only unless you make it public.</p>
        {others.map(a => <Slot key={a.id} role="other" variant={a.variant} label={a.label || a.variant} formats={[a.format]} assets={list} onChanged={changed} showToast={showToast} />)}
        <div className="flex flex-wrap gap-2">
          <input aria-label="Name for the file" className={`${input} sm:max-w-xs`} placeholder="Name, e.g. Brand bible" value={otherLabel} onChange={e => setOtherLabel(e.target.value)} />
          <input ref={otherRef} type="file" accept=".svg,.png,.jpg,.jpeg,.pdf,.mp4" aria-label="Choose a file" className="hidden" onChange={e => e.target.files?.[0] && addOther(e.target.files[0])} />
          <button type="button" onClick={() => otherRef.current?.click()} className={btn}><Upload className="w-3.5 h-3.5" /> Add a file</button>
        </div>
      </div>
    </div>
  );
}

// ---------- Playbook ----------

export function PlaybookTab({ showToast }: { showToast: (m: string) => void }) {
  const [playbook, setPlaybook] = useState<Playbook | null>(null);
  const [history, setHistory] = useState<{ savedAt: string; sections: number; titles: string[] }[]>([]);
  const [draft, setDraft] = useState<PlaybookSection[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const apply = (r: { playbook: Playbook; history: typeof history }) => { setPlaybook(r.playbook); setDraft(r.playbook.sections); setHistory(r.history); };
  useEffect(() => { call<{ playbook: Playbook; history: typeof history }>('/playbook').then(apply).catch(e => setError(e.message)); }, []);
  if (error) return <p className="text-xs text-rose-300">{error}</p>;
  if (!playbook) return <p className="text-xs text-slate-400">Loading…</p>;
  const dirty = JSON.stringify(draft.map(s => [s.id, s.title, s.body])) !== JSON.stringify(playbook.sections.map(s => [s.id, s.title, s.body]));
  const tokens = playbookTokens({ sections: draft });
  const chars = draft.reduce((n, s) => n + s.body.length, 0);
  const save = async (sections = draft) => {
    setBusy(true); setError(null);
    try { apply(await call('/playbook', { method: 'PUT', body: JSON.stringify({ sections }) })); showToast('Playbook saved.'); trackAction('marketing_playbook_save'); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const importZip = async (file: File) => {
    setBusy(true); setError(null);
    try { const r = await call<{ preview: ImportPreview }>('/playbook/import', { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' } }); setPreview(r.preview); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const confirmImport = async () => {
    if (!preview) return;
    const incoming = preview.sections.map(s => ({ id: s.id, title: s.title, body: s.body, updatedAt: '', updatedBy: '' }));
    // Imported sections replace same-named ones and the rest stay.
    const merged = [...draft.filter(d => !incoming.some(i => i.id === d.id)), ...incoming];
    setPreview(null); await save(merged);
  };
  const set = (i: number, patch: Partial<PlaybookSection>) => setDraft(d => d.map((s, j) => j === i ? { ...s, ...patch } : s));
  return (
    <div className="space-y-3" data-testid="marketing-playbook">
      <div className={box}>
        <p className="text-sm font-bold text-slate-100">Marketing playbook</p>
        <p className="text-xs text-slate-400">Guidance Claude follows when it drafts posts, suggests ideas and improves concepts, and that goes into the downloadable skill. Where it disagrees with the brand kit about features, plans, prices or proof, the kit wins. About {tokens.toLocaleString('en-US')} tokens ({chars.toLocaleString('en-US')} of {MAX_PLAYBOOK_CHARS.toLocaleString('en-US')} characters); it is added to the cached prompt, so keep it short enough to read.</p>
        <div className="flex flex-wrap gap-1.5">
          <input ref={fileRef} type="file" accept=".zip,application/zip" aria-label="Choose a skill zip" className="hidden" onChange={e => e.target.files?.[0] && importZip(e.target.files[0])} />
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={btn}><Upload className="w-3.5 h-3.5" /> Import skill</button>
          {!draft.length && <button type="button" disabled={busy} onClick={() => save(STARTER_SECTIONS.map(s => ({ ...s, updatedAt: '', updatedBy: '' })))} className={btn}>Start from the starter playbook</button>}
          <button type="button" onClick={() => setDraft(d => [...d, { id: `custom-${Date.now().toString(36)}`, title: 'New section', body: '', updatedAt: '', updatedBy: '' }])} className={btn}>Add a section</button>
        </div>
        {preview && (
          <div className="bg-slate-950 border border-sky-500/40 rounded-xl p-3 space-y-2" data-testid="playbook-preview">
            <p className="text-xs font-bold text-sky-200">Import "{preview.skillName}": these sections will be added or replaced</p>
            <ul className="text-xs text-slate-300 list-disc pl-4">{preview.sections.map(s => <li key={s.id}>{s.title} <span className="text-slate-500">(from {s.from}, {s.body.length.toLocaleString('en-US')} characters)</span></li>)}</ul>
            {preview.skipped.length > 0 && <details className="text-[11px] text-slate-400"><summary className="cursor-pointer">{preview.skipped.length} file{preview.skipped.length === 1 ? '' : 's'} left out</summary><ul className="list-disc pl-4 mt-1">{preview.skipped.map((s, i) => <li key={i}>{s.path}: {s.reason}</li>)}</ul></details>}
            <div className="flex gap-2"><button type="button" disabled={busy} onClick={confirmImport} className="px-3 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer">Import these</button><button type="button" onClick={() => setPreview(null)} className={btn}>Cancel</button></div>
          </div>
        )}
      </div>
      {draft.map((s, i) => (
        <div key={s.id} className={box} data-testid={`playbook-section-${s.id}`}>
          <div className="flex gap-2">
            <input aria-label="Section title" className={input} value={s.title} onChange={e => set(i, { title: e.target.value })} />
            <button type="button" aria-label={`Remove ${s.title}`} onClick={async () => { if (await appConfirm(`Remove the "${s.title}" section?`, { confirmLabel: 'Remove' })) setDraft(d => d.filter((_, j) => j !== i)); }} className="text-rose-300 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
          </div>
          <textarea aria-label={`${s.title} text (Markdown)`} rows={8} className={`${input} font-mono`} value={s.body} onChange={e => set(i, { body: e.target.value })} />
          {s.updatedAt && <p className="text-[10px] text-slate-500">Last changed {s.updatedAt.slice(0, 10)}{s.updatedBy ? ` by ${s.updatedBy}` : ''}</p>}
        </div>
      ))}
      {error && <p className="text-xs text-rose-300">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !dirty} onClick={() => save()} className="px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50">{busy ? 'Saving…' : 'Save playbook'}</button>
        {dirty && <button type="button" onClick={() => setDraft(playbook.sections)} className={btn}>Discard changes</button>}
      </div>
      {history.length > 0 && (
        <div className={box}>
          <p className="text-sm font-bold text-slate-100">Earlier versions</p>
          {history.map((h, i) => (
            <div key={i} className="flex items-center justify-between gap-2 text-xs text-slate-300">
              <span>{h.savedAt.slice(0, 16).replace('T', ' ')} · {h.sections} sections ({h.titles.slice(0, 4).join(', ')}{h.titles.length > 4 ? '…' : ''})</span>
              <button type="button" disabled={busy} className={btn} onClick={async () => { if (!(await appConfirm('Restore this version? The current playbook is kept as an earlier version.', { confirmLabel: 'Restore' }))) return; try { apply(await call('/playbook/restore', { method: 'POST', body: JSON.stringify({ index: i }) })); showToast('Version restored.'); } catch (e: any) { showToast(e.message); } }}>Restore</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
