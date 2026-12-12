import React, { useMemo, useState } from 'react';
import { FileUp, Link2Off } from 'lucide-react';
import type { CRMData } from '../types';
import { balanceCheck, confirmMatches, readStatement, removeMatch, suggestMatches, type ActivityRow, type StatementLine, type StatementMatch, type Suggestion } from '../lib/statementMatch';
import { appAlert } from '../lib/appConfirm';
import { trackAction } from '../lib/analytics';

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Finance → Accounts → one account: load the bank's statement (CSV or pasted text) and see which lines are already in
 * the books. Suggested matches are only ticked boxes; nothing is saved until "Confirm", and confirming adds a note,
 * never an amount or a Ledger line.
 */
export default function StatementCheckPanel({ data, accountId, accountName, businessId, rows, onUpdateData }:
  { data: CRMData; accountId: string; accountName: string; businessId: string; rows: ActivityRow[]; onUpdateData: (d: CRMData) => void }) {
  const [text, setText] = useState('');
  const [lines, setLines] = useState<StatementLine[] | null>(null);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const matches = useMemo<StatementMatch[]>(() => (data.statementMatches || []).filter(m => m.accountId === accountId), [data.statementMatches, accountId]);
  const suggestions = useMemo<Suggestion[]>(() => lines ? suggestMatches(lines, rows, data.statementMatches || [], accountId) : [], [lines, rows, data.statementMatches, accountId]);
  const found = suggestions.filter(s => s.entryId);
  const bankOnly = suggestions.filter(s => !s.entryId);
  const check = useMemo(() => lines ? balanceCheck(lines, rows) : null, [lines, rows]);

  const load = (t: string) => {
    const l = readStatement(t);
    if (!l.length) { void appAlert('No statement lines found. Use a CSV or the text copied from your bank, with a date and an amount on each line.'); return; }
    setLines(l);
    setTicked(Object.fromEntries(suggestMatches(l, rows, data.statementMatches || [], accountId).filter(s => s.entryId && s.sure).map(s => [s.line.key, true])));
  };
  const onFile = async (f?: File) => { if (!f) return; const t = await f.text(); setText(t); load(t); };
  const confirm = () => {
    const picks = found.filter(s => ticked[s.line.key]);
    if (!picks.length) return;
    onUpdateData(confirmMatches(data, businessId, accountId, picks));
    trackAction('statement_matches_confirmed');
    setTicked({});
  };

  return (
    <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3" data-testid="statement-check">
      <div>
        <h4 className="text-xs font-black uppercase tracking-wider text-zinc-700">Check {accountName} against your bank statement</h4>
        <p className="text-[11px] text-zinc-500 mt-1">Load a statement to see which lines are already in your books. Frilensa only suggests; nothing is saved until you press Confirm, and confirming never changes an amount.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-bold px-3 py-2 rounded-xl border border-zinc-300 cursor-pointer flex items-center gap-1.5">
          <FileUp className="w-3.5 h-3.5" /> Choose a CSV file
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" aria-label="Statement file" data-testid="statement-file" onChange={e => void onFile(e.target.files?.[0])} />
        </label>
        <span className="text-[11px] text-zinc-500">or paste the lines below</span>
      </div>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={3} aria-label="Statement text" data-testid="statement-text"
        className="w-full bg-white border border-zinc-300 rounded-xl p-2 text-xs font-mono" placeholder="Date, description, amount…" />
      <button type="button" onClick={() => load(text)} disabled={!text.trim()} data-testid="statement-find"
        className="text-xs font-bold px-3 py-2 rounded-xl bg-zinc-900 text-white disabled:opacity-40">Find matches</button>

      {lines && (
        <div className="space-y-3">
          <p className="text-xs" data-testid="statement-summary">{lines.length} statement line{lines.length === 1 ? '' : 's'}: {matches.length ? `${suggestions.length} not matched before, ` : ''}<strong>{found.length}</strong> with a suggested match, <strong>{bankOnly.length}</strong> not in your books.</p>
          {check && (
            <p className={`text-xs ${Math.abs(check.difference) < 0.005 ? 'text-emerald-700' : 'text-amber-800'}`} data-testid="statement-balance">
              Bank balance on {check.date}: {money(check.bank)}. Your books: {money(check.books)}. {Math.abs(check.difference) < 0.005 ? 'They agree.' : `Difference: ${money(check.difference)}.`}
            </p>
          )}
          {found.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="statement-found">
                <thead><tr className="text-[10px] uppercase text-zinc-500 text-left"><th className="py-1 w-6"><span className="sr-only">Match</span></th><th>Bank statement</th><th className="text-right">Amount</th><th className="pl-3">Recorded in your books</th></tr></thead>
                <tbody className="divide-y divide-zinc-100">
                  {found.map(s => (
                    <tr key={s.line.key}>
                      <td className="py-1.5"><input type="checkbox" aria-label={`Match ${s.line.description}`} checked={!!ticked[s.line.key]} onChange={e => setTicked(t => ({ ...t, [s.line.key]: e.target.checked }))} /></td>
                      <td className="pr-2"><span className="font-mono whitespace-nowrap">{s.line.date}</span> {s.line.description}</td>
                      <td className={`text-right font-mono whitespace-nowrap ${s.line.amount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{money(s.line.amount)}</td>
                      <td className="pl-3"><span className="font-mono whitespace-nowrap">{s.entryDate}</span> {s.entryDescription}{!s.sure && <span className="ml-1 text-[10px] font-bold text-amber-800">check{s.others ? ` (${s.others} other possible)` : s.days ? ` (${s.days} days apart)` : ''}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button type="button" onClick={confirm} disabled={!found.some(s => ticked[s.line.key])} data-testid="statement-confirm"
                className="mt-2 text-xs font-bold px-3 py-2 rounded-xl bg-emerald-600 text-white disabled:opacity-40">Confirm {found.filter(s => ticked[s.line.key]).length} match{found.filter(s => ticked[s.line.key]).length === 1 ? '' : 'es'}</button>
            </div>
          )}
          {bankOnly.length > 0 && (
            <div>
              <p className="text-[11px] font-bold text-amber-800">On the statement but not in your books</p>
              <ul className="text-xs divide-y divide-zinc-100" data-testid="statement-bank-only">
                {bankOnly.map(s => <li key={s.line.key} className="py-1 flex justify-between gap-3"><span><span className="font-mono">{s.line.date}</span> {s.line.description}</span><span className={`font-mono ${s.line.amount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{money(s.line.amount)}</span></li>)}
              </ul>
              <p className="text-[10px] text-zinc-500 mt-1">Record these (a payment, an expense or a Ledger line), then load the statement again.</p>
            </div>
          )}
        </div>
      )}

      {matches.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer font-bold text-zinc-700">Matched before ({matches.length})</summary>
          <ul className="divide-y divide-zinc-100 mt-1" data-testid="statement-matched">
            {[...matches].sort((a, b) => b.bankDate.localeCompare(a.bankDate)).slice(0, 100).map(m => (
              <li key={m.id} className="py-1 flex items-center justify-between gap-2">
                <span><span className="font-mono">{m.bankDate}</span> {m.bankDescription} <span className="font-mono">{money(m.bankAmount)}</span></span>
                <button type="button" onClick={() => onUpdateData(removeMatch(data, m.id))} aria-label={`Undo match ${m.bankDescription}`} className="p-1 rounded-lg text-zinc-500 hover:bg-zinc-100"><Link2Off className="w-3.5 h-3.5" /></button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
