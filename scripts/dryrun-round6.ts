// Dry run of the round 6 money tools on a real export. READ ONLY. Usage: npx tsx scripts/dryrun-round6.ts export.json
import fs from 'node:fs';
import { planChange } from '../src/lib/pendingChanges';
import { paidByFigures } from '../src/lib/paidByMe';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-round6.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const acct = data.bankAccounts.find((a: any) => a.isDefault) || data.bankAccounts[0];
console.log(`DRY RUN: nothing is written. Accounts: ${data.bankAccounts.map((a: any) => a.name).join(', ') || 'none'}.`);
const doc = data.documents.find((d: any) => d.documentNumber === 'INV-2026-1013');
if (doc && acct) {
  const p = planChange(data, 'payment_record', { documentId: doc.id, amount: 1743.44, method: 'Bank Transfer', accountId: acct.id, date: '2026-12-14' });
  console.log(`INV-2026-1013 (status ${doc.status}), FJD 1,743.44 again: ${p.ok ? 'WOULD BE RECORDED' : 'refused: ' + p.error}`);
}
const bill = data.expenses.find((e: any) => e.bill && /adrielle/i.test(e.vendor));
if (bill && acct) {
  const pay = bill.bill.payments?.[0];
  const p = planChange(data, 'bill_payment', { billId: bill.id, amount: pay?.amount ?? 1, method: 'Bank Transfer', accountId: acct.id, date: pay?.date ?? '2026-12-14' });
  console.log(`${bill.vendor} bill again (${pay ? `${pay.date}, ${m(pay.amount)}` : 'no payments yet'}): ${p.ok ? 'WOULD BE RECORDED' : 'refused: ' + p.error}`);
} else console.log('No Adrielle bill in this export.');
const a = paidByFigures(data, data.activeBusinessId || data.businesses[0]?.id);
console.log(`Unchanged (nothing was applied): owner's account FJD ${m(a.ownerBalance)}, money in FJD ${m(a.moneyIn)}, VAT claimed FJD ${m(a.vatClaimed)}.`);
