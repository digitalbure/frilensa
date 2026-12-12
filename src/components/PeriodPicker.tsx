import { useMemo, useState } from 'react';
import TypedDateInput from './TypedDateInput';
import type { Business } from '../types';
import { periodFor, periodLabel, type Period, type PeriodKind } from '../lib/figures';

const OPTIONS: { kind: PeriodKind; label: string }[] = [
  { kind: 'fytd', label: 'Financial year to date' },
  { kind: 'this_month', label: 'This month' },
  { kind: 'last_month', label: 'Last month' },
  { kind: 'quarter', label: 'This quarter' },
  { kind: 'all', label: 'All time' },
  { kind: 'custom', label: 'Choose dates' }
];

export const todayIso = () => new Date().toISOString().slice(0, 10);

/** The period a screen shows. Starts on the business's financial year to date (calendar year if none is set). */
export function usePeriod(business: Pick<Business, 'financialYearStartMonth'> | undefined, initial: PeriodKind = 'fytd') {
  const [kind, setKind] = useState<PeriodKind>(initial);
  const [custom, setCustom] = useState<{ from: string; to: string }>({ from: todayIso().slice(0, 4) + '-01-01', to: todayIso() });
  const today = todayIso();
  const period: Period = useMemo(() => periodFor(kind, business, today, custom), [kind, business?.financialYearStartMonth, today, custom.from, custom.to]);
  return { period, kind, setKind, custom, setCustom, today };
}

export default function PeriodPicker({ state, className = '' }: { state: ReturnType<typeof usePeriod>; className?: string }) {
  const { kind, setKind, custom, setCustom, period } = state;
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <label className="sr-only" htmlFor="period-picker">Period</label>
      <select id="period-picker" value={kind} onChange={e => setKind(e.target.value as PeriodKind)}
        className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 cursor-pointer">
        {OPTIONS.map(o => <option key={o.kind} value={o.kind}>{o.label}</option>)}
      </select>
      {kind === 'custom' ? (
        <>
          <TypedDateInput aria-label="From" value={custom.from} onChange={e => setCustom({ ...custom, from: e.target.value })} className="bg-white border border-slate-200 rounded-lg px-2 py-2 text-sm" />
          <span className="text-sm text-slate-600">to</span>
          <TypedDateInput aria-label="To" value={custom.to} onChange={e => setCustom({ ...custom, to: e.target.value })} className="bg-white border border-slate-200 rounded-lg px-2 py-2 text-sm" />
        </>
      ) : (
        <span className="text-sm text-slate-600">{periodLabel(period)}</span>
      )}
    </div>
  );
}
