import React, { useEffect, useState } from 'react';
import { useModules } from './ModuleGuard';
import { sharedWorkspace } from '../lib/db';
import { tabVisible, type FocusProfile } from '../lib/focusProfile';
import { simpleTabVisible, SIMPLE_TAB_LABELS } from '../lib/simpleMode';
import { useSimple } from './ViewModeContext';
import { motion } from 'motion/react';
import { phoneNav, type NavId } from '../lib/navGroups';
import { LayoutDashboard, Layers, Users, Briefcase, Settings, FolderKanban, Globe, Sparkles, Tag, Store, CalendarDays, MoreHorizontal, X, Search } from 'lucide-react';

interface BottomNavProps {
  activeTab: 'dashboard' | 'directory' | 'billing' | 'clients' | 'services' | 'catalogue' | 'marketplace' | 'settings' | 'projects' | 'assistant' | 'bookings';
  onChangeTab: (tab: 'dashboard' | 'directory' | 'billing' | 'clients' | 'services' | 'catalogue' | 'marketplace' | 'settings' | 'projects' | 'assistant' | 'bookings') => void;
  /** Items waiting on the user, shown as a badge on the Hub tab. */
  dashboardBadge?: number;
  /** Opens search. */
  onOpenSearch?: () => void;
  /** The person's walkthrough choices: screens they didn't pick are hidden. */
  focus?: FocusProfile;
}

export default function BottomNav({ activeTab, onChangeTab, dashboardBadge = 0, focus, onOpenSearch }: BottomNavProps) {
  // Modules super admins switched off for everyone are hidden.
  const modules = useModules();
  // In someone else's books (team access), the owner-only screens are hidden.
  const simple = useSimple();
  const tabOn = (id: string) => (simple && !simpleTabVisible(id)) || !tabVisible(focus, id) ? false : sharedWorkspace() && ['marketplace', 'directory', 'assistant', 'bookings'].includes(id) ? false : id === 'bookings' ? modules.bookingEngine.enabled : id === 'marketplace' ? modules.marketplace.enabled : id === 'projects' ? modules.projects.enabled : id === 'services' ? modules.bookkeeping.enabled : id === 'assistant' ? modules.assistant.enabled : id === 'directory' ? modules.directory.enabled : true;
  const ITEMS: Record<NavId, { label: string; icon: typeof LayoutDashboard }> = {
    dashboard: { label: 'Home', icon: LayoutDashboard },
    billing: { label: 'Billing', icon: Layers },
    clients: { label: 'Clients', icon: Users },
    services: { label: 'Finance', icon: Briefcase },
    projects: { label: 'Projects', icon: FolderKanban },
    bookings: { label: 'Bookings', icon: CalendarDays },
    catalogue: { label: 'Services', icon: Tag },
    marketplace: { label: 'Marketplace', icon: Store },
    directory: { label: 'Directory', icon: Globe },
    assistant: { label: 'Assistant', icon: Sparkles },
    settings: { label: 'Settings', icon: Settings },
  };
  const visible = (Object.keys(ITEMS) as NavId[]).filter(tabOn);
  const { bar, more } = phoneNav(visible);
  const named = (id: NavId) => ({ id, ...ITEMS[id], ...(simple && SIMPLE_TAB_LABELS[id] ? { label: SIMPLE_TAB_LABELS[id] } : {}) });
  const navItems = bar.map(named);
  const moreItems = more.map(named);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreActive = more.includes(activeTab as NavId);
  // Close the sheet on Escape, and whenever the screen changes.
  useEffect(() => { setMoreOpen(false); }, [activeTab]);
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);

  const handleTabClick = (tabId: typeof activeTab) => {
    // Native haptic feedback
    if ('vibrate' in navigator) {
      navigator.vibrate?.(12);
    }
    onChangeTab(tabId);
  };

  return (
    <>
    <nav 
      aria-label="Main navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-xl border-t border-slate-200/80 px-1 pt-1.5 shadow-2xl shadow-slate-900/15 z-30 max-w-md mx-auto"
      style={{
        paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom, 0px))'
      }}
    >
      <div className="flex justify-between items-center">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleTabClick(item.id)}
              className="flex flex-col items-center justify-center relative py-1 transition-all active:scale-95 group flex-1 min-w-[44px] touch-manipulation min-h-[44px]"
            >
              {item.id === 'dashboard' && dashboardBadge > 0 && (
                <span className="absolute top-0 right-1/4 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-extrabold flex items-center justify-center" aria-label={`${dashboardBadge} items need attention`}>
                  {dashboardBadge}
                </span>
              )}
              <div className="relative p-1.5 rounded-xl transition-all flex items-center justify-center">
                {isActive && (
                  <motion.div
                    layoutId="activeTabPill"
                    className="absolute inset-0 bg-sky-50 rounded-xl -z-10 border border-sky-100"
                    transition={{ type: "spring", stiffness: 350, damping: 25 }}
                  />
                )}
                <Icon className={`w-4 h-4 stroke-[2.25] transition-transform ${
                  isActive 
                    ? 'text-sky-600 scale-110' 
                    : 'text-slate-400 group-hover:text-slate-600'
                }`} />
              </div>
              <span className={`text-[8.5px] font-bold mt-0.5 transition-colors tracking-tight text-center truncate w-full ${
                isActive ? 'text-sky-600 font-extrabold' : 'text-slate-400'
              }`}>
                {item.label}
              </span>
            </button>
          );
        })}
        {(moreItems.length > 0 || !!onOpenSearch) && (
          <button
            type="button"
            onClick={() => { if ('vibrate' in navigator) navigator.vibrate?.(12); setMoreOpen(o => !o); }}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            className="flex flex-col items-center justify-center relative py-1 transition-all active:scale-95 group flex-1 min-w-[44px] touch-manipulation min-h-[44px]"
          >
            <div className="relative p-1.5 rounded-xl transition-all flex items-center justify-center">
              {(moreActive || moreOpen) && <div className="absolute inset-0 bg-sky-50 rounded-xl -z-10 border border-sky-100" />}
              <MoreHorizontal className={`w-4 h-4 stroke-[2.25] ${moreActive || moreOpen ? 'text-sky-600' : 'text-slate-400'}`} />
            </div>
            <span className={`text-[8.5px] font-bold mt-0.5 tracking-tight text-center truncate w-full ${moreActive || moreOpen ? 'text-sky-600 font-extrabold' : 'text-slate-400'}`}>More</span>
          </button>
        )}
      </div>
    </nav>
      {moreOpen && (
        <>
          <div className="md:hidden fixed inset-0 z-20 bg-slate-900/30" onClick={() => setMoreOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-label="More screens"
            className="md:hidden fixed left-2 right-2 max-w-md mx-auto z-40 rounded-2xl bg-white border border-slate-200 shadow-2xl shadow-slate-900/20 p-3"
            style={{ bottom: 'calc(4.75rem + env(safe-area-inset-bottom, 0px))' }}
          >
            <div className="flex items-center justify-between mb-2 px-1">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">More</p>
              <button type="button" onClick={() => setMoreOpen(false)} aria-label="Close" className="p-1 rounded-lg text-slate-400 hover:text-slate-600 min-h-[28px] min-w-[28px] flex items-center justify-center"><X className="w-4 h-4" /></button>
            </div>
            {onOpenSearch && (
              <button type="button" onClick={() => { setMoreOpen(false); onOpenSearch(); }} className="w-full flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 mb-2 text-left text-sm text-slate-500 min-h-[48px] touch-manipulation active:bg-slate-100">
                <Search className="w-4 h-4 text-slate-400" /> Search clients, invoices, settings…
              </button>
            )}
            <div className="grid grid-cols-3 gap-2">
              {moreItems.map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTabClick(item.id)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-3 px-1 min-h-[64px] touch-manipulation active:scale-95 transition-all ${isActive ? 'bg-sky-50 border-sky-200 text-sky-700' : 'bg-slate-50 border-slate-100 text-slate-600'}`}
                  >
                    <Icon className="w-5 h-5 stroke-[2]" />
                    <span className="text-[11px] font-bold leading-tight text-center">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </>
  );
}
