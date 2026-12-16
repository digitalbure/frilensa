import { useState } from 'react';
import { Lock } from 'lucide-react';
import type { CRMData } from '../types';
import { cleanLocks } from '../lib/periodLocks';
import { noteLockChange, prepareForLocks } from '../lib/api';
import { appConfirm } from '../lib/appConfirm';
import { showToast } from '../lib/toast';

/** Settings: lock a finished period (e.g. last year) so nothing dated in it can change, in the app or through an assistant. */
export default function PeriodLocksCard({ data, onUpdateData, readOnly }: { data: CRMData; onUpdateData: (d: CRMData) => void; readOnly?: boolean }) {
  const locks = cleanLocks(data.periodLocks);
  const [scope, setScope] = useState('*');
  const [date, setDate] = useState('');
  const nameOf = (k: string) => k === '*' ? 'All businesses' : data.businesses.find(b => b.id === k)?.name || k;

  const save = async (next: Record<string, string>, msg: string) => {
    onUpdateData({ ...data, periodLocks: next });
    noteLockChange(next);
    showToast(msg);
  };
  const lock = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { showToast('Pick the last day to lock.'); return; }
    if (!(await appConfirm(`Lock ${nameOf(scope)} through ${date}? Nothing dated on or before that day can be added, changed or removed until you unlock it.`, { confirmLabel: 'Lock it', danger: false, title: 'Lock a period' }))) return;
    try { await prepareForLocks(); } catch (err: any) { showToast(err?.message || 'Could not get your books ready to lock. Try again.'); return; }
    await save({ ...locks, [scope]: date }, 'Period locked.');
    setDate('');
  };
  const unlock = async (k: string) => {
    if (!(await appConfirm(`Unlock ${nameOf(k)}? Records on or before ${locks[k]} can change again.`, { confirmLabel: 'Unlock', title: 'Unlock a period' }))) return;
    const { [k]: _gone, ...rest } = locks;
    await save(rest, 'Period unlocked.');
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3" data-testid="period-locks">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Lock className="w-4 h-4" /> Lock a finished period</h3>
      <p className="text-xs text-slate-500">Once a year is filed or closed, lock it. The Ledger, invoices, receipts, payments and expenses are then protected in the cloud itself; payroll, VAT filings and a few other lists are protected by the app and server. Nothing dated on or before the day you choose can be added, changed or deleted, by you, your team or an assistant.</p>
      {Object.keys(locks).length > 0 && (
        <ul className="space-y-1">
          {Object.entries(locks).map(([k, v]) => (
            <li key={k} className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-1.5">
              <span><span className="font-semibold">{nameOf(k)}</span> locked through {v}</span>
              {!readOnly && <button type="button" onClick={() => unlock(k)} className="text-[11px] font-semibold text-red-600 cursor-pointer">Unlock</button>}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <select value={scope} onChange={e => setScope(e.target.value)} className="bg-white border border-slate-200 rounded-lg py-1.5 px-2 text-xs" aria-label="Business">
            <option value="*">All businesses</option>
            {data.businesses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="bg-white border border-slate-200 rounded-lg py-1.5 px-2 text-xs" aria-label="Lock through" />
          <button type="button" onClick={lock} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer">Lock through this date</button>
        </div>
      )}
    </div>
  );
}
