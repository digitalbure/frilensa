// Dry run of propose_attach_file on a real export. READ ONLY: works the change out on a copy. Usage: npx tsx scripts/dryrun-files.ts export.json
import fs from 'node:fs';
import { planChange } from '../src/lib/pendingChanges';
import { paidByFigures } from '../src/lib/paidByMe';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-files.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const biz = data.activeBusinessId || data.businesses[0]?.id;
const missing = data.expenses.filter((e: any) => !e.receiptFile && !e.receiptImage);
console.log(`DRY RUN: nothing is written. ${data.expenses.length} expenses, ${missing.length} with no receipt, ${missing.filter((e: any) => String(e.date) < '2026-01-01').length} of those dated 2025.`);
const target = missing.find((e: any) => String(e.date) >= '2026-01-01');
if (!target) { console.log('No 2026 expense is missing a receipt.'); process.exit(0); }
const p = planChange(data, 'attach_file', { file: { id: 'dryrun-file-0001', name: 'receipt.png', type: 'image/png', size: 1000 }, targetKind: 'expense', targetId: target.id, changeId: 'dryrun' });
console.log(`Attach a file to one expense with no receipt: ${p.ok ? 'WOULD BE PROPOSED' : 'refused: ' + p.error}; records changed ${p.effects.recordsChanged}.`);
if (p.ok) {
  const b = paidByFigures(data, biz), a = paidByFigures(p.data!, biz);
  console.log(`  money in ${m(b.moneyIn)} -> ${m(a.moneyIn)}; owner's account ${m(b.ownerBalance)} -> ${m(a.ownerBalance)}; VAT claimed ${m(b.vatClaimed)} -> ${m(a.vatClaimed)}; Ledger net ${m(p.effects.ledgerNet.before)} -> ${m(p.effects.ledgerNet.after)}`);
}
