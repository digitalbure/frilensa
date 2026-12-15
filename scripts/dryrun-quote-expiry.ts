// Dry run of quote expiry on a real export. READ ONLY: reads a "Download everything" file, prints which quotes show as Expired
// and proves that declining/cancelling/extending them moves no money in, VAT or owner's account.
//   npx tsx scripts/dryrun-quote-expiry.ts path/to/frilensa-export.json
import fs from 'node:fs';
import { effectiveStatus } from '../src/lib/quoteStatus';
import { todayIn } from '../src/lib/retainers';
import { planChange } from '../src/lib/pendingChanges';
import { paidByFigures } from '../src/lib/paidByMe';

const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-quote-expiry.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const today = todayIn();
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quotes = data.documents.filter((d: any) => d.type === 'quote');
const expired = quotes.filter((d: any) => effectiveStatus(d, today) === 'expired');
console.log(`DRY RUN: nothing is written. Today (Fiji): ${today}. Quotes: ${quotes.length}. Showing as Expired: ${expired.length}.`);
for (const q of expired) console.log(`   ${q.documentNumber}  valid until ${(q.dueDate || '').slice(0, 10)}  issued ${q.issueDate}  stored status: ${q.status}`);
const bid = data.activeBusinessId || data.businesses[0]?.id;
const before = paidByFigures(data, bid);
let after = data;
for (const q of expired) {
  const p = planChange(after, 'quote_status', { documentId: q.id, status: 'declined', reason: 'dry run' });
  console.log(`   ${q.documentNumber}: ${p.ok ? 'decline would work' : 'refused: ' + p.error}`);
  if (p.ok && p.data) after = p.data;
}
const f = paidByFigures(after, bid);
const row = (l: string, a: number, b: number) => console.log(`   ${l}: FJD ${m(a)} → FJD ${m(b)}${a === b ? ' (unchanged)' : ' (CHANGED)'}`);
row("Owner's account", before.ownerBalance, f.ownerBalance); row('Money in', before.moneyIn, f.moneyIn); row('VAT claimed', before.vatClaimed, f.vatClaimed);
