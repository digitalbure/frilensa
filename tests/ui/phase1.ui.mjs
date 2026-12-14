// Browser tests (Playwright) for the round 5 phase 1 screens. Run with: npm run test:ui
// Starts the Vite dev server, opens tests/ui/harness.html with one screen at a time and clicks through it.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { port: 5199, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const url = scene => `http://127.0.0.1:5199/tests/ui/harness.html?scene=${scene}`;
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const results = [];
const check = async (name, fn) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try { await fn(page); assert.deepEqual(errors, [], 'page errors'); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); }
  await ctx.close();
};
const data = page => page.evaluate(() => window.__data);

await check('Add a Ledger line: shows the line first and saves only on the button', async page => {
  await page.goto(url('books-health'));
  await page.getByRole('button', { name: /Add it to the Ledger/ }).click();
  const dlg = page.getByTestId('add-ledger-lines');
  await dlg.waitFor();
  await dlg.getByText('INV-T1').waitFor();
  assert.equal((await data(page)).transactions.length, 0, 'nothing saved while the lines are only shown');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await data(page)).transactions.length, 0, 'cancel saves nothing');
  await page.getByRole('button', { name: /Add it to the Ledger/ }).click();
  await dlg.getByLabel(/Add INV-T1/).uncheck();
  assert.equal(await dlg.getByRole('button', { name: /Add 0 lines/ }).isDisabled(), true, 'nothing ticked, nothing to add');
  await dlg.getByLabel(/Add INV-T1/).check();
  await dlg.getByRole('button', { name: /Add 1 line/ }).click();
  const d = await data(page);
  assert.equal(d.transactions.length, 1);
  assert.equal(d.transactions[0].amount, 1000);
});

await check('Enter in a field of the payment editor does not save', async page => {
  await page.goto(url('payments'));
  await page.getByRole('button', { name: /edit/i }).first().click();
  const amount = page.locator('input[type=number]').first();
  await amount.fill('900');
  await amount.press('Enter');
  const p = (await data(page)).documents[0].payments[0];
  assert.equal(p.amount, 1000, 'Enter did not save the payment');
  await page.getByRole('button', { name: /^Save/ }).first().click();
  assert.equal((await data(page)).documents[0].payments[0].amount, 900, 'the Save button does');
});

await check('Back from a session that ended: the payment window opens again', async page => {
  await page.goto(url('billing-restore') + '&dialog=payments:i1');
  await page.getByRole('dialog').first().waitFor({ timeout: 10000 });
  await page.getByText(/INV-T1/).first().waitFor();
});

await check('Return point is kept once, with the open window, and survives a reload', async page => {
  await page.goto(url('return'));
  await page.evaluate(() => { const r = window.__returnTo; r.setOpenDialog('payments:i1'); r.rememberReturn('billing', 'i1'); });
  await page.reload();
  const back = await page.evaluate(() => { const r = window.__returnTo; return [r.takeReturn(), r.takeReturn()]; });
  assert.equal(back[0].tab, 'billing');
  assert.equal(back[0].docId, 'i1');
  assert.equal(back[0].dialog, 'payments:i1');
  assert.equal(back[1], null);
});

for (const r of results) console.log(r.join('  '));
await browser.close();
await server.close();
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} UI checks passed`);
process.exit(failed ? 1 : 0);
