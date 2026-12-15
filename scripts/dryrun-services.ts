// Dry run of propose_services on a real export. READ ONLY. Shows that items already in the rate card are refused as duplicates
// and that a rate card change moves no money in, VAT or owner's account.
//   npx tsx scripts/dryrun-services.ts path/to/frilensa-export.json "Category name"
import fs from 'node:fs';
import { planChange } from '../src/lib/pendingChanges';
import { paidByFigures } from '../src/lib/paidByMe';
const file = process.argv[2], cat = process.argv[3] || 'Vibrant DOOH';
if (!file) { console.error('Usage: npx tsx scripts/dryrun-services.ts export.json [category]'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], services: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mine = data.services.filter((s: any) => (s.category || '').toLowerCase() === cat.toLowerCase());
console.log(`DRY RUN: nothing is written. Items already in "${cat}": ${mine.length}.`);
const again = planChange(data, 'service_add', { services: mine.map((s: any) => ({ name: s.name, category: s.category, rate: s.rate, unit: s.unit })) });
console.log(mine.length ? `Proposing them again: ${again.ok ? 'WOULD BE ADDED (bad)' : 'refused: ' + again.error}` : 'Nothing to compare.');
const fresh = planChange(data, 'service_add', { services: [{ name: 'Dry run item that does not exist', category: cat, rate: 10, unit: 'Item' }] });
const bid = data.activeBusinessId || data.businesses[0]?.id;
const a = paidByFigures(data, bid), b = paidByFigures(fresh.data || data, bid);
const row = (l: string, x: number, y: number) => console.log(`   ${l}: FJD ${m(x)} → FJD ${m(y)}${x === y ? ' (unchanged)' : ' (CHANGED)'}`);
row("Owner's account", a.ownerBalance, b.ownerBalance); row('Money in', a.moneyIn, b.moneyIn); row('VAT claimed', a.vatClaimed, b.vatClaimed);
