import type { CRMData } from '../types';
import { effectiveViewMode } from '../lib/simpleMode';
import { getViewOverride, setViewOverride } from '../lib/viewModeStore';
import { sharedWorkspace } from '../lib/db';

interface Props { data: CRMData; onUpdateData?: (d: CRMData) => void }

/** Settings switch between Simple mode and Accountant mode. It changes only what is shown, never the data. */
export default function ViewModeCard({ data, onUpdateData }: Props) {
  const shared = !!sharedWorkspace();
  const mode = effectiveViewMode({ stored: data.userProfile?.viewMode, override: shared ? getViewOverride() : null, shared });
  const choose = (next: 'simple' | 'accountant') => {
    if (next === mode) return;
    if (shared) { setViewOverride(next); return; }
    onUpdateData?.({ ...data, userProfile: { ...data.userProfile, viewMode: next } });
  };
  const opt = (id: 'simple' | 'accountant', title: string, hint: string) => (
    <button type="button" role="radio" aria-checked={mode === id} onClick={() => choose(id)} data-testid={`view-mode-${id}`}
      className={`flex-1 text-left rounded-xl border p-3 transition-colors cursor-pointer ${mode === id ? 'border-sky-600 bg-sky-50' : 'border-slate-200 hover:bg-slate-50'}`}>
      <span className="block text-sm font-bold text-slate-900">{title}</span>
      <span className="block text-xs text-slate-600 mt-0.5">{hint}</span>
    </button>
  );
  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3" aria-label="Simple or Accountant mode">
      <div>
        <h3 className="text-sm font-extrabold text-slate-900">How much do you want to see?</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          {shared ? 'This choice is only for your login on this device.' : 'Switching changes only what is shown. Your records stay exactly as they are.'}
        </p>
      </div>
      <div role="radiogroup" className="flex flex-col sm:flex-row gap-2">
        {opt('simple', 'Simple', 'Home, quotes and invoices, clients, expenses, catalogue and tax.')}
        {opt('accountant', 'Accountant', 'Everything: Ledger, accounts, reconcile, payroll, rate conditions and more.')}
      </div>
    </section>
  );
}
