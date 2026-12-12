import { useEffect, useState } from 'react';
import { Plus, X, FileText, FileCheck2, UserPlus, Receipt, ArrowDownToLine, Camera } from 'lucide-react';
import { quickActions, quickCreateVisible, type QuickAction, type QuickId } from '../lib/quickCreate';

const ICONS: Record<QuickId, typeof Plus> = { invoice: FileText, quote: FileCheck2, client: UserPlus, expense: Receipt, 'money-in': ArrowDownToLine, receipt: Camera };

interface Props {
  activeTab: string;
  /** Screens the person can see (walkthrough, modules and shared books already applied). */
  visibleTabs: string[];
  role: 'owner' | 'editor' | 'viewer';
  onPick: (action: QuickAction) => void;
}

/** Phone: a "+ New" button above the bottom bar that opens a short menu of what people create most. */
export default function QuickCreateButton({ activeTab, visibleTabs, role, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const actions = quickActions(visibleTabs, role);
  const shown = actions.length > 0 && quickCreateVisible(activeTab);

  useEffect(() => { setOpen(false); }, [activeTab]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;
  const bottom = 'calc(4.75rem + env(safe-area-inset-bottom, 0px))';
  return (
    <div className="md:hidden">
      {open && <div className="fixed inset-0 z-20 bg-slate-900/30" onClick={() => setOpen(false)} aria-hidden="true" />}
      {open && (
        <div role="menu" aria-label="Create new" className="fixed right-3 z-30 w-60 rounded-2xl bg-white border border-slate-200 shadow-2xl shadow-slate-900/20 p-2" style={{ bottom: `calc(${bottom} + 3.5rem)` }}>
          {actions.map(a => {
            const Icon = ICONS[a.id];
            return (
              <button key={a.id} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(a); }} className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100 min-h-[48px] touch-manipulation">
                <span className="w-8 h-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center shrink-0"><Icon className="w-4 h-4" /></span>
                <span className="min-w-0"><span className="block text-sm font-bold text-slate-800">{a.label}</span><span className="block text-[11px] text-slate-500 truncate">{a.hint}</span></span>
              </button>
            );
          })}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={open ? 'Close create menu' : 'New'}
        className="fixed right-3 z-30 h-12 rounded-full bg-sky-600 text-white shadow-lg shadow-sky-600/30 flex items-center gap-1.5 px-4 text-sm font-bold active:scale-95 transition-transform touch-manipulation"
        style={{ bottom }}
      >
        {open ? <X className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
        <span>{open ? 'Close' : 'New'}</span>
      </button>
    </div>
  );
}
