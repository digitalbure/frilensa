// Marketing Brain stage 3: the schedule for approved posts. Pure rules (no database, no network) so they can be
// tested: who may be scheduled, when a post is due, what happens when sending fails, and the Facebook request.
// The server (server/marketingPosting.ts) stores the items and sends them; nothing here talks to Facebook.

import type { DraftPost, PlannedPost, Channel } from '@marketing-core/marketingBrain';
import { PACK_TIME_ZONE } from './countryPack';

/** Channels Frilensa can post to itself. Others still use "Copy approved posts". */
export const POSTABLE: Channel[] = ['facebook'];

export type ScheduleStatus = 'scheduled' | 'paused' | 'posting' | 'posted' | 'failed' | 'held' | 'cancelled';

export interface ScheduledPost {
  id: string;
  slug: string;
  n: number;
  channel: Channel;
  campaignName: string;
  /** Exactly what goes out: the approved copy and hashtags, the campaign link and the optional picture. */
  message: string;
  link: string;
  imageUrl?: string;
  /** An approved picture made in Frilensa (marketing_images), sent as a file. Exclusive with imageUrl. */
  pictureId?: string;
  /** The picture's approval time when it was scheduled; approving it again or changing it holds the post. */
  pictureDecidedAt?: string;
  /** The draft's updatedAt when it was scheduled; a later edit or re-approval holds the post. */
  draftUpdatedAt: string;
  scheduledFor: string;
  scheduledBy: string;
  scheduledAt: string;
  status: ScheduleStatus;
  attempts: number;
  nextTryAt?: string;
  postingAt?: string;
  /** Fiji date the post was claimed on, for the daily limit. */
  claimDay?: string;
  postedAt?: string;
  externalId?: string;
  postUrl?: string;
  lastError?: string;
  heldReason?: string;
}

export const MAX_ATTEMPTS = 3;
/** A post this long past its time is held rather than sent late (posting was off, or the job was down). */
export const LATE_LIMIT_MS = 12 * 3_600_000;
/** A post claimed this long ago and never finished is treated as lost: it may or may not have gone out. */
export const STALE_CLAIM_MS = 15 * 60_000;
export const DEFAULT_DAILY_CAP = 3;

export const scheduleId = (slug: string, n: number) => `${slug}__${n}`;

const FIJI = PACK_TIME_ZONE;

/** The Fiji clock time (YYYY-MM-DD, HH:mm) a UTC moment falls on. */
export function fijiParts(d: Date) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: FIJI, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const get = (t: string) => f.find(p => p.type === t)?.value || '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

/** A Fiji date and time as a UTC ISO string, or null when they aren't a real date and time. */
export function fijiToIso(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const guess = new Date(`${date}T${time}:00Z`);
  if (Number.isNaN(guess.getTime()) || guess.toISOString().slice(0, 10) !== date) return null;
  // Fiji is ahead of UTC; find the offset in force on that date rather than assume it.
  let utc = guess.getTime() - 12 * 3_600_000;
  for (let i = 0; i < 3; i++) {
    const p = fijiParts(new Date(utc));
    const shown = Date.parse(`${p.date}T${p.time}:00Z`);
    const diff = guess.getTime() - shown;
    if (!diff) break;
    utc += diff;
  }
  return new Date(utc).toISOString();
}

/** The Fiji date for a UTC moment. */
export const fijiDay = (d = new Date()) => fijiParts(d).date;

/** What Facebook gets as the text: the approved copy then the hashtags. The link goes separately. */
export function facebookMessage(d: Pick<DraftPost, 'copy' | 'hashtags'>) {
  return [d.copy.trim(), d.hashtags.join(' ')].filter(Boolean).join('\n\n');
}

/** A picture address people may attach: https only. Returns "" when empty, null when it isn't acceptable. */
export function cleanImageUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return '';
  const s = String(raw).trim().slice(0, 600);
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || !u.hostname.includes('.') || u.username || u.password) return null;
    return u.toString();
  } catch { return null; }
}

/** Why a post can't be scheduled, or null when it can. */
export function scheduleProblem(draft: Pick<DraftPost, 'status'> | undefined, planned: Pick<PlannedPost, 'channel'> | undefined, iso: string | null, now = new Date()): string | null {
  if (!draft || !planned) return 'There is no draft for that post yet.';
  if (!POSTABLE.includes(planned.channel)) return `Frilensa can't post to this channel yet. Use "Copy post" and post it yourself.`;
  if (draft.status !== 'approved') return 'Approve the post before scheduling it.';
  if (!iso) return 'Choose a date and time.';
  const at = Date.parse(iso);
  if (at < now.getTime() + 60_000) return 'Choose a time at least a minute from now.';
  if (at > now.getTime() + 366 * 86_400_000) return 'Choose a time within the next year.';
  return null;
}

/** Scheduled posts that should go out now, soonest first. Late ones are returned in `late` instead. */
export function dueNow(items: ScheduledPost[], now = new Date()): { due: ScheduledPost[]; late: ScheduledPost[] } {
  const t = now.getTime();
  const ready = items
    .filter(i => i.status === 'scheduled' && Date.parse(i.scheduledFor) <= t && (!i.nextTryAt || Date.parse(i.nextTryAt) <= t))
    .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  return { due: ready.filter(i => t - Date.parse(i.scheduledFor) <= LATE_LIMIT_MS), late: ready.filter(i => t - Date.parse(i.scheduledFor) > LATE_LIMIT_MS) };
}

/** Posts claimed long ago and never finished. */
export const staleClaims = (items: ScheduledPost[], now = new Date()) =>
  items.filter(i => i.status === 'posting' && (!i.postingAt || now.getTime() - Date.parse(i.postingAt) > STALE_CLAIM_MS));

/** How many posts on a channel have been claimed or sent on a Fiji day. */
export const sentOnDay = (items: ScheduledPost[], channel: Channel, day: string) =>
  items.filter(i => i.channel === channel && i.claimDay === day && (i.status === 'posting' || i.status === 'posted')).length;

export interface SendFailure { message: string; /** Facebook said to try again later (not a timeout: those may have gone out). */ retry: boolean }

/** What to store on a post whose sending failed: try again in a few minutes, or stop and say why. */
export function afterFailure(item: Pick<ScheduledPost, 'attempts'>, f: SendFailure, now = new Date()): Partial<ScheduledPost> {
  const attempts = item.attempts + 1;
  if (f.retry && attempts < MAX_ATTEMPTS) {
    return { status: 'scheduled', attempts, lastError: f.message, nextTryAt: new Date(now.getTime() + attempts * 5 * 60_000).toISOString() };
  }
  return { status: 'failed', attempts, lastError: f.message };
}

/** The Facebook Graph API request for a post: text with a link, or a picture with a caption. */
export function facebookRequest(pageId: string, item: Pick<ScheduledPost, 'message' | 'link' | 'imageUrl' | 'pictureId'>): { path: string; params: Record<string, string>; file?: true } {
  const id = encodeURIComponent(pageId);
  // A picture made in Frilensa goes up as a file with its caption; the server adds the file.
  if (item.pictureId) return { path: `/${id}/photos`, params: { caption: [item.message, item.link].filter(Boolean).join('\n\n'), published: 'true' }, file: true };
  if (item.imageUrl) {
    return { path: `/${id}/photos`, params: { url: item.imageUrl, caption: [item.message, item.link].filter(Boolean).join('\n\n'), published: 'true' } };
  }
  return { path: `/${id}/feed`, params: { message: item.message, ...(item.link ? { link: item.link } : {}) } };
}

/** Reads a Graph API reply: the new post's id, or why it failed. */
export function readFacebookReply(status: number, body: any): { id: string } | SendFailure {
  const id = body?.post_id || body?.id;
  if (status >= 200 && status < 300 && id) return { id: String(id) };
  const err = body?.error || {};
  const code = Number(err.code);
  const detail = String(err.message || `Facebook returned ${status}`).slice(0, 300);
  if (code === 190 || code === 102 || code === 10 || code === 200) return { message: `Facebook refused the connection (${detail}). Reconnect the Page in Admin → Marketing → Posting.`, retry: false };
  if (code === 368) return { message: `Facebook blocked this post as spam or unsafe (${detail}).`, retry: false };
  return { message: detail, retry: err.is_transient === true || code === 2 || code === 4 || code === 17 || code === 32 };
}
