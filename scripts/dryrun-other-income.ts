// Dry run of other income on a receipt, on a real export. READ ONLY. Usage: npx tsx scripts/dryrun-other-income.ts export.json REC-2026-1002
import fs from 'node:fs';
import { addOtherIncome, receiptReceivedTotal } from '../src/lib/otherIncome';
import { computeVatReturn } from '../src/lib/vatReturn';
import { paidByFigures } from '../src/lib/paidByMe';
const [file, num = 'REC-2026-1002'] = process.argv.slice(2);
if (!file) { console.error('Usage: npx tsx scripts/dryrun-other-income.ts export.json [receipt number]'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rec = data.documents.find((d: any) => d.documentNumber === num);
console.log(`DRY RUN: nothing is written. Receipt ${num}: ${rec ? `found, total ${m(rec.total)}` : 'not in this export'}.`);
if (!rec) process.exit(0);
const r = addOtherIncome(data, { receiptId: rec.id, changeId: 'dry', lines: [
  { type: 'reimbursement', description: 'Flight reimbursement, Suva to Nadi, Fiji Airways 5AL8U6, Oct 28', amount: 147.5 },
  { type: 'other_income', description: 'Compensation for DJI mic lost during the shoot', amount: 44.27 }] });
if (r.error) { console.log('Refused: ' + r.error); process.exit(0); }
const out = r.data.documents.find((d: any) => d.id === rec.id)!;
console.log(`Receipt total ${m(rec.total)} (unchanged ${m(out.total)}); total received ${m(receiptReceivedTotal(out))}`);
const bid = rec.businessId, y = rec.issueDate.slice(0, 4);
const v = (d: any) => computeVatReturn(d, { from: `${y}-01-01`, to: `${y}-12-31`, basis: 'cash', businessId: bid } as any).sales;
const row = (l: string, a: number, b: number) => console.log(`   ${l}: FJD ${m(a)} → FJD ${m(b)}${a === b ? ' (unchanged)' : ' (CHANGED)'}`);
const a = paidByFigures(data, bid), b = paidByFigures(r.data, bid);
row('VAT return sales (standard net)', v(data).standardRated, v(r.data).standardRated); row('VAT output', v(data).outputVat, v(r.data).outputVat);
row("Owner's account", a.ownerBalance, b.ownerBalance); row('VAT claimed', a.vatClaimed, b.vatClaimed);
console.log(`   Money in (includes the two lines, which are not sales): FJD ${m(a.moneyIn)} → FJD ${m(b.moneyIn)}`);
