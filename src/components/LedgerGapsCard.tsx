import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { CRMData } from '../types';
import { findLedgerGaps, findPaymentVatMismatches, findLedgerMismatches } from '../lib/ledgerGaps';
import LedgerReviewModal from './LedgerReviewModal';
import PaymentVatFixModal from './PaymentVatFixModal';

const fmt = (n: number, cur: string) => `${cur} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Warns about paid invoices missing from the Ledger, payment lines with too much VAT and Ledger totals that don't match. Changes nothing by itself: each opens a review. */
export default function LedgerGapsCard({ data, businessId, onUpdateData }: { data: CRMData; businessId?: string | null; onUpdateData: (d: CRMData) => void }) {
  const gaps = useMemo(() => findLedgerGaps(data, businessId), [data, businessId]);
  const vatBad = useMemo(() => findPaymentVatMismatches(data), [data]);
  const mismatches = useMemo(() => findLedgerMismatches(data, businessId), [data, businessId]);
  const [modal, setModal] = useState<'ledger' | 'vat' | null>(null);
  if (!gaps.length && !vatBad.length && !mismatches.length) return null;
  const btn = 'h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium cursor-pointer';
  return (
    <>
      {vatBad.length > 0 && (
        <div role="note" className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2" data-testid="payment-vat-fix">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> {vatBad.length} payment line{vatBad.length === 1 ? ' shows' : 's show'} too much VAT</p>
          <p className="text-sm text-amber-900">Part payments were recorded with the whole invoice's VAT. Each payment should carry only its share. You'll see each line before anything changes.</p>
          <button type="button" onClick={() => setModal('vat')} className={btn}>Review the lines</button>
        </div>
      )}
      {mismatches.length > 0 && (
        <div role="note" className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2" data-testid="ledger-mismatch">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> {mismatches.length} invoice{mismatches.length === 1 ? '' : 's'} where the Ledger doesn't match what was received</p>
          <ul className="text-sm text-amber-900 list-disc pl-5">
            {mismatches.map(m => <li key={m.docId}>{m.number}{m.client ? ` · ${m.client}` : ''}: Ledger {fmt(m.inLedger, m.currency)} vs received {fmt(m.received, m.currency)} ({m.difference > 0 ? 'Ledger is higher by ' : 'Ledger is lower by '}{fmt(Math.abs(m.difference), m.currency)})</li>)}
          </ul>
        </div>
      )}
      {gaps.length > 0 && (
        <div role="note" className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3" data-testid="ledger-gaps">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> {gaps.length === 1 ? 'A paid invoice is' : `${gaps.length} paid invoices are`} not linked to your Ledger</p>
          <p className="text-sm text-amber-900">Money is recorded as received, but there is no Ledger line linked to {gaps.length === 1 ? 'it' : 'them'}. A line you entered by hand may already be the same payment: review before anything is added so it isn't counted twice.</p>
          <ul className="text-sm text-amber-900 list-disc pl-5">
            {gaps.map(g => <li key={g.docId}>{g.number}{g.client ? ` · ${g.client}` : ''} · {fmt(g.missing, g.currency)} not linked{g.matches.length ? ` · ${g.matches.length} possible match${g.matches.length === 1 ? '' : 'es'}` : ''}</li>)}
          </ul>
          <button type="button" onClick={() => setModal('ledger')} className={btn}>Review {gaps.length === 1 ? 'it' : `all ${gaps.length}`}</button>
        </div>
      )}
      {modal === 'ledger' && <LedgerReviewModal data={data} businessId={businessId} onUpdateData={onUpdateData} onClose={() => setModal(null)} />}
      {modal === 'vat' && <PaymentVatFixModal data={data} onUpdateData={onUpdateData} onClose={() => setModal(null)} />}
    </>
  );
}
