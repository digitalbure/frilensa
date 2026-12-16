// Dry run of propose_edits on a real export. READ ONLY. Builds the batch "paid by the owner" for the personal-card expenses (2026 onward) and
// prints what a records_edit would do. Usage: npx tsx scripts/dryrun-edits.ts export.json
import fs from 'node:fs';
import { planChange } from '../src/lib/pendingChanges';
import { paidByReview } from '../src/lib/paidByMe';
const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-edits.ts export.json'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
const m = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rows = paidByReview(data, data.activeBusinessId || data.businesses[0]?.id).candidates.slice(0, 200);
const p = planChange(data, 'records_edit', { edits: rows.map(e => ({ record: 'expense', id: e.id, changes: [{ field: 'paidBy', expected: e.paidBy, value: 'owner' }] })) });
console.log(`DRY RUN: nothing is written. Batch of ${rows.length}: ${p.ok ? p.summary : 'refused: ' + p.error}`);
const f = p.effects.figures;
if (f) for (const [l, k] of [["Owner's account", 'ownerBalance'], ['Money in', 'moneyIn'], ['Expenses', 'expenses'], ['VAT claimed', 'vatClaimed']] as const) console.log(`   ${l}: FJD ${m(f.before[k])} → FJD ${m(f.after[k])}${f.before[k] === f.after[k] ? ' (unchanged)' : ' (CHANGED)'}`);
