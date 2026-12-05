import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { engine, EngineApiError, fijiToday, sharedHeaders } from '../../lib/bookingEngineClient';
import { addDays } from '../../lib/marketplaceRental';
import type { EngineReport } from '../../lib/bookingReport';

// Bookings → Reports: how much of each thing was booked and what it earned, for a range of days.

const RANGES = [
  { id: '30', label: 'Last 30 days' },
  { id: '90', label: 'Last 90 days' },
  { id: 'month', label: 'This month' },
  { id: 'last', label: 'Last month' }
] as const;

function rangeFor(id: string, today: string): [string, string] {
  const [y, m] = today.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (id === 'month') return [`${y}-${pad(m)}-01`, today];
  if (id === 'last') { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; const first = `${py}-${pad(pm)}-01`; return [first, addDays(`${y}-${pad(m)}-01`, -1)]; }
  return [addDays(today, id === '90' ? -89 : -29), today];
}

export default function BookingReport({ currency }: { currency: string }) {
  const [range, setRange] = useState<string>('30');
  const [rep, setRep] = useState<EngineReport | null>(null);
  const [problem, setProblem] = useState('');
  const today = fijiToday();
  const [from, to] = rangeFor(range, today);

  useEffect(() => {
    setRep(null); setProblem('');
    engine.report(from, to).then(r => setRep(r.report)).catch(e => setProblem(e instanceof EngineApiError ? e.message : 'Could not load the report.'));
  }, [from, to]);

  const money = (n: number) => `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const download = async () => {
    const r = await fetch(`/api/engine/report?from=${from}&to=${to}&format=csv`, { headers: sharedHeaders() });
    if (!r.ok) { setProblem('Could not download the report.'); return; }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a'); a.href = url; a.download = `bookings-${from}-to-${to}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Report period" className="flex flex-wrap gap-1.5">
          {RANGES.map(r => <button key={r.id} type="button" aria-pressed={range === r.id} onClick={() => setRange(r.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${range === r.id ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{r.label}</button>)}
        </div>
        <button type="button" onClick={download} disabled={!rep} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"><Download className="w-3.5 h-3.5" /> Download CSV</button>
      </div>
      {problem && <p className="text-xs font-bold text-rose-600" role="alert">{problem}</p>}
      {!rep && !problem && <p className="text-xs text-slate-500">Loading…</p>}
      {rep && (
        <>
          <p className="text-xs text-slate-500">{from} to {to}. Only confirmed and finished bookings count as booked or earned. Your own blocked days aren't bookings.</p>
          <div className="grid grid-cols-3 gap-2">
            {[['Bookings', String(rep.totals.bookings)], ['Waiting', String(rep.totals.pending)], ['Revenue', money(rep.totals.revenue)]].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{k}</p><p className="text-base font-black text-slate-900 tabular-nums">{v}</p></div>
            ))}
          </div>
          {rep.resources.length === 0 ? <p className="text-sm text-slate-500">Nothing to report yet. Add a thing to book first.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-[10px] uppercase tracking-wider text-slate-500"><th className="py-2 pr-3">Thing</th><th className="px-2 text-right">Bookings</th><th className="px-2 text-right">Booked</th><th className="px-2 w-32">Used</th><th className="pl-2 text-right">Revenue</th></tr></thead>
                <tbody>
                  {rep.resources.map(r => (
                    <tr key={r.id} className="border-t border-slate-100">
                      <td className="py-2.5 pr-3 font-bold text-slate-800">{r.name}{(r.pending > 0 || r.cancelled > 0) && <span className="block font-normal text-[10px] text-slate-400">{r.pending} waiting · {r.cancelled} cancelled</span>}</td>
                      <td className="px-2 text-right tabular-nums">{r.bookings}</td>
                      <td className="px-2 text-right tabular-nums whitespace-nowrap">{r.booked} / {r.capacity} {r.unit}</td>
                      <td className="px-2"><div className="flex items-center gap-2"><div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden" role="img" aria-label={`${Math.round(r.utilisation * 100)} percent used`}><div className="h-full bg-sky-600" style={{ width: `${Math.round(r.utilisation * 100)}%` }} /></div><span className="tabular-nums text-slate-500 w-8 text-right">{Math.round(r.utilisation * 100)}%</span></div></td>
                      <td className="pl-2 text-right tabular-nums font-bold">{money(r.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
