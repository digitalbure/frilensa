// Marks the records an edit changed with a new `updatedAt`.
// Merging the device copy with the cloud copy (mergeCRMData) keeps the cloud's version of a record unless the device's has a
// strictly newer `updatedAt`. Screens that change a record without stamping it (bulk fixes such as "Link them", undo) were
// therefore undone by the next merge: the change showed on screen, then the older cloud copy came back. Stamping in one place
// for every edit means no screen has to remember to.
import type { CRMData } from '../types';
import { SPLIT_LISTS } from './workspaceRecords';

/** The new data with `updatedAt` set on every record in a split list that differs from `before` (same record untouched = same object). */
export function stampChanged(before: Partial<CRMData> | null | undefined, after: CRMData, now = new Date().toISOString()): CRMData {
  if (!before) return after;
  let out: any = after;
  for (const list of SPLIT_LISTS) {
    const now_ = (after as any)[list] as any[] | undefined;
    const was = new Map(((before as any)[list] as any[] | undefined || []).filter(r => r?.id).map(r => [r.id, r]));
    if (!Array.isArray(now_) || !was.size) continue;
    let changed = false;
    const next = now_.map(r => {
      if (!r?.id) return r;
      const old = was.get(r.id);
      if (!old || old === r) return r;
      // Only a real change counts, and a record whose own stamp was moved on by the screen keeps it.
      if (r.updatedAt !== old.updatedAt) return r;
      if (JSON.stringify(old) === JSON.stringify(r)) return r;
      changed = true;
      return { ...r, updatedAt: now };
    });
    if (changed) out = { ...out, [list]: next };
  }
  return out;
}
