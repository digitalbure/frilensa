// Dry run of the add_expense checks on a real export. READ ONLY: works on a copy. Usage: npx tsx scripts/dryrun-expense-checks.ts export.json
import fs from 'node:fs';
import { buildAssistantExpense } from '../src/lib/expenseAdd';
import { changeProblems } from '../src/lib/periodLocks';
import { paidByFigures } from '../src/lib/paidByMe';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-expense-checks.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], projects: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const biz = data.activeBusinessId || data.businesses[0]?.id;
console.log('DRY RUN: nothing is written.');
const e = data.expenses.find((x: any) => x.date >= '2026-01-01') || data.expenses[0];
if (e) {
  const again = buildAssistantExpense(data, { date: e.date, vendor: e.vendor, amount: e.amount }, { id: 'dry', createdAt: 'now' }) as any;
  console.log(`Adding an expense already in the books again: ${again.error ? 'REFUSED (' + again.status + ')' : 'not caught'}`);
}
const fresh = buildAssistantExpense(data, { date: '2026-12-14', vendor: 'Dry run vendor', amount: 20 }, { id: 'dry', createdAt: 'now' }) as any;
if (fresh.expense) {
  const after = { ...data, expenses: [fresh.expense, ...data.expenses] };
  console.log(`With a lock to 31 Dec 2026 a new expense is: ${changeProblems({ '*': '2026-12-31' }, data, after).length ? 'REFUSED' : 'allowed'}`);
  const b = paidByFigures(data, biz), a = paidByFigures(after, biz);
  console.log(`(copy only) money in ${m(b.moneyIn)} -> ${m(a.moneyIn)}; owner's account ${m(b.ownerBalance)} -> ${m(a.ownerBalance)}; VAT claimed ${m(b.vatClaimed)} -> ${m(a.vatClaimed)}`);
}
console.log('The saved export itself is unchanged.');
