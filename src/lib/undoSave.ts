import type { CRMData } from '../types';
import { moneyChanges, reverseChanges, describeChanges, markOwnUndo } from './moneyUndo';
import { showToast, showSavedUndo } from './toast';
import { saveLedgerRestorePoint } from './ledgerHistory';

/**
 * After a save: if it changed money, show "Saved. Undo" for 10 seconds. Undo reverses just those records on top
 * of the latest data (`getCurrent`), saves through `apply`, and leaves an "Undo" entry in History.
 */
export function offerUndo(before: CRMData, after: CRMData, ownUndo: boolean, getCurrent: () => CRMData, apply: (d: CRMData) => void): void {
  const changes = ownUndo ? [] : moneyChanges(before, after);
  if (!changes.length) return;
  showSavedUndo(() => {
    const now = getCurrent();
    const r = reverseChanges(now, changes);
    try {
      saveLedgerRestorePoint(now.userProfile?.email || '', `Undo: ${describeChanges(changes)}`, 'undo', now.transactions || [], r.data.transactions || [],
        `Reversed ${describeChanges(changes)}${r.skipped ? `; ${r.skipped} left alone because it changed since` : ''}`);
    } catch { /* History is a convenience */ }
    markOwnUndo();
    apply(r.data);
    showToast(r.skipped ? `Undone, except ${r.skipped} thing${r.skipped === 1 ? '' : 's'} that changed since.` : 'Undone.');
  });
}
