import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Search, X, User, FileText, FolderKanban, Tag, LayoutDashboard, Settings as SettingsIcon, CornerDownLeft } from 'lucide-react';
import type { CRMData } from '../types';
import { searchAll, suggestedScreens, type ResultKind, type SearchResult } from '../lib/globalSearch';
import { sharedWorkspace } from '../lib/db';
import { useVisibleTabs } from '../lib/useVisibleTabs';

const KIND_LABEL: Record<ResultKind, string> = { client: 'Clients', document: 'Documents', project: 'Projects', service: 'Services', screen: 'Go to', setting: 'Settings' };
const KIND_ORDER: ResultKind[] = ['client', 'document', 'project', 'service', 'screen', 'setting'];
const KIND_ICON: Record<ResultKind, typeof User> = { client: User, document: FileText, project: FolderKanban, service: Tag, screen: LayoutDashboard, setting: SettingsIcon };

interface Props { open: boolean; data: CRMData; onClose: () => void; onPick: (r: SearchResult) => void }

/** Search from anywhere (Ctrl/Cmd+K, or the Search button). Searches what is already on this device; sends nothing anywhere. */
/** Mounted only while open, so every opening starts with an empty box. */
export default function GlobalSearch(props: Props) {
  return props.open ? <SearchDialog {...props} /> : null;
}

function SearchDialog({ open, data, onClose, onPick }: Props) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const tabs = useVisibleTabs(data.userProfile?.focus);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const results = useMemo<SearchResult[]>(() => {
    if (!query.trim()) return suggestedScreens(tabs);
    const found = searchAll(data, query, { tabs, settings: !sharedWorkspace(), limit: 30 });
    // Group by kind in a fixed order, keeping each group's best-first order.
    return KIND_ORDER.flatMap(k => found.filter(r => r.kind === k));
  }, [query, data, tabs]);

  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => { document.getElementById(`gs-${index}`)?.scrollIntoView({ block: 'nearest' }); }, [index]);

  const pick = (r: SearchResult | undefined) => { if (r) { onClose(); onPick(r); } };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(i => Math.min(results.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(results[index]); }
  };

  let lastKind: ResultKind | null = null;
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-slate-900/50 sm:pt-[12vh]" onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKey} onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white sm:rounded-2xl shadow-2xl flex flex-col max-h-[100dvh] sm:max-h-[70vh] overflow-hidden" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-100">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input ref={inputRef} value={query} onChange={e => setQuery(e.target.value)} placeholder="Search clients, invoices, projects, settings…"
            aria-label="Search" aria-controls="gs-list" autoFocus autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
            className="flex-1 min-w-0 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 bg-transparent outline-none py-1" />
          <button type="button" onClick={onClose} aria-label="Close search" className="p-2 rounded-lg text-slate-400 hover:text-slate-700 min-h-[36px] min-w-[36px] flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>
        <div id="gs-list" role="listbox" className="overflow-y-auto overscroll-contain py-1 flex-1">
          {results.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing found for “{query.trim()}”.</p>}
          {results.map((r, i) => {
            const Icon = KIND_ICON[r.kind];
            const heading = r.kind !== lastKind ? (query.trim() ? KIND_LABEL[r.kind] : 'Go to') : null;
            lastKind = r.kind;
            const on = i === index;
            return (
              <div key={r.key}>
                {heading && <p className="px-4 pt-2 pb-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">{heading}</p>}
                <button id={`gs-${i}`} type="button" role="option" aria-selected={on} onMouseMove={() => setIndex(i)} onClick={() => pick(r)}
                  className={`w-full flex items-center gap-3 px-4 py-2.5 text-left min-h-[48px] touch-manipulation ${on ? 'bg-sky-50' : ''}`}>
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${on ? 'bg-sky-100 text-sky-700' : 'bg-slate-100 text-slate-500'}`}><Icon className="w-4 h-4" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-800 truncate">{r.title}</span>{r.subtitle && <span className="block text-[11px] text-slate-500 truncate">{r.subtitle}</span>}</span>
                  {on && <CornerDownLeft className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="hidden sm:flex items-center gap-3 px-4 py-2 border-t border-slate-100 text-[10px] text-slate-400"><span>↑↓ to move</span><span>Enter to open</span><span>Esc to close</span></div>
      </div>
    </div>
  );
}
