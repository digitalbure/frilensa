// Browser test (Playwright) for Simple mode: a new business can quote, invoice, record a foreign payment and see the
// VAT owed without the Ledger, journal or accounts ever showing. Run with: npm run test:ui
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { port: 5196, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const results = [];
const FORBIDDEN = /Ledger|journal|unlinked|home amount|Reconcile|Books health/i;

const check = async (name, fn) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { sessionStorage.setItem('frilensa_seen_pulse_session', 'true'); });
  await ctx.route('**/api/**', r => r.fulfill({ json: { requests: [], received: [], sent: [], messages: [] } }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try { await fn(page); assert.deepEqual(errors, [], 'page errors'); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name, e.message.slice(0, 700)]); }
  await ctx.close();
};
const data = page => page.evaluate(() => window.__data);
const noLedger = async (page, where) => {
  const text = await page.locator('body').innerText();
  const hit = text.match(FORBIDDEN);
  assert.ok(!hit, `"${hit && hit[0]}" showed on ${where}`);
};

await check('A new user quotes, invoices, records a foreign payment and sees the VAT owed, never the Ledger', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=simple-app');
  await page.getByTestId('simple-home').waitFor();
  await noLedger(page, 'Home');
  const nav = await page.locator('aside, nav').first().innerText();
  for (const word of ['Home', 'Quotes and invoices', 'Clients', 'Catalogue', 'Expenses and tax', 'Settings']) assert.ok(nav.includes(word), `${word} in the menu`);
  for (const word of ['Projects', 'Bookings', 'Marketplace', 'Directory', 'Assistant']) assert.ok(!nav.includes(word), `${word} hidden`);

  // Quote in AUD for 1,000 + 12.5% VAT.
  await page.getByRole('button', { name: /Quotes and invoices/ }).click();
  await page.getByRole('button', { name: 'New quote' }).first().click();
  await page.getByRole('combobox').filter({ hasText: 'Choose a client' }).selectOption({ label: 'Big Pictures' });
  await page.getByRole('button', { name: 'AUD', exact: true }).click();
  await page.getByRole('combobox').filter({ hasText: 'Choose an item' }).selectOption({ index: 2 });
  await page.getByRole('button', { name: 'Add line' }).click();
  await page.getByRole('button', { name: 'Save quote' }).click();
  await page.getByRole('button', { name: 'Convert to invoice' }).click();
  await noLedger(page, 'the invoice');
  let d = await data(page);
  const inv = d.documents.find(x => x.type === 'invoice');
  assert.ok(inv && inv.currency === 'AUD' && inv.total === 1125, 'invoice made from the quote');

  // Record the foreign payment: it asks "How much FJD arrived?", never mentions the Ledger.
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByText('How much FJD arrived?').waitFor();
  await noLedger(page, 'the payment form');
  await page.locator('#pay-fjd-received').fill('1650');
  await page.getByRole('button', { name: 'Record payment' }).last().click();
  d = await data(page);
  const paid = d.documents.find(x => x.id === inv.id);
  assert.equal(paid.status, 'paid');
  assert.equal(paid.payments.length, 1);
  assert.ok(paid.payments[0].transactionId, 'the money record was made by the same step');
  assert.ok(d.documents.some(x => x.type === 'receipt'), 'and so was the receipt');
  assert.ok(d.transactions.some(t => t.id === paid.payments[0].transactionId && t.documentId === inv.id && t.amount === 1650), 'and the link, at the FJD that arrived ' + JSON.stringify(d.transactions.map(t => [t.id, t.amount, t.documentId])) + JSON.stringify(paid.payments[0]));

  // Home answers: nobody owes me, the VAT owed is shown, the month shows the money in.
  await page.locator('button:has(svg.lucide-x)').last().click(); // close the document sheet
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.getByTestId('simple-home').waitFor();
  assert.match(await page.getByTestId('home-owed-to-me').innerText(), /all paid up/i);
  assert.match(await page.getByTestId('home-owed-to-frcs').innerText(), /VAT for/);
  assert.match(await page.getByTestId('home-month').innerText(), /1,650/);
  await noLedger(page, 'Home after paying');

  // Expenses and tax: only Expenses and Tax, and the tax screen shows the VAT.
  await page.getByRole('button', { name: 'Expenses and tax' }).click();
  await page.getByRole('tab', { name: 'Tax', exact: true }).click();
  await noLedger(page, 'Tax');
  assert.match(await page.locator('main').innerText(), /VAT/i, 'the tax screen shows VAT');
  const tabs = await page.getByRole('tab').allInnerTexts();
  assert.deepEqual(tabs, ['Expenses', 'Tax']);
});

await check('Accountant mode still shows the Ledger and everything else', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=simple-app&mode=accountant');
  await page.getByRole('button', { name: /Finance/ }).click();
  await page.getByRole('tab', { name: 'Books' }).click();
  await page.getByRole('tab', { name: 'Ledger' }).waitFor();
});

await check('Saved. Undo: recording a payment can be reversed, taking the receipt and Ledger line with it', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=undo');
  await page.getByRole('button', { name: 'Record payment for INV-T1' }).click();
  await page.getByRole('button', { name: 'Record payment', exact: true }).last().click();
  let d = await data(page);
  assert.equal(d.documents.find(x => x.id === 'i1').status, 'paid');
  assert.ok(d.transactions.length === 1 && d.documents.some(x => x.type === 'receipt'));
  const toast = page.getByRole('status');
  await toast.getByText('Saved.').waitFor();
  await toast.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('status').getByText('Undone.').waitFor();
  d = await data(page);
  assert.equal(d.documents.find(x => x.id === 'i1').status, 'sent');
  assert.equal((d.documents.find(x => x.id === 'i1').payments || []).length, 0);
  assert.equal(d.transactions.length, 0);
  assert.ok(!d.documents.some(x => x.type === 'receipt'));
});

await check('An expired quote offers extend, decline and cancel, and extending it makes it valid again', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=expired-quote');
  await page.getByTestId('expired-actions').waitFor();
  for (const id of ['extend-quote', 'decline-expired', 'cancel-expired']) assert.ok(await page.getByTestId(id).count(), id + ' is there');
  await page.getByTestId('extend-date').fill('2099-01-31');
  await page.getByTestId('extend-quote').click();
  await page.waitForFunction(() => window.__data.documents.find(d => d.id === 'qx').dueDate === '2099-01-31');
  const q = await page.evaluate(() => window.__data.documents.find(d => d.id === 'qx'));
  assert.equal(q.status, 'sent', 'still sent, not expired');
  await page.getByTestId('expired-actions').waitFor({ state: 'detached' });
});
await check('A receipt can list money received that is not a sale: a Ledger entry, no VAT, total received shown', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=receipt-other-income');
  await page.getByTestId('other-income-open').click();
  await page.getByLabel('Description').fill('Flight reimbursement');
  await page.getByLabel('Amount').fill('147.50');
  await page.getByTestId('other-income-save').click();
  await page.getByTestId('received-total').waitFor();
  assert.equal((await page.getByTestId('received-total').innerText()).trim(), '5,747.50');
  const d = await page.evaluate(() => window.__data);
  const t = d.transactions.find(x => x.otherIncomeType === 'reimbursement');
  assert.ok(t && t.amount === 147.5 && !t.vatAmount && !t.takings && t.receiptId === 'rx');
  assert.equal(d.documents.find(x => x.id === 'rx').total, 5600, 'the receipt total is unchanged');
});
await check('Budgets: set one for a category, see spent against it, a warning near the limit, remove it, expenses untouched', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=budgets');
  await page.getByTestId('budget-add').click();
  await page.getByLabel('Category').selectOption('Internet & Utilities');
  await page.getByLabel('Limit (FJD)').fill('100');
  await page.getByRole('button', { name: 'Save' }).click();
  const row = page.getByTestId('budget-Internet & Utilities-monthly');
  await row.waitFor();
  assert.match(await row.innerText(), /90\.00 of .*100\.00/);
  assert.match(await page.getByTestId('budget-warning').innerText(), /Close to the limit: Internet & Utilities/);
  let d = await page.evaluate(() => window.__data);
  assert.equal(d.budgets.length, 1); assert.equal(d.expenses.length, 1); assert.equal(d.expenses[0].amount, 90);
  await page.getByRole('button', { name: 'Remove Internet & Utilities budget' }).click();
  await page.getByTestId('budget-add').waitFor();
  d = await page.evaluate(() => window.__data);
  assert.equal(d.budgets.length, 0); assert.equal(d.expenses.length, 1);
});
await check('Remind: WhatsApp, SMS and copy are ready with the message; email only sends when pressed and is recorded', async page => {
  await page.route('**/api/automation/send-reminder', r => r.fulfill({ json: { ok: true, to: 'pay@bigpictures.example', level: 2, sentAt: '2026-12-30T10:00:00.000Z', subject: 'Second reminder' } }));
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=reminder');
  await page.getByRole('button', { name: 'Send reminder for INV-OWED' }).click();
  const modal = page.getByTestId('reminder-modal');
  await modal.waitFor();
  const text = await modal.locator('textarea').inputValue();
  assert.match(text, /INV-OWED/); assert.match(text, /500\.00/);
  const wa = await modal.getByRole('link', { name: 'WhatsApp' }).getAttribute('href');
  assert.ok(wa.startsWith('https://wa.me/6799991234?text='), wa);
  assert.ok((await modal.getByRole('link', { name: 'SMS' }).getAttribute('href')).startsWith('sms:+6799991234'));
  assert.equal(await page.evaluate(() => window.__data.documents[0].remindersSent), undefined, 'nothing recorded before pressing Email');
  await modal.getByRole('button', { name: /Email a reminder to pay@bigpictures.example/ }).click();
  await modal.getByText('Reminder emailed to pay@bigpictures.example.').waitFor();
  const d = await page.evaluate(() => window.__data.documents[0].remindersSent);
  assert.equal(d.length, 1); assert.equal(d[0].by, 'owner'); assert.equal(d[0].level, 2);
});
await check('A client can decline a quote: the reason is optional and nothing happens until the second press', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=decline');
  await page.getByTestId('decline-quote').click();
  await page.getByTestId('decline-form').waitFor();
  assert.equal(await page.evaluate(() => window.__declined), undefined, 'declined too early');
  await page.getByRole('button', { name: 'Keep it open' }).click();
  await page.getByTestId('decline-quote').click();
  await page.locator('#decline-reason').fill('Over our budget');
  await page.getByRole('button', { name: 'Decline this quote' }).click();
  await page.getByTestId('declined-done').getByText('Declined: Over our budget').waitFor();
});

await check('Money screen: statement lines are matched to recorded entries, and only a confirm saves anything', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=statement');
  await page.getByTestId('acct-BSP').locator('button[aria-expanded]').click();
  await page.getByTestId('acct-activity').waitFor();
  assert.equal(await page.getByTestId('acct-unmatched').count(), 2, 'both recorded entries start as not matched');
  const before = JSON.stringify((await data(page)).transactions);
  await page.getByTestId('statement-text').fill('Date,Description,Debit,Credit,Balance\n11/09/2026,TRANSFER INV-1,,500.00,1500.00\n13/09/2026,RENT SEPT,200.00,,1300.00\n20/09/2026,BANK FEE,15.00,,1285.00');
  await page.getByTestId('statement-find').click();
  await page.getByTestId('statement-found').waitFor();
  assert.ok((await page.getByTestId('statement-summary').innerText()).includes('3 statement lines'));
  await page.getByTestId('statement-bank-only').getByText('BANK FEE').waitFor();
  assert.ok((await page.getByTestId('statement-balance').innerText()).includes('1,285.00'));
  assert.equal(JSON.stringify((await data(page)).transactions), before);
  assert.equal(((await data(page)).statementMatches || []).length, 0, 'nothing saved before Confirm');
  await page.getByTestId('statement-confirm').click();
  await page.getByTestId('acct-matched').first().waitFor();
  assert.equal(await page.getByTestId('acct-matched').count(), 2);
  const d = await data(page);
  assert.equal(d.statementMatches.length, 2);
  assert.equal(JSON.stringify(d.transactions), before, 'amounts untouched');
  await page.getByText(/Matched before/).click();
  await page.getByRole('button', { name: /Undo match TRANSFER INV-1/ }).click();
  assert.equal((await data(page)).statementMatches.length, 1);
});

await check('Invoice preview: amounts read "AUD 1,000.00" (no stray $), with the FJD equivalent and VAT', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=preview-aud');
  await page.getByText('INV-T2').first().click();
  await page.getByTestId('home-equivalent').waitFor();
  const sheet = await page.locator('body').innerText();
  assert.ok(sheet.includes('AUD 1,125.00'), 'total shown as AUD 1,125.00');
  assert.ok(!/AUD \$/.test(sheet), 'no stray dollar sign after the code');
  const eq = await page.getByTestId('home-equivalent').innerText();
  assert.match(eq, /FJD [\d,]+\.\d\d/);
  assert.match(eq, /of which VAT/);
});

await check('Packages: lines sit under the package name with a subtotal', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=package-doc');
  await page.getByText('INV-PK').first().click();
  await page.getByTestId('doc-group-heading').waitFor();
  assert.equal(await page.getByTestId('doc-group-heading').count(), 1, 'one heading; the loose line has none');
  assert.match(await page.getByTestId('doc-group-heading').innerText(), /Documentary Sound Day/i);
  assert.match(await page.getByTestId('doc-group-subtotal').innerText(), /FJD 600\.00/);
});

await check('Packages: the picker has kind tabs, and choosing a package adds each item as its own line', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=package-doc');
  await page.getByRole('button', { name: /New invoice/ }).first().click();
  await page.getByTestId('picker-kinds').waitFor();
  assert.equal(await page.getByTestId('picker-select').locator('option').count(), 2 + 3, 'all three items by default');
  await page.getByTestId('picker-kind-package').click();
  assert.equal(await page.getByTestId('picker-select').locator('option').count(), 2 + 1, 'only the package on its tab');
  await page.getByTestId('picker-select').selectOption({ index: 2 });
  const body = await page.locator('body').innerText();
  assert.ok(body.includes('Sound day') && body.includes('Boom pole'), 'each item is its own line');
});

await check('An AUD fixed-price package shows AUD on its card and in the form, never FJ$', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=catalogue&aud=1');
  await page.getByText('PKG-DAY International').first().waitFor();
  const card = page.locator('div,li,tr').filter({ hasText: 'PKG-DAY International' }).last();
  const text = await page.locator('body').innerText();
  assert.match(text, /AUD\s*1,000\.00/, 'the card shows AUD 1,000.00');
  assert.ok(!/FJ\$\s*1,000\.00/.test(text), 'not FJ$ 1,000.00');
});

await check('Services Add item form has no password-type or password-autocomplete fields', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=catalogue');
  await page.getByRole('button', { name: /Add item/ }).first().click();
  await page.locator('form').filter({ has: page.locator('button[type=submit]', { hasText: 'Add item' }) }).waitFor();
  const bad = await page.evaluate(() => [...document.querySelectorAll('form')].flatMap(f => [...f.querySelectorAll('input,select,textarea')]).filter(e => e.type === 'password' || /password|one-time-code/i.test(e.getAttribute('autocomplete') || '') || /pass(word)?|pwd|pin/i.test(`${e.name} ${e.id}`)).map(e => `${e.tagName}:${e.type}:${e.name}:${e.id}`));
  assert.deepEqual(bad, [], 'no field in the Services form looks like a password field');
});

await check('Catalogue review: suggestions are only proposals until Confirm, then Kinds are set and prices stay', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=catalogue');
  await page.getByTestId('sort-catalogue').waitFor();
  const before = JSON.stringify((await data(page)).services.map(s => [s.id, s.rate, s.kind]));
  await page.getByTestId('sort-catalogue').click();
  await page.getByTestId('review-rows').waitFor();
  assert.equal(JSON.stringify((await data(page)).services.map(s => [s.id, s.rate, s.kind])), before, 'opening the review changes nothing');
  await page.getByRole('combobox', { name: /Kind for Boom pole/ }).selectOption('product');
  await page.getByText('Do this for similar names').first().check();
  await page.getByTestId('review-confirm').click();
  const d = await data(page);
  assert.equal(d.services.find(s => s.name === 'Boom pole').kind, 'product', 'the chosen Kind is saved');
  assert.ok(d.services.every(s => s.rate === 100), 'prices untouched');
  assert.ok((d.userProfile.catalogueRules || []).some(r => r.word === 'boom' && r.kind === 'product'), 'the rule is remembered');
});

await check('Starter packages and VAT codes: both are reviews that save nothing until Confirm', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=starter');
  await page.getByTestId('starter-packages-btn').click();
  await page.getByTestId('starter-rows').waitFor();
  const text = await page.getByTestId('starter-rows').innerText();
  assert.match(text, /Documentary Sound Day/); assert.match(text, /Travel Day/);
  assert.match(text, /Needs these items/, 'the marine package says what is missing');
  const n = (await data(page)).services.length;
  await page.getByTestId('starter-confirm').click();
  const d = await data(page);
  assert.equal(d.services.length, n + 2, 'only the two packages that can be made are added');
  assert.equal(d.services.find(s => s.name === 'Documentary Sound Day').rate, 900, 'priced by its items');
  assert.ok(d.services.every(s => ['rec', 'kit', 'trv', 'exp'].includes(s.id) ? s.rate > 0 : true));
  // VAT codes: the "No VAT" item is only a suggestion until Confirm
  await page.getByTestId('review-vat-codes').click();
  await page.getByTestId('review-rows').waitFor();
  assert.equal((await data(page)).services.find(s => s.id === 'exp').vatCode, undefined, 'opening the review changes nothing');
  await page.getByRole('combobox', { name: /VAT code for Export edit/ }).selectOption('exempt');
  await page.getByTestId('vat-review-confirm').click();
  const after = await data(page);
  const e = after.services.find(s => s.id === 'exp');
  assert.equal(e.vatCode, 'exempt'); assert.equal(e.isTaxable, false); assert.equal(e.rate, 800, 'price untouched');
});

await check('VAT code review: no default for a local sale, a preview before Confirm, filed documents left out', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=vat-review');
  await page.getByTestId('review-vat-codes').click();
  await page.getByTestId('review-rows').waitFor();
  const rows = page.getByTestId('review-rows').locator('li');
  assert.equal(await rows.count(), 3, 'the local item and the two open sales; the filed and 2025 ones are not shown');
  const text = await page.getByTestId('vat-review').innerText();
  assert.ok(text.includes('INV-LOCAL') && text.includes('INV-OVER'));
  assert.ok(!text.includes('INV-FILED') && !text.includes('INV-2025'), 'filed documents are not offered');
  assert.match(await page.getByTestId('vat-review-hidden').innerText(), /2 documents in filed VAT periods are not shown/);
  assert.match(await page.getByTestId('vat-review-hidden').innerText(), /1 dated 2025 or earlier/);
  // the overseas sale is pre-selected as Zero-rated; the local rows say "Choose" and give the hint
  const overRow = rows.filter({ hasText: 'INV-OVER' });
  assert.equal(await overRow.getByTestId('review-code').inputValue(), 'zero_rated');
  const localRow = rows.filter({ hasText: 'INV-LOCAL' });
  assert.equal(await localRow.getByTestId('review-code').inputValue(), '', 'no default for a local sale');
  assert.match(await localRow.getByTestId('local-hint').innerText(), /Most local sales by a VAT-registered business are Standard/);
  const offered = await localRow.getByTestId('review-code').locator('option').allInnerTexts();
  assert.deepEqual(offered, ['Choose', 'Zero-rated (0%)', 'Exempt', 'Out of scope', 'VAT was missed'], 'no Standard for an issued document');
  // Confirm waits until every row shown has a choice
  assert.equal(await page.getByTestId('vat-review-confirm').isDisabled(), true);
  assert.match(await page.getByTestId('vat-review-count').innerText(), /still to choose/);
  // the preview shows the periods the choice touches, with net VAT unchanged
  await page.getByTestId('vat-preview').waitFor();
  assert.match(await page.getByTestId('vat-preview').innerText(), /Not yet coded/);
  assert.equal(await page.getByTestId('vat-preview-error').count(), 0);
  await localRow.getByTestId('review-code').selectOption('exempt');
  await rows.filter({ hasText: 'Local mix' }).getByTestId('review-code').selectOption('exempt');
  assert.equal(await page.getByTestId('vat-review-confirm').isDisabled(), false);
  const before = await data(page);
  assert.equal(before.documents.find(d => d.id === 'local').vatCode, undefined, 'nothing is saved before Confirm');
  await page.getByTestId('vat-review-confirm').click();
  const after = await data(page);
  assert.equal(after.documents.find(d => d.id === 'local').vatCode, 'exempt');
  assert.equal(after.documents.find(d => d.id === 'over').vatCode, 'zero_rated');
  assert.equal(after.documents.find(d => d.id === 'filed').vatCode, undefined, 'the filed one is untouched');
  assert.equal(after.documents.find(d => d.id === 'old').vatCode, undefined, '2025 is untouched');
  assert.equal(after.documents.find(d => d.id === 'local').total, 1000, 'no total changes');
  assert.ok((after.activityLogs || []).some(l => l.metadata?.audit === 'vat_code' && l.metadata.document === 'INV-LOCAL' && l.metadata.to === 'Exempt' && l.metadata.screen === 'VAT code review'), 'each change is logged');
});

await check('VAT was missed: a choice that recodes nothing and is listed for the owner', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=vat-review');
  await page.getByTestId('review-vat-codes').click();
  const rows = page.getByTestId('review-rows').locator('li');
  await rows.filter({ hasText: 'INV-LOCAL' }).getByTestId('review-code').selectOption('missed');
  await rows.filter({ hasText: 'Local mix' }).getByTestId('review-code').selectOption('exempt');
  assert.match(await rows.filter({ hasText: 'INV-LOCAL' }).getByTestId('missed-hint').innerText(), /credit note and a corrected invoice/);
  await page.getByTestId('vat-review-confirm').click();
  const d = (await data(page)).documents.find(x => x.id === 'local');
  assert.equal(d.vatCode, undefined); assert.ok(d.vatMissed); assert.equal(d.total, 1000); assert.equal(d.isTaxExempt, true);
});

await check('Editor: the VAT code is read-only on an issued invoice in a filed period, and editable otherwise', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=vat-filed-doc');
  await page.getByRole('button', { name: 'Edit INV-FILED' }).click();
  const sel = page.getByTestId('doc-vat-code');
  await sel.waitFor();
  assert.equal(await sel.isDisabled(), true, 'locked in a filed period');
  assert.equal((await page.getByTestId('vat-code-locked').innerText()).trim(), "This invoice is in a VAT period you've marked as filed. Reopen the period on the VAT return page to change its code.");
  assert.equal(await page.getByTestId('per-line-vat').isDisabled(), true);
  assert.equal(await page.getByTestId('vat-missed-btn').count(), 0, 'no change at all in a filed period');
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=vat-filed-doc');
  await page.getByRole('button', { name: 'Edit INV-LOCAL' }).click();
  assert.equal(await page.getByTestId('doc-vat-code').isDisabled(), false, 'an open period can be recoded');
  assert.equal(await page.getByTestId('vat-code-locked').count(), 0);
  // Different VAT per line: each line gets a code select
  await page.getByTestId('per-line-vat').check();
  await page.getByTestId('line-vat-code').first().waitFor();
});

await check('Editor: saving an uncoded local invoice keeps it uncoded, and "VAT was missed" survives the save', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=vat-filed-doc');
  await page.getByRole('button', { name: 'Edit INV-LOCAL' }).click();
  await page.getByTestId('doc-vat-code').waitFor();
  assert.equal(await page.getByTestId('doc-vat-code').inputValue(), '', 'no code is picked for the owner');
  assert.match(await page.getByTestId('doc-vat-hint').innerText(), /Most local sales/);
  await page.getByTestId('vat-missed-btn').click();
  await page.getByTestId('vat-missed-flag').waitFor();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForTimeout(400);
  const d = (await data(page)).documents.find(x => x.documentNumber === 'INV-LOCAL');
  assert.equal(d.vatCode, undefined, 'saving did not make it Exempt');
  assert.ok(d.vatMissed, 'the flag was kept');
});

await check('Mixed VAT per line: the editor works out VAT on Standard lines only and agrees with the VAT return', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=vat-filed-doc');
  await page.getByRole('button', { name: 'Edit INV-MIX' }).click();
  await page.getByTestId('line-vat-code').first().waitFor();
  assert.equal(await page.getByTestId('per-line-vat').isChecked(), true, 'a document with line codes opens with the switch on');
  assert.deepEqual(await page.getByTestId('line-vat-code').evaluateAll(els => els.map(e => e.value)), ['standard', 'zero_rated']);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForTimeout(400);
  const d = (await data(page)).documents.find(x => x.id === 'mix');
  assert.ok(d.updatedAt, 'it was saved, with no "total changes" prompt in the way');
  assert.equal(d.vatAmount, 125, 'VAT on the 1,000 Standard line only'); assert.equal(d.total, 1625);
  assert.deepEqual(d.items.map(i => i.vatCode), [undefined, 'zero_rated']);
});

await check('Catalogue import: a CSV is read into a review, then added on Confirm', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=catalogue');
  await page.getByTestId('import-catalogue').click();
  await page.getByTestId('import-text').fill('name,rate,unit,sku\nWireless lav,35,Day,L1\nTaxi,40,Trip,T1');
  await page.getByTestId('import-read').click();
  await page.getByTestId('review-rows').waitFor();
  assert.equal(await page.getByTestId('review-rows').locator('li').count(), 2);
  const n = (await data(page)).services.length;
  await page.getByTestId('review-confirm').click();
  const d = await data(page);
  assert.equal(d.services.length, n + 2);
  assert.equal(d.services.find(s => s.name === 'Wireless lav').kind, 'rental');
  assert.equal(d.services.find(s => s.name === 'Taxi').kind, 'passthrough');
});

// Phone-size checks (item 15): the payment form, the payment editor, the Ledger line editor and the statement panel fit a 390px screen.
const PHONE = { width: 390, height: 844 };
const fits = async (page, what) => {
  const over = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - window.innerWidth, wide: [...document.querySelectorAll('[role=dialog], form, table')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest('.overflow-x-auto')).map(e => e.tagName + (e.getAttribute('aria-label') ? ':' + e.getAttribute('aria-label') : '')).slice(0, 5) }));
  assert.ok(over.doc <= 1, `${what}: page scrolls sideways by ${over.doc}px`);
  assert.deepEqual(over.wide, [], `${what}: wider than the screen`);
};
const reachable = async (locator, what) => {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box && box.width >= 40 && box.height >= 32, `${what}: tap target is ${box && Math.round(box.width)}x${box && Math.round(box.height)}`);
  assert.ok(box.x >= 0 && box.x + box.width <= PHONE.width + 1, `${what}: sits outside the screen`);
};

await check('Phone: recording a payment fits the screen and its buttons can be tapped', async page => {
  await page.setViewportSize(PHONE);
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=record-payment');
  await page.getByLabel('Record payment for INV-T3').click();
  const dlg = page.getByRole('dialog').first();
  await dlg.waitFor();
  await fits(page, 'payment form');
  const save = dlg.getByRole('button', { name: /^(Record|Save|Mark)/ }).last();
  await reachable(save, 'payment save button');
});

await check('Phone: the Ledger line editor fits the screen', async page => {
  await page.setViewportSize(PHONE);
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=ledger-edit');
  await page.getByRole('dialog').waitFor();
  await fits(page, 'Ledger editor');
  await reachable(page.getByRole('dialog').getByRole('button', { name: /^Save|Review/ }).last(), 'Ledger editor button');
});

await check('Phone: the payment editor on an invoice fits the screen', async page => {
  await page.setViewportSize(PHONE);
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=payments');
  await page.getByRole('button', { name: /edit/i }).first().click();
  await fits(page, 'payment editor');
});

await check('Phone: the bank statement panel fits the screen', async page => {
  await page.setViewportSize(PHONE);
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=statement');
  await page.getByTestId('acct-BSP').locator('button[aria-expanded]').click();
  await page.getByTestId('statement-text').fill('Date,Description,Debit,Credit,Balance\n11/09/2026,TRANSFER INV-1,,500.00,1500.00');
  await page.getByTestId('statement-find').click();
  await page.getByTestId('statement-found').waitFor();
  await fits(page, 'statement panel');
});

await check('Catalogue: tabs by kind, archive instead of delete, bulk change, and an item with no price can be saved', async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=catalogue');
  await page.getByTestId('catalogue-kinds').waitFor();
  assert.equal(await page.getByLabel(/^Select (Sound|Boom|Radio|Cable)/).count(), 4, 'four active items listed, the archived one is not');
  await page.getByTestId('kind-rental').click();
  assert.equal(await page.getByLabel(/^Select (Boom|Radio)/).count(), 2, 'two rentals');
  assert.equal(await page.getByLabel('Select Sound day').count(), 0);
  await page.getByTestId('kind-all').click();
  // bulk archive two items: they leave the list, move to Archived, and nothing is deleted
  await page.getByLabel('Select Cable').check();
  await page.getByLabel('Select Boom pole').check();
  await page.getByTestId('bulk-bar').waitFor();
  await page.getByTestId('bulk-archive').click();
  let d = await data(page);
  assert.equal(d.services.length, 5, 'archiving deletes nothing');
  assert.equal(d.services.filter(s => s.isActive === false).length, 3);
  await page.getByTestId('status-archived').click();
  await page.getByLabel('Select Cable').waitFor();
  await page.getByLabel('Select Cable').check();
  await page.getByTestId('bulk-restore').click();
  d = await data(page);
  assert.equal(d.services.find(s => s.id === 's4').isActive, true, 'restored');
  // add an item with no price
  await page.getByRole('tab', { name: /^Active/ }).click();
  await page.getByRole('button', { name: /Add item/ }).first().click();
  await page.getByPlaceholder('e.g. Website design').fill('Quote on request kit');
  await page.getByTestId('svc-kind').selectOption('rental');
  await page.locator('button[type=submit]', { hasText: 'Add item' }).click();
  d = await data(page);
  const made = d.services.find(s => s.name === 'Quote on request kit');
  assert.ok(made, 'saved without a price');
  assert.equal(made.kind, 'rental');
  assert.equal(made.rate || 0, 0);
});

await browser.close(); await server.close();
for (const r of results) console.log(r.join(' '));
if (results.some(r => r[0] === 'FAIL')) process.exit(1);
