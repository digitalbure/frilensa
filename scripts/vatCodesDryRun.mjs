// Dry run of the VAT code review on real books. READ ONLY: it reads and prints, and writes nothing anywhere.
//
//   npx tsx scripts/vatCodesDryRun.mjs path/to/frilensa-export.json [businessName] [--basis invoice|payments] [--sample-filing 2026-10-01:2026-10-31]
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx scripts/vatCodesDryRun.mjs --uid <uid> [businessName]        (the emulator)
//   npx tsx scripts/vatCodesDryRun.mjs --uid <uid> --read-only                                                    (a live project: refused without --read-only)
//
// Source: a "Download everything" export (Settings → Your account), or a workspace read through server/workspace.ts `readWorkspace`
// (reads only). There is no write call anywhere in this file. Pointed at a live project without --read-only it refuses; with it, it still
// only reads. `--sample-filing from:to` pretends that period is filed (in memory only) so the "hidden because filed" count can be seen on
// books that have no filings yet. The report prints document numbers and amounts only: no client names, emails or phone numbers.
import fs from 'node:fs';
import { vatCodeReview, applyVatCodes, vatCodePreview } from '../src/lib/vatCodes.ts';
import { computeVatReturn } from '../src/lib/vatReturn.ts';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const valueArgs = new Set(['--basis', '--sample-filing', '--uid']);
const positional = args.filter((a, i) => !a.startsWith('--') && !valueArgs.has(args[i - 1]));
const file = positional.find(p => p.endsWith('.json'));
const businessName = positional.find(p => !p.endsWith('.json'));
const uid = opt('--uid');
const basis = opt('--basis') === 'payments' ? 'payments' : 'invoice';

let data;
let source;
if (file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  data = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], services: [], userProfile: { defaultCurrency: 'FJD' }, ...(raw.workspace || raw) };
  source = `export file ${file.split('/').pop()}`;
} else if (uid) {
  const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
  if (!emulator && !flag('--read-only')) {
    console.error('Refusing to run: no emulator is set (FIRESTORE_EMULATOR_HOST), so this would read the live project. Run it on an export file or the emulator, or pass --read-only to read (and only read) the live project.');
    process.exit(2);
  }
  const { readWorkspace } = await import('../server/workspace.ts');
  const ws = await readWorkspace(uid);
  if (!ws) { console.error('No workspace for that uid.'); process.exit(1); }
  data = ws.data;
  source = emulator ? 'the Firestore emulator' : 'the live project (read only)';
} else {
  console.error('Usage: npx tsx scripts/vatCodesDryRun.mjs export.json [business name]   or   --uid <uid> with the emulator or --read-only');
  process.exit(1);
}

const sample = opt('--sample-filing');
if (sample) {
  const [from, to] = sample.split(':');
  const biz0 = data.businesses[0]?.id;
  data = { ...data, vatFilings: [...(data.vatFilings || []), { id: 'sample', businessId: biz0, from, to, filedAt: 'sample' }] };
}
const biz = businessName ? data.businesses.find(b => (b.name || '').toLowerCase().includes(businessName.toLowerCase())) : data.businesses.find(b => b.id === data.activeBusinessId) || data.businesses[0];
if (!biz) { console.error('No business found.'); process.exit(1); }
const bid = biz.id;
const home = data.userProfile?.defaultCurrency || 'FJD';
const money = n => `${home} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = d => d.documentNumber;
console.log(`DRY RUN: nothing is written. Source: ${source}. Business: ${biz.name}. Basis for the preview: ${basis}.${sample ? ` Sample filing ${sample} (in memory only).` : ''}\n`);

const review = vatCodeReview(data, bid);
const docRows = review.proposals.filter(p => p.kind === 'document');
console.log('Documents offered on the review screen');
console.log(`  ${docRows.length} issued sale(s) made with tax off and no code yet, plus ${review.proposals.length - docRows.length} item(s) / rate condition(s) still on "No VAT".`);
for (const p of docRows.slice(0, 40)) console.log(`   ${p.name.replace(/ \(.*\)$/, '')}: ${p.suggested ? `suggested ${p.suggested}` : 'no default, the owner must choose'}`);
if (docRows.length > 40) console.log(`   …and ${docRows.length - 40} more`);

console.log('\nDocuments left out');
console.log(`  hidden because they are in a filed VAT period (2026 or later): ${review.hiddenFiled}`);
console.log(`  hidden because they are dated 2025 or earlier (always filed):  ${review.hiddenBefore2026}`);
const offered2025 = docRows.filter(p => { const d = data.documents.find(x => x.id === p.id); return (d?.issueDate || '') < '2026-01-01'; });
console.log(`  dated 2025 or earlier among those offered: ${offered2025.length}${offered2025.length ? '   <-- MUST BE ZERO' : ' (as required)'}`);
if (offered2025.length) process.exitCode = 3;

// A sample choice: the suggestion where there is one, otherwise Exempt. A sample only; it is never saved.
const picks = {};
for (const p of review.proposals) picks[p.id] = p.suggested || 'exempt';
const after = applyVatCodes(data, picks, { by: 'dry-run', screen: 'dry run' });
const unchangedTotals = data.documents.every(d => { const a = after.documents.find(x => x.id === d.id); return a && a.total === d.total && a.vatAmount === d.vatAmount && a.subtotal === d.subtotal; });
const changedBefore2026 = data.documents.filter(d => (d.issueDate || '') < '2026-01-01').filter(d => JSON.stringify(after.documents.find(x => x.id === d.id)) !== JSON.stringify(d));
console.log(`\nSample choice applied in memory (suggestion, else Exempt): ${Object.keys(picks).length} row(s).`);
console.log(`  every document's total, VAT and subtotal unchanged: ${unchangedTotals ? 'yes' : 'NO'}`);
console.log(`  documents dated before 2026 changed: ${changedBefore2026.length}${changedBefore2026.length ? '   <-- MUST BE ZERO' : ' (as required)'}`);
if (!unchangedTotals || changedBefore2026.length) process.exitCode = 3;

const rows = vatCodePreview(data, after, docRows.map(p => p.id), bid, basis);
console.log(`\nVAT periods the sample touches (${rows.length}), before → after`);
const f = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
for (const r of rows) {
  console.log(`  ${r.from} to ${r.to}${r.filed ? '  [FILED PERIOD: should never appear]' : ''}`);
  for (const [k, label] of [['zeroRated', 'zero-rated'], ['exempt', 'exempt'], ['outOfScope', 'out of scope'], ['uncoded', 'not yet coded'], ['totalSales', 'total sales'], ['netVat', 'net VAT']]) {
    console.log(`     ${label.padEnd(14)} ${f(r.before[k]).padStart(12)} → ${f(r.after[k]).padStart(12)}`);
  }
  console.log(`     net VAT unchanged: ${r.netVatMoved ? 'NO <-- blocked' : 'yes'}`);
  if (r.netVatMoved || r.filed) process.exitCode = 3;
}
const yr = computeVatReturn(data, { from: '2026-01-01', to: '2026-12-31', basis, businessId: bid });
const yr2 = computeVatReturn(after, { from: '2026-01-01', to: '2026-12-31', basis, businessId: bid });
console.log(`\n2026 so far (${basis} basis): output VAT ${money(yr.sales.outputVat)} → ${money(yr2.sales.outputVat)}; net VAT ${money(yr.netVat)} → ${money(yr2.netVat)}; total sales ${money(yr.sales.standardRated + yr.sales.zeroRatedOrExempt)} → ${money(yr2.sales.standardRated + yr2.sales.zeroRatedOrExempt)}`);
console.log('Nothing was written.');
