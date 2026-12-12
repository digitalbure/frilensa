import { useMemo, useState } from 'react';
import { plain } from '../lib/simpleMode';
import { useSimple } from './ViewModeContext';
import { HeartPulse, ChevronRight } from 'lucide-react';
import type { CRMData } from '../types';
import { booksHealth, groupByUrgency, URGENCY_TITLE, type HealthTab, type HealthGap } from '../lib/booksHealth';
import { applyPaymentLinks, findPaymentLinkProposals } from '../lib/ledgerGaps';
import LedgerReviewModal from './LedgerReviewModal';
import AddLedgerLinesModal from './AddLedgerLinesModal';
import ReceiptsFixModal from './ReceiptsFixModal';
import HomeAmountsModal from './HomeAmountsModal';
import PaymentVatFixModal from './PaymentVatFixModal';
import SplitDifferenceModal from './SplitDifferenceModal';
import { appConfirm } from '../lib/appConfirm';
import { showToast } from '../lib/toast';

/** Home: what is missing from this business's books, each gap with one button. Changes only after you confirm. */
export default function BooksHealthCard({ data, today, onUpdateData, onNavigateToTab }: {
  data: CRMData; today: string; onUpdateData: (d: CRMData) => void; onNavigateToTab: (tab: HealthTab, docId?: string) => void;
}) {
  const simple = useSimple();
  const [modal, setModal] = useState<'ledger' | 'vat' | 'addLines' | 'homeAmounts' | 'receipts' | null>(null);
  const [splitDoc, setSplitDoc] = useState<string | null>(null);
  const gaps = useMemo(() => booksHealth(data, data.activeBusinessId, today).filter(g => !(simple && g.id === 'accounts')), [data, today, simple]);
  if (!gaps.length) return null;

  const fix = async (id: string) => {
    if (id === 'paymentLinks') {
      const n = findPaymentLinkProposals(data, data.activeBusinessId).length;
      if (!(await appConfirm(`Link ${n} payment${n === 1 ? '' : 's'} to the Ledger line${n === 1 ? '' : 's'} already recorded for ${n === 1 ? 'it' : 'them'}? Only the link is added. No amount, date or category changes.`, { confirmLabel: 'Link them', danger: false, title: 'Link payments to the Ledger' }))) return;
      const r = applyPaymentLinks(data);
      onUpdateData(r.data);
      showToast(`Linked ${r.linked} payment${r.linked === 1 ? '' : 's'}.`);
      return;
    }
    if (id === 'ledger') setModal('addLines');
  };

  return (
    <section aria-label="Books health" data-testid="books-health" className="bg-white rounded-2xl border border-amber-200 shadow-xs p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <HeartPulse className="w-4 h-4 text-amber-600" aria-hidden="true" /> {simple ? 'Things to check' : 'Books health'}
        <span className="text-xs font-normal text-slate-500">{gaps.length} thing{gaps.length === 1 ? '' : 's'} to look at</span>
      </h2>
      {groupByUrgency<HealthGap>(gaps).map(grp => (
        <div key={grp.urgency} className="mt-3" data-testid={`health-group-${grp.urgency}`}>
          <h3 className={`text-xs font-bold uppercase tracking-wide ${grp.urgency === 'wrong' ? 'text-rose-700' : grp.urgency === 'links' ? 'text-amber-700' : 'text-slate-500'}`}>{plain(URGENCY_TITLE[grp.urgency].title, simple)} <span className="font-normal normal-case text-slate-500">({grp.gaps.length})</span></h3>
          <p className="text-[11px] text-slate-500">{plain(URGENCY_TITLE[grp.urgency].help, simple)}</p>
        <ul className="divide-y divide-slate-100">
          {grp.gaps.map(g => (
          <li key={g.id} className="py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">{plain(g.title, simple)}</p>
              <p className="text-xs text-slate-500 mt-0.5">{plain(g.detail, simple)}</p>
              {g.items && (
                <ul className="mt-1 space-y-0.5">
                  {g.items.map((it, i) => (
                    <li key={i} className="text-xs text-slate-700">
                      {it.docId ? <button type="button" onClick={() => onNavigateToTab('billing', it.docId)} className="underline text-sky-800 cursor-pointer text-left">{it.label}</button> : it.label}
                      {it.canSplit && it.docId && <button type="button" onClick={() => setSplitDoc(it.docId!)} className="ml-2 text-sky-800 font-medium cursor-pointer hover:underline">Split the difference</button>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button type="button"
              onClick={() => g.action.kind === 'fix' ? fix(g.id) : g.action.kind === 'review' ? setModal(g.id === 'paymentVat' ? 'vat' : g.id === 'homeAmounts' ? 'homeAmounts' : g.id === 'receipts_mismatch' ? 'receipts' : 'ledger') : onNavigateToTab(g.action.tab, g.items?.[0]?.docId)}
              className="shrink-0 h-9 px-3 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium inline-flex items-center gap-1 cursor-pointer">
              {plain(g.action.label, simple)}{g.action.kind !== 'fix' && <ChevronRight className="w-4 h-4" aria-hidden="true" />}
            </button>
          </li>
          ))}
        </ul>
        </div>
      ))}
      {modal === 'ledger' && <LedgerReviewModal data={data} businessId={data.activeBusinessId} onUpdateData={onUpdateData} onClose={() => setModal(null)} />}
      {splitDoc && <SplitDifferenceModal data={data} docId={splitDoc} onUpdateData={onUpdateData} onClose={() => setSplitDoc(null)} />}
      {modal === 'addLines' && <AddLedgerLinesModal data={data} onUpdateData={onUpdateData} onClose={() => setModal(null)} />}
      {modal === 'receipts' && <ReceiptsFixModal data={data} onUpdateData={onUpdateData} onClose={() => setModal(null)} />}
      {modal === 'homeAmounts' && <HomeAmountsModal data={data} onUpdateData={onUpdateData} onClose={() => setModal(null)} />}
      {modal === 'vat' && <PaymentVatFixModal data={data} onUpdateData={onUpdateData} onClose={() => setModal(null)} />}
    </section>
  );
}
