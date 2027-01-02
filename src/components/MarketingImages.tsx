import React, { useEffect, useState } from 'react';
import { Check, Download, ImagePlus, RotateCcw, Trash2, X } from 'lucide-react';
import { CHANNELS, type Campaign } from '@marketing-core/marketingBrain';
import { IMAGE_STATUS_NAMES, LOGO_CORNERS, LOGO_CORNER_NAMES, MAX_IMAGES_PER_POST, logoPlacement, type ImageRecord, type LogoCorner } from '@marketing-core/marketingImages';
import type { AssetMeta } from '@marketing-core/marketingAssets';
import { socialCall as call } from './MarketingPosting';

// Admin → Marketing → a campaign → Pictures: make a picture for a post from its own brief, then approve it or mark it
// not used. Pictures are drafts until a person approves them; nothing here posts or attaches a picture anywhere.

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3';
const primary = 'px-3 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5';
const quiet = 'px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-100 text-[11px] font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1';

function PictureCard({ image, onChange, onRemove, onBrand, busy }: { key?: React.Key; image: ImageRecord; onChange: (status: ImageRecord['status']) => void; onRemove: () => void; onBrand?: () => void; busy: boolean }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = ''; let live = true;
    fetch(`/api/admin/marketing/images/${image.id}/file`).then(r => r.ok ? r.blob() : Promise.reject()).then(b => { if (live) { url = URL.createObjectURL(b); setSrc(url); } }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [image.id]);
  return (
    <figure className="w-40 space-y-1.5" data-testid={`picture-${image.id}`}>
      <div className={`bg-slate-950 border rounded-xl overflow-hidden ${image.status === 'approved' ? 'border-emerald-500/60' : image.status === 'rejected' ? 'border-slate-800 opacity-50' : 'border-slate-700'}`}>
        {src ? <img src={src} alt={`Picture for post ${image.n}, ${IMAGE_STATUS_NAMES[image.status].toLowerCase()}`} className="w-full h-auto block" /> : <div className="h-32 flex items-center justify-center text-[10px] text-slate-500">Loading…</div>}
      </div>
      <figcaption className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{IMAGE_STATUS_NAMES[image.status]} · {image.aspect}</figcaption>
      <div className="flex flex-wrap gap-1">
        {image.status !== 'approved' && <button type="button" disabled={busy} onClick={() => onChange('approved')} className={quiet}><Check className="w-3 h-3" /> Approve</button>}
        {image.status === 'draft' && <button type="button" disabled={busy} onClick={() => onChange('rejected')} className={quiet}><X className="w-3 h-3" /> Not used</button>}
        {image.status !== 'draft' && <button type="button" disabled={busy} onClick={() => onChange('draft')} className={quiet}><RotateCcw className="w-3 h-3" /> Undo</button>}
        <a href={`/api/admin/marketing/images/${image.id}/file?download=1`} className={quiet} aria-label={`Download picture for post ${image.n}`}><Download className="w-3 h-3" /></a>
        {onBrand && <button type="button" disabled={busy} onClick={onBrand} className={quiet} aria-label={`Save picture for post ${image.n} with the logo`}>+ Logo</button>}
        <button type="button" disabled={busy} onClick={onRemove} className={quiet} aria-label={`Delete picture for post ${image.n}`}><Trash2 className="w-3 h-3" /></button>
      </div>
    </figure>
  );
}

const loadBitmap = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error('A file could not be loaded.'); return createImageBitmap(await r.blob()); };

/** Draws the logo on a copy of the picture in the browser and returns it as PNG. The stored picture is untouched. */
async function pictureWithLogo(image: ImageRecord, logo: AssetMeta, corner: LogoCorner): Promise<Blob> {
  const [pic, mark] = await Promise.all([loadBitmap(`/api/admin/marketing/images/${image.id}/file`), loadBitmap(`/api/public/marketing/assets/${logo.id}?v=${logo.version}`)]);
  const at = logoPlacement(pic.width, pic.height, mark.width, mark.height, corner);
  if (!at) throw new Error('That logo could not be placed.');
  const canvas = document.createElement('canvas'); canvas.width = pic.width; canvas.height = pic.height;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('This browser cannot draw the picture.');
  ctx.drawImage(pic, 0, 0); ctx.drawImage(mark, at.x, at.y, at.w, at.h);
  return new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('The picture could not be saved.')), 'image/png'));
}

/** The logo files a picture can carry: PNGs in the public logo slots. */
export const logoChoices = (assets: AssetMeta[]) => assets.filter(a => a.format === 'png' && a.public && ['logo-horizontal', 'logo-stacked', 'mark', 'wordmark'].includes(a.role));

export default function MarketingImages({ campaign, showToast }: { campaign: Campaign; showToast: (m: string) => void }) {
  const [images, setImages] = useState<ImageRecord[] | null>(null);
  const [busy, setBusy] = useState<number | 'x' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [logos, setLogos] = useState<AssetMeta[]>([]);
  const [logoId, setLogoId] = useState('');
  const [corner, setCorner] = useState<LogoCorner>('bottom-right');
  const base = `/campaigns/${encodeURIComponent(campaign.slug)}`;
  useEffect(() => { call<{ assets: AssetMeta[] }>('/assets').then(r => { const l = logoChoices(r.assets); setLogos(l); setLogoId(l[0]?.id || ''); }).catch(() => undefined); }, []);
  const logo = logos.find(l => l.id === logoId);
  // Saves the copy with the logo as a new draft of the same post: approve it like any picture, then schedule or download it.
  const brand = async (i: ImageRecord) => {
    if (!logo) return; setBusy('x'); setProblem(null);
    try {
      const blob = await pictureWithLogo(i, logo, corner);
      const r = await fetch(`/api/admin/marketing/images/${i.id}/with-logo`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob });
      const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b?.error || 'The picture could not be saved.');
      setImages(list => [...(list || []), b.image]); showToast('Saved a copy with the logo. Approve it to use it.');
    } catch (e: any) { setProblem(e.message || 'The picture could not be made.'); } finally { setBusy(null); }
  };
  useEffect(() => { call<{ images: ImageRecord[] }>(`${base}/images`).then(r => setImages(r.images)).catch(e => setProblem(e.message)); }, [campaign.slug]);

  const make = async (n: number) => {
    setBusy(n); setProblem(null);
    try { const r = await call<{ image: ImageRecord }>(`${base}/posts/${n}/images`, { method: 'POST', body: '{}' }); setImages(list => [...(list || []), r.image]); showToast('Picture made. Look it over, then approve it or mark it not used.'); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(null); }
  };
  const decide = async (id: string, status: ImageRecord['status']) => {
    setBusy('x'); setProblem(null);
    try { const r = await call<{ image: ImageRecord }>(`/images/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); setImages(list => (list || []).map(i => i.id === id ? r.image : i)); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(null); }
  };
  const remove = async (id: string) => {
    setBusy('x'); setProblem(null);
    try { await call(`/images/${id}`, { method: 'DELETE' }); setImages(list => (list || []).filter(i => i.id !== id)); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(null); }
  };

  return (
    <details className="group">
      <summary className="text-xs font-bold text-slate-300 cursor-pointer py-2 flex items-center gap-1.5"><ImagePlus className="w-3.5 h-3.5" /> Pictures{images ? ` (${images.filter(i => i.status === 'approved').length} approved)` : ''}</summary>
      <div className={box} data-testid="campaign-pictures">
        <p className="text-[11px] text-slate-400">A picture is made from the post's own picture brief, with your brand colours and a calm corner for the logo. It never has words or people's faces in it: add the logo and headline yourself. Each picture costs a few cents and counts towards the limits under AI. Up to {MAX_IMAGES_PER_POST} per post.</p>
        {logos.length > 0 && (
          <div className="flex flex-wrap items-end gap-3" data-testid="logo-choice">
            <label className="text-[10px] text-slate-400">Logo for "+ Logo" copies<select aria-label="Logo for copies" value={logoId} onChange={e => setLogoId(e.target.value)} className="block bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-100">{logos.map(l => <option key={l.id} value={l.id}>{l.role.replace('logo-', 'Logo ')} · {l.variant}</option>)}</select></label>
            <label className="text-[10px] text-slate-400">Corner<select aria-label="Logo corner" value={corner} onChange={e => setCorner(e.target.value as LogoCorner)} className="block bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-100">{LOGO_CORNERS.map(c => <option key={c} value={c}>{LOGO_CORNER_NAMES[c]}</option>)}</select></label>
            <span className="text-[10px] text-slate-500">Saves a copy as a new picture to approve. The original is not changed.</span>
          </div>
        )}
        {problem && <p className="text-xs text-rose-300" role="alert">{problem}</p>}
        <div className="divide-y divide-slate-800">
          {campaign.posts.map(p => {
            const mine: ImageRecord[] = (images || []).filter((i: ImageRecord) => i.n === p.n);
            return (
              <div key={p.n} className="py-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="flex-1 min-w-0 text-xs text-slate-100 font-semibold truncate"><span className="font-mono text-slate-400">{p.n}. {p.date}</span> · {CHANNELS[p.channel].name} · {p.format.label} ({p.format.ratio}) · {p.angle}</span>
                  <button type="button" disabled={busy !== null || images === null} onClick={() => make(p.n)} className={primary} aria-label={`Make a picture for post ${p.n}`}><ImagePlus className="w-3.5 h-3.5" /> {busy === p.n ? 'Making…' : 'Make a picture'}</button>
                </div>
                {mine.length > 0 && <div className="flex flex-wrap gap-3">{mine.map(i => <PictureCard key={i.id} image={i} busy={busy !== null} onChange={s => decide(i.id, s)} onRemove={() => remove(i.id)} onBrand={logo ? () => brand(i) : undefined} />)}</div>}
              </div>
            );
          })}
        </div>
      </div>
    </details>
  );
}
