import React, { useEffect, useRef } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import type { CRMData } from '../types';
import { firstWeek, type FirstWeekTab } from '../lib/firstWeek';

// "Your first week": a short checklist on Home for new accounts. Steps tick from what is in the books.

const todayIso = () => new Date().toISOString();

export default function FirstWeekCard({ data, onUpdateData, onNavigateToTab }: {
  data: CRMData;
  onUpdateData: (d: CRMData) => void;
  onNavigateToTab: (tab: FirstWeekTab, selectedDocId?: string) => void;
}) {
  const state = data.userProfile?.firstWeek;
  const fw = firstWeek(data, state, todayIso());
  const saved = useRef(false);

  // The first time, note when it started (and hide it for people who already have the basics done).
  useEffect(() => {
    if (!fw.start || saved.current || !data.userProfile) return;
    saved.current = true;
    onUpdateData({ ...data, userProfile: { ...data.userProfile, firstWeek: { startedAt: todayIso(), ...(fw.dismiss ? { dismissed: true } : {}) } } });
  }, [fw.start, fw.dismiss]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!fw.show) return null;
  const hide = () => onUpdateData({ ...data, userProfile: { ...data.userProfile, firstWeek: { ...(state || { startedAt: todayIso() }), dismissed: true } } });

  return (
    <section aria-label="Your first week" className="bg-white rounded-2xl border border-sky-100 shadow-xs p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-extrabold text-slate-900">Your first week</h2>
          <p className="text-xs text-slate-500 mt-0.5">{fw.done} of {fw.items.length} done. {fw.next ? `Next: ${fw.next.label.toLowerCase()}.` : ''}</p>
        </div>
        <button type="button" onClick={hide} aria-label="Hide the first-week checklist" className="p-1.5 -m-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
      </div>
      <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={fw.items.length} aria-valuenow={fw.done}>
        <div className="h-full rounded-full bg-sky-600 transition-all" style={{ width: `${(fw.done / fw.items.length) * 100}%` }} />
      </div>
      <ul className="mt-3 divide-y divide-slate-100">
        {fw.items.map(i => (
          <li key={i.id}>
            <button type="button" disabled={i.done} onClick={() => onNavigateToTab(i.tab, i.docId)} className={`w-full flex items-center gap-3 py-2.5 text-left ${i.done ? 'cursor-default' : 'cursor-pointer hover:bg-slate-50 rounded-lg'}`}>
              <span className={`w-5 h-5 rounded-full grid place-items-center shrink-0 ${i.done ? 'bg-emerald-500 text-white' : 'border-2 border-slate-300'}`}>{i.done && <Check className="w-3 h-3" strokeWidth={3} />}</span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${i.done ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{i.label}</span>
                {!i.done && <span className="block text-xs text-slate-500">{i.hint}</span>}
              </span>
              {!i.done && <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
