import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { CRMData } from '../types';
import { findLedgerGaps, addMissingLedgerEntries, findPaymentVatMismatches, fixPaymentLineVat } from '../lib/ledgerGaps';
import { appConfirm } from '../lib/appConfirm';

const fmt = (n: number, cur: string) => `${cur} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Warns about paid invoices that are missing from the Ledger and adds them when asked. Never changes anything by itself. */
export default function LedgerGapsCard({ data, businessId, onUpdateData }: { data: CRMData; businessId?: string | null; onUpdateData: (d: CRMData) => void }) {
  const gaps = useMemo(() => findLedgerGaps(data, businessId), [data, businessId]);
  const vatBad = useMemo(() => findPaymentVatMismatches(data), [data]);
  const fixVat = async () => {
    if (!(await appConfirm(`Correct the VAT on ${vatBad.length} payment line${vatBad.length === 1 ? '' : 's'}? Each will show its share of the invoice's VAT instead of the whole amount. Invoices and your VAT return are not changed.`, { confirmLabel: 'Correct VAT', danger: false, title: 'Correct payment VAT' }))) return;
    onUpdateData(fixPaymentLineVat(data).data);
  };
  if (!gaps.length && !vatBad.length) return null;
  const add = async (docIds?: string[]) => {
    const what = docIds ? `Add the missing Ledger entry for invoice ${gaps.find(g => g.docId === docIds[0])?.number}?` : `Add Ledger entries for ${gaps.length} paid invoice${gaps.length === 1 ? '' : 's'}?`;
    if (!(await appConfirm(`${what} Each is dated on the day the payment was recorded. Nothing else changes.`, { confirmLabel: 'Add to Ledger', danger: false, title: 'Add missing entries' }))) return;
    onUpdateData(addMissingLedgerEntries(data, docIds).data);
  };
  const vatBox = vatBad.length > 0 && (
    <div role="note" className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2" data-testid="payment-vat-fix">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> {vatBad.length} payment line{vatBad.length === 1 ? ' shows' : 's show'} too much VAT</p>
      <p className="text-sm text-amber-900">Part payments were recorded with the whole invoice's VAT. Each payment should carry only its share.</p>
      <button type="button" onClick={fixVat} className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium cursor-pointer">Correct VAT on {vatBad.length} line{vatBad.length === 1 ? '' : 's'}</button>
    </div>
  );
  if (!gaps.length) return vatBox || null;
  return (
    <>
    {vatBox}
    <div role="note" className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3" data-testid="ledger-gaps">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> {gaps.length === 1 ? 'A paid invoice is' : `${gaps.length} paid invoices are`} not in your Ledger</p>
      <p className="text-sm text-amber-900">Money has been recorded as received on {gaps.length === 1 ? 'this invoice' : 'these invoices'}, but there is no Ledger entry for it, so your account balances and reports leave it out.</p>
      <ul className="divide-y divide-amber-200 border border-amber-200 rounded-lg bg-white text-sm">
        {gaps.map(g => (
          <li key={g.docId} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="min-w-0 truncate"><span className="font-medium text-slate-900">{g.number}</span>{g.client ? <span className="text-slate-500"> · {g.client}</span> : null} <span className="text-slate-500">· {fmt(g.missing, g.currency)} missing</span></span>
            <button type="button" onClick={() => add([g.docId])} className="shrink-0 h-8 px-3 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">Add entry</button>
          </li>
        ))}
      </ul>
      {gaps.length > 1 && <button type="button" onClick={() => add()} className="h-10 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium cursor-pointer">Add all {gaps.length}</button>}
    </div>
    </>
  );
}
