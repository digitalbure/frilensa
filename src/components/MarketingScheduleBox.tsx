import React, { useEffect, useState } from 'react';
import TypedDateInput from './TypedDateInput';
import { CalendarClock, ExternalLink, Pause, Play, Send, X } from 'lucide-react';
import type { DraftPost, PlannedPost } from '@marketing-core/marketingBrain';
import { POSTABLE, fijiParts, type ScheduledPost } from '../lib/marketingSchedule';
import { trackAction } from '../lib/analytics';
import { socialCall } from './MarketingPosting';
import { appConfirm } from '../lib/appConfirm';
import type { ImageRecord } from '@marketing-core/marketingImages';

// The schedule for one approved post (Marketing Brain stage 3): a Fiji date and time, an optional picture
// address, and the controls to pause, cancel or post it now. Only Facebook posts can be sent from Frilensa.

/** Auto-posting is parked for now: its screens stay hidden until an admin shows them (per browser). */
export const autopostVisible = () => { try { return localStorage.getItem('frilensa.marketing.autopost') === '1'; } catch { return false; } };
export const setAutopostVisible = (on: boolean) => { try { on ? localStorage.setItem('frilensa.marketing.autopost', '1') : localStorage.removeItem('frilensa.marketing.autopost'); } catch { /* per-browser convenience only */ } };

const input = 'bg-slate-950 border border-slate-700 rounded-lg py-1.5 px-2 text-sm sm:text-xs text-slate-100 focus:outline-none focus:border-sky-500';
const LABEL: Record<ScheduledPost['status'], { text: string; cls: string }> = {
  scheduled: { text: 'Scheduled', cls: 'text-sky-300' }, paused: { text: 'Paused', cls: 'text-slate-300' }, posting: { text: 'Sending…', cls: 'text-sky-300' },
  posted: { text: 'Posted', cls: 'text-emerald-300' }, failed: { text: 'Failed', cls: 'text-rose-300' }, held: { text: 'Held', cls: 'text-amber-300' }, cancelled: { text: 'Cancelled', cls: 'text-slate-400' }
};
const when = (iso: string) => { const p = fijiParts(new Date(iso)); return `${p.date} ${p.time} Fiji`; };

export default function ScheduleBox({ slug, draft, planned, item, postingOn, onItem, showToast }: {
  slug: string; draft: DraftPost; planned: PlannedPost; item?: ScheduledPost; postingOn: boolean; onItem: (i: ScheduledPost) => void; showToast: (m: string) => void;
}) {
  const [date, setDate] = useState(item ? fijiParts(new Date(item.scheduledFor)).date : planned.date);
  const [time, setTime] = useState(item ? fijiParts(new Date(item.scheduledFor)).time : '12:00');
  const [image, setImage] = useState(item?.imageUrl || '');
  const [pictureId, setPictureId] = useState(item?.pictureId || '');
  const [pictures, setPictures] = useState<ImageRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const eligible = POSTABLE.includes(planned.channel) && draft.status === 'approved';
  // Approved pictures made for this post (Pictures section of the campaign).
  useEffect(() => {
    if (!eligible) return;
    socialCall<{ images: ImageRecord[] }>(`/campaigns/${encodeURIComponent(slug)}/images`).then(r => setPictures(r.images.filter(i => i.n === planned.n && i.status === 'approved'))).catch(() => undefined);
  }, [slug, planned.n, eligible]);
  if (!POSTABLE.includes(planned.channel) || draft.status !== 'approved') return null;

  const base = `/campaigns/${encodeURIComponent(slug)}/schedule/${planned.n}`;
  const run = async (fn: () => Promise<{ item: ScheduledPost }>, done?: string) => {
    setBusy(true); setProblem(null);
    try { onItem((await fn()).item); if (done) showToast(done); } catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  const schedule = () => run(() => socialCall(base, { method: 'PUT', body: JSON.stringify({ date, time, ...(pictureId ? { pictureId } : { imageUrl: image }) }) }), 'Scheduled.').then(() => trackAction('marketing_post_scheduled'));
  const action = (a: string, body: object = {}) => run(() => socialCall(`${base}/${a}`, { method: 'POST', body: JSON.stringify(body) }));
  const postNow = async () => { if ((await appConfirm('Post this to the Facebook Page right now?'))) action('post-now', { confirm: true }).then(() => trackAction('marketing_post_now')); };
  const status = item ? LABEL[item.status] : null;
  const locked = item?.status === 'posted' || item?.status === 'posting';

  return (
    <div className="border border-slate-800 rounded-xl p-2.5 space-y-2 bg-slate-900/60" data-testid={`schedule-${planned.n}`}>
      <p className="text-[11px] font-bold text-slate-200 flex flex-wrap items-center gap-1.5"><CalendarClock className="w-3.5 h-3.5 text-sky-300" /> Facebook
        {status && <span className={status.cls}>· {status.text}{item!.status === 'scheduled' || item!.status === 'paused' ? ` for ${when(item!.scheduledFor)}` : item!.postedAt ? ` ${when(item!.postedAt)}` : ''}</span>}
        {item?.postUrl && <a href={item.postUrl} target="_blank" rel="noreferrer" className="text-sky-300 flex items-center gap-0.5">View <ExternalLink className="w-3 h-3" /></a>}
      </p>
      {item && (item.lastError || item.heldReason) && item.status !== 'posted' && <p className="text-[11px] text-amber-200">{item.heldReason || item.lastError}</p>}
      {!locked && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[10px] text-slate-400">Date (Fiji)<TypedDateInput aria-label={`Post ${planned.n} date`} className={`${input} block`} value={date} onChange={e => setDate(e.target.value)} /></label>
          <label className="text-[10px] text-slate-400">Time<input aria-label={`Post ${planned.n} time`} type="time" className={`${input} block`} value={time} onChange={e => setTime(e.target.value)} /></label>
          {(pictures.length > 0 || pictureId) && (
            <label className="text-[10px] text-slate-400">Picture from Frilensa
              <select aria-label={`Post ${planned.n} Frilensa picture`} className={`${input} block`} value={pictureId} onChange={e => { setPictureId(e.target.value); if (e.target.value) setImage(''); }}>
                <option value="">None</option>
                {pictureId && !pictures.some(p => p.id === pictureId) && <option value={pictureId}>Chosen picture</option>}
                {pictures.map((p, i) => <option key={p.id} value={p.id}>Approved picture {i + 1} ({p.aspect})</option>)}
              </select></label>
          )}
          {!pictureId && <label className="text-[10px] text-slate-400 flex-1 min-w-[10rem]">Picture address (optional, https)<input aria-label={`Post ${planned.n} picture`} className={`${input} block w-full`} value={image} onChange={e => setImage(e.target.value)} placeholder="https://…" /></label>}
        </div>
      )}
      {!locked && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" disabled={busy} onClick={schedule} className="px-3 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50">{item && item.status !== 'cancelled' ? 'Reschedule' : 'Schedule'}</button>
          {item?.status === 'scheduled' && <button type="button" disabled={busy} onClick={() => action('pause')} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer"><Pause className="w-3.5 h-3.5" /> Pause</button>}
          {item?.status === 'paused' && <button type="button" disabled={busy} onClick={() => action('resume')} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer"><Play className="w-3.5 h-3.5" /> Resume</button>}
          {item && ['scheduled', 'paused', 'held', 'failed'].includes(item.status) && <button type="button" disabled={busy} onClick={() => action('cancel')} className="px-3 py-2 rounded-lg bg-slate-800 text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" /> Cancel</button>}
          {item && ['scheduled', 'paused', 'held', 'failed'].includes(item.status) && <button type="button" disabled={busy || !postingOn} title={postingOn ? '' : 'Turn posting on in the Posting tab first'} onClick={postNow} className="px-3 py-2 rounded-lg bg-slate-800 text-emerald-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"><Send className="w-3.5 h-3.5" /> Post now</button>}
        </div>
      )}
      {!postingOn && item?.status === 'scheduled' && <p className="text-[11px] text-slate-400">Posting is off, so this won't go out until you turn it on in the Posting tab.</p>}
      {problem && <p className="text-[11px] text-rose-300">{problem}</p>}
    </div>
  );
}
