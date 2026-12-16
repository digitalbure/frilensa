// Dry run of budgets on a real export. READ ONLY: sets example budgets on a copy and shows budget against actual; the books are not changed.
// Usage: npx tsx scripts/dryrun-budgets.ts export.json
import fs from 'node:fs';
import { budgetStatuses } from '../src/lib/budgets';
import { paidByFigures } from '../src/lib/paidByMe';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-budgets.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const biz = data.activeBusinessId || data.businesses[0]?.id;
console.log('DRY RUN: nothing is written.');
const byCat = new Map<string, number>();
for (const e of data.expenses) if ((e.date || '').startsWith('2026') && (!e.businessId || e.businessId === biz)) byCat.set(e.category, (byCat.get(e.category) || 0) + e.amount);
const top = [...byCat].sort((a, b) => b[1] - a[1]).slice(0, 3);
const withBudgets = { ...data, budgets: top.map(([category, spent], i) => ({ id: `b${i}`, category, period: 'yearly', amount: Math.round(spent * (i === 0 ? 0.9 : 1.5)) })) };
for (const s of budgetStatuses(withBudgets, '2026-12-14', biz)) console.log(`  ${s.category} (this year): ${m(s.spent)} of ${m(s.amount)} = ${s.pct}% -> ${s.state.toUpperCase()}`);
const b = paidByFigures(data, biz), a = paidByFigures(withBudgets, biz);
console.log(`money in ${m(b.moneyIn)} -> ${m(a.moneyIn)}; owner's account ${m(b.ownerBalance)} -> ${m(a.ownerBalance)}; VAT claimed ${m(b.vatClaimed)} -> ${m(a.vatClaimed)}; expenses unchanged: ${JSON.stringify(data.expenses) === JSON.stringify(withBudgets.expenses)}`);
