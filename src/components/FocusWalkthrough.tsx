import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, LayoutGrid, Sparkles, X } from 'lucide-react';
import { FEATURES, GOALS, HEARD_FROM, USE_CASES, finishFocus, skippedFocus, suggestFeatures, type FocusMode, type FocusProfile } from '../lib/focusProfile';
import BrandMark from './BrandMark';

interface Props {
  /** The current choices, when changing them later (Settings). */
  initial?: FocusProfile;
  /** First login (shows "skip") or a later change from Settings. */
  mode: 'first' | 'change';
  onDone: (focus: FocusProfile) => void;
  onClose?: () => void;
}

const STEPS = ['About you', 'Your goals', 'Your features', 'Your view'];

const Chip = ({ on, onClick, label, hint }: { key?: React.Key; on: boolean; onClick: () => void; label: string; hint?: string }) => (
  <button type="button" onClick={onClick} aria-pressed={on}
    className={`w-full text-left rounded-xl border p-3 flex items-start gap-3 cursor-pointer transition-all ${on ? 'border-sky-500 bg-sky-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
    <span className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${on ? 'bg-sky-600 border-sky-600 text-white' : 'border-slate-300'}`}>{on && <Check className="w-3.5 h-3.5" />}</span>
    <span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">{label}</span>{hint && <span className="block text-xs text-slate-500">{hint}</span>}</span>
  </button>
);

/** The multi-step "set up Frilensa for how you work" walkthrough. */
export default function FocusWalkthrough({ initial, mode, onDone, onClose }: Props) {
  const [step, setStep] = useState(0);
  const [role, setRole] = useState(initial?.role || '');
  const [heard, setHeard] = useState(initial?.heardFrom || '');
  const [goals, setGoals] = useState<string[]>(initial?.goals || []);
  const [features, setFeatures] = useState<string[]>(initial?.features || []);
  const [touched, setTouched] = useState(!!initial?.features?.length);
  const [view, setView] = useState<FocusMode>(initial?.mode === 'focused' ? 'focused' : 'full');

  const toggle = (list: string[], id: string) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];
  const suggested = (r: string, g: string[]) => suggestFeatures(r, g);
  // Features start from the role and goals until the person edits the list themselves.
  const next = () => {
    if (step === 1 && !touched) setFeatures(suggested(role, goals));
    setStep(s => Math.min(STEPS.length - 1, s + 1));
  };
  const finish = (m: FocusMode) => onDone(finishFocus({ role, goals, features, mode: features.length ? m : 'full', heardFrom: heard || undefined }));
  const last = step === STEPS.length - 1;
  const canNext = step === 0 ? !!role : step === 2 ? features.length > 0 : true;

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Set up Frilensa for how you work">
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92vh]">
        <div className="px-5 pt-5 pb-3 flex items-center gap-3">
          <BrandMark size={32} />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Step {step + 1} of {STEPS.length} · {STEPS[step]}</p>
            <div className="mt-1.5 flex gap-1">{STEPS.map((_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i <= step ? 'bg-sky-600' : 'bg-slate-200'}`} />)}</div>
          </div>
          {mode === 'change' && onClose && <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>}
        </div>

        <div className="px-5 pb-4 overflow-y-auto flex-1 space-y-2">
          {step === 0 && (<>
            <h2 className="text-xl font-extrabold text-slate-900">{mode === 'first' ? 'Welcome! What will you use Frilensa for?' : 'What do you use Frilensa for?'}</h2>
            <p className="text-sm text-slate-500 pb-1">This lets us show you only what you need. You can change it any time in Settings.</p>
            {USE_CASES.map(o => <Chip key={o.id} on={role === o.id} onClick={() => setRole(o.id)} label={o.label} hint={o.hint} />)}
            {mode === 'first' && (
              <div className="pt-3">
                <label htmlFor="heard" className="text-xs font-bold text-slate-500">How did you hear about us? (optional)</label>
                <select id="heard" value={heard} onChange={e => setHeard(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm">
                  <option value="">Prefer not to say</option>
                  {HEARD_FROM.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              </div>
            )}
          </>)}

          {step === 1 && (<>
            <h2 className="text-xl font-extrabold text-slate-900">What do you want to get done?</h2>
            <p className="text-sm text-slate-500 pb-1">Pick as many as you like.</p>
            {GOALS.map(o => <Chip key={o.id} on={goals.includes(o.id)} onClick={() => { setGoals(toggle(goals, o.id)); }} label={o.label} hint={o.hint} />)}
          </>)}

          {step === 2 && (<>
            <h2 className="text-xl font-extrabold text-slate-900">Which parts of Frilensa do you need?</h2>
            <p className="text-sm text-slate-500 pb-1">We've ticked what fits your answers. Add or remove anything.</p>
            {FEATURES.map(o => <Chip key={o.id} on={features.includes(o.id)} onClick={() => { setTouched(true); setFeatures(toggle(features, o.id)); }} label={o.label} hint={o.hint} />)}
          </>)}

          {step === 3 && (<>
            <h2 className="text-xl font-extrabold text-slate-900">How would you like to see Frilensa?</h2>
            <p className="text-sm text-slate-500 pb-1">Either way you can switch later in Settings → My features. Your plan decides what is available.</p>
            <button type="button" onClick={() => setView('focused')} aria-pressed={view === 'focused'} className={`w-full text-left rounded-2xl border-2 p-4 cursor-pointer ${view === 'focused' ? 'border-sky-500 bg-sky-50' : 'border-slate-200'}`}>
              <span className="flex items-center gap-2 text-sm font-bold text-slate-900"><Sparkles className="w-4 h-4 text-sky-600" /> Only what I picked</span>
              <span className="block text-xs text-slate-500 mt-1">Hides everything else so Frilensa stays simple: {features.map(id => FEATURES.find(f => f.id === id)?.label).filter(Boolean).join(', ') || 'nothing picked'}.</span>
            </button>
            <button type="button" onClick={() => setView('full')} aria-pressed={view === 'full'} className={`w-full text-left rounded-2xl border-2 p-4 cursor-pointer ${view === 'full' ? 'border-sky-500 bg-sky-50' : 'border-slate-200'}`}>
              <span className="flex items-center gap-2 text-sm font-bold text-slate-900"><LayoutGrid className="w-4 h-4 text-sky-600" /> Everything (full mode)</span>
              <span className="block text-xs text-slate-500 mt-1">Every feature your plan includes, ready to use.</span>
            </button>
          </>)}
        </div>

        <div className="px-5 py-4 border-t border-slate-100 flex items-center gap-2" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}>
          {step > 0 ? <button type="button" onClick={() => setStep(step - 1)} className="px-3 py-2.5 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100 flex items-center gap-1 cursor-pointer"><ArrowLeft className="w-4 h-4" /> Back</button>
            : mode === 'first' ? <button type="button" onClick={() => onDone(skippedFocus())} className="px-3 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 cursor-pointer">Skip, show me everything</button> : <span />}
          <span className="flex-1" />
          {!last
            ? <button type="button" disabled={!canNext} onClick={next} className="px-5 py-2.5 rounded-xl bg-sky-600 text-white text-sm font-bold disabled:opacity-40 flex items-center gap-1.5 cursor-pointer">Next <ArrowRight className="w-4 h-4" /></button>
            : <button type="button" onClick={() => finish(view)} className="px-5 py-2.5 rounded-xl bg-sky-600 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer"><Check className="w-4 h-4" /> {mode === 'first' ? 'Start using Frilensa' : 'Save'}</button>}
        </div>
      </div>
    </div>
  );
}
