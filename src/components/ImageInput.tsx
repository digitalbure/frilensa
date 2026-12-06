import React, { useEffect, useRef, useState } from 'react';
import { Camera, ClipboardPaste, Link2, Upload, X } from 'lucide-react';

/** A picture input with four ways in: a file, a web link, paste (or drag and drop), and the camera.
 *  It hands back image files; the caller checks, shrinks and uploads them. */
export default function ImageInput({ onPick, fromUrl, busy = false, disabled = false, multiple = true, dark = false, hint }: {
  onPick: (files: Blob[]) => void | Promise<void>;
  /** Fetches a picture from a web address (the server does it; browsers can't read other sites' pictures). */
  fromUrl?: (url: string) => Promise<Blob>;
  busy?: boolean; disabled?: boolean; multiple?: boolean; dark?: boolean; hint?: string;
}) {
  const [mode, setMode] = useState<'none' | 'link' | 'camera'>('none');
  const [link, setLink] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const off = busy || disabled || working;

  const deliver = async (files: Blob[]) => {
    const images = files.filter(f => f.type.startsWith('image/'));
    if (!images.length) { setProblem('That is not a picture.'); return; }
    setProblem(null);
    await onPick(multiple ? images : images.slice(0, 1));
  };
  const addLink = async (raw: string) => {
    if (!fromUrl || !raw.trim()) return;
    setWorking(true); setProblem(null);
    try { await deliver([await fromUrl(raw.trim())]); setLink(''); setMode('none'); }
    catch (err: any) { setProblem(err.message || 'That picture could not be added.'); }
    finally { setWorking(false); }
  };
  const fromClipboardData = async (data: DataTransfer | null) => {
    if (!data) return false;
    const files = Array.from(data.files || []).filter(f => f.type.startsWith('image/'));
    if (files.length) { await deliver(files); return true; }
    const text = data.getData('text/plain').trim();
    if (/^https?:\/\/\S+$/i.test(text) && fromUrl) { await addLink(text); return true; }
    return false;
  };
  const pasteButton = async () => {
    setProblem(null);
    try {
      const items = await (navigator.clipboard as any).read();
      const blobs: Blob[] = [];
      for (const item of items) for (const type of item.types) if (String(type).startsWith('image/')) blobs.push(await item.getType(type));
      if (blobs.length) return void await deliver(blobs);
      const text = (await navigator.clipboard.readText()).trim();
      if (/^https?:\/\//i.test(text)) return void await addLink(text);
      setProblem('Nothing to paste. Copy a picture or a picture link first.');
    } catch { setProblem('Your browser needs a keypress: click this box, then press Ctrl+V (or ⌘V).'); }
  };

  const tone = dark ? 'border-slate-700 text-slate-300 bg-slate-950' : 'border-slate-300 text-slate-600 bg-white';
  const btn = `inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${dark ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'}`;

  return (
    <div className="space-y-2">
      <div
        tabIndex={0}
        aria-label="Add pictures: upload, link, paste or camera"
        onPaste={e => { if (off) return; e.preventDefault(); fromClipboardData(e.clipboardData); }}
        onDragOver={e => { if (!off) e.preventDefault(); }}
        onDrop={e => { if (off) return; e.preventDefault(); fromClipboardData(e.dataTransfer); }}
        className={`rounded-xl border-2 border-dashed p-3 focus:outline-none focus:ring-2 focus:ring-sky-300 ${tone}`}>
        <p className="text-[11px] mb-2">{busy || working ? 'Adding…' : hint || 'Drop pictures here, or choose how to add them.'}</p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btn} disabled={off} onClick={() => fileRef.current?.click()}><Upload className="w-3.5 h-3.5" />Upload</button>
          {fromUrl && <button type="button" className={btn} disabled={off} aria-expanded={mode === 'link'} onClick={() => setMode(mode === 'link' ? 'none' : 'link')}><Link2 className="w-3.5 h-3.5" />Web link</button>}
          <button type="button" className={btn} disabled={off} onClick={pasteButton}><ClipboardPaste className="w-3.5 h-3.5" />Paste</button>
          <button type="button" className={btn} disabled={off} onClick={() => {
            if (navigator.mediaDevices?.getUserMedia && window.matchMedia('(pointer: fine)').matches) setMode('camera'); else captureRef.current?.click();
          }}><Camera className="w-3.5 h-3.5" />Camera</button>
        </div>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple={multiple} className="hidden"
          onChange={e => { const f = Array.from(e.target.files ?? []) as File[]; e.target.value = ''; if (f.length) deliver(f); }} />
        <input ref={captureRef} type="file" accept="image/*" capture="environment" className="hidden"
          onChange={e => { const f = Array.from(e.target.files ?? []) as File[]; e.target.value = ''; if (f.length) deliver(f); }} />
        {mode === 'link' && (
          <form className="flex gap-1.5 mt-2" onSubmit={e => { e.preventDefault(); addLink(link); }}>
            <input type="url" inputMode="url" value={link} onChange={e => setLink(e.target.value)} placeholder="https://example.com/photo.jpg" aria-label="Picture web address"
              className={`min-w-0 flex-1 rounded-lg border py-1.5 px-2 text-xs ${dark ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-800'}`} />
            <button type="submit" disabled={off || !link.trim()} className={btn}>Add</button>
          </form>
        )}
      </div>
      {problem && <p className="text-[11px] text-rose-600" role="alert">{problem}</p>}
      {mode === 'camera' && <CameraSheet onClose={() => setMode('none')} onShot={async b => { setMode('none'); await deliver([b]); }} onFail={() => { setMode('none'); captureRef.current?.click(); }} />}
    </div>
  );
}

/** A live camera on computers; phones use their own camera app through the file input instead. */
function CameraSheet({ onShot, onClose, onFail }: { onShot: (b: Blob) => void; onClose: () => void; onFail: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then(s => {
      if (!live) return s.getTracks().forEach(t => t.stop());
      stream.current = s;
      if (video.current) { video.current.srcObject = s; video.current.play().then(() => setReady(true)).catch(() => {}); }
    }).catch(onFail);
    return () => { live = false; stream.current?.getTracks().forEach(t => t.stop()); };
  }, []);
  const shoot = () => {
    const v = video.current; if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')?.drawImage(v, 0, 0);
    c.toBlob(b => b && onShot(b), 'image/jpeg', 0.9);
  };
  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/70 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Camera" onClick={e => e.stopPropagation()} className="bg-white rounded-2xl p-3 w-full max-w-md space-y-2">
        <video ref={video} playsInline muted className="w-full rounded-xl bg-black aspect-[4/3] object-cover" />
        <div className="flex justify-between gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer inline-flex items-center gap-1"><X className="w-3.5 h-3.5" />Cancel</button>
          <button type="button" onClick={shoot} disabled={!ready} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"><Camera className="w-3.5 h-3.5" />Take photo</button>
        </div>
      </div>
    </div>
  );
}
