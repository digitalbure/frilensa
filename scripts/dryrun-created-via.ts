// Dry run of the "created via" stamp on a real export. READ ONLY: works a payment out on a copy, stamps it, and shows that only
// the stamp is added. Usage: npx tsx scripts/dryrun-created-via.ts export.json
import fs from 'node:fs';
import { planChange } from '../src/lib/pendingChanges';
import { stampCreatedVia, describeCreatedVia } from '../src/lib/createdVia';
import { paidByFigures } from '../src/lib/paidByMe';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-created-via.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], bankAccounts: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const biz = data.activeBusinessId || data.businesses[0]?.id;
console.log('DRY RUN: nothing is written.');
const p = planChange(data, 'expense_add', { date: '2026-12-14', vendor: 'Dry run vendor', amount: 20, changeId: 'dryrun' });
if (!p.ok || !p.data) { console.log('refused: ' + p.error); process.exit(0); }
const via = { kind: 'oauth' as const, name: 'Claude', pendingChangeId: 'dryrun', approvedBy: 'you', approvedAt: '2026-12-14T18:40:00+12:00' };
const s: any = stampCreatedVia(data, p.data, via);
const stamped = ['transactions', 'expenses', 'documents'].map(l => `${l}: ${s[l].filter((r: any) => r.createdVia).length}`).join(', ');
console.log(`Records stamped: ${stamped} (only the new expense). Existing records stamped: ${data.expenses.filter((e: any) => e.createdVia).length}.`);
console.log(`Shown as: "${describeCreatedVia(s.expenses.find((e: any) => e.createdVia)?.createdVia)}"`);
const strip = (d: any) => JSON.stringify(d, (k, v) => (k === 'createdVia' ? undefined : v));
console.log(`Same data once stamps are ignored: ${strip(s) === strip(p.data) ? 'yes' : 'NO'}`);
const b = paidByFigures(data, biz), a = paidByFigures(s, biz);
console.log(`money in ${m(b.moneyIn)} -> ${m(a.moneyIn)}; owner's account ${m(b.ownerBalance)} -> ${m(a.ownerBalance)}; VAT claimed ${m(b.vatClaimed)} -> ${m(a.vatClaimed)}`);
