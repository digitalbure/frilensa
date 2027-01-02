// Campaign images: the pure rules for making a picture for a planned post. The host makes the picture (for Frilensa:
// server/marketingImages.ts, through the AI orchestrator's gate and the AI meter); nothing here calls a provider.
//
// Brand-locked on purpose: the picture is made from the post's own visual brief plus fixed rules, and it never has
// words, logos or recognisable people in it. A person adds the logo and headline afterwards, and a person approves
// every picture. Nothing here publishes anything.

export const IMAGE_STATUSES = ['draft', 'approved', 'rejected'] as const;
export type ImageStatus = typeof IMAGE_STATUSES[number];
export const IMAGE_STATUS_NAMES: Record<ImageStatus, string> = { draft: 'Waiting for you', approved: 'Approved', rejected: 'Not used' };

/** Pictures kept per post that aren't rejected, so a campaign can't quietly run up cost. */
export const MAX_IMAGES_PER_POST = 4;
export const MAX_PROMPT = 4000;

export interface ImageRecord {
  id: string; slug: string; n: number; status: ImageStatus;
  provider: string; model: string; aspect: string; mime: string; bytes: number;
  /** The exact prompt used, so the picture can be understood and redone. It is the post's brief, never a person's data. */
  prompt: string;
  createdAt: string; decidedAt?: string;
  /** Set on a copy made from another picture (the brand logo drawn on it). */
  fromId?: string;
}

/** Aspect ratios the image providers accept. */
export const ASPECTS = ['1:1', '4:5', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '21:9'] as const;

/** The nearest accepted ratio for a channel's format ("1.91:1" becomes "16:9"); anything unknown is square. */
export function aspectFor(ratio: string): string {
  if ((ASPECTS as readonly string[]).includes(ratio)) return ratio;
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio || '');
  if (!m) return '1:1';
  const want = Number(m[1]) / Number(m[2]);
  let best = '1:1', gap = Infinity;
  for (const a of ASPECTS) { const [w, h] = a.split(':').map(Number); const d = Math.abs(w / h - want); if (d < gap) { gap = d; best = a; } }
  return best;
}

/** Lines of a visual brief that an image can't use: addresses, and the request for headline text (a person adds text). */
const unusable = (line: string) => /https?:\/\//i.test(line) || /^logo\b/i.test(line.trim()) || /headline text|words of (?:headline )?text/i.test(line);

/** The prompt sent to an image provider: the brief without its links and text lines, then the fixed brand rules. */
export function imagePrompt(visualPrompt: string, ratio: string): string {
  const brief = String(visualPrompt || '').split('\n').map(l => l.trim()).filter(l => l && !unusable(l)).join('\n');
  return [
    brief,
    '',
    `Make one finished picture, ratio ${aspectFor(ratio)}, in the look described above.`,
    'Rules: no words, letters, numbers, logos, watermarks or readable screens anywhere in the picture (a person adds the logo and headline afterwards).',
    'No recognisable real people, no children, no other brands, no made-up statistics. Pacific setting and faces should feel real, never stock or staged.',
    'Keep a clear, calm area in one corner for the logo.'
  ].join('\n').slice(0, MAX_PROMPT);
}

/** A reason a picture can't be made for this brief, or null. */
export function imageProblem(visualPrompt: string): string | null {
  const text = String(visualPrompt || '').trim();
  if (text.length < 20) return "This post's visual brief is too short to make a picture from. Add to it under Concept, then try again.";
  if (text.length > 3200) return "This post's visual brief is too long. Shorten it under Concept, then try again.";
  return null;
}

/** Whether another picture may be made for a post (rejected ones don't count). */
export function imageLimitProblem(existing: { status: ImageStatus }[]): string | null {
  return existing.filter(i => i.status !== 'rejected').length >= MAX_IMAGES_PER_POST
    ? `This post already has ${MAX_IMAGES_PER_POST} pictures. Mark one as not used, or delete it, to make another.` : null;
}

/** Decisions a person can make: a waiting picture is approved or not used; either can go back to waiting. */
export function canDecide(from: ImageStatus, to: ImageStatus): boolean {
  return from !== to && (to === 'approved' || to === 'rejected' || to === 'draft');
}

export const IMAGE_ID = /^img_[0-9a-f]{16}$/;

/** Why a picture can't go on a scheduled post, or null when it can: it must be that post's own, and approved. */
export function attachProblem(rec: Pick<ImageRecord, 'slug' | 'n' | 'status'> | undefined, slug: string, n: number): string | null {
  if (!rec || rec.slug !== slug || rec.n !== n) return "That picture isn't one of this post's pictures.";
  if (rec.status !== 'approved') return 'Approve the picture before putting it on a post.';
  return null;
}

/** Why a picture chosen at scheduling may no longer go out, or null when it is still exactly what was approved. */
export function pictureChangedProblem(rec: Pick<ImageRecord, 'status' | 'decidedAt'> | undefined, decidedAtWhenScheduled: string | undefined): string | null {
  if (!rec) return 'The picture was deleted.';
  if (rec.status !== 'approved') return 'The picture is no longer approved.';
  if ((rec.decidedAt || '') !== (decidedAtWhenScheduled || '')) return 'The picture was changed after it was scheduled.';
  return null;
}

// ---- Putting the brand logo on a picture (done in the browser for a download; the stored picture is never changed) ----

export const LOGO_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type LogoCorner = typeof LOGO_CORNERS[number];
export const LOGO_CORNER_NAMES: Record<LogoCorner, string> = { 'top-left': 'Top left', 'top-right': 'Top right', 'bottom-left': 'Bottom left', 'bottom-right': 'Bottom right' };
/** The logo is this share of the picture's width (16% is clear without taking over), kept inside a margin of 4% of the shorter side. */
export const LOGO_WIDTH_SHARE = 0.16;
export const LOGO_MARGIN_SHARE = 0.04;

/** Where to draw a logo of the given size on a picture: its size and top-left point, always fully inside the picture. */
export function logoPlacement(pictureW: number, pictureH: number, logoW: number, logoH: number, corner: LogoCorner = 'bottom-right', share = LOGO_WIDTH_SHARE):
  { x: number; y: number; w: number; h: number } | null {
  if (![pictureW, pictureH, logoW, logoH].every(n => Number.isFinite(n) && n > 0)) return null;
  const margin = Math.round(Math.min(pictureW, pictureH) * LOGO_MARGIN_SHARE);
  let w = Math.round(pictureW * Math.min(Math.max(share, 0.05), 0.4));
  let h = Math.round(w * logoH / logoW);
  // A very tall logo must not fill the picture's height.
  const maxH = Math.round(pictureH * 0.3);
  if (h > maxH) { h = maxH; w = Math.round(h * logoW / logoH); }
  w = Math.max(1, Math.min(w, pictureW - 2 * margin)); h = Math.max(1, Math.min(h, pictureH - 2 * margin));
  const left = corner.endsWith('left'), top = corner.startsWith('top');
  return { x: left ? margin : pictureW - margin - w, y: top ? margin : pictureH - margin - h, w, h };
}

/** The size to ask OpenAI's image models for, by the post's aspect ratio. Every entry has both edges a multiple of 16, at most
 *  3840, between 1:3 and 3:1, and between 655,360 and 8,294,400 pixels (the rules for these models). */
export const OPENAI_SIZES: Record<string, string> = {
  '1:1': '1088x1088', '4:5': '1152x1440', '3:4': '1152x1536', '2:3': '1024x1536', '9:16': '1152x2048',
  '16:9': '1536x864', '4:3': '1536x1152', '3:2': '1536x1024', '21:9': '1792x768'
};
export const openAiSizeFor = (aspect: string) => OPENAI_SIZES[aspect] || OPENAI_SIZES['1:1'];
