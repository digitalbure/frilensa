import { Info, AlertTriangle } from 'lucide-react';
import type { CRMData } from '../types';
import { fiscalNotice, fiscalNoticeText } from '../lib/fiscalNotice';

/** Finance → VAT return: a reminder about FRCS fiscal invoices (VMS). It suggests; it never blocks or changes anything. */
export default function FiscalNoticeCard({ data, businessId }: { data: CRMData; businessId?: string }) {
  const business = businessId ? data.businesses.find(b => b.id === businessId) : data.businesses.find(b => b.id === data.activeBusinessId) || data.businesses[0];
  const notice = fiscalNotice(business, data.documents);
  const { title, body } = fiscalNoticeText(notice);
  const check = notice.level === 'check';
  const Icon = check ? AlertTriangle : Info;
  return (
    <div className={`rounded-2xl border p-3 flex gap-2.5 ${check ? 'bg-amber-50 border-amber-200' : 'bg-sky-50 border-sky-100'}`}>
      <Icon size={16} className={`shrink-0 mt-0.5 ${check ? 'text-amber-600' : 'text-sky-600'}`} />
      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-bold text-zinc-900">{title}</p>
        <p className="text-[11px] text-zinc-600 leading-relaxed">{body}</p>
      </div>
    </div>
  );
}
