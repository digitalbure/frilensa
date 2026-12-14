// Dry run of the follow-up fixes on a real workspace. READ ONLY: it reads a "Download everything" file
// (Settings → Your account), prints what each fix would change, and writes nothing, anywhere.
//
//   npx tsx scripts/dryrun-followups.ts path/to/frilensa-export.json [businessName]
//
// The export has secrets removed already; the report prints invoice numbers and amounts only (no emails or phone numbers).
import fs from 'node:fs';
import { findLedgerGaps, addMissingLedgerEntries, findPaymentVatMismatches } from '../src/lib/ledgerGaps';
import { docHomeTotal, sumHomeTotals } from '../src/lib/currencies';
import { isOwnerLine } from '../src/lib/expenseUse';
import { buildJournal, balances } from '../src/lib/journal';
import { computeVatReturn } from '../src/lib/vatReturn';

const file = process.argv[2];
if (!file) { console.error('Usage: npx tsx scripts/dryrun-followups.ts export.json [business name]'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const ws = raw.workspace || raw;
const data: any = { transactions: [], documents: [], expenses: [], clients: [], businesses: [], userProfile: { defaultCurrency: 'FJD' }, ...ws };
const only = process.argv[3]?.toLowerCase();
const biz = only ? data.businesses.find((b: any) => (b.name || '').toLowerCase().includes(only)) : undefined;
if (only && !biz) { console.error(`No business matching "${process.argv[3]}". Businesses: ${data.businesses.map((b: any) => b.name).join(', ')}`); process.exit(1); }
const bid: string | undefined = biz?.id;
const home = data.userProfile.defaultCurrency || 'FJD';
const m = (n: number) => `${home} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const inBiz = (x: any) => !bid || !x.businessId || x.businessId === bid;
const docs = (data.documents || []).filter(inBiz);
console.log(`DRY RUN: nothing is written. Business: ${biz ? biz.name : 'all businesses'}. ${docs.length} documents, ${(data.transactions || []).filter(inBiz).length} ledger lines.\n`);

console.log('5. Paid invoices with no (or too little) Ledger entry');
const gaps = findLedgerGaps(data, bid);
if (!gaps.length) console.log('   none found');
for (const g of gaps) console.log(`   ${g.number}${g.client ? ` (${g.client})` : ''}: paid ${g.currency} ${g.paid.toFixed(2)}, in Ledger ${g.inLedger.toFixed(2)}, missing ${g.missing.toFixed(2)}`);
const added = addMissingLedgerEntries(data, gaps.map(g => g.docId));
const newLines = added.data.transactions.filter((t: any) => !data.transactions.some((o: any) => o.id === t.id));
console.log(`   Would add ${newLines.length} Ledger line(s): ${newLines.map((t: any) => `${t.date} ${m(t.amount)}`).join('; ') || 'none'}\n`);

console.log('2. VAT on payment Ledger lines (each payment should carry its share, not the whole invoice VAT)');
const vat = findPaymentVatMismatches({ ...data, transactions: data.transactions.filter(inBiz) });
if (!vat.length) console.log('   all lines are correct');
for (const v of vat.slice(0, 40)) console.log(`   ${v.number} on ${v.date}: payment ${v.amount.toFixed(2)} shows VAT ${v.recorded.toFixed(2)}, should be ${v.correct.toFixed(2)}`);
if (vat.length > 40) console.log(`   …and ${vat.length - 40} more`);
console.log(`   Total VAT shown on those lines now ${vat.reduce((s, v) => s + v.recorded, 0).toFixed(2)}, after the correction ${vat.reduce((s, v) => s + v.correct, 0).toFixed(2)}\n`);

console.log('4. Foreign-currency totals (what the welcome popup and client totals add up)');
const foreign = docs.filter((d: any) => d.type === 'invoice' && (d.currency || home) !== home);
if (!foreign.length) console.log('   no foreign-currency invoices');
for (const d of foreign) console.log(`   ${d.documentNumber}: ${d.currency} ${Number(d.total).toFixed(2)} (${d.status}) counted as ${home} ${Number(d.total).toFixed(2)} before, ${m(docHomeTotal(data, d))} after`);
const paid = docs.filter((d: any) => d.type === 'invoice' && d.status === 'paid');
const pending = docs.filter((d: any) => d.type === 'invoice' && (d.status === 'sent' || d.status === 'draft'));
const naive = (l: any[]) => l.reduce((s, d) => s + (d.total || 0), 0);
console.log(`   Collected: before ${m(naive(paid))}, after ${m(sumHomeTotals(data, paid))}`);
console.log(`   Outstanding: before ${m(naive(pending))}, after ${m(sumHomeTotals(data, pending))}\n`);

console.log('3. Owner / director lines now kept out of income and costs');
const owner = (data.transactions || []).filter(inBiz).filter((t: any) => isOwnerLine(t) && !t.ownerEntry);
if (!owner.length) console.log('   none (no hand-typed owner lines found)');
for (const t of owner) console.log(`   ${t.date} ${t.category}: ${m(t.amount)} was counted as ${t.amount > 0 ? 'income' : 'a cost'}, will move balances only`);
console.log('');

console.log('Effect on the books after the changes');
const before = balances(buildJournal(data, { businessId: bid }));
const after = balances(buildJournal(addMissingLedgerEntries(data, gaps.map(g => g.docId)).data, { businessId: bid }));
for (const code of new Set([...before.keys(), ...after.keys()])) {
  const a = before.get(code)?.balance || 0, b = after.get(code)?.balance || 0;
  if (Math.abs(a - b) > 0.005) console.log(`   ${code}: ${a.toFixed(2)} → ${b.toFixed(2)}`);
}
console.log('   (accounts not listed do not change)');
const year = new Date().getFullYear();
const vr = (d: any) => computeVatReturn(d, { from: `${year}-01-01`, to: `${year}-12-31`, basis: 'invoice', businessId: bid });
const v1 = vr(data), v2 = vr(added.data);
console.log(`   VAT return ${year} (invoice basis): net VAT ${v1.netVat.toFixed(2)} → ${v2.netVat.toFixed(2)}`);
console.log('\nNothing was changed. To apply: the Ledger tab shows "Add all" and "Correct VAT" buttons; press them once you have approved this report.');

// ---- Round 4 additions (also read only) ----
{
  const { findPaymentLinkProposals, findLedgerMismatches } = await import('../src/lib/ledgerGaps');
  console.log('\nRound 4: payments whose Ledger line exists but is not linked (item 2; "Link them" adds only the link)');
  const links = findPaymentLinkProposals(data, bid);
  if (!links.length) console.log('   none');
  for (const l of links) console.log(`   ${l.number}: payment ${l.paymentDate} ${l.amount.toFixed(2)} → "${(l.txDescription || '').slice(0, 50)}"`);

  console.log('\nRound 4: invoices where the Ledger lines differ from what was received (items 5, 6)');
  const mm = bid ? findLedgerMismatches(data, bid) : [];
  if (!mm.length) console.log('   none');
  for (const x of mm) console.log(`   ${x.number}: Ledger ${x.currency} ${x.inLedger.toFixed(2)} vs received ${x.currency} ${x.received.toFixed(2)} (${x.kind}${x.kind === 'over' ? '; can be split' : ''})`);

  console.log('\nRound 4: VAT shown on Exempt / zero-rated / out-of-scope lines (item 11)');
  const stale = (data.transactions || []).filter(inBiz).filter((t: any) => t.vatTreatment && t.vatTreatment !== 'standard' && (t.vatAmount || 0) > 0);
  if (!stale.length) console.log('   none');
  for (const t of stale) console.log(`   ${t.date} ${(t.description || '').slice(0, 40)}: VAT ${t.vatAmount} on a ${t.vatTreatment} line (now counted as 0)`);
}

// ---- Round 5, phase 1 (read only): the screens' confirmed fixes, applied to a copy in memory ----
{
  const { findHomeAmountDifferences, fixHomeAmounts, applyPaymentLinks, findLedgerGaps: gapsNow, previewMissingLedgerLines } = await import('../src/lib/ledgerGaps');
  const { ownerAccountOf } = await import('../src/lib/expenseUse');
  const ledgerIn = (d: any) => (d.transactions || []).filter((t: any) => inBiz(t) && t.amount > 0 && !t.ownerEntry && t.category !== 'Provisional Tax Withheld').reduce((s: number, t: any) => s + t.amount, 0);
  const ledgerVat = (d: any) => (d.transactions || []).filter((t: any) => inBiz(t) && t.amount > 0 && t.category !== 'Provisional Tax Withheld').reduce((s: number, t: any) => s + (t.vatAmount || 0), 0);
  const personal = (d: any) => { const a = (d.bankAccounts || []).find((x: any) => /personally/i.test(x.name)); return a ? balances(buildJournal(d, { businessId: bid })).get(`cash:${a.id}`)?.balance ?? 0 : null; };
  const homeDiffs = findHomeAmountDifferences(data, bid);
  console.log('\nRound 5 phase 1: "Fix home amounts" (payment amount differs from its Ledger line)');
  if (!homeDiffs.length) console.log('   none');
  for (const h of homeDiffs) console.log(`   ${h.number}: payment ${m(h.onPayment)} vs Ledger ${m(h.inLedger)}`);
  console.log('   "Add a Ledger line" would show:', previewMissingLedgerLines(data).length, 'line(s)');
  const fixed = applyPaymentLinks(fixHomeAmounts(data).data).data;
  const docsOf = (d: any) => (d.documents || []).filter(inBiz);
  const collected = (d: any) => sumHomeTotals(d, docsOf(d).filter((x: any) => x.type === 'invoice' && x.status === 'paid'));
  const row = (label: string, a: number | null, b: number | null) => console.log(`   ${label}: ${a === null ? 'n/a' : m(a)} → ${b === null ? 'n/a' : m(b)}${a === b ? ' (unchanged)' : ' (CHANGED)'}`);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  row('Ledger money in', r2(ledgerIn(data)), r2(ledgerIn(fixed)));
  const ledgerOut = (d: any) => -(d.transactions || []).filter((t: any) => inBiz(t) && t.amount < 0 && !t.ownerEntry && !t.expenseId).reduce((s: number, t: any) => s + t.amount, 0);
  const bsp = (d: any) => { const a = (d.bankAccounts || []).find((x: any) => /bsp/i.test(x.name) && !/personally/i.test(x.name)); return a ? balances(buildJournal(d, { businessId: bid })).get(`cash:${a.id}`)?.balance ?? 0 : null; };
  row('Ledger money out', r2(ledgerOut(data)), r2(ledgerOut(fixed)));
  row('BSP account balance', bsp(data), bsp(fixed));
  row('Ledger VAT', r2(ledgerVat(data)), r2(ledgerVat(fixed)));
  row('Personal account balance', personal(data), personal(fixed));
  row('Collected (client totals)', collected(data), collected(fixed));
  console.log('   Owner account balance:', m(ownerAccountOf(data, bid).balance), '→', m(ownerAccountOf(fixed, bid).balance));
  console.log('   Invoices flagged as missing Ledger amounts:', gapsNow(data, bid).length, '→', gapsNow(fixed, bid).length);
  console.log('   (the personal account is not marked as the owner\'s own in this export; marking it is a button the owner presses)');
}

// ---- Round 5, phase 2 (read only) ----
{
  const { findReceiptMismatches } = await import('../src/lib/paymentEdits');
  const { effectiveStatus, isOpenQuote } = await import('../src/lib/quoteStatus');
  const today = new Date().toISOString().slice(0, 10);
  console.log('\nRound 5 phase 2: receipts that do not match their payment');
  const rm = findReceiptMismatches(data, bid);
  if (!rm.length) console.log('   none');
  for (const r of rm) console.log(`   ${r.receiptNumber}: receipt ${m(r.receiptTotal)} vs payment ${m(r.paymentAmount)} (${r.number})`);
  const quotes = docs.filter((d: any) => d.type === 'quote');
  const open = quotes.filter((d: any) => isOpenQuote(d, today));
  const exp = quotes.filter((d: any) => effectiveStatus(d, today) === 'expired');
  console.log(`   Quotes: ${quotes.length}; open ${open.length} (${m(open.reduce((s: number, d: any) => s + (d.total || 0), 0))} before currency conversion); would show Expired: ${exp.length}`);
  for (const d of exp) console.log(`     ${d.documentNumber}: valid until ${d.dueDate}`);
}
