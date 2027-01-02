// Organising campaigns: folders, a working status, tags, archiving, search and filters. Pure logic shared by the server
// (which validates every change) and the screens (which filter what they show).

export const STATUSES = ['idea', 'planned', 'in_progress', 'live', 'done'] as const;
export type CampaignStatus = typeof STATUSES[number];
export const STATUS_NAMES: Record<CampaignStatus, string> = { idea: 'Idea', planned: 'Planned', in_progress: 'In progress', live: 'Live', done: 'Done' };

export const MAX_FOLDERS = 100;
export const MAX_TAGS = 8;
export const MAX_BULK = 50;
/** Folders go one level deep: a folder, and folders inside it. */
export const MAX_DEPTH = 2;

export interface Folder { id: string; name: string; parentId?: string; createdAt: string }

/** What the organiser adds to a saved campaign. */
export interface OrgFields { folderId?: string; status?: CampaignStatus; tags?: string[]; archivedAt?: string }

export interface OrgRow extends OrgFields {
  slug: string;
  createdAt: string;
  brief: { name: string; goal?: string; channels: string[]; startDate: string; weeks: number; notes?: string; offer?: string; focus?: string };
  signups?: { total: number };
}

export const cleanStatus = (v: unknown): CampaignStatus | undefined => (STATUSES as readonly string[]).includes(v as string) ? v as CampaignStatus : undefined;

export function cleanFolderName(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
}

export function cleanTags(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[,\n]/) : [];
  const out: string[] = [];
  for (const t of raw) {
    if (typeof t !== 'string') continue;
    const tag = t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

const depthOf = (folders: Folder[], id: string | undefined): number => {
  let d = 0, cur = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) { seen.add(cur); const f = folders.find(x => x.id === cur); if (!f) break; d++; cur = f.parentId; }
  return d;
};

/** Why a folder can't be made or changed like this, or null. `id` is the folder being changed, if any. */
export function folderProblem(folders: Folder[], next: { name: string; parentId?: string; id?: string }): string | null {
  if (!next.name) return 'Give the folder a name.';
  if (!next.id && folders.length >= MAX_FOLDERS) return `You can have up to ${MAX_FOLDERS} folders.`;
  if (next.parentId) {
    if (next.parentId === next.id) return 'A folder can\'t be inside itself.';
    if (!folders.some(f => f.id === next.parentId)) return 'That parent folder doesn\'t exist.';
    if (depthOf(folders, next.parentId) + 1 > MAX_DEPTH) return 'Folders go one level deep.';
    // A folder that already holds folders can't itself move inside another.
    if (next.id && folders.some(f => f.parentId === next.id)) return 'This folder has folders inside it, so it can\'t go inside another.';
  }
  const clash = folders.some(f => f.id !== next.id && (f.parentId || '') === (next.parentId || '') && f.name.toLowerCase() === next.name.toLowerCase());
  return clash ? 'There is already a folder with that name here.' : null;
}

export const folderPath = (folders: Folder[], id?: string): string => {
  const f = folders.find(x => x.id === id);
  if (!f) return '';
  const p = f.parentId ? folders.find(x => x.id === f.parentId) : undefined;
  return p ? `${p.name} / ${f.name}` : f.name;
};

/** The folder and every folder inside it. */
export const folderAndChildren = (folders: Folder[], id: string): string[] => [id, ...folders.filter(f => f.parentId === id).map(f => f.id)];

/** Top-level folders first (by name), each followed by its own. */
export function folderOrder(folders: Folder[]): Folder[] {
  const byName = (a: Folder, b: Folder) => a.name.localeCompare(b.name);
  return folders.filter(f => !f.parentId || !folders.some(p => p.id === f.parentId)).sort(byName).flatMap(f => [f, ...folders.filter(c => c.parentId === f.id).sort(byName)]);
}

export const effectiveStatus = (r: OrgRow): CampaignStatus => r.status || 'planned';

/** A hint from the dates only; the person's own choice always wins. */
export function suggestedStatus(r: OrgRow, today: string): CampaignStatus {
  const start = r.brief.startDate;
  if (!start || start > today) return 'planned';
  const end = new Date(`${start}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + r.brief.weeks * 7);
  return end.toISOString().slice(0, 10) < today ? 'done' : 'live';
}

export interface OrgFilter {
  query?: string;
  /** '' = all folders, NO_FOLDER = not in a folder, otherwise a folder (and the folders inside it). */
  folder?: string;
  status?: CampaignStatus | '';
  tag?: string;
  channel?: string;
  archived?: 'active' | 'archived' | 'all';
}
export const NO_FOLDER = '__none';

export function filterCampaigns(rows: OrgRow[], f: OrgFilter, folders: Folder[]): OrgRow[] {
  const q = (f.query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const ids = f.folder && f.folder !== NO_FOLDER ? new Set(folderAndChildren(folders, f.folder)) : null;
  const mode = f.archived || 'active';
  return rows.filter(r => {
    if (mode === 'active' && r.archivedAt) return false;
    if (mode === 'archived' && !r.archivedAt) return false;
    if (f.folder === NO_FOLDER ? r.folderId && folders.some(x => x.id === r.folderId) : ids && !(r.folderId && ids.has(r.folderId))) return false;
    if (f.status && effectiveStatus(r) !== f.status) return false;
    if (f.tag && !(r.tags || []).includes(f.tag)) return false;
    if (f.channel && !r.brief.channels.includes(f.channel)) return false;
    if (q.length) {
      const hay = [r.brief.name, r.brief.notes, r.brief.offer, r.brief.focus, r.brief.goal, ...(r.tags || []), folderPath(folders, r.folderId), r.brief.channels.join(' ')].filter(Boolean).join(' ').toLowerCase();
      if (!q.every(w => hay.includes(w))) return false;
    }
    return true;
  });
}

export type OrgSort = 'newest' | 'start' | 'name' | 'signups';
export function sortCampaigns(rows: OrgRow[], by: OrgSort): OrgRow[] {
  const out = [...rows];
  if (by === 'name') return out.sort((a, b) => a.brief.name.localeCompare(b.brief.name));
  if (by === 'start') return out.sort((a, b) => b.brief.startDate.localeCompare(a.brief.startDate));
  if (by === 'signups') return out.sort((a, b) => (b.signups?.total || 0) - (a.signups?.total || 0) || b.createdAt.localeCompare(a.createdAt));
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** How many active campaigns each folder holds (its own folders included), plus those in none. */
export function folderCounts(rows: OrgRow[], folders: Folder[]): Record<string, number> {
  const active = rows.filter(r => !r.archivedAt);
  const out: Record<string, number> = { [NO_FOLDER]: active.filter(r => !r.folderId || !folders.some(f => f.id === r.folderId)).length, '': active.length };
  for (const f of folders) { const ids = new Set(folderAndChildren(folders, f.id)); out[f.id] = active.filter(r => r.folderId && ids.has(r.folderId)).length; }
  return out;
}

export const allTags = (rows: OrgRow[]): string[] => [...new Set(rows.flatMap(r => r.tags || []))].sort();

/** A copy of a campaign's plan to start from: same audience, channels, length, features and notes; new name and start date. */
export function duplicateBrief<B extends { name: string; startDate: string }>(brief: B, over: { name?: string; startDate?: string } = {}): B {
  return { ...brief, name: cleanFolderName(over.name) || `${brief.name} (copy)`.slice(0, 80), startDate: over.startDate || brief.startDate };
}

export type BulkAction = 'move' | 'archive' | 'unarchive' | 'status' | 'tag';
