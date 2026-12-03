import React from 'react';
import { ArrowRight, Bug, RefreshCw, Store, Users, Wallet } from 'lucide-react';
import { openSection } from './SectionedLayout';

export interface AdminStats { workspaces: number; activeMonth: number; signupsWeek: number; paid: number; documents: number }

const fmt = (n: number | undefined) => n === undefined ? '…' : n.toLocaleString();

/** Admin → Overview: platform totals (counted by the database, so they're right at any size) and shortcuts. */
export default function AdminOverview({ stats, statsError, onReload }: { stats: AdminStats | null; statsError: string | null; onReload: () => void }) {
  const cards = [
    { label: 'Workspaces', value: stats?.workspaces, note: 'Accounts on Frilensa' },
    { label: 'Active this month', value: stats?.activeMonth, note: 'Saved something in the last 30 days' },
    { label: 'New this week', value: stats?.signupsWeek, note: 'Sign-ups approved in the last 7 days' },
    { label: 'Paid plans', value: stats?.paid, note: 'Pro or Premium on record' },
    { label: 'Documents', value: stats?.documents, note: 'Quotes, invoices and receipts' }
  ];
  const go = [
    { id: 'tenants', label: 'Find an account', note: 'Search by email, change a plan', icon: Users },
    { id: 'billing', label: 'Approve payments', note: 'Bank, M-PAiSA and MyCash plan payments', icon: Wallet },
    { id: 'marketplace', label: 'Review listings', note: 'First listings wait for approval', icon: Store },
    { id: 'errors', label: 'Check errors', note: 'Crashes reported by the app', icon: Bug }
  ];
  return (
    <div className="space-y-4" data-testid="admin-overview">
      <div className="flex items-center justify-between">
        <p className="text-[11px] text-slate-400">Totals for the whole platform.</p>
        <button type="button" onClick={onReload} className="text-[11px] font-bold text-sky-300 flex items-center gap-1 cursor-pointer"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
      </div>
      {statsError && <p className="text-xs text-rose-300">{statsError}</p>}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        {cards.map(c => (
          <div key={c.label} className="bg-slate-900 border border-slate-800 p-3.5 rounded-2xl">
            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">{c.label}</span>
            <span className="text-xl font-black text-slate-100 font-mono mt-1 block" data-testid={`stat-${c.label}`}>{fmt(c.value)}</span>
            <span className="text-[10px] text-slate-500 block mt-0.5 leading-tight">{c.note}</span>
          </div>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-2.5">
        {go.map(g => (
          <button key={g.id} type="button" onClick={() => openSection('admin', g.id)} className="text-left bg-slate-900 border border-slate-800 hover:border-sky-500/40 rounded-2xl p-3.5 flex items-center gap-3 cursor-pointer">
            <span className="w-9 h-9 rounded-xl bg-slate-800 text-sky-300 flex items-center justify-center shrink-0"><g.icon className="w-4 h-4" /></span>
            <span className="flex-1 min-w-0"><span className="block text-sm font-semibold text-slate-100">{g.label}</span><span className="block text-[11px] text-slate-400">{g.note}</span></span>
            <ArrowRight className="w-4 h-4 text-slate-500" />
          </button>
        ))}
      </div>
    </div>
  );
}
