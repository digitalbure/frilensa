import React from 'react';
import { useModules } from './ModuleGuard';
import { sharedWorkspace } from '../lib/db';
import { tabVisible, type FocusProfile } from '../lib/focusProfile';
import { motion } from 'motion/react';
import { LayoutDashboard, Layers, Users, Briefcase, Settings, FolderKanban, Globe, Sparkles, Tag, Store, CalendarDays } from 'lucide-react';

interface BottomNavProps {
  activeTab: 'dashboard' | 'directory' | 'billing' | 'clients' | 'services' | 'catalogue' | 'marketplace' | 'settings' | 'projects' | 'assistant' | 'bookings';
  onChangeTab: (tab: 'dashboard' | 'directory' | 'billing' | 'clients' | 'services' | 'catalogue' | 'marketplace' | 'settings' | 'projects' | 'assistant' | 'bookings') => void;
  /** Items waiting on the user, shown as a badge on the Hub tab. */
  dashboardBadge?: number;
  /** The person's walkthrough choices: screens they didn't pick are hidden. */
  focus?: FocusProfile;
}

export default function BottomNav({ activeTab, onChangeTab, dashboardBadge = 0, focus }: BottomNavProps) {
  // Modules super admins switched off for everyone are hidden.
  const modules = useModules();
  // In someone else's books (team access), the owner-only screens are hidden.
  const tabOn = (id: string) => !tabVisible(focus, id) ? false : sharedWorkspace() && ['marketplace', 'directory', 'assistant', 'bookings'].includes(id) ? false : id === 'bookings' ? modules.bookingEngine.enabled : id === 'marketplace' ? modules.marketplace.enabled : id === 'projects' ? modules.projects.enabled : id === 'services' ? modules.bookkeeping.enabled : id === 'assistant' ? modules.assistant.enabled : id === 'directory' ? modules.directory.enabled : true;
  const navItems = ([
    { id: 'dashboard' as const, label: 'Home', icon: LayoutDashboard },
    { id: 'bookings' as const, label: 'Book', icon: CalendarDays },
    { id: 'marketplace' as const, label: 'Market', icon: Store },
    { id: 'projects' as const, label: 'Projects', icon: FolderKanban },
    { id: 'billing' as const, label: 'Billing', icon: Layers },
    { id: 'clients' as const, label: 'Clients', icon: Users },
    { id: 'catalogue' as const, label: 'Services', icon: Tag },
    { id: 'services' as const, label: 'Finance', icon: Briefcase },
    { id: 'assistant' as const, label: 'Assistant', icon: Sparkles },
    { id: 'settings' as const, label: 'Settings', icon: Settings },
  ]).filter(item => tabOn(item.id));

  const handleTabClick = (tabId: typeof activeTab) => {
    // Native haptic feedback
    if ('vibrate' in navigator) {
      navigator.vibrate?.(12);
    }
    onChangeTab(tabId);
  };

  return (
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
      </div>
    </nav>
  );
}
