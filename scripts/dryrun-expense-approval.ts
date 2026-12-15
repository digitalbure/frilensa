// Dry run of "ask me before an assistant adds an expense" on a real export. READ ONLY: works the change out on a copy. Usage: npx tsx scripts/dryrun-expense-approval.ts export.json
import fs from 'node:fs';
import { planChange } from '../src/lib/pendingChanges';
import { paidByFigures } from '../src/lib/paidByMe';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-expense-approval.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const biz = data.activeBusinessId || data.businesses[0]?.id;
console.log(`DRY RUN: nothing is written. Setting in this export: ${data.userProfile.assistantExpenses || 'direct (the default)'}.`);
const p = planChange(data, 'expense_add', { date: '2026-12-14', vendor: 'Dry run vendor', amount: 20, changeId: 'dryrun' });
console.log(`An assistant's 20.00 expense (not VAT claimable): ${p.ok ? 'WOULD WAIT FOR APPROVAL' : 'refused: ' + p.error}; records changed ${p.effects.recordsChanged}.`);
if (p.ok) {
  const b = paidByFigures(data, biz), a = paidByFigures(p.data!, biz);
  const exp = (d: any) => d.expenses.filter((e: any) => !biz || !e.businessId || e.businessId === biz).reduce((s: number, e: any) => s + e.amount, 0);
  console.log(`  money in ${m(b.moneyIn)} -> ${m(a.moneyIn)}; owner's account ${m(b.ownerBalance)} -> ${m(a.ownerBalance)}; VAT claimed ${m(b.vatClaimed)} -> ${m(a.vatClaimed)}; expenses ${m(exp(data))} -> ${m(exp(p.data!))} (only if approved)`);
}
