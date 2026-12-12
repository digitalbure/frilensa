import { useMemo } from 'react';
import { HeartPulse, ChevronRight } from 'lucide-react';
import type { CRMData } from '../types';
import { booksHealth, type HealthTab } from '../lib/booksHealth';
import { addMissingLedgerEntries, fixPaymentLineVat } from '../lib/ledgerGaps';
import { appConfirm } from '../lib/appConfirm';
import { showToast } from '../lib/toast';

/** Home: what is missing from this business's books, each gap with one button. Changes only after you confirm. */
export default function BooksHealthCard({ data, today, onUpdateData, onNavigateToTab }: {
  data: CRMData; today: string; onUpdateData: (d: CRMData) => void; onNavigateToTab: (tab: HealthTab) => void;
}) {
  const gaps = useMemo(() => booksHealth(data, data.activeBusinessId, today), [data, today]);
  if (!gaps.length) return null;

  const fix = async (id: string) => {
    if (id === 'ledger') {
      if (!(await appConfirm('Add the missing Ledger entries for your paid invoices? Each is dated on the day the payment was recorded. Nothing else changes.', { confirmLabel: 'Add to Ledger', danger: false, title: 'Add missing entries' }))) return;
      const r = addMissingLedgerEntries(data);
      onUpdateData(r.data);
      showToast(`Added ${r.added} Ledger entr${r.added === 1 ? 'y' : 'ies'}.`);
    } else if (id === 'paymentVat') {
      if (!(await appConfirm('Correct the VAT on these payment lines so each shows its share of the invoice\'s VAT? Invoices and your VAT return are not changed.', { confirmLabel: 'Correct VAT', danger: false, title: 'Correct payment VAT' }))) return;
      const r = fixPaymentLineVat(data);
      onUpdateData(r.data);
      showToast(`Corrected ${r.fixed} payment line${r.fixed === 1 ? '' : 's'}.`);
    }
  };

  return (
    <section aria-label="Books health" data-testid="books-health" className="bg-white rounded-2xl border border-amber-200 shadow-xs p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <HeartPulse className="w-4 h-4 text-amber-600" aria-hidden="true" /> Books health
        <span className="text-xs font-normal text-slate-500">{gaps.length} thing{gaps.length === 1 ? '' : 's'} to look at</span>
      </h2>
      <ul className="mt-3 divide-y divide-slate-100">
        {gaps.map(g => (
          <li key={g.id} className="py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">{g.title}</p>
              <p className="text-xs text-slate-500 mt-0.5">{g.detail}</p>
            </div>
            <button type="button"
              onClick={() => g.action.kind === 'fix' ? fix(g.id) : onNavigateToTab(g.action.tab)}
              className="shrink-0 h-9 px-3 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium inline-flex items-center gap-1 cursor-pointer">
              {g.action.label}{g.action.kind === 'open' && <ChevronRight className="w-4 h-4" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
