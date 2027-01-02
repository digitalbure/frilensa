// Browser tests (Playwright) for the round 5 phase 2 screens. Run with: npm run test:ui
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { port: 5198, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const url = scene => `http://127.0.0.1:5198/tests/ui/harness.html?scene=${scene}`;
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

await check('Edit a Ledger line: changes are listed first, VAT follows the amount, saving reports what changed', async page => {
  await page.goto(url('ledger-edit'));
  const dlg = page.getByTestId('ledger-edit');
  await dlg.waitFor();
  await dlg.getByLabel('Amount').fill('225');
  await dlg.getByText(/VAT counted: FJD 25.00/).waitFor();
  await dlg.getByText(/Will change: amount/).waitFor();
  await dlg.getByRole('button', { name: 'Save changes' }).click();
  const saved = await page.evaluate(() => window.__saved);
  assert.ok(saved.some(c => c.startsWith('amount')));
  assert.equal((await data(page)).transactions[0].amount, -225);
});

await check('Edit a Ledger line: Enter in a field does not save', async page => {
  await page.goto(url('ledger-edit'));
  const dlg = page.getByTestId('ledger-edit');
  await dlg.getByLabel('Amount').fill('300');
  await dlg.getByLabel('Amount').press('Enter');
  assert.equal((await data(page)).transactions[0].amount, -112.5);
  assert.equal(await page.evaluate(() => window.__saved), undefined);
});

await check('Typed date: "12 Nov 2026" is kept when you click away', async page => {
  await page.goto(url('date'));
  const input = page.getByLabel('Date', { exact: true });
  await input.fill('12 Nov 2026');
  await page.getByRole('button', { name: 'elsewhere' }).click();
  assert.equal(await input.inputValue(), '12/11/2026');
  assert.equal((await data(page)).picked, '2026-11-12');
});

await check('Receipt that does not match its payment: reviewed first, rewritten only on the button', async page => {
  await page.goto(url('receipts'));
  await page.getByRole('button', { name: /Review the receipts/ }).click();
  const dlg = page.getByTestId('receipts-fix');
  await dlg.getByText('REC-T1').waitFor();
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await data(page)).documents.find(d => d.id === 'r1').total, 900);
  await page.getByRole('button', { name: /Review the receipts/ }).click();
  await dlg.getByRole('button', { name: /Update 1 receipt/ }).click();
  const r = (await data(page)).documents.find(d => d.id === 'r1');
  assert.equal(r.total, 1000);
  assert.equal(r.documentNumber, 'REC-T1');
});

await check('Invoice preview sheet on a phone: status and amount up top, one main action, the rest under More, nothing cut off', async page => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url('invoice-sheet'));
  await page.getByTestId('sheet-status').waitFor();
  assert.equal((await page.getByTestId('sheet-status').innerText()).trim(), 'Overdue');
  assert.match(await page.getByTestId('sheet-amount').innerText(), /1,893\.38/);
  assert.match(await page.getByTestId('sheet-primary').innerText(), /Record payment/);
  // Every control sits inside the screen, and the old row of header buttons is gone
  for (const loc of [page.getByRole('button', { name: 'Close' }), page.getByTestId('sheet-primary'), page.getByTestId('sheet-more'), page.getByRole('button', { name: 'Edit', exact: true }), page.getByRole('button', { name: /Take photo/ }), page.getByRole('button', { name: /Upload/ })]) {
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390.5, `inside the screen: ${JSON.stringify(box)}`);
  }
  assert.equal(await page.getByRole('button', { name: 'Remind' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Portal' }).count(), 0);
  await page.getByTestId('sheet-more').click();
  const menu = page.getByTestId('sheet-menu');
  for (const name of ['Email to client', 'Download PDF', 'Client portal', 'Send a reminder', 'Share link', 'Print', 'Delete']) await menu.getByRole('menuitem', { name }).waitFor();
  await page.screenshot({ path: process.env.SHEET_SHOT || '/tmp/sheet-phone.png' });
  await page.getByTestId('sheet-more').click();
  assert.equal(await page.getByTestId('sheet-menu').count(), 0, 'More closes');
});

await check('Invoice preview sheet: the main action follows the document (paid: PDF, draft: email)', async page => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url('invoice-sheet') + '&status=paid');
  await page.getByTestId('sheet-primary').waitFor();
  assert.match(await page.getByTestId('sheet-primary').innerText(), /Download PDF/);
  assert.match(await page.getByTestId('sheet-status').innerText(), /^paid$/i);
  await page.goto(url('invoice-sheet') + '&status=draft');
  await page.getByTestId('sheet-primary').waitFor();
  assert.match(await page.getByTestId('sheet-primary').innerText(), /Email to client/);
  await page.getByTestId('sheet-more').click();
  assert.equal(await page.getByTestId('sheet-menu').getByRole('menuitem', { name: 'Email to client' }).count(), 0, 'not repeated under More');
});

for (const r of results) console.log(r.join('  '));
await browser.close();
await server.close();
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} UI checks passed`);
process.exit(failed ? 1 : 0);
