// Dry run of "Paid by me" on a real export. READ ONLY: it reads a "Download everything" file and prints what the change would do.
//   npx tsx scripts/dryrun-paidby.ts path/to/frilensa-export.json [businessName]
import fs from 'node:fs';
import { paidByReview, paidByFigures } from '../src/lib/paidByMe';
import { planChange } from '../src/lib/pendingChanges';

const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-paidby.ts export.json [business name]'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const only = process.argv[3]?.toLowerCase();
const biz = only ? data.businesses.find((b: any) => (b.name || '').toLowerCase().includes(only)) : data.businesses[0];
const bid: string | undefined = biz?.id;
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const review = paidByReview(data, bid);
const total = review.candidates.reduce((s, e) => s + (e.amount || 0), 0);
console.log(`DRY RUN: nothing is written. Business: ${biz?.name}.`);
console.log(`Offered: ${review.candidates.length} expense(s), FJD ${m(total)}. Left out (already in Ledger): ${review.excluded.length}. Dated before 2026 (never offered): ${review.hiddenBefore2026}.`);
for (const x of review.excluded.slice(0, 20)) console.log(`   left out: ${x.expense.date} FJD ${m(x.expense.amount || 0)} (${x.reason})`);
const plan = planChange(data, 'expense_paid_by', { expenseIds: review.candidates.slice(0, 200).map(e => e.id), paidBy: 'owner', businessId: bid });
console.log(plan.ok ? `Pending change would: ${plan.summary}` : `Pending change refused: ${plan.error}`);
const f = plan.effects.figures ?? { before: paidByFigures(data, bid), after: paidByFigures(data, bid) };
const row = (label: string, a: number, b: number) => console.log(`   ${label}: FJD ${m(a)} → FJD ${m(b)}${a === b ? ' (unchanged)' : ' (CHANGED)'}`);
row("Owner's account", f.before.ownerBalance, f.after.ownerBalance);
row('Money in', f.before.moneyIn, f.after.moneyIn);
row('Expenses', f.before.expenses, f.after.expenses);
row('VAT claimed', f.before.vatClaimed, f.after.vatClaimed);
const diffsAfter = plan.diffs.length;
console.log(`Records that change: ${diffsAfter}; each changes only its paidBy field: ${plan.diffs.every(d => Object.keys({ ...d.after }).every(k => JSON.stringify(d.after[k]) === JSON.stringify(d.before?.[k]) || k === 'paidBy')) ? 'yes' : 'NO'}`);
