import React, { useState } from 'react';
import { CRMData } from '../types';
import FocusWalkthrough from './FocusWalkthrough';
import { FEATURE_LABELS, focusActive, type FocusProfile } from '../lib/focusProfile';
import { reportFocus } from '../lib/api';

/** Settings → My features: what the walkthrough chose, and a way to change it or switch to full mode at any time. */
export default function MyFeaturesCard({ data, onUpdateData }: { data: CRMData; onUpdateData: (d: CRMData) => void }) {
  const focus = data.userProfile?.focus;
  const [editing, setEditing] = useState(false);
  const focused = focusActive(focus);
  const save = (next: FocusProfile) => { onUpdateData({ ...data, userProfile: { ...data.userProfile, focus: next } }); void reportFocus(next); setEditing(false); };
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
      <div>
        <h3 className="text-sm font-bold text-slate-900">My features</h3>
        <p className="text-xs text-slate-500 mt-0.5">Choose what Frilensa shows you. This only changes your view; your plan decides what is available.</p>
      </div>
      <p className="text-sm text-slate-700">
        {focused ? <>Showing only: <b>{focus!.features.map(id => FEATURE_LABELS[id]).filter(Boolean).join(', ')}</b>.</> : <>Showing <b>everything</b> your plan includes.</>}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setEditing(true)} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold cursor-pointer">Choose my features</button>
        {focused && <button type="button" onClick={() => save({ ...focus!, mode: 'full' })} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer">Show everything</button>}
        {!focused && !!focus?.features.length && <button type="button" onClick={() => save({ ...focus!, mode: 'focused' })} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer">Only my {focus!.features.length} chosen</button>}
      </div>
      {editing && <FocusWalkthrough mode="change" initial={focus} onDone={save} onClose={() => setEditing(false)} />}
    </div>
  );
}
