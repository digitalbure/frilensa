import { useMemo } from 'react';
import type { CRMData } from '../types';
import { whoOwesMe, taxOwed, monthInOut } from '../lib/simpleHome';
import { formatCurrencyAmount } from '../lib/currencies';
import { PACK_CURRENCY } from '../lib/countryPack';

/** Simple mode Home: who owes me, what I owe FRCS, and what came in and went out this month. */
export default function SimpleHomeCard({ data, today, onOpen }: { data: CRMData; today: string; onOpen: (tab: 'billing' | 'services') => void }) {
  const biz = data.activeBusinessId;
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const owed = useMemo(() => whoOwesMe(data, biz), [data, biz]);
  const tax = useMemo(() => taxOwed(data, biz, today), [data, biz, today]);
  const month = useMemo(() => monthInOut(data, biz, today), [data, biz, today]);
  const money = (n: number, c = home) => formatCurrencyAmount(n, c, { showCode: false });
  const tile = 'text-left bg-white rounded-2xl border border-slate-200 p-4 shadow-xs';
  return (
    <section aria-label="Your money at a glance" data-testid="simple-home" className="grid grid-cols-1 md:grid-cols-3 gap-3">
      <button type="button" onClick={() => onOpen('billing')} className={`${tile} cursor-pointer hover:border-sky-300`} data-testid="home-owed-to-me">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Who owes me</p>
        {owed.lines.length === 0
          ? <p className="mt-1 text-lg font-extrabold text-slate-900">Nobody. You are all paid up.</p>
          : owed.lines.map(l => <p key={l.currency} className="mt-1 text-lg font-extrabold text-slate-900">{money(l.amount, l.currency)}</p>)}
        {owed.invoices > 0 && <p className="mt-1 text-xs text-slate-500">{owed.invoices} unpaid invoice{owed.invoices === 1 ? '' : 's'}</p>}
      </button>
      <button type="button" onClick={() => onOpen('services')} className={`${tile} cursor-pointer hover:border-sky-300`} data-testid="home-owed-to-frcs">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">What I owe FRCS</p>
        {tax
          ? <>
              <p className="mt-1 text-lg font-extrabold text-slate-900">{tax.refund ? `FRCS owes you ${money(-tax.amount, tax.currency)}` : money(tax.amount, tax.currency)}</p>
              <p className="mt-1 text-xs text-slate-500">VAT for {tax.period.from} to {tax.period.to}</p>
            </>
          : <p className="mt-1 text-sm text-slate-700">You are not charging VAT, so there is no VAT to pay.</p>}
      </button>
      <div className={tile} data-testid="home-month">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">This month</p>
        <p className="mt-1 text-sm text-slate-800">Came in <strong className="text-emerald-700">{money(month.moneyIn)}</strong></p>
        <p className="text-sm text-slate-800">Went out <strong className="text-rose-700">{money(month.moneyOut)}</strong></p>
      </div>
    </section>
  );
}
