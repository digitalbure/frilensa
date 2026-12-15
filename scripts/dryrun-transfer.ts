// Dry run of propose_transfer on a real export. READ ONLY: works the change out on a copy. Usage: npx tsx scripts/dryrun-transfer.ts export.json
import fs from 'node:fs';
import { planChange } from '../src/lib/pendingChanges';
import { paidByFigures } from '../src/lib/paidByMe';
import { computeVatReturn } from '../src/lib/vatReturn';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-transfer.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const biz = data.activeBusinessId || data.businesses[0]?.id;
const accts = data.bankAccounts.filter((a: any) => !a.personal && !a.archived && (!biz || !a.businessId || a.businessId === biz));
console.log(`DRY RUN: nothing is written. Accounts: ${data.bankAccounts.map((a: any) => a.name + (a.personal ? ' (owner)' : '')).join(', ') || 'none'}.`);
if (accts.length < 2 && accts[0]) { const t = { id: 'dryrun-second', name: 'Second account (test copy only)', kind: 'bank', matchWords: [], openingBalance: 0, openingDate: '2026-01-01', businessId: accts[0].businessId, createdAt: '2026-01-01' }; data.bankAccounts = [...data.bankAccounts, t]; accts.push(t); console.log('Only one business account in this export: a second one is added to the in-memory copy for the test.'); }
if (accts.length < 2) { console.log('No business account in this export.'); process.exit(0); }
const vat = (d: any) => computeVatReturn(d, { from: '2026-01-01', to: '2026-12-31', basis: 'invoice', businessId: biz } as any);
const p = planChange(data, 'transfer', { fromAccountId: accts[0].id, toAccountId: accts[1].id, amount: 1000, date: '2026-12-14', changeId: 'dryrun' });
console.log(`Move 1,000.00 ${accts[0].name} to ${accts[1].name}: ${p.ok ? 'WOULD BE PROPOSED' : 'refused: ' + p.error}`);
if (p.ok) {
  for (const a of p.effects.accounts || []) console.log(`  ${a.name}: ${m(a.before)} -> ${m(a.after)}`);
  const b = paidByFigures(data, biz), a = paidByFigures(p.data!, biz);
  console.log(`  money in ${m(b.moneyIn)} -> ${m(a.moneyIn)}; owner's account ${m(b.ownerBalance)} -> ${m(a.ownerBalance)}; VAT claimed ${m(b.vatClaimed)} -> ${m(a.vatClaimed)}`);
  console.log(`  net VAT ${m(vat(data).netVat)} -> ${m(vat(p.data!).netVat)}; Ledger net ${m(p.effects.ledgerNet.before)} -> ${m(p.effects.ledgerNet.after)}`);
}
