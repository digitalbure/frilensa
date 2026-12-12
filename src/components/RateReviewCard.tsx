import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { CRMData } from '../types';
import Card from './ui/Card';
import Button from './ui/Button';
import { paymentsOnEstimatedRate, confirmPaymentRate } from '../lib/rateReview';
import { foreignText } from '../lib/figures';
import { formatDate } from '../lib/format';
import { plural } from '../lib/plural';

/** Needs review: foreign payments whose exchange rate was never saved. Their amounts are estimates until confirmed. */
export default function RateReviewCard({ data, today, onUpdateData, onOpenInvoice }: { data: CRMData; today: string; onUpdateData: (d: CRMData) => void; onOpenInvoice: (docId: string) => void }) {
  const items = useMemo(() => paymentsOnEstimatedRate(data, data.activeBusinessId, today), [data, today]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const home = data.userProfile?.defaultCurrency || 'FJD';
  if (items.length === 0) return null;

  const confirm = (docId: string, paymentId: string) => {
    const res = confirmPaymentRate(data, docId, paymentId, Number(values[`${docId}:${paymentId}`]));
    if (res.error) { setError(res.error); return; }
    setError(null);
    onUpdateData(res.data);
  };

  return (
    <Card>
      <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-700" aria-hidden="true" /> Needs review</h2>
      <p className="text-sm text-slate-600 mt-1">{plural(items.length, 'foreign payment')} on an estimated exchange rate. Enter what actually reached your account in {home} to make each one final. Until then your totals use the estimate.</p>
      {error && <p role="alert" className="text-sm text-red-700 mt-2">{error}</p>}
      <ul className="mt-3 divide-y divide-slate-100">
        {items.map(it => {
          const key = `${it.docId}:${it.paymentId}`;
          return (
            <li key={key} className="py-3 flex flex-wrap items-center gap-3 text-sm">
              <div className="min-w-0 flex-1">
                <button type="button" onClick={() => onOpenInvoice(it.docId)} className="text-sky-800 hover:underline cursor-pointer text-left">{it.label}</button>
                <p className="text-xs text-slate-600">{formatDate(it.date)}{it.party ? ` · ${it.party}` : ''}</p>
                {it.foreign && <p className="text-xs text-amber-800">{foreignText(it.foreign, it.amount, home)}</p>}
              </div>
              <label className="sr-only" htmlFor={`rr-${key}`}>Amount received in {home}</label>
              <input id={`rr-${key}`} inputMode="decimal" placeholder={`${home} received`} value={values[key] || ''} onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))}
                className="w-36 bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm num" />
              <Button variant="secondary" onClick={() => confirm(it.docId, it.paymentId)}>Confirm</Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
