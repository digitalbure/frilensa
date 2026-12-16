import React, { useMemo, useState } from 'react';
import { PiggyBank, AlertTriangle, Plus, Trash2, X } from 'lucide-react';
import type { CRMData } from '../types';
import { budgetStatuses, budgetWarnings, cleanBudgets, type Budget, type BudgetPeriod } from '../lib/budgets';
import { categoryChoices } from '../lib/choices';
import { formatMoney } from '../lib/format';
import { appConfirm } from '../lib/appConfirm';
import { trackAction } from '../lib/analytics';
import { PACK_CURRENCY } from '../lib/countryPack';

// Home: monthly and yearly budgets per expense category, with what has been spent so far and a warning when one is
// close to or over its budget. It only compares; it never changes an expense or a total.

const input = 'h-9 w-full rounded-lg border border-slate-300 px-2 text-sm';

export default function BudgetsCard({ data, today, onUpdateData }: { data: CRMData; today: string; onUpdateData: (d: CRMData) => void }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('');
  const [period, setPeriod] = useState<BudgetPeriod>('monthly');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const rows = useMemo(() => budgetStatuses(data, today), [data, today]);
  const warns = budgetWarnings(rows);
  const cats = useMemo(() => categoryChoices(data.expenses, category), [data.expenses, category]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    if (!category) return setError('Choose a category.');
    if (!Number.isFinite(n) || n <= 0) return setError('Enter an amount above zero.');
    const existing = data.budgets || [];
    const mine: Budget = { id: `bud-${Date.now().toString(36)}`, ...(data.activeBusinessId ? { businessId: data.activeBusinessId } : {}), category, period, amount: n };
    const next = cleanBudgets([...existing.filter(b => !((b.businessId || '') === (mine.businessId || '') && b.category.toLowerCase() === category.toLowerCase() && b.period === period)), mine]);
    onUpdateData({ ...data, budgets: next });
    trackAction('budget_saved');
    setOpen(false); setCategory(''); setAmount(''); setError('');
  };
  const remove = async (id: string) => {
    if (!(await appConfirm('Remove this budget? Your expenses are not changed.', { confirmLabel: 'Remove budget' }))) return;
    onUpdateData({ ...data, budgets: (data.budgets || []).filter(b => b.id !== id) });
  };

  if (!rows.length && !open) {
    return (
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs" data-testid="budgets-card">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><PiggyBank className="w-4 h-4 text-sky-600" /> Budgets</p>
          <button type="button" onClick={() => setOpen(true)} data-testid="budget-add" className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Set a budget</button>
        </div>
        <p className="text-[11px] text-slate-500 mt-1">Plan a monthly or yearly limit for a category such as Internet or Travel and see how much is used.</p>
      </section>
    );
  }
  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs" data-testid="budgets-card">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><PiggyBank className="w-4 h-4 text-sky-600" /> Budgets</h3>
          <p className="text-[11px] text-slate-500">Spent so far this month or year, against what you planned.</p>
        </div>
        {!open && <button type="button" onClick={() => setOpen(true)} data-testid="budget-add" className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add</button>}
      </div>
      {warns.length > 0 && (
        <p role="status" data-testid="budget-warning" className="text-xs rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 flex items-start gap-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{warns.filter(w => w.state === 'over').length ? `Over budget: ${warns.filter(w => w.state === 'over').map(w => w.category).join(', ')}.` : ''}{warns.filter(w => w.state === 'near').length ? ` Close to the limit: ${warns.filter(w => w.state === 'near').map(w => w.category).join(', ')}.` : ''}</span>
        </p>
      )}
      <div className="space-y-2">
        {rows.map(r => (
          <div key={r.id} data-testid={`budget-${r.category}-${r.period}`}>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800">{r.category} <span className="text-slate-500 font-normal">· {r.period === 'monthly' ? 'this month' : 'this year'}</span></span>
              <span className="flex items-center gap-2">
                <span className={`num ${r.state === 'over' ? 'text-rose-700 font-bold' : 'text-slate-700'}`}>{formatMoney(r.spent, home)} of {formatMoney(r.amount, home)}</span>
                <button type="button" onClick={() => remove(r.id)} aria-label={`Remove ${r.category} budget`} className="text-slate-400 hover:text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden mt-1" role="progressbar" aria-valuenow={Math.min(r.pct, 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${r.category} budget used`}>
              <div className={`h-full ${r.state === 'over' ? 'bg-rose-500' : r.state === 'near' ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(r.pct, 100)}%` }} />
            </div>
            <p className="text-[10px] text-slate-500 mt-0.5">{r.state === 'over' ? `${formatMoney(Math.abs(r.left), home)} over` : `${formatMoney(r.left, home)} left`} · {r.pct}% used</p>
          </div>
        ))}
      </div>
      {open && (
        <form onSubmit={save} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end border-t border-slate-100 pt-3" data-testid="budget-form">
          <label className="text-xs"><span className="block font-semibold text-slate-600 mb-1">Category</span>
            <select value={category} onChange={e => setCategory(e.target.value)} className={input}><option value="">Choose…</option>{cats.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
          <label className="text-xs"><span className="block font-semibold text-slate-600 mb-1">Per</span>
            <select value={period} onChange={e => setPeriod(e.target.value as BudgetPeriod)} className={input}><option value="monthly">Month</option><option value="yearly">Year</option></select></label>
          <label className="text-xs"><span className="block font-semibold text-slate-600 mb-1">Limit ({home})</span>
            <input type="number" step="0.01" min="0" value={amount} onChange={e => setAmount(e.target.value)} className={`${input} text-right`} /></label>
          <div className="flex gap-2">
            <button type="submit" className="h-9 px-3 rounded-lg bg-sky-700 text-white text-xs font-bold cursor-pointer">Save</button>
            <button type="button" onClick={() => { setOpen(false); setError(''); }} aria-label="Cancel" className="h-9 px-2 rounded-lg border border-slate-300 text-slate-600 cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
          {error && <p role="alert" className="sm:col-span-4 text-xs text-rose-700">{error}</p>}
        </form>
      )}
    </section>
  );
}
