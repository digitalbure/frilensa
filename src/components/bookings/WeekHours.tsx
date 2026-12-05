import React from 'react';
import { DAY_NAMES, type Week } from '../../lib/bookingEngine';

/** Opening hours for each day of the week; unticked days are closed. Shown Monday first. */
export default function WeekHours({ value, onChange }: { value: Week; onChange: (w: Week) => void }) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const set = (d: number, patch: { open?: string; close?: string } | null) => onChange(value.map((x, i) => i === d ? (patch === null ? null : { open: patch.open ?? x?.open ?? '08:00', close: patch.close ?? x?.close ?? '17:00' }) : x));
  const input = 'bg-white border border-slate-200 rounded-lg py-1 px-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200';
  return (
    <div className="space-y-1">
      {order.map(d => {
        const day = value[d];
        return (
          <div key={d} className="flex items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 w-28 font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" checked={!!day} onChange={e => set(d, e.target.checked ? {} : null)} /> {DAY_NAMES[d]}
            </label>
            {day ? (
              <>
                <input type="time" aria-label={`${DAY_NAMES[d]} opens`} className={input} value={day.open} onChange={e => set(d, { open: e.target.value })} />
                <span className="text-slate-400">to</span>
                <input type="time" aria-label={`${DAY_NAMES[d]} closes`} className={input} value={day.close} onChange={e => set(d, { close: e.target.value })} />
              </>
            ) : <span className="text-slate-400">Closed</span>}
          </div>
        );
      })}
    </div>
  );
}
