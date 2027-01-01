// Marketing brand assets (Admin → Marketing → Brand kit → Assets): the logo pack, app icon, profile picture,
// logo reveal videos and any other files an admin wants to keep with the brand kit. Pure rules only (slots, file
// checks, SVG cleaning); storage and routes are in server/marketingAssets.ts.

export type AssetFormat = 'svg' | 'png' | 'pdf' | 'eps' | 'mp4' | 'jpg';

export interface AssetRole {
  label: string;
  /** variant id → label. `null` means the admin types a label ("other"). */
  variants: Record<string, string> | null;
  formats: AssetFormat[];
  /** Public by default: anyone with the address can read it (like the app's own logo). */
  public: boolean;
  /** Largest file, in megabytes. */
  maxMb: number;
}

const LOGO_VERSIONS = { color: 'Colour', 'color-dark': 'Colour, for dark backgrounds', white: 'White', navy: 'Navy' };
const REVEAL_CUTS = { 'logo-only': 'Logo only', tagline: 'With tagline', url: 'With web address' };
const REVEAL_RATIOS = { '16x9': '16:9', '9x16': '9:16', '1x1': '1:1', '16x9-25fps': '16:9, 25 fps (TV)' };

export const REVEAL_VARIANTS: Record<string, string> = Object.fromEntries(
  Object.entries(REVEAL_CUTS).flatMap(([c, cl]) => Object.entries(REVEAL_RATIOS).map(([r, rl]) => [`${c}-${r}`, `${cl}, ${rl}`]))
);

/** Video limit is below Cloud Run's 32 MB request limit. */
export const MAX_VIDEO_MB = 25;
export const MAX_OTHER_ASSETS = 20;

export const ASSET_ROLES: Record<string, AssetRole> = {
  'logo-horizontal': { label: 'Logo, horizontal', variants: LOGO_VERSIONS, formats: ['svg', 'png', 'pdf', 'eps'], public: true, maxMb: 10 },
  'logo-stacked': { label: 'Logo, stacked', variants: LOGO_VERSIONS, formats: ['svg', 'png', 'pdf', 'eps'], public: true, maxMb: 10 },
  mark: { label: 'Mark', variants: { color: 'Colour', white: 'White', navy: 'Navy' }, formats: ['svg', 'png', 'pdf', 'eps'], public: true, maxMb: 10 },
  wordmark: { label: 'Wordmark', variants: { navy: 'Navy', white: 'White' }, formats: ['svg', 'png', 'pdf', 'eps'], public: true, maxMb: 10 },
  'app-icon': { label: 'App icon (1024)', variants: { '1024': '1024 × 1024' }, formats: ['png'], public: true, maxMb: 10 },
  'profile-picture': { label: 'Profile picture (1080)', variants: { '1080': '1080 × 1080' }, formats: ['png'], public: true, maxMb: 10 },
  'logo-reveal': { label: 'Logo reveal video', variants: REVEAL_VARIANTS, formats: ['mp4'], public: false, maxMb: MAX_VIDEO_MB },
  other: { label: 'Other', variants: null, formats: ['pdf', 'png', 'jpg', 'svg', 'mp4'], public: false, maxMb: 10 }
};

export const FORMAT_MIME: Record<AssetFormat, string> = {
  svg: 'image/svg+xml', png: 'image/png', pdf: 'application/pdf', eps: 'application/postscript', mp4: 'video/mp4', jpg: 'image/jpeg'
};

export interface AssetMeta {
  id: string;
  role: string;
  variant: string;
  /** For "other" assets, what the admin called it. */
  label: string;
  format: AssetFormat;
  mime: string;
  size: number;
  /** Changes with every upload, so addresses can be cached for a long time. */
  version: string;
  public: boolean;
  width?: number;
  height?: number;
  uploadedAt: string;
  uploadedBy: string;
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export const assetId = (role: string, variant: string, format: string) => `${role}__${variant}__${format}`;
export const validAssetId = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9-]+__[a-z0-9-]+__[a-z0-9]+$/.test(id) && id.length <= 120;

/** The slot a request names, or why it isn't one. */
export function checkSlot(role: unknown, variant: unknown, format: unknown, label?: unknown): { ok: true; role: string; variant: string; format: AssetFormat; label: string } | { ok: false; error: string } {
  const def = typeof role === 'string' ? ASSET_ROLES[role] : undefined;
  if (!def) return { ok: false, error: 'Choose what this file is.' };
  if (typeof format !== 'string' || !def.formats.includes(format as AssetFormat)) return { ok: false, error: `${def.label} can be ${def.formats.map(f => f.toUpperCase()).join(', ')}.` };
  let v = typeof variant === 'string' ? variant : '';
  let l = '';
  if (def.variants) {
    if (!def.variants[v]) return { ok: false, error: 'Choose which version this is.' };
  } else {
    l = typeof label === 'string' ? label.trim().slice(0, 60) : '';
    v = slug(l);
    if (!v) return { ok: false, error: 'Give this file a name.' };
  }
  return { ok: true, role: role as string, variant: v, format: format as AssetFormat, label: l };
}

/** What kind of file these bytes really are, whatever the name says. */
export function sniffAsset(buf: Buffer): AssetFormat | null {
  if (buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.subarray(0, 4).equals(Buffer.from([0xc5, 0xd0, 0xd3, 0xc6])) || buf.subarray(0, 11).toString('latin1') === '%!PS-Adobe-') return 'eps';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4';
  const head = buf.subarray(0, 2048).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

/** PNG size from its header, or nothing. */
export function pngSize(buf: Buffer): { width: number; height: number } | null {
  if (sniffAsset(buf) !== 'png' || buf.length < 24) return null;
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
  return width > 0 && height > 0 && width < 100000 && height < 100000 ? { width, height } : null;
}

// ---------- SVG ----------
// A logo SVG is drawing data. Anything that can run, load something else or hide a page inside it is removed;
// if what is left isn't an SVG, or it needed something we can't make safe, it is refused.

const SVG_ELEMENTS = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'title', 'desc',
  'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern', 'symbol', 'use', 'style', 'image', 'filter',
  'fegaussianblur', 'feoffset', 'feblend', 'fecolormatrix', 'femerge', 'femergenode', 'feflood', 'fecomposite', 'metadata'
]);
const DROP_WITH_CONTENT = /<\s*(script|foreignobject|iframe|object|embed|audio|video|canvas|animate\w*|set|a|handler|listener)\b[\s\S]*?(?:<\s*\/\s*\1\s*>|\/\s*>)/gi;
const SAFE_DATA_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i;

export class SvgRefused extends Error {}

function cleanStyle(css: string): string {
  // No imports, no outside addresses, no scripts in CSS.
  if (/@import|expression\s*\(|javascript:|behaviou?r\s*:|-moz-binding/i.test(css)) throw new SvgRefused('The SVG has styles that load or run something. Export it again with plain colours.');
  if (/url\s*\(\s*(?!['"]?#)/i.test(css)) throw new SvgRefused('The SVG has a style that loads something from outside the file.');
  return css;
}

/** Returns the SVG with anything unsafe removed, or throws SvgRefused. */
export function sanitizeSvg(input: string): string {
  let s = input.replace(/^\uFEFF/, '');
  if (/<!DOCTYPE|<!ENTITY/i.test(s)) throw new SvgRefused('The SVG has a document type or entity definition, which isn\'t allowed. Export it again as plain SVG.');
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?(?!xml\b)[\s\S]*?\?>/g, '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, c) => c.replace(/[<>&]/g, ch => (ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : '&amp;')));
  for (let guard = 0, prev = ''; s !== prev && guard < 20; guard++) { prev = s; s = s.replace(DROP_WITH_CONTENT, ''); }

  const out = s.replace(/<(\/?)\s*([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g, (_m, close: string, rawName: string, rest: string) => {
    const name = rawName.toLowerCase().replace(/^svg:/, '');
    if (!SVG_ELEMENTS.has(name)) return '';
    if (close) return `</${rawName}>`;
    const self = /\/\s*$/.test(rest);
    const attrs: string[] = [];
    const re = /([a-zA-Z_:][\w:.-]*)\s*(?:=\s*("([^"]*)"|'([^']*)'))?/g;
    let m: RegExpExecArray | null;
    const body = rest.replace(/\/\s*$/, '');
    while ((m = re.exec(body))) {
      const attr = m[1], lower = attr.toLowerCase();
      const value = m[3] ?? m[4] ?? '';
      if (lower.startsWith('on')) continue;
      if (lower === 'href' || lower === 'xlink:href' || lower === 'src') {
        const v = value.trim();
        if (!(v.startsWith('#') || (name === 'image' && SAFE_DATA_IMAGE.test(v)))) continue;
      } else if (lower === 'style') {
        try { cleanStyle(value); } catch { continue; }
      } else if (/^(xmlns:(?!xlink$)|xml:base|xlink:(?!href$))/i.test(attr) || lower === 'xml:base') {
        continue;
      } else if (/javascript:|data:text|vbscript:/i.test(value)) {
        continue;
      } else if (/url\s*\(\s*(?!['"]?#)/i.test(value)) {
        continue;
      }
      attrs.push(`${attr}="${value.replace(/"/g, '&quot;')}"`);
    }
    return `<${rawName}${attrs.length ? ' ' + attrs.join(' ') : ''}${self ? ' /' : ''}>`;
  });

  // <style> contents are checked as CSS.
  out.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_m, css: string) => { cleanStyle(css); return ''; });
  if (!/<svg[\s>]/i.test(out) || !/<\/svg>\s*$/i.test(out.trim())) throw new SvgRefused('This doesn\'t look like a complete SVG file.');
  return out.trim();
}

// ---------- The kit's list of assets ----------

export interface KitAsset { role: string; variant: string; format: string; url: string; width?: number; height?: number }

const variantName = (a: { role: string; variant: string; label?: string }) => ASSET_ROLES[a.role]?.variants?.[a.variant] || a.label || a.variant;

/** The assets a brand kit lists: public ones only, with absolute addresses. */
export function kitAssets(assets: AssetMeta[], address: (a: AssetMeta) => string): KitAsset[] {
  return assets.filter(a => a.public).map(a => ({
    role: a.role, variant: a.variant, format: a.format, url: address(a),
    ...(a.width ? { width: a.width } : {}), ...(a.height ? { height: a.height } : {})
  })).sort((a, b) => a.role.localeCompare(b.role) || a.variant.localeCompare(b.variant) || a.format.localeCompare(b.format));
}

export const roleLabel = (role: string) => ASSET_ROLES[role]?.label || role;
export const variantLabel = (role: string, variant: string, label = '') => variantName({ role, variant, label });

const PREFER: AssetFormat[] = ['svg', 'png', 'pdf', 'eps'];
function pick(assets: KitAsset[], role: string, variant: string): KitAsset | undefined {
  const found = assets.filter(a => a.role === role && a.variant === variant);
  return PREFER.map(f => found.find(a => a.format === f)).find(Boolean) || found[0];
}

/** Which logo file goes on which background, in words a picture or video tool can follow. Empty when no logos are stored. */
export function logoGuide(assets: KitAsset[] | undefined): string[] {
  const a = assets || [];
  if (!a.length) return [];
  const line = (what: string, role: string, variant: string) => { const f = pick(a, role, variant); return f ? `- ${what}: ${f.url}` : ''; };
  const lines = [
    line('Light or white pictures: colour horizontal logo', 'logo-horizontal', 'color'),
    line('Dark or navy pictures: colour-for-dark-backgrounds horizontal logo', 'logo-horizontal', 'color-dark'),
    line('Brand-blue backgrounds and busy photos: white horizontal logo', 'logo-horizontal', 'white'),
    line('Square or tall spaces: colour stacked logo', 'logo-stacked', 'color'),
    line('Small corners and avatars: colour mark', 'mark', 'color'),
    line('Small corners on brand blue: white mark', 'mark', 'white'),
    line('Profile picture', 'profile-picture', '1080'),
    line('App icon', 'app-icon', '1024'),
    ...a.filter(x => x.role === 'logo-reveal').map(x => `- Video end card, ${variantLabel('logo-reveal', x.variant)}: ${x.url}`)
  ].filter(Boolean);
  return lines.length ? ['Logo files (use exactly these; never redraw, recolour or stretch the logo):', ...lines] : [];
}

/** The logo line for one post: which file, by the picture's background. Used by "Copy approved posts". */
export function logoFor(assets: KitAsset[] | undefined, ratio: string): string {
  const a = assets || [];
  const light = pick(a, 'logo-horizontal', 'color') || pick(a, 'mark', 'color');
  if (!light) return '';
  const stacked = ratio === '1:1' || ratio === '9:16' ? pick(a, 'logo-stacked', 'color') : undefined;
  const dark = pick(a, 'logo-horizontal', 'color-dark');
  const pickOne = stacked || light;
  return `Logo: ${pickOne.url}${dark ? ` (on dark pictures use ${dark.url})` : ''}`;
}

export function formatBytes(n: number) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}
