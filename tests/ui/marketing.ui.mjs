// Browser test (Playwright) for Admin → Marketing → Brand kit: the Assets tab, the Playbook tab (import with a preview)
// and the Download skill button, against a mocked server. Run with: npm run test:ui
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const SHOTS = process.env.SHOTS_DIR;
const server = await createServer({ server: { port: 5196, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const results = [];

const kit = {
  kitVersion: 1, generatedAt: '2027-01-01T00:00:00.000Z',
  app: { id: 'frilensa', name: 'Frilensa', tagline: 'Get paid. Stay sorted.', url: 'https://frilensa.example/', supportEmail: '' },
  brand: { primaryColor: '#0284C7', accentColor: '#14B8A6', logoUrl: '', iconUrl: '' },
  profile: { voice: 'Friendly.', audiences: [{ id: 'freelancers', name: 'Freelancers', who: 'Creatives', pain: 'Chasing invoices', promise: 'Get paid' }], wordsToUse: ['invoices'], wordsToAvoid: ['revolutionary'], hashtags: ['#Fiji'], visualStyle: 'Clean.', languageNotes: 'UK spelling.', extraRules: [] },
  features: [{ area: 'Invoicing', items: ['Quotes and invoices'] }], releases: [{ version: '4.96.0', date: '2027-01-01', highlights: ['Brand files'] }],
  plans: [{ id: 'free', name: 'Free', price: 0, currency: 'FJD', description: '', highlights: [] }], help: ['Start'], proof: [], rules: ['Only real features.']
};

const check = async (name, fn) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1200 }, acceptDownloads: true });
  const mkc = (slug, name, extra = {}) => ({ slug, createdAt: `2027-01-0${slug.length}`, createdBy: 'a', brief: { name, goal: 'signups', audienceId: 'x', channels: ['facebook'], startDate: '2027-01-11', weeks: 2 }, signups: { total: 0, byChannel: {} }, ...extra });
  const state = { assets: [], playbook: { sections: [] }, history: [], uploads: [], saved: null, calls: [], pics: [], ai: { providers: [{ id: 'claude', name: 'Claude (Anthropic)', kinds: ['text'], enabled: true, callable: true, configured: true, priced: true, callableKinds: ['text'], ready: ['text'], models: { text: 'claude-opus-5-5' }, costMicro: { text: 250000 }, builtIn: { models: { text: 'claude-opus-5-5' }, costMicro: { text: 250000 } } }, { id: 'openai', name: 'ChatGPT (OpenAI)', kinds: ['text'], enabled: false, callable: true, configured: true, priced: true, callableKinds: ['text'], ready: [], models: {}, costMicro: {}, builtIn: { models: {}, costMicro: {} } }, { id: 'elevenlabs', name: 'ElevenLabs', kinds: ['voice'], enabled: false, callable: false, configured: false, priced: true, callableKinds: [], ready: [], models: {}, costMicro: {}, builtIn: { models: {}, costMicro: {} } }], caps: { perJobMicro: 2000000, monthMicro: 50000000 }, spentMicro: 12500000, audit: [{ at: '2027-01-09T01:00:00Z', actor: 'admin', kind: 'text', provider: 'claude', model: 'm', estimateMicro: 250000, outcome: 'done', note: 'drafts' }] }, folders: [{ id: 'f1', name: 'Launch', createdAt: '2027-01-01' }], campaigns: [mkc('kava-1', 'Kava Bill', { tags: ['kava'] }), mkc('sign-22', 'Sign-up push'), mkc('old-333', 'Old idea', { archivedAt: '2027-01-05' })] };
  await ctx.route('**/api/admin/marketing/**', async route => {
    const req = route.request(); const url = new URL(req.url()); const path = url.pathname.replace('/api/admin/marketing', '');
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (path === '/kit') return json({ kit: { ...kit, assets: state.assets.filter(a => a.public).map(a => ({ role: a.role, variant: a.variant, format: a.format, url: a.url })) } });
    if (path === '/campaigns') return json({ campaigns: state.campaigns });
    if (path === '/folders') return json({ folders: state.folders });
    if (path === '/campaigns/pic-1/schedule/1' && req.method() === 'PUT') { state.scheduled = JSON.parse(req.postData()); return json({ item: { id: 'pic-1__1', slug: 'pic-1', n: 1, status: 'scheduled', scheduledFor: '2027-06-10T21:30:00.000Z', attempts: 0, ...(state.scheduled.pictureId ? { pictureId: state.scheduled.pictureId } : {}) } }); }
    if (path === '/campaigns/pic-1/images') return json({ images: state.pics, storage: true });
    const mkpic = path.match(/^\/campaigns\/pic-1\/posts\/(\d+)\/images$/);
    if (mkpic) {
      if (state.picFail) return json({ error: 'No image provider is switched on. Turn one on in Marketing → AI.' }, 503);
      const pic = { id: `img_00000000000000${state.pics.length}a`, slug: 'pic-1', n: Number(mkpic[1]), status: 'draft', provider: 'google', model: 'm', aspect: '4:5', mime: 'image/png', bytes: 70, prompt: 'p', createdAt: '2027-01-10T00:00:00Z' };
      state.pics.push(pic); state.calls.push(['make', pic.n]); return json({ image: pic }, 201);
    }
    const picFile = path.match(/^\/images\/([^/]+)\/file$/);
    if (picFile) return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
    const withLogo = path.match(/^\/images\/([^/]+)\/with-logo$/);
    if (withLogo && req.method() === 'POST') {
      const buf = req.postDataBuffer(); state.calls.push(['logo', withLogo[1], buf && buf.slice(1, 4).toString()]);
      const from = state.pics.find(x => x.id === withLogo[1]); const pic = { ...from, id: 'img_00000000000000bb', status: 'draft', provider: 'logo', fromId: from.id }; state.pics.push(pic); return json({ image: pic }, 201);
    }
    const picOne = path.match(/^\/images\/([^/]+)$/);
    if (picOne) {
      const pic = state.pics.find(x => x.id === picOne[1]);
      if (req.method() === 'PATCH') { pic.status = JSON.parse(req.postData()).status; state.calls.push(['decide', pic.id, pic.status]); return json({ image: pic }); }
      if (req.method() === 'DELETE') { state.pics = state.pics.filter(x => x !== pic); state.calls.push(['remove', pic.id]); return json({ ok: true }); }
    }
    if (path === '/ai') {
      if (req.method() === 'PUT') { const b = JSON.parse(req.postData()); state.aiPut = b; state.ai.caps = b.caps; state.ai.providers.forEach(p => { if (p.callable && b.providers[p.id]) { p.enabled = b.providers[p.id].enabled; p.models = { ...p.builtIn.models, ...b.providers[p.id].models }; p.costMicro = { ...p.builtIn.costMicro, ...b.providers[p.id].costMicro }; } }); }
      return json(state.ai);
    }
    const org = path.match(/^\/campaigns\/([^/]+)\/(organise|archive|unarchive)$/);
    if (org) {
      const c = state.campaigns.find(x => x.slug === org[1]); const body = req.postData() ? JSON.parse(req.postData()) : {}; state.calls.push([org[2], org[1], body]);
      if (org[2] === 'organise') Object.assign(c, body); if (org[2] === 'archive') c.archivedAt = '2027-01-09'; if (org[2] === 'unarchive') delete c.archivedAt;
      return json({ ok: true });
    }
    if (path === '/campaigns/bulk') {
      const body = JSON.parse(req.postData()); state.calls.push(['bulk', body]);
      for (const slug of body.slugs) { const c = state.campaigns.find(x => x.slug === slug); if (body.action === 'archive') c.archivedAt = '2027-01-09'; if (body.action === 'status') c.status = body.status; if (body.action === 'move') c.folderId = body.folderId; }
      return json({ done: body.slugs, skipped: [] });
    }
    if (path === '/assets' && req.method() === 'GET') return json({ assets: state.assets, storage: true });
    const put = path.match(/^\/assets\/([^/]+)\/([^/]+)\/([^/]+)$/);
    if (put && req.method() === 'PUT') {
      const [, role, variant, format] = put; const id = `${role}__${variant}__${format}`;
      state.uploads.push({ id, label: url.searchParams.get('label'), bytes: req.postDataBuffer()?.length });
      state.assets = [...state.assets.filter(a => a.id !== id), { id, role, variant, label: '', format, mime: 'x', size: req.postDataBuffer()?.length || 1, version: 'v1', public: role !== 'logo-reveal', url: role !== 'logo-reveal' ? `https://frilensa.example/api/public/marketing/assets/${id}?v=v1` : '', uploadedAt: '', uploadedBy: '' }];
      return json({ asset: state.assets.at(-1) }, 201);
    }
    if (path === '/playbook' && req.method() === 'GET') return json({ playbook: state.playbook, history: state.history, tokens: 0 });
    if (path === '/playbook' && req.method() === 'PUT') { state.saved = JSON.parse(req.postData()).sections; state.playbook = { sections: state.saved.map(s => ({ ...s, updatedAt: '2027-01-01T00:00:00Z', updatedBy: 'admin' })) }; return json({ playbook: state.playbook, history: [], tokens: 0 }); }
    if (path === '/playbook/import') return json({ preview: { skillName: 'frilensa-marketing', skipped: [{ path: 'frilensa-marketing/scripts/run.sh', reason: 'Only SKILL.md and references/ are read.' }], sections: [{ id: 'channels', title: 'Channels', body: 'Facebook: 400 characters.', from: 'frilensa-marketing/references/channels.md' }, { id: 'growth', title: 'Growth and ROI', body: 'Only count real sign-ups.', from: 'frilensa-marketing/references/growth.md' }] } });
    if (path === '/skill.zip') return route.fulfill({ status: 200, body: Buffer.from('PK'), headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="frilensa-marketing.zip"' } });
    return json({}, 404);
  });
  await ctx.route('**/api/!(admin)**', r => r.fulfill({ json: {} }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try { await fn(page, state); assert.deepEqual(errors, [], 'page errors'); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name, e.message.slice(0, 700)]); }
  await ctx.close();
};

const until = async (fn, ms = 5000) => { for (let i = 0; i < ms / 50; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error('timed out waiting'); };
const open = async page => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=marketing-brand');
  await page.getByRole('button', { name: 'Brand kit' }).click();
};
const shot = (page, name) => SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }) : null;

await check('Campaigns: folders, search, status, archive and bulk changes', async (page, state) => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=marketing-brand');
  const list = page.getByTestId('marketing-campaigns'); await list.waitFor();
  await page.getByTestId('campaign-kava-1').waitFor();
  assert.equal(await page.getByTestId('campaign-old-333').count(), 0, 'archived campaigns stay out of the main list');
  await page.getByRole('button', { name: /^Archive \d+$/ }).click();
  await page.getByTestId('campaign-old-333').waitFor();
  assert.equal(await page.getByTestId('campaign-kava-1').count(), 0);
  await page.getByRole('button', { name: /^Archive \d+$/ }).click();
  await page.getByLabel('Search campaigns').fill('kava');
  await page.getByTestId('campaign-kava-1').waitFor(); assert.equal(await page.getByTestId('campaign-sign-22').count(), 0, 'search filters');
  await page.getByLabel('Search campaigns').fill('');
  await page.getByLabel('Status of Sign-up push').selectOption('live');
  await until(() => state.calls.some(c => c[0] === 'organise' && c[1] === 'sign-22' && c[2].status === 'live'));
  await page.getByLabel('Folder of Sign-up push').selectOption('f1');
  await until(() => state.campaigns.find(c => c.slug === 'sign-22').folderId === 'f1');
  await page.getByRole('button', { name: /^Launch/ }).click();
  await page.getByTestId('campaign-sign-22').waitFor(); assert.equal(await page.getByTestId('campaign-kava-1').count(), 0, 'the folder shows only its own');
  await page.getByRole('button', { name: /^All campaigns/ }).click();
  await page.getByLabel('Choose Kava Bill').check(); await page.getByLabel('Choose Sign-up push').check();
  await page.getByTestId('bulk-bar').waitFor(); assert.match(await page.getByTestId('bulk-bar').innerText(), /2 chosen/);
  await page.getByLabel('Set status').selectOption('done');
  await until(() => state.calls.some(c => c[0] === 'bulk' && c[1].action === 'status' && c[1].slugs.length === 2));
  await page.getByLabel('Archive Kava Bill').click();
  await until(() => state.campaigns.find(c => c.slug === 'kava-1').archivedAt);
  await page.getByTestId('campaign-sign-22').waitFor(); await page.waitForFunction(() => !document.querySelector('[data-testid="campaign-kava-1"]'));
});

await check('AI tab: providers, limits, spend and the job record', async (page, state) => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=marketing-brand');
  await page.getByRole('button', { name: 'AI', exact: true }).click();
  await page.getByTestId('marketing-ai').waitFor();
  assert.match(await page.getByTestId('ai-spend').innerText(), /US\$12\.50 of US\$50\.00/);
  assert.equal(await page.getByRole('checkbox', { name: 'ElevenLabs', exact: true }).isDisabled(), true, 'a provider that is not connected can not be switched on');
  assert.match(await page.getByTestId('provider-elevenlabs').innerText(), /not connected yet/i);
  assert.equal(await page.getByLabel('ChatGPT (OpenAI) model for writing').getAttribute('placeholder'), 'e.g. Astra 6.3 light');
  assert.match(await page.getByTestId('marketing-ai').innerText(), /Writing \(drafts\) · claude · US\$0\.25 · done/);
  await page.getByLabel('One job limit').fill('1');
  await page.getByRole('button', { name: 'Save limits' }).click();
  await until(() => state.aiPut && state.aiPut.caps.perJobMicro === 1000000 && state.aiPut.providers.claude.enabled === true);
  await page.getByRole('checkbox', { name: 'Claude (Anthropic)', exact: true }).click();
  await until(() => state.aiPut.providers.claude.enabled === false);
  await page.getByRole('checkbox', { name: 'Claude (Anthropic)', exact: true }).waitFor({ state: 'visible' });
  await page.waitForFunction(() => { const c = document.querySelector('input[aria-label="Claude (Anthropic)"]'); return c && !c.disabled; });
  // A new model is typed, not shipped: name it and give a cost, and only what changed is saved
  await page.getByLabel('ChatGPT (OpenAI) model for writing').fill('Astra 6.3 light');
  await page.getByLabel('ChatGPT (OpenAI) cost per job').fill('0.06');
  await page.getByRole('button', { name: 'Save models and costs' }).click();
  await until(() => state.aiPut.providers.openai.models.text === 'Astra 6.3 light');
  assert.equal(state.aiPut.providers.openai.costMicro.text, 60000);
  assert.deepEqual(state.aiPut.providers.claude.models, {}, 'the built-in model was saved as if it were a change');
  assert.deepEqual(state.aiPut.providers.claude.costMicro, {});
  await page.getByRole('checkbox', { name: 'ChatGPT (OpenAI)', exact: true }).click();
  await until(() => state.aiPut.providers.openai.enabled === true && state.aiPut.providers.openai.models.text === 'Astra 6.3 light');
});

await check('Pictures: save a copy with the brand logo as a new draft, leaving the picture as it was', async (page, state) => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await page.route('**/api/public/marketing/assets/**', r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  state.assets = [{ id: 'logo1', role: 'logo-horizontal', variant: 'color', label: '', format: 'png', mime: 'image/png', size: 70, version: 'v1', public: true }, { id: 'logo2', role: 'logo-horizontal', variant: 'color', label: '', format: 'svg', mime: 'image/svg+xml', size: 70, version: 'v1', public: true }];
  state.pics = [{ id: 'img_00000000000000aa', n: 1, status: 'draft', aspect: '1:1', createdAt: '2027-01-01', ext: 'png' }];
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=marketing-images');
  await page.locator('summary', { hasText: 'Pictures' }).click();
  await page.getByTestId('logo-choice').waitFor();
  assert.equal(await page.getByLabel('Logo for copies').locator('option').count(), 1, 'only PNG logos are offered');
  await page.getByLabel('Logo corner').selectOption('top-left');
  await page.getByRole('button', { name: 'Save picture for post 1 with the logo' }).click();
  await page.getByTestId('picture-img_00000000000000bb').waitFor();
  const sent = state.calls.find(c => c[0] === 'logo'); assert.equal(sent[1], 'img_00000000000000aa'); assert.equal(sent[2], 'PNG', 'a PNG was sent');
  assert.match(await page.getByTestId('picture-img_00000000000000bb').innerText(), /Waiting for you/i);
  assert.equal(state.calls.filter(c => c[0] === 'decide' || c[0] === 'remove').length, 0, 'saving a copy changed the stored picture');
  state.assets = []; state.pics = [];
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=marketing-images');
  await page.locator('summary', { hasText: 'Pictures' }).click();
  await page.getByTestId('campaign-pictures').waitFor();
  assert.equal(await page.getByTestId('logo-choice').count(), 0, 'no logo uploaded, no logo choice');
});

await check('Pictures: make one for a post, approve it, mark another not used, delete one', async (page, state) => {
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=marketing-images');
  await page.locator('summary', { hasText: 'Pictures' }).click();
  await page.getByTestId('campaign-pictures').waitFor();
  assert.match(await page.getByTestId('campaign-pictures').innerText(), /never has words or people's faces/);
  await page.getByRole('button', { name: 'Make a picture for post 1' }).click();
  await page.getByTestId('picture-img_00000000000000' + '0a').waitFor();
  await page.getByAltText(/Picture for post 1, waiting for you/).waitFor();
  assert.equal(await page.getByAltText(/Picture for post 1/).evaluate(i => i.naturalWidth > 0), true, 'the picture loads');
  await page.getByRole('button', { name: 'Make a picture for post 1' }).click();
  await page.getByTestId('picture-img_000000000000001a').waitFor();
  await page.getByTestId('picture-img_00000000000000' + '0a').getByRole('button', { name: /Approve/ }).click();
  await until(() => state.calls.some(c => c[0] === 'decide' && c[2] === 'approved'));
  await page.locator('summary', { hasText: 'Pictures (1 approved)' }).waitFor();
  await page.getByTestId('picture-img_000000000000001a').getByRole('button', { name: /Not used/ }).click();
  await until(() => state.calls.some(c => c[0] === 'decide' && c[2] === 'rejected'));
  await page.getByTestId('picture-img_000000000000001a').getByRole('button', { name: /Undo/ }).waitFor();
  await page.getByRole('button', { name: 'Delete picture for post 1' }).nth(1).click();
  await until(() => state.calls.some(c => c[0] === 'remove'));
  await page.getByTestId('picture-img_000000000000001a').waitFor({ state: 'detached' });
  state.picFail = true;
  await page.getByRole('button', { name: 'Make a picture for post 2' }).click();
  await page.getByRole('alert').waitFor(); assert.match(await page.getByRole('alert').innerText(), /Turn one on in Marketing/);
});

await check('Scheduling: choose one of the approved pictures, or type an address, not both', async (page, state) => {
  const mkp = (id, n, status) => ({ id, slug: 'pic-1', n, status, provider: 'google', model: 'm', aspect: '4:5', mime: 'image/png', bytes: 70, prompt: 'p', createdAt: '2027-01-10T00:00:00Z' });
  state.pics = [mkp('img_00000000000000aa', 1, 'approved'), mkp('img_00000000000000bb', 1, 'draft'), mkp('img_00000000000000cc', 2, 'approved')];
  await page.goto('http://127.0.0.1:5196/tests/ui/harness.html?scene=marketing-schedule');
  const pick = page.getByLabel('Post 1 Frilensa picture');
  await pick.waitFor();
  assert.deepEqual(await pick.locator('option').allInnerTexts(), ['None', 'Approved picture 1 (4:5)'], 'only this post\'s approved pictures are offered');
  await page.getByLabel('Post 1 picture').fill('https://cdn.example.com/a.png');
  await pick.selectOption('img_00000000000000aa');
  assert.equal(await page.getByLabel('Post 1 picture').count(), 0, 'the address box goes away once a picture is chosen');
  await page.getByRole('button', { name: /^Schedule/ }).click();
  await until(() => state.scheduled);
  assert.equal(state.scheduled.pictureId, 'img_00000000000000aa'); assert.equal(state.scheduled.imageUrl, undefined);
});

await check('Assets: every slot is there, a file uploads, and the kit picks it up', async (page, state) => {
  await open(page);
  await page.getByRole('tab', { name: 'Assets' }).click();
  await page.getByTestId('marketing-assets').waitFor();
  for (const word of ['Logo, horizontal', 'Logo, stacked', 'Mark', 'Wordmark', 'App icon (1024)', 'Profile picture (1080)', 'Logo reveal videos', 'Other files', 'Colour, for dark backgrounds']) assert.ok((await page.getByTestId('marketing-assets').innerText()).toLowerCase().includes(word.toLowerCase()), word);
  assert.equal(await page.locator('[data-testid^="asset-slot-logo-reveal-"]').count(), 12, 'three cuts in four ratios');
  assert.match(await page.getByTestId('marketing-assets').innerText(), /Admin → Branding/);
  await page.getByLabel('Logo, horizontal', { exact: false }).first().waitFor({ state: 'attached' }).catch(() => {});
  await page.getByTestId('asset-slot-logo-horizontal-color').locator('input[type=file]').first().setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>') });
  await page.getByTestId('asset-slot-logo-horizontal-color').getByText('Replace').waitFor();
  assert.deepEqual(state.uploads.map(u => u.id), ['logo-horizontal__color__svg']);
  await page.getByTestId('asset-slot-logo-reveal-logo-only-16x9').locator('input[type=file]').setInputFiles({ name: 'reveal.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(64) });
  await page.getByTestId('asset-slot-logo-reveal-logo-only-16x9').getByText('Replace').waitFor();
  await page.getByPlaceholder('Name, e.g. Brand bible').fill('Brand bible');
  await page.locator('input[aria-label="Choose a file"]').setInputFiles({ name: 'bible.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 x') });
  await until(() => state.uploads.some(u => u.id === 'other__new__pdf' && u.label === 'Brand bible'));
  assert.ok(state.uploads.some(u => u.label === 'Brand bible'), 'an "other" file is sent with its label');
  await shot(page, 'assets');
});

await check('Playbook: start from the starter, import a skill after a preview, save, and the skill downloads', async (page, state) => {
  await open(page);
  await page.getByRole('tab', { name: 'Playbook' }).click();
  await page.getByTestId('marketing-playbook').waitFor();
  await page.getByRole('button', { name: 'Start from the starter playbook' }).click();
  await page.getByTestId('playbook-section-compliance').waitFor();
  assert.deepEqual(state.saved.map(s => s.title), ['Brand', 'Channels', 'Compliance', 'Growth and ROI', 'Image prompts']);
  // Import shows a preview and saves nothing until confirmed
  state.saved = null;
  await page.locator('input[aria-label="Choose a skill zip"]').setInputFiles({ name: 'skill.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') });
  await page.getByTestId('playbook-preview').waitFor();
  assert.ok((await page.getByTestId('playbook-preview').innerText()).includes('Growth and ROI') && (await page.getByTestId('playbook-preview').innerText()).includes('1 file left out'));
  assert.equal(state.saved, null, 'nothing saved before confirming');
  await shot(page, 'playbook');
  await page.getByRole('button', { name: 'Import these' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="playbook-preview"]'));
  assert.ok(state.saved.some(s => s.id === 'channels' && s.body === 'Facebook: 400 characters.'), 'the imported section replaced the old one');
  assert.ok(state.saved.some(s => s.id === 'brand'), 'sections not in the zip stay');
  // A custom section can be edited and saved
  await page.getByRole('button', { name: 'Add a section' }).click();
  await page.getByLabel('Section title').last().fill('Seasonal promos');
  await page.getByLabel('Seasonal promos text (Markdown)').fill('Christmas rules');
  await page.getByRole('button', { name: 'Save playbook' }).click();
  await until(() => state.saved?.some(s => s.title === 'Seasonal promos'));
  assert.ok(state.saved.some(s => s.title === 'Seasonal promos' && s.body === 'Christmas rules'));
});

await check('Download skill: the button saves the zip the server builds', async page => {
  await open(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-skill').click()]);
  assert.equal(dl.suggestedFilename(), 'frilensa-marketing.zip');
  await shot(page, 'kit');
});

await browser.close(); await server.close();
for (const r of results) console.log(r.join(' · '));
if (results.some(r => r[0] === 'FAIL')) process.exit(1);
console.log(`${results.length}/${results.length} marketing UI checks passed`);
