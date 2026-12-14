// Matching a bank statement (a CSV or pasted text) against what is recorded for one money account.
// Nothing here changes the books' amounts: suggestions are only shown, and a match is saved (as a note
// that this line of the statement is this recorded entry) only when the person confirms it.
import type { CRMData } from '../types';
import type { JournalEntry } from './journal';
import { parseBankStatement, type ParsedStatementItem } from './bankStatementParser';

export interface StatementMatch {
  id: string;
  businessId: string;
  accountId: string;
  /** The journal entry this statement line was matched to (`pay:…`, `exp:…`, `paid:…`, …). */
  entryId: string;
  /** Identifies the statement line, so the same file imported twice is not matched twice. */
  bankKey: string;
  bankDate: string;
  bankDescription: string;
  bankAmount: number;
  confirmedAt: string;
  updatedAt?: string;
}

export interface StatementLine { key: string; date: string; description: string; amount: number; balance?: number }
export interface ActivityRow { entry: JournalEntry; amount: number; balance: number }
export interface Suggestion { line: StatementLine; entryId: string | null; entryDescription?: string; entryDate?: string; days?: number; sure: boolean; others: number }

const r2 = (n: number) => Math.round(n * 100) / 100;
const dayNumber = (d: string) => Math.round(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86400000);
export const MATCH_WINDOW_DAYS = 7;

export const bankKey = (date: string, amount: number, description: string) =>
  `${date.slice(0, 10)}|${r2(amount).toFixed(2)}|${description.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60)}`;

/** Reads a bank statement the way the existing importer does and keeps just date, text, amount and balance. */
export function readStatement(text: string): StatementLine[] {
  const parsed = parseBankStatement(text || '');
  return parsed.transactions
    .filter((t: ParsedStatementItem) => /^\d{4}-\d{2}-\d{2}$/.test(t.date) && Number.isFinite(t.amount) && t.amount !== 0)
    .map(t => ({ key: bankKey(t.date, t.amount, t.description), date: t.date, description: t.description, amount: r2(t.amount), balance: t.balance }));
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4));

/** Every recorded entry of the account that has not been matched to a statement line yet. */
export function unmatchedEntries(rows: ActivityRow[], matches: StatementMatch[], accountId: string): ActivityRow[] {
  const used = new Set(matches.filter(m => m.accountId === accountId).map(m => m.entryId));
  return rows.filter(r => r.entry.source.kind !== 'opening' && !used.has(r.entry.id) && Math.abs(r.amount) > 0.004);
}

/**
 * Proposes, for each statement line not matched before, the recorded entry with the same amount and the
 * closest date (within a week; a shared word in the description breaks ties). Each entry is used once.
 * A line with nothing to match is returned with `entryId: null`: it is on the bank's side only.
 */
export function suggestMatches(lines: StatementLine[], rows: ActivityRow[], matches: StatementMatch[], accountId: string): Suggestion[] {
  const doneKeys = new Set(matches.filter(m => m.accountId === accountId).map(m => m.bankKey));
  const pool = unmatchedEntries(rows, matches, accountId);
  const todo = lines.filter(l => !doneKeys.has(l.key));
  type Cand = { li: number; e: ActivityRow; days: number; score: number };
  const cands: Cand[] = [];
  todo.forEach((l, li) => {
    const lw = words(l.description);
    for (const e of pool) {
      if (Math.abs(e.amount - l.amount) > 0.004) continue;
      const days = Math.abs(dayNumber(e.entry.date) - dayNumber(l.date));
      if (days > MATCH_WINDOW_DAYS) continue;
      const shared = [...words(e.entry.description)].some(w => lw.has(w)) ? 1 : 0;
      cands.push({ li, e, days, score: 100 - days * 10 + shared * 15 });
    }
  });
  cands.sort((a, b) => b.score - a.score || a.days - b.days);
  const lineTaken = new Set<number>(), entryTaken = new Set<string>();
  const chosen = new Map<number, Cand>();
  for (const c of cands) {
    if (lineTaken.has(c.li) || entryTaken.has(c.e.entry.id)) continue;
    lineTaken.add(c.li); entryTaken.add(c.e.entry.id); chosen.set(c.li, c);
  }
  return todo.map((line, li) => {
    const c = chosen.get(li);
    if (!c) return { line, entryId: null, sure: false, others: 0 };
    const others = cands.filter(x => x.li === li && x.e.entry.id !== c.e.entry.id).length;
    return { line, entryId: c.e.entry.id, entryDescription: c.e.entry.description, entryDate: c.e.entry.date, days: c.days, sure: others === 0 && c.days <= 3, others };
  });
}

/** Saves the picked matches. Only a note is added: no amount, date, category or account changes. */
export function confirmMatches(data: CRMData, businessId: string, accountId: string, picks: Suggestion[], now = new Date().toISOString()): CRMData {
  const existing = data.statementMatches || [];
  const taken = new Set(existing.filter(m => m.accountId === accountId).flatMap(m => [m.entryId, m.bankKey]));
  const added: StatementMatch[] = [];
  for (const p of picks) {
    if (!p.entryId || taken.has(p.entryId) || taken.has(p.line.key)) continue;
    taken.add(p.entryId); taken.add(p.line.key);
    added.push({ id: `sm_${accountId}_${added.length}_${now}`, businessId, accountId, entryId: p.entryId, bankKey: p.line.key, bankDate: p.line.date, bankDescription: p.line.description, bankAmount: p.line.amount, confirmedAt: now, updatedAt: now });
  }
  return added.length ? { ...data, statementMatches: [...existing, ...added] } : data;
}

/** Takes a match back. The recorded entry itself is untouched. */
export function removeMatch(data: CRMData, matchId: string): CRMData {
  return { ...data, statementMatches: (data.statementMatches || []).filter(m => m.id !== matchId) };
}

/** The bank's own closing balance (if the statement has one) against the books' balance on that day. */
export function balanceCheck(lines: StatementLine[], rows: ActivityRow[]): { date: string; bank: number; books: number; difference: number } | null {
  const withBal = lines.filter(l => typeof l.balance === 'number').sort((a, b) => a.date.localeCompare(b.date));
  const last = withBal[withBal.length - 1];
  if (!last || typeof last.balance !== 'number') return null;
  // every entry (the opening balance included) is a row, so the balance on a day is the sum up to it, whatever order the rows come in
  const books = rows.filter(r => r.entry.date <= last.date).reduce((t, r) => t + r.amount, 0);
  return { date: last.date, bank: r2(last.balance), books: r2(books), difference: r2(last.balance - books) };
}
