import type { CRMData, ExpenseRecord } from '../types';
import { businessUseOf } from './expenseUse';

// Budgets per expense category, monthly or yearly, for one business (or all). Budget against actual is worked out
// only from the expenses in the books (the business's share of each, in the home currency), so it never changes
// any figure; it only compares them with what the owner planned. Pure.

export type BudgetPeriod = 'monthly' | 'yearly';
export interface Budget { id: string; businessId?: string; category: string; period: BudgetPeriod; amount: number }
export type BudgetState = 'ok' | 'near' | 'over';
export interface BudgetStatus extends Budget { spent: number; left: number; pct: number; state: BudgetState; from: string; to: string }

export const NEAR_PCT = 80;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Keeps well-formed budgets only: one per business, category and period, amount above zero. */
export function cleanBudgets(raw: unknown): Budget[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(), out: Budget[] = [];
  for (const b of raw as any[]) {
    const category = typeof b?.category === 'string' ? b.category.trim().slice(0, 100) : '';
    const amount = r2(Number(b?.amount));
    const period: BudgetPeriod | '' = b?.period === 'monthly' || b?.period === 'yearly' ? b.period : '';
    if (!category || !period || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) continue;
    const businessId = typeof b?.businessId === 'string' && b.businessId ? b.businessId.slice(0, 120) : undefined;
    const key = `${businessId || ''}|${category.toLowerCase()}|${period}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: typeof b?.id === 'string' && b.id ? b.id.slice(0, 120) : `bud-${out.length + 1}-${Math.abs(hash(key))}`, ...(businessId ? { businessId } : {}), category, period, amount });
  }
  return out;
}
function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

/** First and last day (YYYY-MM-DD) of the budget's current period. */
export function periodWindow(period: BudgetPeriod, today: string): { from: string; to: string } {
  const y = today.slice(0, 4), m = today.slice(5, 7);
  if (period === 'yearly') return { from: `${y}-01-01`, to: `${y}-12-31` };
  const last = new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate();
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${String(last).padStart(2, '0')}` };
}

const counts = (e: ExpenseRecord) => !(e.bill && e.bill.voided);

/** What each budget has used so far this month or year. */
export function budgetStatuses(data: Pick<CRMData, 'expenses' | 'budgets' | 'activeBusinessId'>, today: string, businessId?: string | null): BudgetStatus[] {
  const biz = businessId === undefined ? data.activeBusinessId : businessId;
  return cleanBudgets(data.budgets)
    .filter(b => !b.businessId || !biz || b.businessId === biz)
    .map(b => {
      const { from, to } = periodWindow(b.period, today);
      let spent = 0;
      for (const e of data.expenses || []) {
        if (!counts(e) || (e.category || '').trim().toLowerCase() !== b.category.toLowerCase()) continue;
        const d = (e.date || '').slice(0, 10);
        if (d < from || d > to) continue;
        if (b.businessId && e.businessId && e.businessId !== b.businessId) continue;
        if (!b.businessId && biz && e.businessId && e.businessId !== biz) continue;
        spent += e.amount * businessUseOf(e) / 100;
      }
      spent = r2(spent);
      const pct = Math.round(spent / b.amount * 100);
      return { ...b, spent, left: r2(b.amount - spent), pct, state: (spent > b.amount ? 'over' : pct >= NEAR_PCT ? 'near' : 'ok') as BudgetState, from, to };
    })
    .sort((a, c) => c.pct - a.pct);
}

/** The budgets that are over or close to it, for the warning line on Home. */
export const budgetWarnings = (s: BudgetStatus[]) => s.filter(x => x.state !== 'ok');
