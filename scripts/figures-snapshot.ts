// Prints the headline figures of an export so two versions of the code can be compared line by line. READ ONLY.
// Usage: npx tsx scripts/figures-snapshot.ts export.json
import fs from 'node:fs';
import { paidByFigures } from '../src/lib/paidByMe';
import { computeVatReturn, vatPeriod } from '../src/lib/vatReturn';
import { buildJournal, accountBalances } from '../src/lib/journal';
const raw = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const biz = data.activeBusinessId || data.businesses[0]?.id;
console.log(JSON.stringify(paidByFigures(data, biz)));
for (const kind of ['this_year', 'last_year', 'this_quarter'] as const) {
  const p = vatPeriod(kind, '2026-12-14');
  const v: any = computeVatReturn(data, { businessId: biz, from: p.from, to: p.to, basis: 'payments' } as any);
  console.log(kind, JSON.stringify(v, (k, x) => (k === 'lines' || k === 'warnings' ? undefined : x)));
}
console.log(JSON.stringify(accountBalances(data, biz ?? null).accounts.map((a: any) => [a.account.id, a.balance])));
console.log(JSON.stringify(buildJournal(data, biz ?? null)).length);
