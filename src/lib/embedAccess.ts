// Who may show a Frilensa page inside another website. The hosted booking page (/book/<slug>) and the Bookings module's
// page (/reserve/<slug>) are the only pages that can be framed; everything else is always blocked. Embedding is a paid
// feature (`allowEmbed`), enforced on the server. A page claimed before EMBED_GATE_FROM keeps working on any website
// whatever the owner's plan (their existing embeds), but gets none of the new options until they upgrade. A paid owner
// lists the websites that may show the page; nothing is shown anywhere else.

/** Booking pages claimed before this date keep their embeds on any website. Only matters once paid plans are on. */
export const EMBED_GATE_FROM = '2027-01-10';
export const MAX_EMBED_SITES = 10;

/** https websites as origins ("https://example.com"), from whatever was typed (addresses, paths and duplicates tidied). */
export function cleanEmbedSites(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\s,;]+/) : [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    let s = item.trim();
    if (!s) continue;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
    try {
      const u = new URL(s);
      if (u.protocol !== 'https:' || !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/i.test(u.hostname) || u.username || u.password || /[*\s;,'"]/.test(u.hostname)) continue;
      const origin = u.origin.toLowerCase();
      if (!out.includes(origin)) out.push(origin);
    } catch { /* not an address */ }
    if (out.length >= MAX_EMBED_SITES) break;
  }
  return out;
}

export const grandfathered = (claimedAt?: string) => !!claimedAt && claimedAt.slice(0, 10) < EMBED_GATE_FROM;

export interface EmbedAccess {
  /** The owner's plan includes embedding (or paid plans are off). */
  paid: boolean;
  /** An older page whose existing embeds keep working. */
  grandfathered: boolean;
  allowed: boolean;
  sites: string[];
  /** Why not, for the owner. */
  problem: string | null;
}

export function embedAccess(opts: { planProblem: string | null; claimedAt?: string; sites?: unknown }): EmbedAccess {
  const paid = !opts.planProblem;
  const old = grandfathered(opts.claimedAt);
  const allowed = paid || old;
  return { paid, grandfathered: old, allowed, sites: cleanEmbedSites(opts.sites), problem: allowed ? null : opts.planProblem };
}

/**
 * The websites allowed to frame the page, as `frame-ancestors` sources, or null when it may not be framed at all.
 * Owners who chose websites get exactly those; an old page with no list keeps working everywhere; a paid page with
 * no list is not shown anywhere yet.
 */
export function frameSources(a: EmbedAccess): string[] | null {
  if (!a.allowed) return null;
  if (a.sites.length) return ["'self'", ...a.sites];
  return a.grandfathered ? ['*'] : null;
}
