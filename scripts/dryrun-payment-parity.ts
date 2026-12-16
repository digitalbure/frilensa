// Dry run of the checks record_invoice_payment now shares with the app, on a real export. READ ONLY: works on a copy.
// Usage: npx tsx scripts/dryrun-payment-parity.ts export.json
import fs from 'node:fs';
import { paymentDuplicate } from '../src/lib/pendingChanges';
import { recordPayment } from '../src/lib/payments';
import { changeProblems } from '../src/lib/periodLocks';
import { paidByFigures } from '../src/lib/paidByMe';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-payment-parity.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const biz = data.activeBusinessId || data.businesses[0]?.id;
console.log('DRY RUN: nothing is written.');
const paid = data.documents.find((d: any) => d.type === 'invoice' && (d.payments || []).length);
if (paid) { const p = paid.payments[0]; console.log(`Repeating a payment already on an invoice: ${paymentDuplicate(data, paid, p.amount, p.date, p.reference || '') ? 'REFUSED as a duplicate (confirmDuplicate needed)' : 'not caught'}`); }
const open = data.documents.find((d: any) => d.type === 'invoice' && d.status !== 'draft' && d.status !== 'paid' && d.status !== 'cancelled' && (d.currency || 'FJD') === 'FJD');
if (open) {
  const r = recordPayment(data, open.id, { amount: 1, date: '2026-12-14', method: 'Bank Transfer', makeReceipt: true });
  if (r.error) console.log('could not work a payment out: ' + r.error);
  else {
    const locked = changeProblems({ '*': '2026-12-31' }, data, r.data);
    console.log(`With a lock to 31 Dec 2026 the same payment is: ${locked.length ? 'REFUSED' : 'allowed'}`);
    const b = paidByFigures(data, biz), a = paidByFigures(r.data, biz);
    console.log(`(copy only) money in ${m(b.moneyIn)} -> ${m(a.moneyIn)}; owner's account ${m(b.ownerBalance)} -> ${m(a.ownerBalance)}; VAT claimed ${m(b.vatClaimed)} -> ${m(a.vatClaimed)}`);
  }
}
console.log('The saved export itself is unchanged.');
