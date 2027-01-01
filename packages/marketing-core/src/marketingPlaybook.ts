// The marketing playbook (Admin → Marketing → Brand kit → Playbook): hand-written guidance in named sections
// (channels, compliance, growth and ROI, image prompts, and any custom ones). It goes into Claude's prompts after the
// brand kit, and into the downloadable skill. The kit stays authoritative for features, plans, prices and proof.

export interface PlaybookSection { id: string; title: string; body: string; updatedAt: string; updatedBy: string }
export interface Playbook { sections: PlaybookSection[] }

export const MAX_SECTIONS = 20;
export const MAX_SECTION_CHARS = 40_000;
/** Everything together, so the cached prompt stays a sensible size and the stored document stays small. */
export const MAX_PLAYBOOK_CHARS = 150_000;
/** A skill zip to import: compressed size, and all the text inside it. */
export const MAX_ZIP_BYTES = 400 * 1024;
export const MAX_IMPORT_CHARS = 200 * 1024;
export const MAX_IMPORT_FILES = 30;

/** File names the exported skill makes itself. */
const RESERVED = new Set(['brand-kit', 'assets', 'skill']);

export const EMPTY_PLAYBOOK: Playbook = { sections: [] };

const sectionId = (s: unknown, fallback: string) => String(s || fallback).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || fallback;

/** Cleans sections from the browser or an import. Returns what's usable, or the reason it isn't. */
export function cleanPlaybook(raw: any, by: string, now: string, previous?: Playbook): Playbook | string {
  const list = Array.isArray(raw?.sections) ? raw.sections : Array.isArray(raw) ? raw : null;
  if (!list) return 'Send the playbook sections.';
  if (list.length > MAX_SECTIONS) return `A playbook can have up to ${MAX_SECTIONS} sections.`;
  const seen = new Set<string>();
  const sections: PlaybookSection[] = [];
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    const title = typeof s?.title === 'string' ? s.title.trim().slice(0, 80) : '';
    const body = typeof s?.body === 'string' ? s.body.replace(/\r\n/g, '\n').replace(/\0/g, '').trim() : '';
    if (!title) return `Section ${i + 1} needs a title.`;
    if (body.length > MAX_SECTION_CHARS) return `"${title}" is longer than ${MAX_SECTION_CHARS.toLocaleString('en-US')} characters.`;
    let id = sectionId(s?.id || title, `section-${i + 1}`);
    if (RESERVED.has(id)) id = `${id}-notes`;
    while (seen.has(id)) id = `${id}-${i + 1}`.slice(0, 40);
    seen.add(id);
    // Unchanged sections keep who and when.
    const before = previous?.sections.find(p => p.id === id);
    const same = before && before.title === title && before.body === body;
    sections.push({ id, title, body, updatedAt: same ? before!.updatedAt : now, updatedBy: same ? before!.updatedBy : by });
  }
  if (sections.reduce((n, s) => n + s.body.length, 0) > MAX_PLAYBOOK_CHARS) return `The playbook is longer than ${MAX_PLAYBOOK_CHARS.toLocaleString('en-US')} characters in all. Shorten it.`;
  return { sections };
}

export const playbookChars = (p?: Playbook) => (p?.sections || []).reduce((n, s) => n + s.title.length + s.body.length, 0);
/** A rough token count (four characters to a token), to see what the playbook adds to the cached prompt. */
export const playbookTokens = (p?: Playbook) => Math.ceil(playbookChars(p) / 4);

/** The playbook as prompt text, or "" when there is none. */
export function playbookAsText(p?: Playbook): string {
  const sections = (p?.sections || []).filter(s => s.body.trim());
  if (!sections.length) return '';
  return [
    '# Marketing playbook (guidance written by the team)',
    'Follow this for how to plan and write, for channel lengths and formats, for checks and for image prompts.',
    'Where the playbook and the brand kit disagree about features, plans, prices or proof points, the brand kit wins: use the kit\'s version and ignore the playbook\'s.',
    '',
    ...sections.flatMap(s => [`## ${s.title}`, s.body, ''])
  ].join('\n').trim();
}

// ---------- Importing a skill ----------

export interface ImportFile { path: string; text: string }
export interface ImportPreview {
  sections: { id: string; title: string; body: string; from: string }[];
  /** What was left out, and why, for the admin to see before confirming. */
  skipped: { path: string; reason: string }[];
  /** The skill's own name and description, for display. */
  skillName: string;
}

const TITLES: Record<string, string> = { brand: 'Brand', channels: 'Channels', compliance: 'Compliance', growth: 'Growth and ROI', 'image-prompts': 'Image prompts', images: 'Image prompts', roi: 'Growth and ROI' };
const titleFromFile = (file: string) => TITLES[file] || file.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());

/** Which files in a skill become which sections. Only SKILL.md and references/*.md|txt are read; everything else is ignored. */
export function mapSkillFiles(files: ImportFile[]): ImportPreview | string {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\/+/, '');
  const skipped: ImportPreview['skipped'] = [];
  const entries = files.map(f => ({ ...f, path: norm(f.path) })).filter(f => !f.path.endsWith('/'));
  const rootOf = (p: string) => { const i = p.indexOf('/'); return i < 0 ? '' : p.slice(0, i); };
  // A skill zip has its folder at the top (frilensa-marketing/SKILL.md) or SKILL.md at the root.
  const skillFile = entries.find(f => /^([^/]+\/)?SKILL\.md$/i.test(f.path));
  if (!skillFile) return 'This zip has no SKILL.md. Upload a skill zip with SKILL.md and a references folder.';
  const base = skillFile.path.includes('/') ? rootOf(skillFile.path) + '/' : '';
  const sections: ImportPreview['sections'] = [];
  const front = skillFile.text.match(/^---\n([\s\S]*?)\n---/);
  const skillName = front?.[1].match(/^name:\s*(.+)$/m)?.[1].trim().slice(0, 80) || 'skill';
  const seen = new Set<string>();
  for (const f of entries) {
    if (!f.path.startsWith(base)) { skipped.push({ path: f.path, reason: 'Outside the skill folder.' }); continue; }
    const rel = f.path.slice(base.length);
    if (rel === 'SKILL.md') continue;
    const m = rel.match(/^references\/([^/]+)\.(md|markdown|txt)$/i);
    if (!m) { skipped.push({ path: f.path, reason: /^references\//i.test(rel) ? 'Only Markdown or text files in references/ are read.' : 'Only SKILL.md and references/ are read.' }); continue; }
    const name = m[1].toLowerCase();
    if (name === 'brand-kit' || name === 'assets') { skipped.push({ path: f.path, reason: 'The brand kit and assets are made from the app, never imported.' }); continue; }
    const body = f.text.replace(/\r\n/g, '\n').replace(/\0/g, '').trim();
    if (!body) { skipped.push({ path: f.path, reason: 'Empty.' }); continue; }
    let id = sectionId(name, 'section');
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    sections.push({ id, title: titleFromFile(name), body, from: f.path });
  }
  // SKILL.md's own workflow is kept as a section too, without its front matter and without the text we regenerate.
  if (!sections.length) return 'This skill has no references/ files to import.';
  const order = Object.keys(TITLES);
  sections.sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99) || a.id.localeCompare(b.id));
  return { sections, skipped, skillName };
}

/** True when these bytes are plain UTF-8 text (no NULs, valid encoding). */
export function isUtf8Text(buf: Uint8Array): string | null {
  for (let i = 0; i < Math.min(buf.length, 8192); i++) if (buf[i] === 0) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return null; }
}
