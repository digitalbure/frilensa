import { useMemo, useState } from 'react';
import { UserCheck, ChevronDown } from 'lucide-react';
import type { CRMData } from '../types';
import { paidByReview, markPaidByOwner, paidByFigures } from '../lib/paidByMe';
import { appConfirm } from '../lib/appConfirm';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Expenses paid with the owner's own card but still marked as paid by the business: set "Paid by me" for all of them
 * at once. Card payments that are already in the Ledger as their own line are left out and listed, so nothing is
 * counted twice. Shows the owner's account before and after, and money in, expenses and VAT, which must not move.
 */
export default function PaidByMeCard({ data, onUpdateData }: { data: CRMData; onUpdateData: (d: CRMData) => void }) {
  const [open, setOpen] = useState(false);
  const businessId = data.activeBusinessId;
  const review = useMemo(() => paidByReview(data as any, businessId), [data, businessId]);
  const ids = review.candidates.map(e => e.id);
  const figures = useMemo(() => ids.length ? { before: paidByFigures(data, businessId), after: paidByFigures(markPaidByOwner(data, ids), businessId) } : null, [data, businessId, ids.join(',')]);
  if (!review.candidates.length && !review.excluded.length) return null;
  const total = review.candidates.reduce((s, e) => s + (e.amount || 0), 0);
  const moved = figures && (figures.before.moneyIn !== figures.after.moneyIn || figures.before.expenses !== figures.after.expenses || figures.before.vatClaimed !== figures.after.vatClaimed);

  const apply = async () => {
    if (!figures || moved) return;
    if (!(await appConfirm(`Mark ${ids.length} expense${ids.length === 1 ? '' : 's'} (${money(total)}) as paid by you? Money in, expenses and VAT stay the same.`, { confirmLabel: 'Mark as paid by me', danger: false, title: 'Paid by me' }))) return;
    const when = new Date().toISOString();
    onUpdateData({
      ...markPaidByOwner(data, ids),
      activityLogs: [{
        id: `log-paidby-${Date.now().toString(36)}`, type: 'general' as const, title: 'Marked as paid by owner',
        description: `${ids.length} expense${ids.length === 1 ? '' : 's'} (${money(total)}) marked as paid by the owner (from Ledger)`, timestamp: when,
        userEmail: data.userProfile?.email, metadata: { audit: 'paid_by', who: data.userProfile?.email || null, when, count: ids.length, screen: 'Ledger' }
      } as any, ...(data.activityLogs || [])].slice(0, 500)
    });
  };

  return (
    <div data-testid="paid-by-me" className="bg-white border border-indigo-200 rounded-2xl p-4 space-y-3">
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center justify-between gap-2 text-left cursor-pointer">
        <span className="flex items-center gap-2 text-xs font-black text-indigo-900"><UserCheck className="w-4 h-4" /> Paid with your own card, still marked as paid by the business
          <span className="text-[10px] font-bold bg-indigo-50 text-indigo-700 rounded-full px-2 py-0.5" data-testid="paid-by-count">{review.candidates.length} · {money(total)}</span></span>
        <ChevronDown className={`w-4 h-4 text-indigo-700 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 text-xs text-slate-700">
          {figures && (
            <table className="w-full text-[11px]" data-testid="paid-by-figures">
              <thead><tr className="text-left text-slate-500"><th></th><th className="text-right">Before</th><th className="text-right">After</th></tr></thead>
              <tbody>
                <tr><td>Owner's account</td><td className="text-right font-mono">{money(figures.before.ownerBalance)}</td><td className="text-right font-mono">{money(figures.after.ownerBalance)}</td></tr>
                <tr><td>Money in</td><td className="text-right font-mono">{money(figures.before.moneyIn)}</td><td className="text-right font-mono">{money(figures.after.moneyIn)}</td></tr>
                <tr><td>Expenses</td><td className="text-right font-mono">{money(figures.before.expenses)}</td><td className="text-right font-mono">{money(figures.after.expenses)}</td></tr>
                <tr><td>VAT claimed</td><td className="text-right font-mono">{money(figures.before.vatClaimed)}</td><td className="text-right font-mono">{money(figures.after.vatClaimed)}</td></tr>
              </tbody>
            </table>
          )}
          {moved && <p className="text-rose-700 font-bold" data-testid="paid-by-moved">Money in, expenses or VAT would change, so this is blocked.</p>}
          {review.excluded.length > 0 && (
            <div data-testid="paid-by-excluded">
              <p className="font-bold text-amber-800">{review.excluded.length} left out: the card payment is already in the Ledger</p>
              <ul className="mt-1 space-y-0.5 text-slate-600">
                {review.excluded.slice(0, 20).map(x => <li key={x.expense.id}>{x.expense.date} · {x.expense.vendor || x.expense.description} · {money(x.expense.amount || 0)} ({x.reason === 'linked' ? 'linked line' : 'same date and amount'}: {x.ledgerLine.description})</li>)}
              </ul>
            </div>
          )}
          <button type="button" data-testid="paid-by-apply" disabled={!ids.length || !!moved} onClick={apply}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold disabled:opacity-40 cursor-pointer">Mark {ids.length} as paid by me</button>
        </div>
      )}
    </div>
  );
}
