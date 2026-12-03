import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';

// A screen split into sections: on PC a sticky menu on the left (grouped, searchable) and one section at a
// time on the right; on phones a grouped list to tap into, with a back button (and the phone's own back
// gesture). The open section is kept in the address (?section=<id>, or another param), so it survives a
// reload and can be linked to. Used by Settings and the Admin panel.

export interface LayoutSection {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Heading the item is listed under. */
  group: string;
  /** One line under the label (phone list) and at the top of the section. */
  description?: string;
  /** Extra words the search should match (e.g. "VAT", "logo"). */
  keywords?: string;
  /** A count or short tag shown next to the label. */
  badge?: string | number;
  /** Shown in red (something needs attention). */
  alert?: boolean;
  render: () => React.ReactNode;
}

interface Props {
  title: string;
  titleIcon?: React.ComponentType<{ className?: string }>;
  sections: LayoutSection[];
  /** Address parameter that holds the open section. */
  param?: string;
  /** Shown above the sections (status messages). */
  banner?: React.ReactNode;
  /** Under the menu on PC and under the list on phones (sign out, credits). */
  footer?: React.ReactNode;
  /** Dark theme (the Admin panel). */
  dark?: boolean;
  /** Called when the section changes (for usage stats). */
  onOpen?: (id: string) => void;
}

const readParam = (param: string) => {
  try { return new URLSearchParams(window.location.search).get(param); } catch { return null; }
};
const writeParam = (param: string, value: string | null, push: boolean) => {
  try {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(param, value); else url.searchParams.delete(param);
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (push) window.history.pushState({ [param]: value }, '', next);
    else window.history.replaceState({ ...(window.history.state || {}), [param]: value }, '', next);
  } catch {}
};
const isWide = () => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 768px)').matches;

export default function SectionedLayout({ title, titleIcon: TitleIcon, sections, param = 'section', banner, footer, dark, onOpen }: Props) {
  const ids = useMemo(() => sections.map(s => s.id), [sections]);
  const valid = (id: string | null) => (id && ids.includes(id) ? id : null);
  // null = the phone's list of sections. On PC there's always a section open (the first, by default).
  const [active, setActive] = useState<string | null>(() => valid(readParam(param)));
  const [query, setQuery] = useState('');

  // The phone's back gesture closes the open section.
  useEffect(() => {
    const onPop = () => setActive(valid(readParam(param)));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [ids.join('|'), param]);

  // A section that's no longer offered (e.g. a module switched off) falls back to the list.
  useEffect(() => { if (active && !ids.includes(active)) setActive(null); }, [ids.join('|')]);

  const open = (id: string) => {
    if (id === active) return;
    // On phones opening a section is a step forward (back returns to the list); on PC it just switches.
    writeParam(param, id, !isWide() && !active);
    setActive(id);
    setQuery('');
    onOpen?.(id);
    try { window.scrollTo({ top: 0 }); } catch {}
  };
  const back = () => {
    if (window.history.state && (window.history.state as any)[param] === active) window.history.back();
    else { writeParam(param, null, false); setActive(null); }
  };

  const q = query.trim().toLowerCase();
  const shown = q ? sections.filter(s => `${s.label} ${s.description || ''} ${s.keywords || ''} ${s.group}`.toLowerCase().includes(q)) : sections;
  const groups = useMemo(() => {
    const m = new Map<string, LayoutSection[]>();
    shown.forEach(s => m.set(s.group, [...(m.get(s.group) || []), s]));
    return [...m.entries()];
  }, [shown]);
  const current = sections.find(s => s.id === active) || sections[0];

  const t = dark
    ? { page: 'text-slate-100', panel: 'bg-slate-900 border-slate-800', muted: 'text-slate-400', head: 'text-slate-500', item: 'text-slate-300 hover:bg-slate-800', itemOn: 'bg-sky-500/15 text-sky-300', input: 'bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-500', row: 'border-slate-800 active:bg-slate-800', title: 'text-slate-100' }
    : { page: 'text-zinc-900', panel: 'bg-white border-zinc-200', muted: 'text-zinc-500', head: 'text-zinc-400', item: 'text-zinc-700 hover:bg-zinc-100', itemOn: 'bg-zinc-900 text-white', input: 'bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400', row: 'border-zinc-100 active:bg-zinc-50', title: 'text-zinc-900' };

  const Badge = ({ s, on }: { s: LayoutSection; on?: boolean }) => s.badge !== undefined && s.badge !== '' ? (
    <span className={`ml-auto text-[10px] font-bold rounded-full px-1.5 py-0.5 ${s.alert ? 'bg-rose-500 text-white' : on ? 'bg-white/20' : dark ? 'bg-slate-800 text-slate-300' : 'bg-zinc-100 text-zinc-600'}`}>{s.badge}</span>
  ) : s.alert ? <span className="ml-auto w-2 h-2 rounded-full bg-rose-500" aria-label="Needs attention" /> : null;

  const searchBox = (
    <div className="relative">
      <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${t.muted}`} />
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${title.toLowerCase()}`} aria-label={`Search ${title.toLowerCase()}`}
        className={`w-full border rounded-lg py-2 pl-8 pr-7 text-xs focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${t.input}`} />
      {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className={`absolute right-2 top-1/2 -translate-y-1/2 ${t.muted}`}><X className="w-3.5 h-3.5" /></button>}
    </div>
  );

  return (
    <div className={`p-3 sm:p-4 md:p-6 max-w-7xl mx-auto pb-24 ${t.page}`} data-testid="sectioned-layout">
      {banner}
      <div className="md:grid md:grid-cols-[230px_minmax(0,1fr)] lg:grid-cols-[250px_minmax(0,1fr)] md:gap-6 md:items-start">

        {/* PC: the menu */}
        <nav aria-label={title} className="hidden md:flex md:flex-col gap-3 sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto pr-1">
          <h1 className={`text-lg font-bold flex items-center gap-2 ${t.title}`}>{TitleIcon && <TitleIcon className={`w-5 h-5 ${t.muted}`} />}{title}</h1>
          {searchBox}
          {groups.map(([group, items]) => (
            <div key={group}>
              <p className={`text-[10px] font-bold uppercase tracking-widest px-2 mb-1 ${t.head}`}>{group}</p>
              {items.map(s => {
                const on = s.id === current?.id;
                return (
                  <button key={s.id} type="button" onClick={() => open(s.id)} aria-current={on ? 'page' : undefined}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[13px] font-medium text-left transition-colors cursor-pointer ${on ? t.itemOn : t.item}`}>
                    <s.icon className="w-4 h-4 shrink-0 opacity-80" />
                    <span className="truncate">{s.label}</span>
                    <Badge s={s} on={on} />
                  </button>
                );
              })}
            </div>
          ))}
          {!groups.length && <p className={`text-xs px-2 ${t.muted}`}>Nothing matches "{query}".</p>}
          {footer && <div className="pt-2 mt-auto">{footer}</div>}
        </nav>

        {/* Phones: the list of sections */}
        <div className={`md:hidden ${active ? 'hidden' : ''} space-y-4`} data-testid="section-list">
          <h1 className={`text-xl font-bold flex items-center gap-2 px-1 ${t.title}`}>{TitleIcon && <TitleIcon className={`w-5 h-5 ${t.muted}`} />}{title}</h1>
          {searchBox}
          {groups.map(([group, items]) => (
            <div key={group}>
              <p className={`text-[10px] font-bold uppercase tracking-widest px-2 mb-1.5 ${t.head}`}>{group}</p>
              <div className={`rounded-2xl border overflow-hidden ${t.panel}`}>
                {items.map((s, i) => (
                  <button key={s.id} type="button" onClick={() => open(s.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-3 text-left min-h-[52px] cursor-pointer ${i ? `border-t ${t.row}` : t.row.split(' ').slice(1).join(' ')}`}>
                    <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${dark ? 'bg-slate-800 text-sky-300' : 'bg-zinc-100 text-zinc-700'}`}><s.icon className="w-4 h-4" /></span>
                    <span className="flex-1 min-w-0">
                      <span className={`block text-sm font-semibold ${t.title}`}>{s.label}</span>
                      {s.description && <span className={`block text-[11px] truncate ${t.muted}`}>{s.description}</span>}
                    </span>
                    <Badge s={s} />
                    <ChevronRight className={`w-4 h-4 shrink-0 ${t.muted}`} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!groups.length && <p className={`text-sm px-2 ${t.muted}`}>Nothing matches "{query}".</p>}
          {footer}
        </div>

        {/* The open section */}
        <section className={`${active ? '' : 'hidden md:block'} min-w-0 space-y-4`} aria-labelledby="section-title" data-testid="section-content">
          {current && (
            <>
              <div className="flex items-center gap-2">
                <button type="button" onClick={back} className={`md:hidden -ml-1 p-1.5 rounded-lg flex items-center text-sm font-semibold ${dark ? 'text-sky-300' : 'text-sky-700'}`} aria-label={`Back to ${title.toLowerCase()}`}>
                  <ChevronLeft className="w-5 h-5" />{title}
                </button>
              </div>
              <div>
                <h2 id="section-title" className={`text-lg md:text-xl font-bold flex items-center gap-2 ${t.title}`}><current.icon className={`w-5 h-5 ${t.muted}`} />{current.label}</h2>
                {current.description && <p className={`text-xs mt-0.5 ${t.muted}`}>{current.description}</p>}
              </div>
              <div className="space-y-4" key={current.id}>{current.render()}</div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** Opens a section from elsewhere on the screen (e.g. a "Go to billing" link inside another section). */
export function openSection(param: string, id: string) {
  writeParam(param, id, false);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
