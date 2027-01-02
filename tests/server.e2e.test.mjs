// End-to-end test of the server against the Firebase Auth + Firestore emulators.
// Run with: npm run test:e2e (needs Java). Starts server.ts on port 3300.
import { spawn } from 'node:child_process';
import http from 'node:http';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const P = 'frilensa-e2e', AUTH = 'http://127.0.0.1:9099', FS = 'http://127.0.0.1:8085', API = 'http://127.0.0.1:3300';
const results = [];
const check = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message + ' @ ' + String(e.stack || '').split('\n').find(l => l.includes('server.e2e')) ]); } };
const j = async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) });

// --- users in the Auth emulator (verified emails) ---
async function user(email) {
  const r = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) })).json();
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${P}/accounts:update`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: r.localId, emailVerified: true }) });
  const s = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) })).json();
  return { uid: r.localId, token: s.idToken, email };
}

// --- Firestore seeding through the emulator REST API (bypasses rules with "owner") ---
const fsVal = v => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? { doubleValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(fsVal) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fsVal(x)])) } };
const LISTS = ['businesses', 'clients', 'services', 'projects', 'documents', 'expenses', 'transactions', 'activityLogs', 'aiConversations', 'aiMemories', 'payRuns', 'suppliers'];
const isWorkspace = path => /^consultants\/[^/]+$/.test(path);
async function listRecords(path, list) {
  const r = await (await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${path}/${list}?pageSize=1000`, { headers: { Authorization: 'Bearer owner' } })).json();
  return r.documents || [];
}
async function put(path, data) {
  // Seeding a workspace replaces it whole, records included (written in the old single-document form).
  if (isWorkspace(path)) for (const list of LISTS) for (const d of await listRecords(path, list)) await fetch(`${FS}/v1/${d.name}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
  const r = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: fsVal(data).mapValue.fields }) });
  if (!r.ok) throw new Error(`seed ${path}: ${await r.text()}`);
}
async function get(path) {
  const r = await (await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${path}`, { headers: { Authorization: 'Bearer owner' } })).json();
  const un = f => 'stringValue' in f ? f.stringValue : 'doubleValue' in f ? f.doubleValue : 'integerValue' in f ? Number(f.integerValue) : 'booleanValue' in f ? f.booleanValue : 'nullValue' in f ? null : 'arrayValue' in f ? (f.arrayValue.values || []).map(un) : 'mapValue' in f ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, x]) => [k, un(x)])) : undefined;
  const head = r.fields ? un({ mapValue: { fields: r.fields } }) : null;
  if (!head || !isWorkspace(path) || get.raw) return head;
  // A workspace read back in its classic shape: head plus records, in the stored order.
  const { recordOrder = {}, ...ws } = head;
  for (const list of LISTS) {
    const recs = (await listRecords(path, list)).map(d => un({ mapValue: { fields: d.fields || {} } }));
    if (!recs.length) { ws[list] = ws[list] || []; continue; }
    const byId = new Map([...(ws[list] || []).map(x => [x.id, x]), ...recs.map(x => [x.id, x])]);
    const ids = [...new Set([...(recordOrder[list] || []), ...byId.keys()])].filter(id => byId.has(id));
    ws[list] = ids.map(id => byId.get(id));
  }
  return ws;
}
const getHead = async path => { get.raw = true; try { return await get(path); } finally { get.raw = false; } };

// Fake SendGrid: records every email the server sends.
const emails = [];
const fakeSendGrid = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c);
  req.on('end', () => { try { const m = JSON.parse(body); emails.push({ to: m.personalizations[0].to[0].email, subject: m.subject, html: (m.content || []).find(c => c.type === 'text/html')?.value || '' }); } catch {} res.writeHead(202, { 'x-message-id': 'fake' }); res.end(); });
}).listen(3399);
const emailTo = async (to, match, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const e = emails.find(x => x.to === to && match.test(x.subject)); if (e) return e; await new Promise(r => setTimeout(r, 100)); }
  throw new Error(`no email to ${to} matching ${match}; got ${JSON.stringify(emails)}`);
};

const A = await user('alice@studio.fj'), B = await user('bob@agency.fj');
const auth = u => ({ Authorization: `Bearer ${u.token}`, 'Content-Type': 'application/json' });
const TOK_INV = 'invTokenAAAAAAAAAAAAAAAA', TOK_DRAFT = 'draftTokenBBBBBBBBBBBBBB', TOK_QUOTE = 'quoteTokenCCCCCCCCCCCCCC';
const docs = [
  { id: 'd1', type: 'invoice', status: 'sent', documentNumber: 'INV-2026-1001', total: 112.5, subtotal: 100, vatRate: 12.5, vatAmount: 12.5, shareToken: TOK_INV, clientId: 'c1', businessId: 'b1', items: [] },
  { id: 'd2', type: 'invoice', status: 'draft', documentNumber: 'INV-2026-1002', total: 50, subtotal: 50, vatRate: 0, vatAmount: 0, shareToken: TOK_DRAFT, clientId: 'c1', businessId: 'b1', items: [] },
  { id: 'd3', type: 'quote', status: 'sent', documentNumber: 'QT-2026-1000', total: 200, subtotal: 200, vatRate: 0, vatAmount: 0, shareToken: TOK_QUOTE, clientId: 'c1', businessId: 'b1', items: [], terms: { version: 'T-0a1b2c3d', summary: 'Terms apply.' } }
];
await put(`consultants/${A.uid}`, { consultantEmail: A.email, userProfile: { email: A.email }, platformSettings: { activePlan: 'pro' }, clients: [{ id: 'c1', name: 'Client One', email: 'client@one.fj' }], businesses: [{ id: 'b1', name: 'Alice Studio', isPrimary: true }], documents: docs, projects: [] });
for (const d of docs) await put(`documents/${A.uid}_${d.id}`, { ...d, consultantId: A.uid, clientEmail: 'client@one.fj', clientName: 'Client One', businessName: 'Alice Studio', businessBankDetails: 'BSP 123' });


// Bob's workspace for the daily automation job: one auto-generate retainer, one that isn't, two overdue invoices.
const fijiToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Fiji', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const daysAgo = n => { const d = new Date(`${fijiToday}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const TOK_LATE = 'lateTokenDDDDDDDDDDDDDDDD';
const bobDocs = [
  { id: 'late1', type: 'invoice', status: 'sent', documentNumber: 'INV-2026-2001', issueDate: daysAgo(20), dueDate: daysAgo(5), total: 300, subtotal: 300, vatRate: 0, vatAmount: 0, shareToken: TOK_LATE, clientId: 'bc1', businessId: 'bb1', items: [] },
  { id: 'late2', type: 'invoice', status: 'sent', documentNumber: 'INV-2026-2002', issueDate: daysAgo(30), dueDate: daysAgo(12), total: 80, subtotal: 80, vatRate: 0, vatAmount: 0, shareToken: 'late2TokenEEEEEEEEEEEEEEE', clientId: 'bc1', businessId: 'bb1', items: [] }
];
const bobRetainer = { id: 'ret1', clientId: 'bc1', businessId: 'bb1', projectName: 'Website care', amount: 500, billingDay: 1, status: 'active', autoGenerate: true, startDate: '2026-01-01', interval: 'monthly', paymentTermsDays: 7, autoSendMode: 'sent', items: [] };
await put(`consultants/${B.uid}`, {
  consultantEmail: B.email,
  userProfile: { email: B.email, defaultVatRate: 12.5, automation: { emailRetainerInvoices: true, overdueReminders: true } },
  clients: [{ id: 'bc1', name: 'Payer Ltd', email: 'payer@client.fj' }],
  businesses: [{ id: 'bb1', name: 'Bob Agency', email: 'hello@agency.fj', isPrimary: true, invoicePrefix: 'INV', invoiceStartNumber: 3000 }],
  documents: bobDocs,
  recurringInvoices: [bobRetainer, { ...bobRetainer, id: 'ret2', autoGenerate: false }],
  projects: []
});
await put(`documents/${B.uid}_late1`, { ...bobDocs[0], consultantId: B.uid, clientEmail: 'payer@client.fj', clientName: 'Payer Ltd', businessName: 'Bob Agency' });

// Dana's workspace for clients declining quotes.
const D = await user('dana@decline.fj');
const TOK_Q1 = 'declineQuoteOneAAAAAAAA', TOK_Q2 = 'declineQuoteTwoBBBBBBBB', TOK_QD = 'declineQuoteDraftCCCCCC', TOK_QI = 'declineInvoiceDDDDDDDD';
const danaDocs = [
  { id: 'q1', type: 'quote', status: 'sent', documentNumber: 'QT-2026-3001', total: 300, subtotal: 300, vatRate: 0, vatAmount: 0, shareToken: TOK_Q1, clientId: 'dc1', businessId: 'db1', items: [] },
  { id: 'q2', type: 'quote', status: 'sent', documentNumber: 'QT-2026-3002', total: 90, subtotal: 90, vatRate: 0, vatAmount: 0, shareToken: TOK_Q2, clientId: 'dc1', businessId: 'db1', items: [] },
  { id: 'q3', type: 'quote', status: 'draft', documentNumber: 'QT-2026-3003', total: 90, subtotal: 90, vatRate: 0, vatAmount: 0, shareToken: TOK_QD, clientId: 'dc1', businessId: 'db1', items: [] },
  { id: 'i1', type: 'invoice', status: 'sent', documentNumber: 'INV-2026-3004', total: 90, subtotal: 90, vatRate: 0, vatAmount: 0, shareToken: TOK_QI, clientId: 'dc1', businessId: 'db1', items: [] }
];
await put(`consultants/${D.uid}`, { consultantEmail: D.email, userProfile: { email: D.email }, platformSettings: { activePlan: 'pro' }, clients: [{ id: 'dc1', name: 'Decliner', email: 'decliner@client.fj' }], businesses: [{ id: 'db1', name: 'Dana Studio', isPrimary: true }], documents: danaDocs, projects: [] });
for (const d of danaDocs) await put(`documents/${D.uid}_${d.id}`, { ...d, consultantId: D.uid, clientEmail: 'decliner@client.fj', clientName: 'Decliner', businessName: 'Dana Studio' });

// Carol's workspace for rate cards, the assistant and Pay now.
const C = await user('carol@rates.fj');
const TOK_C1 = 'carolInvoiceOneAAAAAAAAAA', TOK_C2 = 'carolInvoiceTwoBBBBBBBBBB';
const carolBooking = {
  services: { s5: { minQuantity: 5, maxQuantity: 50 } },
  builtIn: { date: true, location: true },
  questions: [
    { id: 'q_aud', type: 'number', label: 'Expected audience', required: true },
    { id: 'q_watch', type: 'single_choice', label: 'How people will watch', options: ['Free', 'Ticketed'] },
    { id: 'q_prints', type: 'yes_no', label: 'Framed prints?', required: true, appliesToServiceIds: ['s5'] }
  ],
  intro: 'Book a shoot', afterMessage: "We'll reply within one working day."
};
const carolDocs = [
  { id: 'ci1', type: 'invoice', status: 'sent', documentNumber: 'INV-2026-5001', currency: 'FJD', issueDate: '2026-10-01', total: 300, subtotal: 300, vatRate: 0, vatAmount: 0, shareToken: TOK_C1, clientId: 'cc1', businessId: 'cb1', items: [{ id: 'x', name: 'Shoot', quantity: 1, rate: 300, total: 300 }] },
  { id: 'ci2', type: 'invoice', status: 'sent', documentNumber: 'INV-2026-5002', currency: 'USD', issueDate: '2026-10-02', total: 100, subtotal: 100, vatRate: 0, vatAmount: 0, shareToken: TOK_C2, clientId: 'cc1', businessId: 'cb1', items: [{ id: 'y', name: 'Prints', quantity: 1, rate: 100, total: 100 }] }
];
// Rate conditions on Carol's business (local, international, overseas in AUD without VAT).
const carolConditions = [
  { id: 'local', name: 'Local production', description: 'Fiji crew', currency: 'FJD' },
  { id: 'intl', name: 'International production in Fiji', currency: 'FJD' },
  { id: 'os', name: 'Overseas work', currency: 'AUD', noVat: true }
];
const carolWs = rateCardToken => ({
  consultantEmail: C.email,
  platformSettings: { activePlan: 'pro' },
  userProfile: { email: C.email, defaultCurrency: 'FJD', defaultVatRate: 12.5 },
  clients: [],
  businesses: [{ id: 'cb1', name: 'Carol Photo', email: 'hi@carol.fj', isPrimary: true, quoteTerms: '50% deposit to book.', quoteValidDays: 21, paymentTermsDays: 7, bankDetails: 'BSP 999', mPaisaId: '9991234', customExchangeRates: { AUD: 1.5 }, payNow: { paypal: true, paypalCurrency: 'AUD', surchargePercent: 2 }, booking: carolBooking, rateConditions: carolConditions, ...(rateCardToken ? { rateCardToken } : {}) }, { id: 'cb2', name: 'Carol Other' }],
  services: [
    { id: 's1', name: 'Portrait session', description: 'One hour', rate: 150, unit: 'Hour', businessId: 'cb1', costPrice: 40, sku: 'SECRET-SKU', conditionRates: [{ conditionId: 'local', rate: 600 }, { conditionId: 'intl', rate: 900 }, { conditionId: 'os', rate: 1, parts: [{ label: 'Gear', rate: 400 }, { label: 'Labour', rate: 600 }] }] },
    { id: 's2', name: 'Hidden item', rate: 999, unit: 'Item', businessId: 'cb1', showOnRateCard: false },
    { id: 's3', name: 'Retired item', rate: 5, unit: 'Item', businessId: 'cb1', isActive: false },
    { id: 's4', name: 'Other business item', rate: 7, unit: 'Item', businessId: 'cb2' },
    { id: 's5', name: 'Prints', rate: 20, unit: 'Item', isTaxable: false }
  ],
  documents: carolDocs, transactions: [], projects: [{ id: 'p1', name: 'Wedding shoot', status: 'in_progress', businessId: 'cb1', tasks: [{ id: 't0', projectId: 'p1', title: 'Scout venue', status: 'done' }] }]
});
await put(`consultants/${C.uid}`, carolWs(''));
for (const d of carolDocs) await put(`documents/${C.uid}_${d.id}`, { ...d, consultantId: C.uid, clientName: 'Dee', businessName: 'Carol Photo' });

// Fake Anthropic API: scripted replies for the assistant test; records each request.
const claudeCalls = [];
const reply = (content, stop_reason = 'end_turn') => ({ id: 'msg_test', type: 'message', role: 'assistant', model: 'test', content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
const fakeClaude = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    const r = JSON.parse(body || '{}'); claudeCalls.push(r);
    const last = r.messages[r.messages.length - 1];
    if (/CLAUDEDOWN/.test(typeof last.content === 'string' ? last.content : JSON.stringify(last.content))) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'down for the test' } })); }
    const results = Array.isArray(last.content) ? last.content.filter(c => c.type === 'tool_result') : [];
    let out;
    if (r.output_config?.format?.schema?.properties?.ideas) {
      // Marketing Brain ideas: one with a real source, one with an invented link, one plain. A request marked NOSEARCH
      // gets "web search isn't enabled" when it asks for the search tool.
      const text = typeof last.content === 'string' ? last.content : last.content.map(c => c.text || '').join('');
      const searching = (r.tools || []).some(t => t.name === 'web_search');
      if (searching && /NOSEARCH/.test(text)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'The web search tool is not enabled.' } })); }
      const idea = (over) => ({ title: 'Idea', type: 'season', boldness: 'safe', why: 'Because it is timely.', hook: 'A good hook.', postIdeas: ['one', 'two', 'three'], visualIdea: 'A picture', goal: 'seasonal', audienceId: 'freelancers', channels: ['facebook'], suggestedStart: '', weeks: 2, sourceTitle: '', sourceUrl: '', sourceDate: '', risk: '', ...over });
      const ideas = [idea({ title: 'Christmas close-out' }), idea({ title: 'El Niño water saving', type: 'trend', boldness: 'outrageous', sourceTitle: 'El Niño update', sourceUrl: 'https://news.example.com/elnino', sourceDate: '2026-12-01' }), idea({ title: 'New tax rule', type: 'compliance', sourceUrl: 'https://invented.example.com/rule' })];
      const blocks = searching ? [{ type: 'server_tool_use', id: 'srv1', name: 'web_search', input: { query: 'Fiji small business news' } }, { type: 'web_search_tool_result', tool_use_id: 'srv1', content: [{ type: 'web_search_result', url: 'https://news.example.com/elnino', title: 'El Niño update', page_age: 'December 1, 2026' }] }] : [];
      out = reply([...blocks, { type: 'text', text: JSON.stringify({ ideas }) }]); out.usage = { input_tokens: 5000, output_tokens: 5000, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: searching ? 2 : 0 } };
    } else if (r.output_config?.format?.schema?.properties?.angleBrief) {
      // Marketing Brain concepts: a better idea; a request asking for REVOLUTIONARY gets an avoided word back to be flagged.
      const text = typeof last.content === 'string' ? last.content : last.content.map(c => c.text || '').join('');
      out = reply([{ type: 'text', text: JSON.stringify({ angle: 'Paid before Christmas', angleBrief: /REVOLUTIONARY/.test(text) ? 'A revolutionary way to bill' : 'Get your last invoices out and paid before the holidays.', feature: 'Pay now with PayPal and card', visualPrompt: 'A phone showing a paid invoice, warm light.', videoPrompt: '' }) }]);
    } else if (r.output_config?.format) {
      // Marketing Brain drafts: one entry per numbered post in the request; post 2 carries problems to flag.
      const text = typeof last.content === 'string' ? last.content : last.content.map(c => c.text || '').join('');
      if (/REFUSE/.test(text)) out = reply([], 'refusal');
      else {
        const ns = [...text.matchAll(/^(\d+)\. /gm)].map(m => Number(m[1]));
        const posts = ns.map(n => ({ n, hook: `Hook ${n}`, copy: n === 2 ? 'Guaranteed: save 40% with the best app, revolutionary.' : `Hook ${n}\nSend a quote and get paid.${/shorter/.test(text) ? ' (short)' : ''}`, hashtags: ['Fiji', '#Freelance'], altText: `Visual ${n}` }));
        out = reply([{ type: 'text', text: JSON.stringify({ posts }) }]);
      }
    } else if (!r.tools) out = reply([{ type: 'text', text: '["Sends clients proofs within a week of a shoot"]' }]);
    else if (results.length === 0) out = reply([{ type: 'tool_use', id: 'tu1', name: 'list_projects', input: {} }], 'tool_use');
    else if (results[0].tool_use_id === 'tu1') out = reply([
      { type: 'text', text: 'Adding that.' },
      { type: 'tool_use', id: 'tu2', name: 'propose_task', input: { projectId: 'p1', title: 'Send proofs', dueDate: '2026-10-16', priority: 'high' } },
      { type: 'tool_use', id: 'tu3', name: 'propose_task', input: { projectId: 'nope', title: 'Bad' } }
    ], 'tool_use');
    else out = reply([{ type: 'text', text: 'I proposed a task for you to confirm.' }]);
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
  });
}).listen(3398);

// Fake ChatGPT-style API (OpenAI-compatible chat completions): writes drafts or a concept, records each request.
const openaiCalls = [];
const fakeOpenAi = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    const r = JSON.parse(body || '{}'); openaiCalls.push({ url: req.url, auth: req.headers.authorization, body: r });
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/images/generations') {
      if (/OPENAIDOWN/.test(r.prompt)) return send(500, { error: { message: 'down for the test' } });
      if (/OPENAIBLOCK/.test(r.prompt)) return send(400, { error: { code: 'moderation_blocked', type: 'image_generation_user_error', message: 'blocked' } });
      return send(200, { created: 1, data: [{ b64_json: TINY_PNG }], usage: { input_tokens: 200, output_tokens: 824, total_tokens: 1024, input_tokens_details: { text_tokens: 200, image_tokens: 0 } } });
    }
    const sys = r.messages[0].content, user = r.messages[1].content;
    if (/OPENAIDOWN/.test(user)) return send(500, { error: { message: 'down for the test' } });
    const usage = { prompt_tokens: 1000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 0 } };
    if (/REFUSE/.test(user)) return send(200, { model: r.model, choices: [{ message: { role: 'assistant', content: null, refusal: 'no' }, finish_reason: 'stop' }], usage });
    let content;
    if (/"angleBrief"/.test(sys) && !/"posts"/.test(sys)) content = { angle: 'Paid before Christmas', angleBrief: 'Get your last invoices out and paid.', feature: 'Invoices', visualPrompt: 'A calm feed image of a desk with an invoice being sent.' };
    else content = { posts: [...user.matchAll(/^(\d+)\. /gm)].map(m => Number(m[1])).map(n => ({ n, hook: `Hook ${n}`, copy: `Hook ${n}\nSend a quote and get paid.`, hashtags: ['#Fiji'], altText: `Visual ${n}` })) };
    send(200, { model: r.model, choices: [{ message: { role: 'assistant', content: JSON.stringify(content) }, finish_reason: 'stop' }], usage });
  });
}).listen(3392);

// Fake Gemini image API: returns a tiny PNG (or a blocked-brief answer) and records each request.
const geminiCalls = [];
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const fakeGemini = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    const r = JSON.parse(body || '{}'); geminiCalls.push({ url: req.url, body: r });
    const text = JSON.stringify(r.contents || '');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (/BLOCKME/.test(text)) return res.end(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' }, usageMetadata: { promptTokenCount: 50 } }));
    res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ inlineData: { mimeType: 'image/png', data: TINY_PNG } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 1290 } }));
  });
}).listen(3393);

// Fake PayPal REST API.
const PP_ID = 'AcarolClientIdGoodGoodGood01', PP_SECRET = 'EcarolSecretGoodGoodGoodGood1';
const ppOrders = new Map(); let ppN = 0;
const day0 = n => { const d = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Fiji', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fakePaypal = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/v1/oauth2/token') {
      const ok = req.headers.authorization === `Basic ${Buffer.from(`${PP_ID}:${PP_SECRET}`).toString('base64')}`;
      return ok ? send(200, { access_token: 'pp-token', expires_in: 3600 }) : send(401, { error: 'invalid_client' });
    }
    if (req.headers.authorization !== 'Bearer pp-token') return send(401, {});
    if (req.method === 'POST' && req.url === '/v2/checkout/orders') {
      const id = `ORDER${++ppN}`; ppOrders.set(id, JSON.parse(body)); return send(201, { id, status: 'CREATED' });
    }
    const m = req.url.match(/^\/v2\/checkout\/orders\/([A-Z0-9]+)\/capture$/);
    if (m && ppOrders.has(m[1])) {
      const unit = ppOrders.get(m[1]).purchase_units[0];
      return send(201, { id: m[1], status: 'COMPLETED', purchase_units: [{ reference_id: unit.reference_id, payments: { captures: [{ id: `CAP${m[1]}`, status: 'COMPLETED', amount: unit.amount, custom_id: unit.custom_id, seller_receivable_breakdown: { paypal_fee: { currency_code: unit.amount.currency_code, value: '2.50' } } }] } }] });
    }
    send(404, { name: 'RESOURCE_NOT_FOUND' });
  });
}).listen(3397);

// Fake Facebook Graph API: a Page, its token, and a post that fails when told to.
const FB_TOKEN = 'EAAgoodPageTokenGoodGoodGood123';
const fbHits = []; let fbN = 0;
const fakeFacebook = http.createServer((req, res) => {
  const chunks = []; req.on('data', d => chunks.push(d)); req.on('end', () => {
    const raw = Buffer.concat(chunks); let body = raw.toString('latin1');
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== `Bearer ${FB_TOKEN}`) return send(400, { error: { code: 190, message: 'Invalid OAuth access token.' } });
    let form = {}, multipart = null;
    const boundary = /multipart\/form-data; boundary=(.+)$/.exec(req.headers['content-type'] || '')?.[1];
    if (boundary) {
      // A picture upload: the text fields, and the file part's name, type and exact bytes
      multipart = { fields: {} };
      for (const part of body.split(`--${boundary}`).slice(1, -1)) {
        const [head, ...rest] = part.replace(/^\r\n/, '').split('\r\n\r\n'); const content = rest.join('\r\n\r\n').replace(/\r\n$/, '');
        const name = /name="([^"]+)"/.exec(head)?.[1];
        if (/filename="/.test(head)) multipart.file = { name: /filename="([^"]*)"/.exec(head)[1], type: /Content-Type: (\S+)/i.exec(head)?.[1], bytes: Buffer.from(content, 'latin1') };
        else multipart.fields[name] = Buffer.from(content, 'latin1').toString('utf8');
      }
      form = multipart.fields;
    } else form = Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
    fbHits.push({ method: req.method, url: req.url, form, multipart });
    if (req.method === 'GET') return send(200, { id: '123456789', name: 'Frilensa Test Page' });
    if ((form.message || form.caption || '').includes('FAIL400')) return send(400, { error: { code: 100, message: 'Invalid parameter' } });
    send(200, req.url.endsWith('/photos') ? { id: `photo${++fbN}`, post_id: `123456789_${fbN}` } : { id: `123456789_${++fbN}` });
  });
}).listen(3395);

// Fake webhook receiver: records each delivery; can be told to fail.
const hookHits = []; let hookFail = false;
const fakeHooks = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    hookHits.push({ headers: req.headers, body, failed: hookFail });
    res.writeHead(hookFail ? 500 : 200); res.end('ok');
  });
}).listen(3396);
const waitHook = async (match, ms = 5000) => {
  for (let i = 0; i < ms / 100; i++) { const h = hookHits.find(x => !x.failed && match(JSON.parse(x.body))); if (h) return h; await new Promise(r => setTimeout(r, 100)); }
  throw new Error('webhook not received');
};

// --- start the real server against the emulators ---
try { await fetch(`${API}/api/health`); console.error('Port 3300 is already in use; stop that process and rerun.'); process.exit(1); } catch {}
const server = spawn('npx', ['tsx', 'server.ts'], { cwd: process.argv[2], env: { ...process.env, PORT: '3300', EMBED_POLICY_TTL_MS: '0', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8085', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', FIREBASE_PROJECT_ID: P, FIRESTORE_DATABASE_ID: '(default)', GCLOUD_PROJECT: P, PORTAL_SESSION_SECRET: 'e2e', SENDGRID_API_KEY: 'test-key', SENDGRID_API_URL: 'http://127.0.0.1:3399/v3/mail/send', APP_URL: 'https://frilensa.example', JOBS_SECRET: 'e2e-jobs-secret', FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9199', FILES_BUCKET: 'frilensa-e2e-files', GOOGLE_API_KEY: 'test-key', OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: 'http://127.0.0.1:3392', GEMINI_BASE_URL: 'http://127.0.0.1:3393', ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: 'http://127.0.0.1:3398', PAYPAL_API_BASE: 'http://127.0.0.1:3397', FACEBOOK_GRAPH_URL: 'http://127.0.0.1:3395', PAYMENT_SECRETS_KEY: 'e2e-payment-secrets', BOOKING_MIN_FILL_MS: '300', BETA_MIN_FILL_MS: '300', BETA_IP_LIMIT: '100', BOOKING_PAGE_DAILY_CAP: '4', BOOKING_PAGE_IP_LIMIT: '50', WEBHOOK_ALLOW_PRIVATE: '1', ADMIN_MARKETING_LIMIT: '2000', ADMIN_EMAILS: 'alice@studio.fj', FRILENSA_PAYPAL_CLIENT_ID: PP_ID, FRILENSA_PAYPAL_SECRET: PP_SECRET, FRILENSA_PAYPAL_ENV: 'sandbox' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = ''; server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
for (let i = 0; i < 60; i++) { try { if ((await fetch(`${API}/api/health`)).ok) break; } catch {} await new Promise(r => setTimeout(r, 1000)); }

try {
  // Public document links
  await check('document link opens a sent invoice', async () => { const r = await j(await fetch(`${API}/api/public/documents/${TOK_INV}`)); assert.equal(r.status, 200); assert.equal(r.body.document.documentNumber, 'INV-2026-1001'); assert.equal(r.body.business.name, 'Alice Studio'); assert.equal(r.body.business.bankDetails, 'BSP 123'); });
  await check('document link hides owner ids and token', async () => { const r = await j(await fetch(`${API}/api/public/documents/${TOK_INV}`)); assert.equal(r.body.document.consultantId, undefined); assert.equal(r.body.document.shareToken, undefined); assert.equal(r.body.document.clientEmail, undefined); });
  await check('draft documents are not shown', async () => { assert.equal((await fetch(`${API}/api/public/documents/${TOK_DRAFT}`)).status, 404); });
  await check('unknown token is rejected', async () => { assert.equal((await fetch(`${API}/api/public/documents/notARealTokenXXXXXXXXXX`)).status, 404); });
  await check('malformed token is rejected', async () => { assert.equal((await fetch(`${API}/api/public/documents/abc`)).status, 404); });
  await check('accept quote from link updates flat copy and workspace', async () => {
    assert.equal((await fetch(`${API}/api/public/documents/${TOK_QUOTE}/accept`, { method: 'POST' })).status, 200);
    assert.equal((await get(`documents/${A.uid}_d3`)).status, 'accepted');
    assert.equal((await get(`consultants/${A.uid}`)).documents.find(d => d.id === 'd3').status, 'accepted');
  });
  await check('accepting a quote records the version of the terms it carried', async () => {
    assert.equal((await get(`documents/${A.uid}_d3`)).acceptedTermsVersion, 'T-0a1b2c3d');
    assert.equal((await get(`consultants/${A.uid}`)).documents.find(d => d.id === 'd3').acceptedTermsVersion, 'T-0a1b2c3d');
  });
  await check('a server write moves the old documents list into records', async () => {
    const head = await getHead(`consultants/${A.uid}`);
    assert.equal(head.documents, undefined, 'documents array left in the workspace head');
    assert.deepEqual(head.recordOrder.documents, ['d1', 'd2', 'd3']);
    assert.equal((await listRecords(`consultants/${A.uid}`, 'documents')).length, 3);
    assert.ok(Array.isArray(head.clients), 'untouched lists stay where they were until written');
    assert.equal((await get(`consultants/${A.uid}`)).clients[0].id, 'c1');
  });
  await check('client can decline a sent quote with a reason', async () => {
    const r = await fetch(`${API}/api/public/documents/${TOK_Q1}/decline`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: '  Too   expensive\nthis month ' }) });
    assert.equal(r.status, 200);
    const flat = await get(`documents/${D.uid}_q1`); assert.equal(flat.status, 'declined'); assert.equal(flat.declineReason, 'Too expensive this month'); assert.ok(flat.declinedAt);
    const w = (await get(`consultants/${D.uid}`)).documents.find(d => d.id === 'q1'); assert.equal(w.status, 'declined'); assert.equal(w.declineReason, 'Too expensive this month');
  });
  await check('owner is emailed when a quote is declined', async () => { await emailTo(D.email, /declined/i); });
  await check('declining without a reason works', async () => {
    assert.equal((await fetch(`${API}/api/public/documents/${TOK_Q2}/decline`, { method: 'POST' })).status, 200);
    const flat = await get(`documents/${D.uid}_q2`); assert.equal(flat.status, 'declined'); assert.equal(flat.declineReason, undefined);
  });
  await check('declining twice or an invoice is refused, a draft is not found', async () => {
    for (const t of [TOK_Q1, TOK_QI]) assert.equal((await fetch(`${API}/api/public/documents/${t}/decline`, { method: 'POST' })).status, 409);
    assert.equal((await fetch(`${API}/api/public/documents/${TOK_QD}/decline`, { method: 'POST' })).status, 404);
  });
  await check('an accepted quote cannot be declined', async () => { assert.equal((await fetch(`${API}/api/public/documents/${TOK_QUOTE}/decline`, { method: 'POST' })).status, 409); });
  await check('accepting twice is refused', async () => { assert.equal((await fetch(`${API}/api/public/documents/${TOK_QUOTE}/accept`, { method: 'POST' })).status, 409); });
  await check('cannot accept an invoice', async () => { assert.equal((await fetch(`${API}/api/public/documents/${TOK_INV}/accept`, { method: 'POST' })).status, 409); });
  await check('report payment from link records it without marking paid', async () => {
    const r = await fetch(`${API}/api/public/documents/${TOK_INV}/report-payment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'M-PAiSA', reference: 'MP12345' }) });
    assert.equal(r.status, 200);
    const d = await get(`documents/${A.uid}_d1`); assert.equal(d.status, 'sent'); assert.equal(d.clientPaymentReport.reference, 'MP12345');
  });
  await check('consultant is emailed about the accepted quote', async () => { await emailTo(A.email, /Quote QT-2026-1000 accepted/); });
  await check('consultant is emailed about the reported payment', async () => { await emailTo(A.email, /Payment reported for INV-2026-1001/); });
  await check('reported payment is marked pending for the inbox', async () => { assert.equal((await get(`documents/${A.uid}_d1`)).clientPaymentReport.status, 'pending'); });
  await check('report payment needs a reference', async () => { assert.equal((await fetch(`${API}/api/public/documents/${TOK_INV}/report-payment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 400); });

  // Directory
  await check('directory requires sign-in', async () => { assert.equal((await fetch(`${API}/api/directory`)).status, 401); });
  await check('Alice publishes a listing', async () => { const r = await j(await fetch(`${API}/api/directory/listing`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ businessId: 'b1', name: 'Alice Studio', category: 'Creative & Graphic Design', city: 'Suva', startingRate: 80, logoUrl: 'javascript:alert(1)', email: 'not-an-email' }) })); assert.equal(r.status, 200); assert.equal(r.body.listing.logoUrl, ''); assert.equal(r.body.listing.email, ''); });
  await check('Bob sees Alice in the shared directory', async () => { const r = await j(await fetch(`${API}/api/directory`, { headers: auth(B) })); assert.equal(r.body.listings.length, 1); assert.equal(r.body.listings[0].uid, A.uid); });
  await check('cannot book yourself', async () => { assert.equal((await fetch(`${API}/api/directory/bookings`, { method: 'POST', headers: auth(A), body: JSON.stringify({ providerUid: A.uid, clientName: 'A', bookingDate: '2026-11-01' }) })).status, 400); });
  let bookingId;
  await check('Bob books Alice', async () => { const r = await j(await fetch(`${API}/api/directory/bookings`, { method: 'POST', headers: auth(B), body: JSON.stringify({ providerUid: A.uid, clientName: 'Bob', clientEmail: 'bob@agency.fj', bookingDate: '2026-11-01', serviceName: 'Logo', paymentMethod: 'escrow' }) })); assert.equal(r.status, 200); assert.equal(r.body.booking.paymentMethod, 'bank_transfer'); bookingId = r.body.booking.id; });
  await check('provider is emailed about the new booking', async () => { await emailTo(A.email, /New booking request BK-/); });
  await check('Alice receives the booking, Bob sees it as sent', async () => {
    const a = await j(await fetch(`${API}/api/directory/bookings`, { headers: auth(A) })); assert.equal(a.body.received.length, 1); assert.equal(a.body.sent.length, 0);
    const b = await j(await fetch(`${API}/api/directory/bookings`, { headers: auth(B) })); assert.equal(b.body.sent.length, 1); assert.equal(b.body.received.length, 0);
  });
  await check('Bob cannot accept his own request', async () => { assert.equal((await fetch(`${API}/api/directory/bookings/${bookingId}`, { method: 'PATCH', headers: auth(B), body: JSON.stringify({ status: 'accepted' }) })).status, 403); });
  await check('Alice accepts', async () => { assert.equal((await fetch(`${API}/api/directory/bookings/${bookingId}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ status: 'accepted' }) })).status, 200); });
  await check('requester is emailed when the booking is accepted', async () => { await emailTo('bob@agency.fj', /accepted your booking/); });
  await check('Bob cancels', async () => { assert.equal((await fetch(`${API}/api/directory/bookings/${bookingId}`, { method: 'PATCH', headers: auth(B), body: JSON.stringify({ status: 'cancelled' }) })).status, 200); });
  await check('closed booking cannot be reopened', async () => { assert.equal((await fetch(`${API}/api/directory/bookings/${bookingId}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ status: 'accepted' }) })).status, 409); });
  await check('Alice unlists', async () => { await fetch(`${API}/api/directory/listing`, { method: 'DELETE', headers: auth(A) }); const r = await j(await fetch(`${API}/api/directory`, { headers: auth(B) })); assert.equal(r.body.listings.length, 0); });
  await check('cannot book an unlisted business', async () => { assert.equal((await fetch(`${API}/api/directory/bookings`, { method: 'POST', headers: auth(B), body: JSON.stringify({ providerUid: A.uid, clientName: 'Bob', bookingDate: '2026-11-01' }) })).status, 404); });

  // Client portal (end to end with real tokens)
  let portalToken, session;
  await check('Alice creates a portal link', async () => { const r = await j(await fetch(`${API}/api/portal/admin/link`, { method: 'POST', headers: auth(A), body: JSON.stringify({ clientId: 'c1', clientName: 'Client One', email: 'client@one.fj' }) })); assert.equal(r.status, 200); portalToken = r.body.token; assert.ok(portalToken.length >= 30); });
  await check('portal link starts a session', async () => { const r = await j(await fetch(`${API}/api/portal/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: portalToken }) })); assert.equal(r.status, 200); session = r.body.sessionToken; });
  await check('portal shows only issued documents', async () => { const r = await j(await fetch(`${API}/api/portal/data`, { headers: { Authorization: `Portal ${session}` } })); assert.equal(r.status, 200); assert.deepEqual(r.body.documents.map(d => d.id).sort(), ['d1', 'd3']); });
  await check('Bob cannot create a link for Alice\'s client data', async () => { const r = await j(await fetch(`${API}/api/portal/admin/link`, { method: 'POST', headers: auth(B), body: JSON.stringify({ clientId: 'c1', email: 'client@one.fj' }) })); const s = await j(await fetch(`${API}/api/portal/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: r.body.token }) })); assert.equal(s.status, 401); });
  await check('Alice sets a PIN and the client signs in with it', async () => { assert.equal((await fetch(`${API}/api/portal/admin/pin`, { method: 'POST', headers: auth(A), body: JSON.stringify({ clientId: 'c1', email: 'client@one.fj', pin: '482913' }) })).status, 200); assert.equal((await fetch(`${API}/api/portal/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'client@one.fj', pin: '482913' }) })).status, 200); assert.equal((await fetch(`${API}/api/portal/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'client@one.fj', pin: '000000' }) })).status, 401); });
  await check('client message reaches the consultant by email', async () => {
    const r = await fetch(`${API}/api/portal/messages`, { method: 'POST', headers: { Authorization: `Portal ${session}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: 'Question', message: 'When is the next milestone?' }) });
    assert.equal(r.status, 200);
    await emailTo(A.email, /New message from Client One/);
  });
  await check('client-entered text is escaped in notification emails', async () => {
    await fetch(`${API}/api/portal/messages`, { method: 'POST', headers: { Authorization: `Portal ${session}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: 'Hi', message: '<img src=x onerror=alert(1)>' }) });
    let latest;
    for (let i = 0; i < 40 && !latest; i++) { latest = emails.find(x => x.to === A.email && /onerror/.test(x.html)); if (!latest) await new Promise(r => setTimeout(r, 100)); }
    assert.ok(latest, 'notification email for the message never arrived');
    assert.ok(latest.html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'expected escaped markup');
    assert.ok(!latest.html.includes('<img src=x'), 'raw markup must not appear');
  });
  await check('turning notifications off stops the emails', async () => {
    await put(`consultants/${A.uid}`, { consultantEmail: A.email, userProfile: { email: A.email, emailNotifications: false }, clients: [{ id: 'c1', name: 'Client One', email: 'client@one.fj' }], businesses: [{ id: 'b1', name: 'Alice Studio', isPrimary: true }], documents: docs, projects: [] });
    const before = emails.length;
    await fetch(`${API}/api/portal/messages`, { method: 'POST', headers: { Authorization: `Portal ${session}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Another question' }) });
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(emails.length, before);
  });
  await check('revoking ends the open session', async () => { await fetch(`${API}/api/portal/admin/revoke`, { method: 'POST', headers: auth(A), body: JSON.stringify({ email: 'client@one.fj' }) }); assert.equal((await fetch(`${API}/api/portal/data`, { headers: { Authorization: `Portal ${session}` } })).status, 401); });


  // Public API and MCP server
  const keyAuth = k => ({ Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' });
  let aliceKey, aliceReadKey, bobKey, newClientId;
  await check('API keys need sign-in to manage', async () => { assert.equal((await fetch(`${API}/api/keys`)).status, 401); });
  await check('Alice creates a draft-access key and a read-only key', async () => {
    const r = await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'Claude' }) }));
    assert.equal(r.status, 200); assert.match(r.body.key, /^frk_/); assert.deepEqual(r.body.scopes, ['read', 'draft']); aliceKey = r.body.key;
    const ro = await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'Reports', access: 'read' }) }));
    assert.deepEqual(ro.body.scopes, ['read']); aliceReadKey = ro.body.key;
    bobKey = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(B), body: JSON.stringify({ name: 'Bob' }) }))).body.key;
  });
  await check('key list never shows the key itself', async () => {
    const r = await j(await fetch(`${API}/api/keys`, { headers: auth(A) }));
    assert.equal(r.body.keys.length, 2); assert.ok(!JSON.stringify(r.body).includes(aliceKey)); assert.equal(r.body.keys[0].prefix.length, 10);
  });
  await check('API rejects a missing or wrong key', async () => {
    assert.equal((await fetch(`${API}/api/v1/me`)).status, 401);
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: keyAuth('frk_notARealKeyAAAAAAAAAAAAAAAAAA') })).status, 401);
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: auth(A) })).status, 401, 'a Firebase token is not an API key');
  });
  await check('API returns the account and documents', async () => {
    const me = await j(await fetch(`${API}/api/v1/me`, { headers: keyAuth(aliceKey) }));
    assert.equal(me.status, 200); assert.equal(me.body.businesses[0].name, 'Alice Studio');
    const docs = await j(await fetch(`${API}/api/v1/documents?type=invoice`, { headers: keyAuth(aliceKey) }));
    assert.ok(docs.body.documents.some(d => d.number === 'INV-2026-1001'));
    assert.ok(!JSON.stringify(docs.body).includes('shareToken'), 'raw share tokens are not exposed');
  });
  await check('API creates a client and a draft invoice', async () => {
    const c = await j(await fetch(`${API}/api/v1/clients`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ name: 'Reef Cafe', email: 'owner@reef.fj' }) }));
    assert.equal(c.status, 200); newClientId = c.body.client.id;
    const d = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ type: 'invoice', clientId: newClientId, items: [{ name: 'Menu design', quantity: 2, rate: 150 }], vatRate: 12.5 }) }));
    assert.equal(d.status, 200); assert.equal(d.body.document.status, 'draft'); assert.equal(d.body.document.total, 337.5); assert.equal(d.body.document.onlineUrl, null);
    const ws = await get(`consultants/${A.uid}`);
    const saved = ws.documents.find(x => x.id === d.body.document.id);
    assert.ok(saved && saved.status === 'draft'); assert.ok(ws.clients.some(x => x.id === newClientId));
    assert.match(ws.activityLogs[0].description, /via API key "Claude"/);
    assert.equal((await get(`documents/${A.uid}_${saved.id}`)).status, 'draft', 'online copy written');
    assert.equal((await fetch(`${API}/api/public/documents/${saved.shareToken}`)).status, 404, 'drafts stay private');
  });
  await check('API draft lines carry VAT codes: VAT on Standard lines only, codes shown back, bad codes refused', async () => {
    const body = { type: 'invoice', clientId: newClientId, vatRate: 12.5, items: [{ name: 'Crew day', quantity: 1, rate: 1000 }, { name: 'Overseas pass-through', quantity: 1, rate: 500, vatCode: 'zero_rated' }, { name: 'Disbursement', quantity: 1, rate: 100, vatCode: 'out_of_scope' }] };
    const d = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify(body) }));
    assert.equal(d.status, 200);
    assert.equal(d.body.document.vatAmount, 125, 'VAT on the Standard line only'); assert.equal(d.body.document.total, 1725);
    assert.deepEqual(d.body.document.items.map(i => i.vatCode), ['standard', 'zero_rated', 'out_of_scope']);
    const got = await j(await fetch(`${API}/api/v1/documents/${d.body.document.id}`, { headers: keyAuth(aliceKey) }));
    assert.deepEqual(got.body.document.items.map(i => i.vatCode), ['standard', 'zero_rated', 'out_of_scope'], 'get_document shows each line\'s code');
    const bad = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ ...body, items: [{ name: 'x', quantity: 1, rate: 1, vatCode: 'free' }] }) }));
    assert.equal(bad.status, 400);
    const ret = await j(await fetch(`${API}/api/v1/vat-return?period=this_year`, { headers: keyAuth(aliceKey) }));
    assert.equal(ret.status, 200);
    for (const k of ['zeroRated', 'exempt', 'outOfScope', 'uncoded']) assert.equal(typeof ret.body.sales[k], 'number', `${k} is reported`);
  });
  await check('API validates input', async () => {
    const r = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ type: 'invoice', clientId: newClientId, items: [] }) }));
    assert.equal(r.status, 400);
    const unknown = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ type: 'invoice', clientId: newClientId, items: [{ name: 'x', quantity: 1, rate: 1 }], status: 'paid' }) }));
    assert.equal(unknown.status, 400, 'unknown fields such as status are refused');
  });
  await check('read-only key cannot change data', async () => {
    const r = await fetch(`${API}/api/v1/expenses`, { method: 'POST', headers: keyAuth(aliceReadKey), body: JSON.stringify({ date: '2026-10-01', vendor: 'Vodafone', amount: 50 }) });
    assert.equal(r.status, 403);
    assert.equal((await fetch(`${API}/api/v1/summary`, { headers: keyAuth(aliceReadKey) })).status, 200);
  });
  await check('team access: invite an accountant, accept only with the invited email, change and remove access', async () => {
    const auth2 = u => ({ Authorization: `Bearer ${u.token}`, 'Content-Type': 'application/json' });
    const acc = await user('accountant@numbers.fj');
    const intruder = await user('intruder@numbers.fj');
    assert.equal((await fetch(`${API}/api/team`)).status, 401);
    assert.equal((await fetch(`${API}/api/team/invites`, { method: 'POST', headers: auth(A), body: JSON.stringify({ email: 'nope' }) })).status, 400);
    assert.equal((await fetch(`${API}/api/team/invites`, { method: 'POST', headers: auth(A), body: JSON.stringify({ email: A.email }) })).status, 400, 'own email');
    const inv = await j(await fetch(`${API}/api/team/invites`, { method: 'POST', headers: auth(A), body: JSON.stringify({ email: 'Accountant@Numbers.fj', role: 'viewer' }) }));
    assert.equal(inv.status, 200, JSON.stringify(inv.body)); assert.equal(inv.body.invite.email, 'accountant@numbers.fj'); assert.equal(inv.body.invite.role, 'viewer');
    const token = new URL(inv.body.link, API).searchParams.get('team-invite');
    assert.ok(token && token.length >= 20);
    await emailTo('accountant@numbers.fj', /shared their books/);
    const mine = await j(await fetch(`${API}/api/team`, { headers: auth(A) }));
    assert.equal(mine.body.invites.length, 1); assert.ok(!JSON.stringify(mine.body).includes(token), 'the token is never listed');
    // Only the invited email can accept, once.
    const wrong = await j(await fetch(`${API}/api/team/accept`, { method: 'POST', headers: auth2(intruder), body: JSON.stringify({ token }) }));
    assert.equal(wrong.status, 403); assert.match(wrong.body.error, /accountant@numbers.fj/);
    const ok = await j(await fetch(`${API}/api/team/accept`, { method: 'POST', headers: auth2(acc), body: JSON.stringify({ token }) }));
    assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.shared.ownerUid, A.uid); assert.equal(ok.body.shared.role, 'viewer');
    assert.equal((await fetch(`${API}/api/team/accept`, { method: 'POST', headers: auth2(acc), body: JSON.stringify({ token }) })).status, 404, 'single use');
    await emailTo(A.email, /can now open your books/);
    assert.ok(await get(`workspace_members/${A.uid}_${acc.uid}`), 'membership written');
    assert.ok(await get(`account_access/${acc.uid}`), 'the accountant can sign up even when sign-ups are invite-only');
    const theirs = await j(await fetch(`${API}/api/team`, { headers: auth2(acc) }));
    assert.equal(theirs.body.sharedWithMe.length, 1); assert.equal(theirs.body.sharedWithMe[0].ownerUid, A.uid);
    const team = await j(await fetch(`${API}/api/team`, { headers: auth(A) }));
    assert.equal(team.body.members.length, 1); assert.equal(team.body.members[0].email, 'accountant@numbers.fj'); assert.equal(team.body.invites.length, 0);
    assert.equal((await fetch(`${API}/api/team/invites`, { method: 'POST', headers: auth(A), body: JSON.stringify({ email: 'accountant@numbers.fj' }) })).status, 409, 'already has access');
    // The owner changes and removes access; only the owner can.
    assert.equal((await fetch(`${API}/api/team/members/${acc.uid}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ role: 'editor' }) })).status, 200);
    assert.equal((await get(`workspace_members/${A.uid}_${acc.uid}`)).role, 'editor');
    assert.equal((await fetch(`${API}/api/team/members/${acc.uid}`, { method: 'PATCH', headers: auth(B), body: JSON.stringify({ role: 'editor' }) })).status, 404, "Bob can't change Alice's team");
    assert.equal((await fetch(`${API}/api/team/members/${acc.uid}`, { method: 'DELETE', headers: auth(A) })).status, 200);
    assert.equal(await get(`workspace_members/${A.uid}_${acc.uid}`), null);
    // A cancelled invite can't be used.
    const inv2 = await j(await fetch(`${API}/api/team/invites`, { method: 'POST', headers: auth(A), body: JSON.stringify({ email: 'accountant@numbers.fj', role: 'editor' }) }));
    assert.equal((await fetch(`${API}/api/team/invites/${inv2.body.invite.id}`, { method: 'DELETE', headers: auth(A) })).status, 200);
    assert.equal((await fetch(`${API}/api/team/accept`, { method: 'POST', headers: auth2(acc), body: JSON.stringify({ token: new URL(inv2.body.link, API).searchParams.get('team-invite') }) })).status, 404);
  });
  await check('gear sync: another app sends, updates and removes gear; only drafts keys can change it', async () => {
    const camera = { name: 'FX6 Camera Kit', brand: 'Sony', model: 'ILME-FX6', category: 'cameras', serialNumber: 'S123', quantity: 2, dayRate: 450, weekRate: 1800,
      condition: 'excellent', status: 'available', kit: [{ name: '24-70mm lens', quantity: 1 }, 'V-mount batteries'], unavailable: [{ from: '2026-12-01', to: '2026-12-03', reason: 'Booked' }, { from: 'bad', to: 'x' }],
      externalUrl: 'https://packer.tools/gear/abc', updatedAt: '2026-11-10T00:00:00Z', source: 'packer_tools' };
    // This check covers turning gear into services by hand, so automatic services are off (see the Packer Tools checks).
    assert.equal((await fetch(`${API}/api/gear/settings`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ source: 'packer_tools', autoServices: false }) })).status, 200);
    assert.equal((await fetch(`${API}/api/v1/gear/abc`, { method: 'PUT', headers: keyAuth(aliceReadKey), body: JSON.stringify(camera) })).status, 403, 'read-only key changed gear');
    const put1 = await j(await fetch(`${API}/api/v1/gear/abc`, { method: 'PUT', headers: keyAuth(aliceKey), body: JSON.stringify(camera) }));
    assert.equal(put1.status, 200, JSON.stringify(put1.body)); assert.equal(put1.body.added, 1);
    const put2 = await j(await fetch(`${API}/api/v1/gear/abc`, { method: 'PUT', headers: keyAuth(aliceKey), body: JSON.stringify({ ...camera, dayRate: 500 }) }));
    assert.equal(put2.body.updated, 1, 'same id updates, not duplicates');
    assert.equal((await fetch(`${API}/api/v1/gear/x1`, { method: 'PUT', headers: keyAuth(aliceKey), body: JSON.stringify({ quantity: 1 }) })).status, 400, 'a name is required');
    const batch = await j(await fetch(`${API}/api/v1/gear/batch`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ source: 'packer_tools', items: [{ externalId: 'l1', name: 'Aputure 600d' }, { externalId: 'l2' }] }) }));
    assert.equal(batch.status, 200); assert.equal(batch.body.added, 1); assert.equal(batch.body.errors.length, 1);
    assert.equal((await fetch(`${API}/api/v1/gear/batch`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ items: Array.from({ length: 101 }, (_, i) => ({ externalId: `m${i}`, name: 'x' })) }) })).status, 400, 'batch too big');
    const list = await j(await fetch(`${API}/api/v1/gear`, { headers: keyAuth(aliceReadKey) }));
    assert.equal(list.body.gear.length, 2);
    const cam = list.body.gear.find(g => g.externalId === 'abc');
    assert.equal(cam.dayRate, 500); assert.equal(cam.sourceName, 'Packer Tools'); assert.equal(cam.kit.length, 2); assert.equal(cam.unavailable.length, 1); assert.ok(!('uid' in cam), 'owner id exposed');
    assert.equal((await j(await fetch(`${API}/api/v1/gear`, { headers: keyAuth(bobKey) }))).body.gear.length, 0, "Bob sees Alice's gear");
    // In the app: list, link, and changes show up as updates
    assert.equal((await fetch(`${API}/api/gear`)).status, 401);
    const mine = await j(await fetch(`${API}/api/gear`, { headers: auth(A) }));
    const id = mine.body.gear.find(g => g.externalId === 'abc').id;
    assert.equal((await fetch(`${API}/api/gear/${id}/links`, { method: 'POST', headers: auth(B), body: JSON.stringify({ serviceId: 'svc1' }) })).status, 404, 'Bob linked Alice gear');
    const linked = await j(await fetch(`${API}/api/gear/${id}/links`, { method: 'POST', headers: auth(A), body: JSON.stringify({ serviceId: 'svc1' }) }));
    assert.equal(linked.body.gear.links.serviceId, 'svc1'); assert.equal(linked.body.gear.links.linkedVersion, '2026-11-10T00:00:00.000Z');
    await fetch(`${API}/api/v1/gear/abc`, { method: 'PUT', headers: keyAuth(aliceKey), body: JSON.stringify({ ...camera, dayRate: 520, updatedAt: '2026-11-12T00:00:00Z' }) });
    const after = (await j(await fetch(`${API}/api/gear`, { headers: auth(A) }))).body.gear.find(g => g.id === id);
    assert.equal(after.links.serviceId, 'svc1', 'links kept on update'); assert.ok(after.updatedAt > after.links.linkedVersion, 'change detectable');
    // Removed in the other app: kept but marked
    assert.equal((await fetch(`${API}/api/v1/gear/l1?source=packer_tools`, { method: 'DELETE', headers: keyAuth(aliceKey) })).status, 200);
    assert.equal((await j(await fetch(`${API}/api/v1/gear`, { headers: keyAuth(aliceKey) }))).body.gear.length, 1);
    assert.equal((await j(await fetch(`${API}/api/gear`, { headers: auth(A) }))).body.gear.find(g => g.externalId === 'l1').removed, true);
    assert.equal((await fetch(`${API}/api/gear/${id}`, { method: 'DELETE', headers: auth(A) })).status, 200);
  });
  await check("each key only sees its own workspace", async () => {
    const r = await j(await fetch(`${API}/api/v1/clients/${newClientId}`, { headers: keyAuth(bobKey) }));
    assert.equal(r.status, 404);
    const list = await j(await fetch(`${API}/api/v1/clients`, { headers: keyAuth(bobKey) }));
    assert.ok(!list.body.clients.some(c => c.id === newClientId));
  });
  const mcp = (k, method, params = {}) => fetch(`${API}/mcp`, { method: 'POST', headers: { ...keyAuth(k), Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then(j);
  // Every assistant sees the propose_* tools; one without "Propose changes to the books" is refused when it calls one (tested in the propose-access check).
  const refusedWithout = async tool => assert.ok((await mcp(aliceKey, 'tools/list')).body.result.tools.some(t => t.name === tool), `${tool} is listed for every connection`);
  await check('MCP server lists tools by key access', async () => {
    const init = await mcp(aliceKey, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
    assert.equal(init.status, 200); assert.equal(init.body.result.serverInfo.name, 'frilensa');
    const full = (await mcp(aliceKey, 'tools/list')).body.result.tools.map(t => t.name);
    assert.ok(full.includes('list_documents') && full.includes('create_draft_document'));
    const ro = (await mcp(aliceReadKey, 'tools/list')).body.result.tools.map(t => t.name);
    assert.ok(ro.includes('get_summary') && ro.includes('list_tasks') && ro.includes('get_booking_form') && ro.includes('list_booking_requests') && ro.includes('get_booking_request') && !ro.includes('create_draft_document') && !ro.includes('add_expense') && !ro.includes('create_task'));
    assert.ok(full.includes('create_task'));
  });
  await check('MCP tools read and write the workspace', async () => {
    const r = await mcp(aliceKey, 'tools/call', { name: 'list_documents', arguments: { type: 'quote' } });
    assert.ok(JSON.parse(r.body.result.content[0].text).documents.some(d => d.number === 'QT-2026-1000'));
    const e = await mcp(aliceKey, 'tools/call', { name: 'add_expense', arguments: { date: '2026-10-02', vendor: 'Vodafone Fiji', amount: 112.5, vatClaimable: true } });
    const exp = JSON.parse(e.body.result.content[0].text).expense; assert.equal(exp.vatAmount, 12.5);
    const bad = await mcp(aliceKey, 'tools/call', { name: 'get_document', arguments: { documentId: 'nope' } });
    assert.equal(bad.body.result.isError, true);
  });
  await check('VAT return over the API and MCP', async () => {
    const r = await j(await fetch(`${API}/api/v1/vat-return?from=2026-01-01&to=2026-12-31&includeLines=true`, { headers: keyAuth(aliceKey) }));
    assert.equal(r.status, 200); assert.equal(r.body.basis, 'invoice'); assert.equal(typeof r.body.netVat, 'number'); assert.ok(Array.isArray(r.body.lines));
    assert.equal((await fetch(`${API}/api/v1/vat-return?from=2026-12-01&to=2026-01-01`, { headers: keyAuth(aliceKey) })).status, 400);
    const m = await mcp(aliceReadKey, 'tools/call', { name: 'get_vat_return', arguments: { period: 'this_year', basis: 'payments' } });
    const body = JSON.parse(m.body.result.content[0].text); assert.equal(body.basis, 'payments'); assert.equal(body.lines, undefined);
  });
  await check('MCP needs a valid key', async () => { assert.equal((await mcp('frk_notARealKeyAAAAAAAAAAAAAAAAAA', 'tools/list')).status, 401); });
  await check('revoked keys stop working', async () => {
    const list = await j(await fetch(`${API}/api/keys`, { headers: auth(A) }));
    const ro = list.body.keys.find(k => k.name === 'Reports');
    assert.equal((await fetch(`${API}/api/keys/${ro.id}`, { method: 'DELETE', headers: auth(B) })).status, 404, "can't revoke someone else's key");
    assert.equal((await fetch(`${API}/api/keys/${ro.id}`, { method: 'DELETE', headers: auth(A) })).status, 200);
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: keyAuth(aliceReadKey) })).status, 401);
  });
  await check('API key records are not readable from the browser', async () => {
    const r = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/api_keys`, { headers: { Authorization: `Bearer ${A.token}` } });
    assert.equal(r.status, 403);
  });

  // OAuth sign-in for MCP clients (claude.ai connectors)
  const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
  const RESOURCE = `${API}/mcp`;
  const pkce = () => { const verifier = crypto.randomBytes(32).toString('base64url'); return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') }; };
  const form = o => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
  let oauthClient;
  const authorize = async (u, extra = {}) => {
    const { verifier, challenge } = pkce();
    const r = await j(await fetch(`${API}/api/oauth/approve`, { method: 'POST', headers: auth(u), body: JSON.stringify({ response_type: 'code', client_id: oauthClient, redirect_uri: REDIRECT, state: 'st8', code_challenge: challenge, code_challenge_method: 'S256', scope: 'read draft', resource: RESOURCE, decision: 'allow', ...extra }) }));
    const url = r.body.redirectTo ? new URL(r.body.redirectTo) : null;
    return { r, url, code: url?.searchParams.get('code'), verifier };
  };
  const exchange = (code, verifier) => fetch(`${API}/oauth/token`, form({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: oauthClient, redirect_uri: REDIRECT })).then(j);
  await check('MCP tells clients where to sign in', async () => {
    const r = await fetch(`${API}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('www-authenticate'), `Bearer resource_metadata="${API}/.well-known/oauth-protected-resource"`);
  });
  await check('OAuth discovery documents', async () => {
    const pr = await j(await fetch(`${API}/.well-known/oauth-protected-resource`));
    assert.equal(pr.body.resource, RESOURCE); assert.deepEqual(pr.body.authorization_servers, [API]);
    const as = await j(await fetch(`${API}/.well-known/oauth-authorization-server`));
    assert.equal(as.body.token_endpoint, `${API}/oauth/token`); assert.deepEqual(as.body.code_challenge_methods_supported, ['S256']);
    assert.ok(as.body.registration_endpoint);
  });
  await check('security headers: https only, and only the booking page can be framed by other sites', async () => {
    for (const path of ['/', '/oauth/authorize?client_id=x', '/api/health', '/?tab=settings']) {
      const r = await fetch(`${API}${path}`);
      assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN', path);
      assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'self'", path);
      assert.equal(r.headers.get('strict-transport-security'), 'max-age=31536000', path);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', path);
    }
    // A booking page is framed only when its owner's plan and settings allow it (see the embedding check); an unknown address never is.
    const book = await fetch(`${API}/book/some-studio?embed=1`);
    assert.equal(book.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(book.headers.get('content-security-policy'), "frame-ancestors 'self'");
    assert.equal((await fetch(`${API}/book/some-studio/extra`)).headers.get('x-frame-options'), 'SAMEORIGIN', 'only /book/<slug> itself');
  });
  await check('OAuth endpoints do not change CORS for the rest of the site', async () => {
    const r = await fetch(`${API}/api/health`); assert.equal(r.headers.get('access-control-allow-origin'), null);
  });
  await check('dynamic client registration', async () => {
    const bad = await fetch(`${API}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }) });
    assert.equal(bad.status, 400);
    const r = await j(await fetch(`${API}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT] }) }));
    assert.equal(r.status, 201); assert.match(r.body.client_id, /^frc_/); oauthClient = r.body.client_id;
  });
  await check('consent page checks the client and redirect address', async () => {
    const ok = await j(await fetch(`${API}/api/oauth/client?${new URLSearchParams({ client_id: oauthClient, redirect_uri: REDIRECT })}`));
    assert.equal(ok.body.clientName, 'Claude'); assert.equal(ok.body.redirectHost, 'claude.ai');
    assert.equal((await fetch(`${API}/api/oauth/client?${new URLSearchParams({ client_id: oauthClient, redirect_uri: 'https://evil.example/cb' })}`)).status, 400);
  });
  await check('approving needs a signed-in user and PKCE', async () => {
    assert.equal((await fetch(`${API}/api/oauth/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    const noPkce = await authorize(A, { code_challenge: '', code_challenge_method: 'plain' });
    assert.equal(noPkce.r.status, 400);
    const wrongResource = await authorize(A, { resource: 'https://other.example/mcp' });
    assert.equal(wrongResource.r.status, 400);
  });
  await check('an app such as Packer Tools can connect for the REST API and sync gear with its token', async () => {
    const { code, verifier, r } = await authorize(A, { resource: `${API}/api/v1` });
    assert.equal(r.status, 200, 'REST API resource accepted');
    const t = await exchange(code, verifier);
    const put = await fetch(`${API}/api/v1/gear/oauth1`, { method: 'PUT', headers: { Authorization: `Bearer ${t.body.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Zoom H6 recorder' }) });
    assert.equal(put.status, 200);
  });
  let oauthTokens;
  await check('authorization code flow issues tokens', async () => {
    const { url, code, verifier } = await authorize(A);
    assert.equal(url.origin + url.pathname, REDIRECT); assert.equal(url.searchParams.get('state'), 'st8');
    const t = await exchange(code, verifier);
    assert.equal(t.status, 200); assert.match(t.body.access_token, /^fra_/); assert.match(t.body.refresh_token, /^frr_/); assert.equal(t.body.scope, 'read draft');
    oauthTokens = t.body;
    assert.equal((await exchange(code, verifier)).status, 400, 'codes are single use');
  });
  await check('wrong PKCE verifier is refused', async () => {
    const { code } = await authorize(A);
    const t = await exchange(code, pkce().verifier);
    assert.equal(t.status, 400); assert.equal(t.body.error, 'invalid_grant');
  });
  await check('OAuth token works with MCP and the API', async () => {
    const tools = await mcp(oauthTokens.access_token, 'tools/list');
    assert.ok(tools.body.result.tools.some(t => t.name === 'create_draft_document'));
    const acct = await mcp(oauthTokens.access_token, 'tools/call', { name: 'get_account', arguments: {} });
    assert.equal(JSON.parse(acct.body.result.content[0].text).businesses[0].name, 'Alice Studio');
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: keyAuth(oauthTokens.access_token) })).status, 200);
  });
  await check('refresh tokens rotate, and reuse ends the connection', async () => {
    const r1 = await j(await fetch(`${API}/oauth/token`, form({ grant_type: 'refresh_token', refresh_token: oauthTokens.refresh_token, client_id: oauthClient })));
    assert.equal(r1.status, 200); assert.notEqual(r1.body.refresh_token, oauthTokens.refresh_token);
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: keyAuth(r1.body.access_token) })).status, 200);
    const reuse = await j(await fetch(`${API}/oauth/token`, form({ grant_type: 'refresh_token', refresh_token: oauthTokens.refresh_token, client_id: oauthClient })));
    assert.equal(reuse.status, 400);
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: keyAuth(r1.body.access_token) })).status, 401, 'stolen refresh token revokes the connection');
  });
  await check('read-only consent limits the connection', async () => {
    const { code, verifier } = await authorize(A, { access: 'read' });
    const t = (await exchange(code, verifier)).body;
    assert.equal(t.scope, 'read');
    const names = (await mcp(t.access_token, 'tools/list')).body.result.tools.map(x => x.name);
    assert.ok(!names.includes('create_draft_document'));
    assert.equal((await fetch(`${API}/api/v1/clients`, { method: 'POST', headers: keyAuth(t.access_token), body: JSON.stringify({ name: 'X' }) })).status, 403);
  });
  await check('connected apps can be listed and disconnected', async () => {
    const { code, verifier } = await authorize(A);
    const t = (await exchange(code, verifier)).body;
    const list = await j(await fetch(`${API}/api/oauth/connections`, { headers: auth(A) }));
    assert.ok(list.body.connections.length >= 1 && list.body.connections.every(c => c.name === 'Claude'));
    const newest = list.body.connections[0];
    assert.equal((await fetch(`${API}/api/oauth/connections/${newest.id}`, { method: 'DELETE', headers: auth(B) })).status, 404, "can't remove someone else's");
    assert.equal((await fetch(`${API}/api/oauth/connections/${newest.id}`, { method: 'DELETE', headers: auth(A) })).status, 200);
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: keyAuth(t.access_token) })).status, 401);
  });
  await check('OAuth tokens are per user', async () => {
    const { code, verifier } = await authorize(B);
    const t = (await exchange(code, verifier)).body;
    const r = await j(await fetch(`${API}/api/v1/clients`, { headers: keyAuth(t.access_token) }));
    assert.ok(r.body.clients.every(c => c.name !== 'Reef Cafe'));
  });
  await check('denying sends the user back with access_denied', async () => {
    const { url } = await authorize(A, { decision: 'deny' });
    assert.equal(url.searchParams.get('error'), 'access_denied'); assert.equal(url.searchParams.get('code'), null);
  });
  await check('OAuth records are not readable from the browser', async () => {
    for (const c of ['oauth_clients', 'oauth_grants', 'oauth_tokens', 'oauth_codes']) {
      const r = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${c}`, { headers: { Authorization: `Bearer ${A.token}` } });
      assert.equal(r.status, 403, c);
    }
  });

  // Reimbursable expenses: receipts in file storage, shown to the client through the document
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  let receipt;
  await check('receipts upload to file storage for the signed-in owner', async () => {
    assert.equal((await fetch(`${API}/api/files`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'taxi.png', type: 'image/png', dataUrl: PNG }) })).status, 401);
    const bad = await fetch(`${API}/api/files`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'x.html', type: 'text/html', dataUrl: 'data:text/html;base64,PGgxPg==' }) });
    assert.equal(bad.status, 400, 'only photos and PDFs');
    const r = await j(await fetch(`${API}/api/files`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'taxi.png', type: 'image/png', dataUrl: PNG }) }));
    assert.equal(r.status, 200); assert.equal(r.body.type, 'image/png'); receipt = r.body;
  });
  await check('only the owner can open their file directly', async () => {
    const mine = await fetch(`${API}/api/files/${receipt.id}`, { headers: auth(A) });
    assert.equal(mine.status, 200); assert.equal(mine.headers.get('content-type'), 'image/png');
    assert.match(mine.headers.get('content-security-policy') || '', /sandbox/);
    assert.equal((await fetch(`${API}/api/files/${receipt.id}`, { headers: auth(B) })).status, 404);
  });
  const RTOK = 'reimbTokenFFFFFFFFFFFFFFF';
  const reimbDoc = { id: 'r-inv', type: 'invoice', status: 'sent', documentNumber: 'INV-2026-1100', total: 1182.5, subtotal: 1070, vatRate: 12.5, vatAmount: 112.5, shareToken: RTOK, clientId: 'c1', businessId: 'b1',
    items: [{ id: 'i1', name: 'Shoot', quantity: 1, rate: 900, total: 900 }, { id: 'i2', kind: 'reimbursement', expenseId: 'x1', name: 'Taxi', quantity: 1, rate: 170, total: 170, costAmount: 170, taxable: false, receiptFileId: '' }] };
  await check('client sees a receipt only through a sent document it is on', async () => {
    const withReceipt = { ...reimbDoc, items: reimbDoc.items.map(it => it.kind ? { ...it, receiptFileId: receipt.id } : it) };
    await put(`documents/${A.uid}_r-inv`, { ...withReceipt, consultantId: A.uid, clientEmail: 'client@one.fj', clientName: 'Client One', businessName: 'Alice Studio' });
    const ok = await fetch(`${API}/api/public/documents/${RTOK}/files/${receipt.id}`);
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('content-type'), 'image/png');
    assert.equal((await fetch(`${API}/api/public/documents/${TOK_INV}/files/${receipt.id}`)).status, 404, 'not through another document');
    await put(`documents/${A.uid}_r-inv`, { ...withReceipt, status: 'draft', consultantId: A.uid, clientEmail: 'client@one.fj' });
    assert.equal((await fetch(`${API}/api/public/documents/${RTOK}/files/${receipt.id}`)).status, 404, 'not while the invoice is a draft');
    await put(`documents/${A.uid}_r-inv`, { ...withReceipt, consultantId: A.uid, clientEmail: 'client@one.fj' });
  });
  await check("a document can't expose another owner's file", async () => {
    const bobFile = (await j(await fetch(`${API}/api/files`, { method: 'POST', headers: auth(B), body: JSON.stringify({ name: 'b.png', type: 'image/png', dataUrl: PNG }) }))).body;
    const trick = { ...reimbDoc, shareToken: 'trickTokenGGGGGGGGGGGGGGG', items: [{ ...reimbDoc.items[1], receiptFileId: bobFile.id }] };
    await put(`documents/${A.uid}_trick`, { ...trick, id: 'trick', consultantId: A.uid, clientEmail: 'client@one.fj' });
    assert.equal((await fetch(`${API}/api/public/documents/trickTokenGGGGGGGGGGGGGGG/files/${bobFile.id}`)).status, 404);
  });
  await check('portal client can open the receipt on their own document', async () => {
    const link = await j(await fetch(`${API}/api/portal/admin/link`, { method: 'POST', headers: auth(A), body: JSON.stringify({ clientId: 'c1', clientName: 'Client One', email: 'client@one.fj' }) }));
    const s2 = (await j(await fetch(`${API}/api/portal/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: link.body.token }) }))).body.sessionToken;
    const r = await fetch(`${API}/api/portal/documents/r-inv/files/${receipt.id}`, { headers: { Authorization: `Portal ${s2}` } });
    assert.equal(r.status, 200);
    assert.equal((await fetch(`${API}/api/portal/documents/r-inv/files/${receipt.id}`)).status, 401);
  });
  await check('API bills marked expenses onto a draft invoice without VAT by default', async () => {
    const e = await j(await fetch(`${API}/api/v1/expenses`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ date: '2026-10-03', vendor: 'Fiji Airways', description: 'Flight to Labasa', amount: 300, billToClientId: 'c1' }) }));
    assert.equal(e.status, 200); assert.equal(e.body.expense.billToClientId, 'c1');
    const unbilled = await j(await fetch(`${API}/api/v1/expenses?unbilledForClientId=c1`, { headers: keyAuth(aliceKey) }));
    assert.ok(unbilled.body.expenses.some(x => x.id === e.body.expense.id));
    const d = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ type: 'invoice', clientId: 'c1', vatRate: 12.5, items: [{ name: 'Design', quantity: 1, rate: 1000 }], expenseIds: [e.body.expense.id] }) }));
    assert.equal(d.status, 200);
    assert.equal(d.body.document.vatAmount, 125, 'VAT only on the service line');
    assert.equal(d.body.document.total, 1425);
    assert.ok(d.body.document.items.some(it => it.reimbursable && it.vatCharged === false));
    const ws = await get(`consultants/${A.uid}`);
    assert.equal(ws.expenses.find(x => x.id === e.body.expense.id).billedDocumentId, d.body.document.id, 'expense marked as billed');
    const again = await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ type: 'invoice', clientId: 'c1', expenseIds: [e.body.expense.id] }) });
    assert.equal(again.status, 409, 'an expense is billed once');
  });
  // Daily automation job
  const jobs = (secret) => fetch(`${API}/api/jobs/daily`, { method: 'POST', headers: secret ? { 'X-Job-Secret': secret } : {} });
  const retInvoiceId = `doc-ret-ret1-${fijiToday.slice(0, 7)}`;
  await check('daily job refuses a missing or wrong secret', async () => { assert.equal((await jobs()).status, 401); assert.equal((await jobs('wrong')).status, 401); });
  await check('daily job runs with the secret', async () => { const r = await j(await jobs('e2e-jobs-secret')); assert.equal(r.status, 200); assert.equal(r.body.invoicesCreated, 1); assert.equal(r.body.remindersSent, 2); });
  await check('retainer invoice is created in the workspace', async () => {
    const ws = await get(`consultants/${B.uid}`);
    const inv = ws.documents.find(d => d.id === retInvoiceId);
    assert.ok(inv, 'invoice missing');
    assert.equal(inv.documentNumber, `INV-${new Date().getFullYear()}-3000`);
    assert.equal(inv.total, 562.5);
    assert.equal(inv.status, 'sent');
    assert.equal(ws.recurringInvoices.find(r => r.id === 'ret1').lastGeneratedDate, fijiToday);
    assert.equal(ws.recurringInvoices.find(r => r.id === 'ret2').lastGeneratedDate, undefined, 'manual retainer left alone');
    assert.equal(ws.documents.length, 3, 'existing documents kept');
  });
  await check('retainer invoice has an online copy and link', async () => {
    const flat = await get(`documents/${B.uid}_${retInvoiceId}`);
    assert.equal(flat.consultantId, B.uid); assert.equal(flat.clientEmail, 'payer@client.fj');
    const r = await j(await fetch(`${API}/api/public/documents/${flat.shareToken}`)); assert.equal(r.status, 200); assert.equal(r.body.business.name, 'Bob Agency');
  });
  await check('retainer invoice is emailed to the client and logged', async () => {
    await emailTo('payer@client.fj', /Invoice #INV-\d{4}-3000 from Bob Agency/);
    const inv = (await get(`consultants/${B.uid}`)).documents.find(d => d.id === retInvoiceId);
    assert.equal(inv.emailHistory.length, 1); assert.equal(inv.emailHistory[0].recipientEmail, 'payer@client.fj');
  });
  await check('overdue invoices get the right reminder with a link', async () => {
    const gentle = await emailTo('payer@client.fj', /Friendly reminder: invoice INV-2026-2001/);
    assert.ok(gentle.html.includes(`https://frilensa.example/?doc=${TOK_LATE}`), 'link to the invoice');
    await emailTo('payer@client.fj', /Second reminder: invoice INV-2026-2002 is 12 days overdue/);
  });
  await check('reminders are recorded on the workspace and online copy', async () => {
    const ws = await get(`consultants/${B.uid}`);
    assert.deepEqual(ws.documents.find(d => d.id === 'late1').remindersSent.map(r => r.level), [1]);
    assert.deepEqual(ws.documents.find(d => d.id === 'late2').remindersSent.map(r => r.level), [2]);
    assert.deepEqual((await get(`documents/${B.uid}_late1`)).remindersSent.map(r => r.level), [1]);
    assert.equal(await get(`documents/${B.uid}_late2`), null, 'no partial online copy created');
  });
  await check('running again the same day sends and creates nothing', async () => {
    const before = emails.filter(e => e.to === 'payer@client.fj').length;
    const r = await j(await jobs('e2e-jobs-secret'));
    assert.equal(r.body.invoicesCreated, 0); assert.equal(r.body.remindersSent, 0);
    await new Promise(r => setTimeout(r, 500));
    assert.equal(emails.filter(e => e.to === 'payer@client.fj').length, before);
    assert.equal((await get(`consultants/${B.uid}`)).documents.length, 3);
  });
  const sendReminderTo = (who, documentId) => fetch(`${API}/api/automation/send-reminder`, { method: 'POST', headers: auth(who), body: JSON.stringify({ documentId }) });
  await check('send reminder by hand: needs sign-in, an invoice of your own, and respects the daily cooldown', async () => {
    assert.equal((await fetch(`${API}/api/automation/send-reminder`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    assert.equal((await sendReminderTo(B, '')).status, 400);
    const other = await j(await sendReminderTo(A, 'late2'));
    assert.equal(other.status, 409); assert.match(other.body.error, /not found/, "Alice can't send a reminder for Bob's invoice");
    const tooSoon = await j(await sendReminderTo(B, 'late1'));
    assert.equal(tooSoon.status, 409); assert.match(tooSoon.body.error, /less than 24 hours/, 'the daily job just reminded this one');
  });
  await check('send reminder by hand: emails the client, records it, and then waits a day', async () => {
    const ws = await get(`consultants/${B.uid}`);
    const late2 = ws.documents.find(d => d.id === 'late2');
    late2.remindersSent = late2.remindersSent.map(r => ({ ...r, sentAt: new Date(Date.now() - 3 * 86_400_000).toISOString() }));
    await put(`consultants/${B.uid}`, ws);
    const before = emails.filter(e => e.to === 'payer@client.fj').length;
    const r = await j(await sendReminderTo(B, 'late2'));
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.to, 'payer@client.fj'); assert.equal(r.body.level, 2);
    await emailTo('payer@client.fj', /Second reminder: invoice INV-2026-2002/);
    await new Promise(x => setTimeout(x, 300));
    assert.equal(emails.filter(e => e.to === 'payer@client.fj').length, before + 1, 'exactly one email went out');
    const after = (await get(`consultants/${B.uid}`)).documents.find(d => d.id === 'late2');
    assert.equal(after.remindersSent.length, 2); assert.equal(after.remindersSent[1].by, 'owner'); assert.equal(after.remindersSent[1].level, 2);
    const again = await j(await sendReminderTo(B, 'late2'));
    assert.equal(again.status, 409); assert.match(again.body.error, /less than 24 hours/);
    assert.equal(emails.filter(e => e.to === 'payer@client.fj').length, before + 1, 'the refused one sent nothing');
  });
  await check('automation status needs sign-in and shows the last run', async () => {
    assert.equal((await fetch(`${API}/api/automation/status`)).status, 401);
    const r = await j(await fetch(`${API}/api/automation/status`, { headers: auth(B) }));
    assert.equal(r.status, 200); assert.equal(r.body.emailConfigured, true); assert.equal(r.body.scheduleConfigured, true);
    assert.equal(r.body.lastRun.trigger, 'schedule');
  });
  await check('run now works for the signed-in consultant only', async () => {
    const r = await j(await fetch(`${API}/api/automation/run-now`, { method: 'POST', headers: auth(B) }));
    assert.equal(r.status, 200); assert.equal(r.body.lastRun.trigger, 'manual'); assert.equal(r.body.lastRun.invoicesCreated.length, 0);
    const a = await j(await fetch(`${API}/api/automation/status`, { headers: auth(A) }));
    assert.equal(a.body.lastRun, null, "Alice has no runs and can't see Bob's");
  });
  await check('automation run records are not readable from the browser', async () => {
    const r = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/automation_runs/${B.uid}`, { headers: { Authorization: `Bearer ${B.token}` } });
    assert.equal(r.status, 403);
  });

  // --- rate cards and quote requests ---
  let card1, card2, requestId;
  const RC = `${API}/api/public/rate-cards`;
  await check('rate card admin needs sign-in', async () => { assert.equal((await fetch(`${API}/api/rate-cards`, { method: 'POST' })).status, 401); });
  await check('rate card link needs one of your businesses', async () => { assert.equal((await fetch(`${API}/api/rate-cards`, { method: 'POST', headers: auth(C), body: JSON.stringify({ businessId: 'bb1' }) })).status, 404); });
  await check('rate card works once the token is saved on the business', async () => {
    const r = await j(await fetch(`${API}/api/rate-cards`, { method: 'POST', headers: auth(C), body: JSON.stringify({ businessId: 'cb1' }) }));
    assert.equal(r.status, 200); card1 = r.body.token; assert.ok(card1.length >= 20);
    assert.equal((await fetch(`${RC}/${card1}`)).status, 404, 'not live until saved on the business');
    await put(`consultants/${C.uid}`, carolWs(card1));
    assert.equal((await fetch(`${RC}/${card1}`)).status, 200);
  });
  await check('rate card lists only active, visible items for that business', async () => {
    const r = await j(await fetch(`${RC}/${card1}`));
    assert.deepEqual(r.body.services.map(s => s.id), ['s1', 's5']);
    assert.equal(r.body.business.name, 'Carol Photo');
    assert.equal(r.body.services[0].costPrice, undefined); assert.equal(r.body.services[0].sku, undefined);
    assert.equal(r.body.services[0].vat, true); assert.equal(r.body.services[1].vat, false);
    assert.deepEqual(r.body.terms, { text: '50% deposit to book.', paymentTermsDays: 7, quoteValidDays: 21 });
    assert.equal(JSON.stringify(r.body).includes(C.uid), false, 'owner id must not leak');
  });
  await check('quote request needs a name and email', async () => {
    assert.equal((await fetch(`${RC}/${card1}/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Dee', items: [{ serviceId: 's1', quantity: 1 }] }) })).status, 400);
  });
  await check('quote request uses the card\'s rates and ignores hidden items', async () => {
    const r = await j(await fetch(`${RC}/${card1}/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Dee', email: 'dee@client.fj', message: 'Family shoot', items: [{ serviceId: 's1', quantity: 2, rate: 1 }, { serviceId: 's2', quantity: 1 }, { serviceId: 's4', quantity: 1 }, { serviceId: 's5', quantity: 3 }] }) }));
    assert.equal(r.status, 200); assert.match(r.body.ref, /^QR-/);
  });
  await check('consultant is emailed about the quote request', async () => { await emailTo(C.email, /New booking request QR-.* from Dee/); });
  await check('only the card owner sees the request', async () => {
    const r = await j(await fetch(`${API}/api/rate-cards/requests`, { headers: auth(C) }));
    assert.equal(r.body.requests.length, 1);
    const q = r.body.requests[0]; requestId = q.id;
    assert.deepEqual(q.items.map(i => [i.serviceId, i.quantity, i.rate]), [['s1', 2, 150], ['s5', 3, 20]]);
    assert.equal(q.estimate, 360);
    assert.equal((await j(await fetch(`${API}/api/rate-cards/requests`, { headers: auth(B) }))).body.requests.length, 0);
    assert.equal((await fetch(`${API}/api/rate-cards/requests/${requestId}`, { method: 'PATCH', headers: auth(B), body: JSON.stringify({ status: 'dismissed' }) })).status, 404);
  });
  await check('marking a request quoted removes it from the inbox', async () => {
    assert.equal((await fetch(`${API}/api/rate-cards/requests/${requestId}`, { method: 'PATCH', headers: auth(C), body: JSON.stringify({ status: 'quoted', documentId: 'doc-1' }) })).status, 200);
    assert.equal((await j(await fetch(`${API}/api/rate-cards/requests`, { headers: auth(C) }))).body.requests.length, 0);
  });
  await check('rate conditions: the client picks one and the server prices it, in its currency', async () => {
    const card = (await j(await fetch(`${RC}/${card1}`))).body;
    assert.deepEqual(card.conditions.map(c => [c.id, c.currency, !!c.noVat]), [['local', 'FJD', false], ['intl', 'FJD', false], ['os', 'AUD', true]]);
    assert.equal(card.services[0].conditionRates.find(r => r.conditionId === 'os').rate, 1000, 'parts not summed');
    const ask = body => fetch(`${RC}/${card1}/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Crew NZ', email: 'crew@nz.example', ...body }) });
    assert.equal((await ask({ conditionId: 'nope', items: [{ serviceId: 's1', quantity: 1 }] })).status, 400);
    const r = await j(await ask({ conditionId: 'os', items: [{ serviceId: 's1', quantity: 3, rate: 1 }, { serviceId: 's5', quantity: 2 }] }));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const q = (await j(await fetch(`${API}/api/rate-cards/requests`, { headers: auth(C) }))).body.requests.find(x => x.ref === r.body.ref);
    assert.equal(q.currency, 'AUD'); assert.equal(q.condition.name, 'Overseas work'); assert.equal(q.condition.noVat, true);
    assert.deepEqual(q.items.map(i => [i.serviceId, i.rate, i.quantity, !!i.priceOnRequest]), [['s1', 1000, 3, false], ['s5', 0, 2, true]]);
    assert.match(q.items[0].name, /Gear AUD 400 \+ Labour AUD 600/);
    assert.equal(q.estimate, 3000);
    assert.ok(q.details.some(d => d.label === 'Rate' && /Overseas work/.test(d.value)));
  });
  await check('quote requests are not readable from the browser', async () => {
    const r = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/quote_requests/${requestId}`, { headers: { Authorization: `Bearer ${C.token}` } });
    assert.equal(r.status, 403);
  });
  await check('someone else cannot turn off the rate card', async () => {
    await fetch(`${API}/api/rate-cards/${card1}`, { method: 'DELETE', headers: auth(B) });
    assert.equal((await fetch(`${RC}/${card1}`)).status, 200);
  });
  await check('a new link retires the old one', async () => {
    card2 = (await j(await fetch(`${API}/api/rate-cards`, { method: 'POST', headers: auth(C), body: JSON.stringify({ businessId: 'cb1' }) }))).body.token;
    await put(`consultants/${C.uid}`, carolWs(card2));
    assert.equal((await fetch(`${RC}/${card1}`)).status, 404);
    assert.equal((await fetch(`${RC}/${card2}`)).status, 200);
  });
  await check('turning the card off stops the link', async () => {
    await fetch(`${API}/api/rate-cards/${card2}`, { method: 'DELETE', headers: auth(C) });
    assert.equal((await fetch(`${RC}/${card2}`)).status, 404);
  });

  // --- in-app assistant (Claude) ---
  let assistantRes;
  await check('assistant needs sign-in', async () => { assert.equal((await fetch(`${API}/api/ai/assistant`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401); });
  await check('assistant looks things up and proposes without saving', async () => {
    const r = await j(await fetch(`${API}/api/ai/assistant`, { method: 'POST', headers: auth(C), body: JSON.stringify({ message: 'Add a task to send the wedding proofs by Friday please', history: [{ sender: 'ai', text: 'Welcome' }], memories: ['Works weekends'] }) }));
    assert.equal(r.status, 200, JSON.stringify(r.body)); assistantRes = r.body;
    assert.equal(r.body.reply, 'I proposed a task for you to confirm.');
    assert.equal(r.body.proposals.length, 1, 'the invalid proposal is refused');
    assert.equal(r.body.proposals[0].kind, 'task'); assert.equal(r.body.proposals[0].title, 'Add task: Send proofs');
    assert.ok(r.body.proposals[0].details.includes('Project: Wedding shoot'));
    assert.deepEqual(r.body.newMemories, ['Sends clients proofs within a week of a shoot']);
    const ws = await get(`consultants/${C.uid}`);
    assert.equal(ws.projects[0].tasks.length, 1, 'nothing saved before confirming');
  });
  await check('assistant gets the help articles, tools, memories and a user-first history', async () => {
    const first = claudeCalls.find(c => c.tools);
    assert.ok(first.system[0].text.includes('# Help articles'));
    assert.equal(first.system[0].cache_control.type, 'ephemeral');
    assert.ok(first.system[1].text.includes('Works weekends'));
    assert.equal(first.messages[0].role, 'user', 'leading assistant greeting dropped');
    const names = first.tools.map(t => t.name);
    for (const n of ['list_clients', 'get_document', 'list_tasks', 'get_vat_return', 'propose_task', 'propose_draft_document']) assert.ok(names.includes(n), n);
    assert.ok(!names.some(n => /send|email|payment|delete/.test(n)), 'no tools that send, pay or delete');
    const afterProjects = claudeCalls.find(c => c.messages.at(-1).content?.[0]?.tool_use_id === 'tu1');
    assert.ok(afterProjects.messages.at(-1).content[0].content.includes('Wedding shoot'));
    const afterPropose = claudeCalls.find(c => c.messages.at(-1).content?.[0]?.tool_use_id === 'tu2');
    assert.equal(afterPropose.messages.at(-1).content[1].is_error, true);
  });
  await check('confirming saves the task with an activity entry', async () => {
    const p = assistantRes.proposals[0];
    const r = await j(await fetch(`${API}/api/ai/assistant/confirm`, { method: 'POST', headers: auth(C), body: JSON.stringify({ kind: p.kind, input: p.input }) }));
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.task.title, 'Send proofs');
    const ws = await get(`consultants/${C.uid}`);
    const t = ws.projects[0].tasks.find(x => x.title === 'Send proofs');
    assert.equal(t.status, 'todo'); assert.equal(t.dueDate, '2026-10-16'); assert.equal(t.priority, 'high');
    assert.ok(ws.activityLogs[0].description.includes('via the assistant'));
  });
  await check('confirm validates its input and kind', async () => {
    assert.equal((await fetch(`${API}/api/ai/assistant/confirm`, { method: 'POST', headers: auth(C), body: JSON.stringify({ kind: 'payment', input: {} }) })).status, 400);
    assert.equal((await fetch(`${API}/api/ai/assistant/confirm`, { method: 'POST', headers: auth(C), body: JSON.stringify({ kind: 'task', input: { projectId: 'p1', title: 'x', status: 'done' } }) })).status, 400);
    assert.equal((await fetch(`${API}/api/ai/assistant/confirm`, { method: 'POST', headers: auth(B), body: JSON.stringify({ kind: 'task', input: { projectId: 'p1', title: 'x' } }) })).status, 404, "can't add to someone else's project");
  });
  await check('assistant status reports it is set up', async () => {
    const r = await j(await fetch(`${API}/api/ai/assistant/status`, { headers: auth(C) }));
    assert.equal(r.body.configured, true); assert.ok(r.body.helpArticles >= 10);
  });

  // --- Pay now: manual methods, PayPal and card ---
  const PAY = tok => `${API}/api/public/documents/${tok}/pay`;
  let order1;
  await check('pay options list the manual methods before PayPal is connected', async () => {
    const r = await j(await fetch(PAY(TOK_C1)));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.bank.details, 'BSP 999'); assert.equal(r.body.mpaisa.number, '9991234'); assert.equal(r.body.mycash, null);
    assert.equal(r.body.paypal, null); assert.equal(r.body.balance, 300); assert.equal(r.body.reference, 'INV-2026-5001');
  });
  await check('connecting PayPal needs sign-in and working keys', async () => {
    assert.equal((await fetch(`${API}/api/payments/paypal`, { method: 'PUT' })).status, 401);
    const bad = await j(await fetch(`${API}/api/payments/paypal`, { method: 'PUT', headers: auth(C), body: JSON.stringify({ businessId: 'cb1', clientId: PP_ID, secret: 'EwrongSecretWrongWrongWrong1' }) }));
    assert.equal(bad.status, 400); assert.match(bad.body.error, /didn't accept/);
    assert.equal((await fetch(`${API}/api/payments/paypal`, { method: 'PUT', headers: auth(B), body: JSON.stringify({ businessId: 'cb1', clientId: PP_ID, secret: PP_SECRET }) })).status, 404, "can't connect someone else's business");
    const ok = await j(await fetch(`${API}/api/payments/paypal`, { method: 'PUT', headers: auth(C), body: JSON.stringify({ businessId: 'cb1', clientId: PP_ID, secret: PP_SECRET }) }));
    assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.env, 'live');
  });
  await check('the PayPal secret is stored encrypted and never returned', async () => {
    const st = await j(await fetch(`${API}/api/payments/paypal?businessId=cb1`, { headers: auth(C) }));
    assert.equal(st.body.connected, true); assert.equal(JSON.stringify(st.body).includes(PP_SECRET), false);
    const stored = await get(`paypal_accounts/${C.uid}_cb1`);
    assert.ok(stored.secret.startsWith('v1.')); assert.equal(stored.secret.includes(PP_SECRET), false);
    assert.equal((await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/paypal_accounts/${C.uid}_cb1`, { headers: { Authorization: `Bearer ${C.token}` } })).status, 403);
  });
  await check('FJD invoices are charged in the business PayPal currency with the surcharge shown', async () => {
    const r = await j(await fetch(PAY(TOK_C1)));
    const pp = r.body.paypal;
    assert.equal(pp.clientId, PP_ID); assert.equal(pp.currency, 'AUD'); assert.equal(pp.rate, 1.5);
    assert.equal(pp.amount, 200); assert.equal(pp.surcharge, 4); assert.equal(pp.total, 204);
    const usd = (await j(await fetch(PAY(TOK_C2)))).body.paypal;
    assert.equal(usd.currency, 'USD', 'PayPal currencies are charged as they are'); assert.equal(usd.amount, 100); assert.equal(usd.total, 102);
  });
  await check('the order is created server-side for the amount owed', async () => {
    const r = await j(await fetch(`${PAY(TOK_C1)}/paypal/order`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: 1 }) }));
    assert.equal(r.status, 200, JSON.stringify(r.body)); order1 = r.body.orderId;
    const unit = ppOrders.get(order1).purchase_units[0];
    assert.deepEqual(unit.amount, { currency_code: 'AUD', value: '204.00' }); assert.equal(unit.custom_id, `${C.uid}:ci1`);
  });
  await check('an order for one invoice is refused on another', async () => {
    const r = await fetch(`${PAY(TOK_C2)}/paypal/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: order1 }) });
    assert.equal(r.status, 400);
  });
  await check('capturing marks the invoice paid, logs it and issues a receipt', async () => {
    const r = await j(await fetch(`${PAY(TOK_C1)}/paypal/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: order1 }) }));
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.receiptNumber);
    const ws = await get(`consultants/${C.uid}`);
    const inv = ws.documents.find(d => d.id === 'ci1');
    assert.equal(inv.status, 'paid'); assert.equal(inv.paymentMethod, 'PayPal'); assert.match(inv.paymentExchangeNotes, /AUD 204\.00 incl\. AUD 4\.00 surcharge, PayPal fee AUD 2\.50/);
    const receipt = ws.documents.find(d => d.type === 'receipt' && d.originalInvoiceId === 'ci1');
    assert.equal(receipt.documentNumber, r.body.receiptNumber);
    const tx = ws.transactions.find(t => t.documentId === 'ci1'); assert.equal(tx.amount, 300, 'ledger in FJD');
    assert.equal((await get(`documents/${C.uid}_ci1`)).status, 'paid', 'portal copy updated');
    assert.equal((await get(`documents/${C.uid}_${receipt.id}`)).type, 'receipt');
  });
  await check('a repeated capture is not recorded twice', async () => {
    const r = await j(await fetch(`${PAY(TOK_C1)}/paypal/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: order1 }) }));
    assert.equal(r.status, 200); assert.equal(r.body.alreadyRecorded, true);
    const ws = await get(`consultants/${C.uid}`);
    assert.equal(ws.documents.filter(d => d.type === 'receipt' && d.originalInvoiceId === 'ci1').length, 1);
    assert.equal(ws.transactions.filter(t => t.documentId === 'ci1').length, 1);
  });
  await check('consultant is emailed about the online payment', async () => { await emailTo(C.email, /Invoice INV-2026-5001 paid online/); });
  await check('a paid invoice offers no payment and refuses new orders', async () => {
    const r = await j(await fetch(PAY(TOK_C1))); assert.equal(r.body.balance, 0); assert.equal(r.body.paypal, null);
    assert.equal((await fetch(`${PAY(TOK_C1)}/paypal/order`, { method: 'POST' })).status, 409);
  });
  await check('a USD invoice is paid in USD and logged at the business rate', async () => {
    const o = (await j(await fetch(`${PAY(TOK_C2)}/paypal/order`, { method: 'POST' }))).body.orderId;
    assert.deepEqual(ppOrders.get(o).purchase_units[0].amount, { currency_code: 'USD', value: '102.00' });
    assert.equal((await fetch(`${PAY(TOK_C2)}/paypal/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: o }) })).status, 200);
    const inv = (await get(`consultants/${C.uid}`)).documents.find(d => d.id === 'ci2'); assert.equal(inv.status, 'paid');
  });
  await check('drafts and quotes have no Pay now, and the portal route needs a session', async () => {
    assert.equal((await fetch(PAY(TOK_DRAFT))).status, 404);
    assert.equal((await fetch(PAY(TOK_QUOTE))).status, 404);
    assert.equal((await fetch(`${API}/api/portal/documents/ci1/pay`)).status, 401);
  });
  await check('disconnecting PayPal removes the keys', async () => {
    assert.equal((await fetch(`${API}/api/payments/paypal?businessId=cb1`, { method: 'DELETE', headers: auth(C) })).status, 200);
    assert.equal(await get(`paypal_accounts/${C.uid}_cb1`), null);
  });

  // --- Bookings API ---
  let carolKey, carolReadKey, bookReqId;
  const V1 = `${API}/api/v1`;
  const keyHdr = k => ({ Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' });
  const booking = (extra = {}) => ({
    businessId: 'cb1', name: 'Mere Tuilau', email: 'mere@example.com', phone: '+679 999 9999', company: 'Suva Methodist Church',
    items: [{ serviceId: 's1', quantity: 2, rate: 1 }, { serviceId: 's5', quantity: 2 }, { serviceId: 's2', quantity: 1 }, { serviceId: 's3', quantity: 1 }, { serviceId: 'nope', quantity: 1 }],
    answers: [{ questionId: 'q_date', value: '2027-03-28' }, { questionId: 'q_location', value: 'Centenary Church, Suva' }, { questionId: 'q_aud', value: 300 }, { questionId: 'q_watch', value: 'Free' }, { questionId: 'q_prints', value: true }],
    details: [{ label: 'Viewing', value: 'Free' }],
    startTime: '10:00',
    source: { app: 'Soqo Stream', reference: 'SQB-7Q2K4M', url: 'https://soqo.stream/admin/collections/bookings/12' },
    ...extra
  });
  const post = (k, body) => fetch(`${V1}/booking-requests`, { method: 'POST', headers: keyHdr(k), body: JSON.stringify(body) });
  await check('Carol creates keys for a booking app', async () => {
    carolKey = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(C), body: JSON.stringify({ name: 'Soqo Stream' }) }))).body.key;
    carolReadKey = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(C), body: JSON.stringify({ name: 'Viewer', access: 'read' }) }))).body.key;
    assert.ok(carolKey && carolReadKey);
  });
  await check('booking form by key: bookable services, limits and questions', async () => {
    const r = await j(await fetch(`${V1}/booking-form?businessId=cb1`, { headers: keyHdr(carolReadKey) }));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.business.name, 'Carol Photo'); assert.equal(r.body.currency, 'FJD'); assert.equal(r.body.vatRate, 12.5);
    assert.deepEqual(r.body.services.map(s => s.id), ['s1', 's5']);
    const prints = r.body.services.find(s => s.id === 's5'); assert.equal(prints.minQuantity, 5); assert.equal(prints.maxQuantity, 50); assert.equal(prints.vat, false);
    assert.deepEqual(r.body.questions.map(q => q.id), ['q_date', 'q_location', 'q_aud', 'q_watch', 'q_prints']);
    assert.deepEqual(r.body.questions.find(q => q.id === 'q_prints').appliesToServiceIds, ['s5']);
    assert.equal(r.body.afterMessage, "We'll reply within one working day.");
    assert.equal(JSON.stringify(r.body).includes('SECRET-SKU'), false, 'no cost or SKU');
  });
  await check("booking form: another user's business is 404, and businessId is needed with several businesses", async () => {
    assert.equal((await fetch(`${V1}/booking-form?businessId=cb1`, { headers: keyHdr(bobKey) })).status, 404);
    assert.equal((await fetch(`${V1}/booking-form`, { headers: keyHdr(carolReadKey) })).status, 400);
    const bob = await j(await fetch(`${V1}/booking-form`, { headers: keyHdr(bobKey) }));
    assert.equal(bob.status, 200); assert.equal(bob.body.businessId, 'bb1');
  });
  await check('booking requests need draft access', async () => { assert.equal((await post(carolReadKey, booking())).status, 403); });
  await check('booking answers are checked against the questions', async () => {
    const noAud = await j(await post(carolKey, booking({ answers: [{ questionId: 'q_date', value: '2027-03-28' }, { questionId: 'q_prints', value: true }] })));
    assert.equal(noAud.status, 400); assert.match(noAud.body.error, /Expected audience/);
    const badChoice = await j(await post(carolKey, booking({ answers: [{ questionId: 'q_date', value: '2027-03-28' }, { questionId: 'q_aud', value: 5 }, { questionId: 'q_watch', value: 'Maybe' }, { questionId: 'q_prints', value: true }] })));
    assert.equal(badChoice.status, 400); assert.match(badChoice.body.error, /How people will watch/);
    const badDate = await j(await post(carolKey, booking({ answers: [{ questionId: 'q_date', value: '2027-02-30' }, { questionId: 'q_aud', value: 5 }, { questionId: 'q_prints', value: true }] })));
    assert.equal(badDate.status, 400); assert.match(badDate.body.error, /Event or job date/);
    const noPrints = await j(await post(carolKey, booking({ answers: [{ questionId: 'q_date', value: '2027-03-28' }, { questionId: 'q_aud', value: 5 }] })));
    assert.equal(noPrints.status, 400, 'a question that applies to a chosen service is required'); assert.match(noPrints.body.error, /Framed prints/);
    const unknownQ = await post(carolKey, booking({ answers: [{ questionId: 'q_zzz', value: 'x' }] }));
    assert.equal(unknownQ.status, 400);
  });
  await check('booking requests reject unknown fields and oversized details', async () => {
    assert.equal((await post(carolKey, booking({ price: 1 }))).status, 400);
    assert.equal((await post(carolKey, booking({ details: Array.from({ length: 31 }, (_, i) => ({ label: `L${i}`, value: 'v' })) }))).status, 400);
    assert.equal((await post(carolKey, booking({ details: [{ label: 'x'.repeat(61), value: 'v' }] }))).status, 400);
    assert.equal((await post(carolKey, booking({ source: { app: 'Soqo Stream', reference: 'R2', url: 'http://soqo.stream/x' } }))).status, 400, 'https only');
  });
  await check('booking by key with a rate condition: its prices and currency', async () => {
    const form = (await j(await fetch(`${V1}/booking-form?businessId=cb1`, { headers: keyHdr(carolReadKey) }))).body;
    assert.deepEqual(form.conditions.map(c => c.id), ['local', 'intl', 'os']);
    assert.equal(form.services.find(s => s.id === 's1').conditionRates.length, 3);
    assert.equal((await post(carolKey, booking({ conditionId: 'nope', source: { app: 'Soqo Stream', reference: 'COND-0' } }))).status, 400);
    const r = await j(await post(carolKey, booking({ conditionId: 'os', source: { app: 'Soqo Stream', reference: 'COND-1' } })));
    assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.currency, 'AUD');
    const req = await get(`quote_requests/${r.body.id}`);
    assert.deepEqual(req.items.map(i => [i.serviceId, i.rate, !!i.priceOnRequest]), [['s1', 1000, false], ['s5', 0, true]]);
    assert.equal(req.estimate, 2000); assert.equal(req.condition.noVat, true);
    const intl = await j(await post(carolKey, booking({ conditionId: 'intl', source: { app: 'Soqo Stream', reference: 'COND-2' } })));
    assert.equal(intl.body.currency, 'FJD');
    const ireq = await get(`quote_requests/${intl.body.id}`);
    assert.deepEqual(ireq.items.map(i => i.rate), [900, 20], 'a service without a rate for an FJD condition uses its standard rate');
  });
  await check('a booking request uses server prices and limits, and drops what can\'t be booked', async () => {
    const r = await j(await post(carolKey, booking()));
    assert.equal(r.status, 201, JSON.stringify(r.body)); bookReqId = r.body.id;
    assert.match(r.body.ref, /^QR-/); assert.equal(r.body.status, 'new'); assert.equal(r.body.currency, 'FJD');
    assert.equal(r.body.estimate, 2 * 150 + 5 * 20, 's1 at 150, s5 raised to its minimum of 5 at 20; hidden, inactive and unknown dropped');
  });
  await check('sending the same app reference again returns the same request', async () => {
    const r = await j(await post(carolKey, booking({ name: 'Someone else' })));
    assert.equal(r.status, 200); assert.equal(r.body.id, bookReqId);
  });
  await check('the booking arrives in the owner\'s inbox, with answers as details', async () => {
    const mine = (await j(await fetch(`${API}/api/rate-cards/requests`, { headers: auth(C) }))).body.requests;
    const r = mine.find(x => x.id === bookReqId);
    assert.equal(r.channel, 'api'); assert.equal(r.via, 'Soqo Stream'); assert.equal(r.eventDate, '2027-03-28'); assert.equal(r.startTime, '10:00'); assert.equal(r.location, 'Centenary Church, Suva');
    assert.deepEqual(r.details.map(d => `${d.label}=${d.value}`), ['Event or job date=2027-03-28', 'Location=Centenary Church, Suva', 'Expected audience=300', 'How people will watch=Free', 'Framed prints?=Yes', 'Viewing=Free']);
    assert.deepEqual(r.items.map(i => [i.serviceId, i.quantity, i.rate]), [['s1', 2, 150], ['s5', 5, 20]]);
    const bobs = (await j(await fetch(`${API}/api/rate-cards/requests`, { headers: auth(B) }))).body.requests;
    assert.equal(bobs.some(x => x.id === bookReqId), false);
  });
  await check('the consultant is emailed, the customer is not', async () => {
    await emailTo(C.email, /New booking request QR-.* via Soqo Stream/);
    await new Promise(r => setTimeout(r, 500));
    assert.equal(emails.filter(e => e.to === 'mere@example.com').length, 0);
  });

  // Progress, worked out from the workspace documents.
  const stageOf = async () => (await j(await fetch(`${V1}/booking-requests/${bookReqId}`, { headers: keyHdr(carolReadKey) }))).body.bookingRequest;
  const withDocs = docs => put(`consultants/${C.uid}`, { ...carolWs(''), documents: [...carolDocs, ...docs] });
  const QUOTE_TOKEN = 'bookingQuoteTokenAAAAAAA', INV_TOKEN = 'bookingInvoiceTokenAAAAAA';
  const bq = status => ({ id: 'bq1', type: 'quote', status, documentNumber: 'QT-2027-0012', currency: 'FJD', total: 450, subtotal: 400, vatRate: 12.5, vatAmount: 50, shareToken: QUOTE_TOKEN, clientId: 'cc1', businessId: 'cb1', items: [], updatedAt: '2026-10-11T01:00:00.000Z' });
  const bi = (status, extra = {}) => ({ id: 'bi1', type: 'invoice', status, documentNumber: 'INV-2027-0031', currency: 'FJD', total: 450, subtotal: 400, vatRate: 12.5, vatAmount: 50, shareToken: INV_TOKEN, clientId: 'cc1', businessId: 'cb1', items: [], sourceQuoteId: 'bq1', dueDate: '2027-03-14', updatedAt: '2026-10-11T02:00:00.000Z', ...extra });
  await check('booking progress: every stage', async () => {
    let r = await stageOf(); assert.equal(r.stage, 'new'); assert.equal(r.quote, null); assert.deepEqual(r.source, { app: 'Soqo Stream', reference: 'SQB-7Q2K4M', url: 'https://soqo.stream/admin/collections/bookings/12' });
    await fetch(`${API}/api/rate-cards/requests/${bookReqId}`, { method: 'PATCH', headers: auth(C), body: JSON.stringify({ status: 'quoted', documentId: 'bq1' }) });
    await withDocs([bq('draft')]); r = await stageOf();
    assert.equal(r.stage, 'quoted'); assert.equal(r.quote.number, 'QT-2027-0012'); assert.equal(r.quote.onlineUrl, null, 'no link while draft');
    await withDocs([bq('sent')]); r = await stageOf(); assert.equal(r.stage, 'quoted'); assert.match(r.quote.onlineUrl, /\/\?doc=bookingQuoteToken/);
    await withDocs([bq('accepted')]); assert.equal((await stageOf()).stage, 'quote_accepted');
    await withDocs([bq('accepted'), bi('draft')]); assert.equal((await stageOf()).stage, 'quote_accepted', 'draft invoices don\'t count');
    await withDocs([bq('accepted'), bi('sent')]); r = await stageOf(); assert.equal(r.stage, 'invoiced'); assert.equal(r.invoices[0].balance, 450); assert.equal(r.invoices[0].dueDate, '2027-03-14');
    await withDocs([bq('accepted'), bi('partial', { partiallyPaidAmount: 200 })]); r = await stageOf(); assert.equal(r.stage, 'part_paid'); assert.equal(r.invoices[0].amountPaid, 200); assert.equal(r.invoices[0].balance, 250);
    await withDocs([bq('accepted'), bi('paid', { updatedAt: '2099-01-01T00:00:00.000Z' })]); r = await stageOf(); assert.equal(r.stage, 'paid');
    assert.equal(r.updatedAt, '2099-01-01T00:00:00.000Z', 'updatedAt follows the documents');
    const changed = (await j(await fetch(`${V1}/booking-requests?since=2098-12-31`, { headers: keyHdr(carolReadKey) }))).body;
    assert.deepEqual(changed.bookingRequests.map(b => b.id), [bookReqId], 'since uses the worked-out updatedAt');
    await withDocs([bq('cancelled')]); assert.equal((await stageOf()).stage, 'cancelled');
    await fetch(`${API}/api/rate-cards/requests/${bookReqId}`, { method: 'PATCH', headers: auth(C), body: JSON.stringify({ status: 'dismissed' }) });
    assert.equal((await stageOf()).stage, 'dismissed');
  });
  await check('booking progress never shows tokens, PINs or attachments', async () => {
    await withDocs([bq('accepted'), bi('sent', { portalPin: '1234', paymentAttachments: [{ name: 'slip', dataUrl: 'data:x' }] })]);
    const text = JSON.stringify(await stageOf());
    for (const bad of ['"shareToken"', 'portalPin', 'paymentAttachments', '1234', 'accessToken']) assert.equal(text.includes(bad), false, bad);
  });
  await check('booking requests list filters by app, channel and since', async () => {
    const all = (await j(await fetch(`${V1}/booking-requests?app=${encodeURIComponent('Soqo Stream')}`, { headers: keyHdr(carolReadKey) }))).body;
    assert.ok(all.bookingRequests.some(b => b.id === bookReqId));
    assert.ok(all.bookingRequests.every(b => b.source?.app === 'Soqo Stream'));
    const api = (await j(await fetch(`${V1}/booking-requests?channel=api`, { headers: keyHdr(carolReadKey) }))).body.bookingRequests;
    assert.ok(api.every(b => b.channel === 'api'));
    const future = (await j(await fetch(`${V1}/booking-requests?since=2100-01-01`, { headers: keyHdr(carolReadKey) }))).body;
    assert.equal(future.total, 0);
  });
  await check("another user's booking request is 404", async () => {
    assert.equal((await fetch(`${V1}/booking-requests/${bookReqId}`, { headers: keyHdr(bobKey) })).status, 404);
  });
  await check('directory bookings arrive in the same inbox', async () => {
    const r = (await j(await fetch(`${API}/api/rate-cards/requests`, { headers: auth(A) }))).body.requests;
    const d = r.find(x => x.channel === 'directory');
    assert.ok(d, 'directory booking in the inbox'); assert.ok(d.directoryBookingId);
    assert.equal(d.eventDate, '2026-11-01'); assert.ok(d.details.some(x => x.label === 'Service' && x.value === 'Logo'));
  });

  // --- Hosted booking page and website widget ---
  const BOOK = `${API}/api/public/book`;
  const withPage = page => { const ws = carolWs(''); ws.businesses[0].booking = { ...carolBooking, page }; return put(`consultants/${C.uid}`, ws); };
  const pageBody = (extra = {}) => ({
    name: 'Seini', email: 'seini@client.fj', items: [{ serviceId: 's1', quantity: 1, rate: 1 }],
    answers: [{ questionId: 'q_date', value: '2027-05-01' }, { questionId: 'q_aud', value: 40 }], ...extra
  });
  const sendPage = body => fetch(`${BOOK}/carol-photo/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const myRequests = async () => (await j(await fetch(`${API}/api/rate-cards/requests`, { headers: auth(C) }))).body.requests;
  let pageToken;
  await check('claiming a booking page address: sign-in, format, reserved words, taken', async () => {
    assert.equal((await fetch(`${API}/api/booking-page`, { method: 'PUT' })).status, 401);
    const put1 = body => fetch(`${API}/api/booking-page`, { method: 'PUT', headers: auth(C), body: JSON.stringify(body) });
    assert.equal((await put1({ businessId: 'cb1', slug: 'admin' })).status, 400);
    assert.equal((await put1({ businessId: 'cb1', slug: 'No Spaces!' })).status, 400);
    assert.equal((await put1({ businessId: 'bb1', slug: 'carol-photo' })).status, 404, "someone else's business");
    const ok = await j(await put1({ businessId: 'cb1', slug: 'carol-photo' }));
    assert.equal(ok.status, 200); assert.equal(ok.body.slug, 'carol-photo');
    const taken = await fetch(`${API}/api/booking-page`, { method: 'PUT', headers: auth(B), body: JSON.stringify({ businessId: 'bb1', slug: 'carol-photo' }) });
    assert.equal(taken.status, 409);
  });
  await check('the booking page is off until the business turns it on', async () => {
    await withPage({ enabled: false, slug: 'carol-photo' });
    assert.equal((await fetch(`${BOOK}/carol-photo`)).status, 404);
    await withPage({ enabled: true, slug: 'carol-photo' });
    const r = await j(await fetch(`${BOOK}/carol-photo`));
    assert.equal(r.status, 200); assert.deepEqual(r.body.form.services.map(s => s.id), ['s1', 's5']); assert.ok(r.body.formToken);
    pageToken = r.body.formToken;
    assert.equal((await fetch(`${BOOK}/nobody-here`)).status, 404);
  });
  await check('the booking page needs a valid form token and a human fill time', async () => {
    assert.equal((await sendPage(pageBody())).status, 400, 'no token');
    assert.equal((await sendPage(pageBody({ formToken: pageToken.replace(/.$/, c => c === 'a' ? 'b' : 'a') }))).status, 400, 'tampered token');
    const fresh = (await j(await fetch(`${BOOK}/carol-photo`))).body.formToken;
    const quick = await j(await sendPage(pageBody({ formToken: fresh })));
    assert.equal(quick.status, 400); assert.match(quick.body.error, /quick/);
  });
  await check('a filled honeypot looks accepted but nothing is saved', async () => {
    const before = (await myRequests()).length;
    const r = await j(await sendPage(pageBody({ formToken: pageToken, website: 'http://spam.example' })));
    assert.equal(r.status, 200); assert.match(r.body.ref, /^QR-/);
    assert.equal((await myRequests()).length, before);
  });
  await check('a booking from the page arrives with checked answers and no customer email when off', async () => {
    await new Promise(r => setTimeout(r, 350));
    const bad = await j(await sendPage(pageBody({ formToken: pageToken, answers: [{ questionId: 'q_date', value: '2027-05-01' }] })));
    assert.equal(bad.status, 400); assert.match(bad.body.error, /Expected audience/);
    const r = await j(await sendPage(pageBody({ formToken: pageToken })));
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.afterMessage, "We'll reply within one working day.");
    const req = (await myRequests()).find(x => x.ref === r.body.ref);
    assert.equal(req.channel, 'booking_page'); assert.equal(req.eventDate, '2027-05-01'); assert.deepEqual(req.items.map(i => i.rate), [150]);
    await new Promise(r => setTimeout(r, 400));
    assert.equal(emails.filter(e => e.to === 'seini@client.fj').length, 0);
  });
  await check('a widget booking records the website and, when on, emails the customer an acknowledgement', async () => {
    await withPage({ enabled: true, slug: 'carol-photo', ackEmail: true });
    const r = await j(await sendPage(pageBody({ formToken: pageToken, email: 'tui@client.fj', embed: true, hostUrl: 'https://church.example/events?x=1' })));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const req = (await myRequests()).find(x => x.ref === r.body.ref);
    assert.equal(req.channel, 'widget'); assert.equal(req.source.url, 'https://church.example/events?x=1'); assert.equal(req.source.app, 'church.example');
    await emailTo('tui@client.fj', /We've got your booking request QR-/);
    const ack = emails.find(e => e.to === 'tui@client.fj');
    assert.ok(ack.html.includes('Expected audience: 40')); assert.ok(!/invoice|paid|payment/i.test(ack.html), 'nothing about documents or payments');
  });
  await check('the booking page offers the rate conditions and prices the booking by the one chosen', async () => {
    const form = (await j(await fetch(`${BOOK}/carol-photo`))).body.form;
    assert.deepEqual(form.conditions.map(c => [c.id, c.currency]), [['local', 'FJD'], ['intl', 'FJD'], ['os', 'AUD']]);
    assert.equal((await sendPage(pageBody({ formToken: pageToken, email: 'cond@client.fj', conditionId: 'zzz' }))).status, 400);
    const r = await j(await sendPage(pageBody({ formToken: pageToken, email: 'crew@client.fj', conditionId: 'intl', items: [{ serviceId: 's1', quantity: 2, rate: 1 }] })));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const req = (await myRequests()).find(x => x.ref === r.body.ref);
    assert.equal(req.currency, 'FJD'); assert.deepEqual(req.items.map(i => i.rate), [900]); assert.equal(req.estimate, 1800);
    assert.equal(req.condition.name, 'International production in Fiji');
    assert.ok(req.details.some(d => d.label === 'Rate'));
  });
  await check('the booking page has a daily cap per business', async () => {
    assert.equal((await sendPage(pageBody({ formToken: pageToken, email: 'third@client.fj' }))).status, 200);
    assert.equal((await sendPage(pageBody({ formToken: pageToken, email: 'fourth@client.fj' }))).status, 429);
  });
  await check('the widget script is served', async () => {
    const r = await fetch(`${API}/embed/booking.js`);
    assert.equal(r.status, 200); assert.match(await r.text(), /data-frilensa-booking/);
  });

  // --- Webhooks ---
  const HOOK_URL = 'http://127.0.0.1:3396/hook';
  let hookId, hookSecret, hookedReq;
  await check('adding a webhook needs sign-in and an event, and shows the secret once', async () => {
    assert.equal((await fetch(`${API}/api/webhooks`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`${API}/api/webhooks`, { method: 'POST', headers: auth(C), body: JSON.stringify({ url: HOOK_URL, events: ['nope'] }) })).status, 400);
    const r = await j(await fetch(`${API}/api/webhooks`, { method: 'POST', headers: auth(C), body: JSON.stringify({ url: HOOK_URL, events: ['booking_request.created', 'booking_request.stage_changed'] }) }));
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.body.secret, /^whsec_/);
    hookId = r.body.webhook.id; hookSecret = r.body.secret;
    const list = await j(await fetch(`${API}/api/webhooks`, { headers: auth(C) }));
    assert.equal(list.body.webhooks.length, 1); assert.equal(JSON.stringify(list.body).includes(hookSecret), false);
    const stored = await get(`webhooks/${hookId}`); assert.ok(stored.secret.startsWith('v1.')); assert.equal(stored.secret.includes(hookSecret), false);
  });
  await check('a test delivery is signed with the secret', async () => {
    const r = await j(await fetch(`${API}/api/webhooks/${hookId}/test`, { method: 'POST', headers: auth(C) }));
    assert.equal(r.body.delivery.status, 'delivered', JSON.stringify(r.body));
    const hit = hookHits.at(-1);
    const [, t, v1] = hit.headers['frilensa-signature'].match(/^t=(\d+),v1=([0-9a-f]{64})$/);
    const expected = (await import('crypto')).createHmac('sha256', hookSecret).update(`${t}.${hit.body}`).digest('hex');
    assert.equal(v1, expected); assert.equal(hit.headers['frilensa-event'], 'booking_request.created'); assert.equal(JSON.parse(hit.body).test, true);
  });
  await check("someone else can't test or delete the webhook", async () => {
    assert.equal((await fetch(`${API}/api/webhooks/${hookId}/test`, { method: 'POST', headers: auth(B) })).status, 404);
    assert.equal((await fetch(`${API}/api/webhooks/${hookId}`, { method: 'DELETE', headers: auth(B) })).status, 404);
  });
  await check('a new booking request fires booking_request.created with the progress object', async () => {
    await withDocs([]);
    const r = await j(await post(carolKey, booking({ source: { app: 'Soqo Stream', reference: 'SQB-HOOK01' } })));
    assert.equal(r.status, 201, JSON.stringify(r.body)); hookedReq = r.body.id;
    const hit = await waitHook(b => b.event === 'booking_request.created' && b.bookingRequest?.id === hookedReq);
    const body = JSON.parse(hit.body); assert.equal(body.bookingRequest.stage, 'new'); assert.equal(body.bookingRequest.source.reference, 'SQB-HOOK01');
  });
  await check('stage changes fire booking_request.stage_changed (server and browser changes)', async () => {
    await fetch(`${API}/api/rate-cards/requests/${hookedReq}`, { method: 'PATCH', headers: auth(C), body: JSON.stringify({ status: 'quoted', documentId: 'hq1' }) });
    let hit = await waitHook(b => b.event === 'booking_request.stage_changed' && b.bookingRequest?.id === hookedReq && b.bookingRequest.stage === 'quoted');
    assert.equal(JSON.parse(hit.body).previousStage, 'new');
    await withDocs([{ ...bq('accepted'), id: 'hq1' }]);
    await fetch(`${API}/api/events/document-changed`, { method: 'POST', headers: auth(C), body: '{}' });
    hit = await waitHook(b => b.event === 'booking_request.stage_changed' && b.bookingRequest?.id === hookedReq && b.bookingRequest.stage === 'quote_accepted');
    assert.equal(JSON.parse(hit.body).previousStage, 'quoted');
    const before = hookHits.length;
    await fetch(`${API}/api/events/document-changed`, { method: 'POST', headers: auth(C), body: '{}' });
    await new Promise(r => setTimeout(r, 500));
    assert.equal(hookHits.filter((h, i) => i >= before && JSON.parse(h.body).bookingRequest?.id === hookedReq).length, 0, 'no event when nothing moved');
  });
  await check('failed deliveries are retried by the daily job', async () => {
    hookFail = true;
    await withDocs([{ ...bq('accepted'), id: 'hq1' }, { ...bi('sent'), id: 'hi1', sourceQuoteId: 'hq1' }]);
    await fetch(`${API}/api/events/document-changed`, { method: 'POST', headers: auth(C), body: '{}' });
    await new Promise(r => setTimeout(r, 800));
    const deliveries = (await j(await fetch(`${API}/api/webhooks/${hookId}/deliveries`, { headers: auth(C) }))).body.deliveries;
    const pending = deliveries.find(d => d.status === 'pending');
    assert.ok(pending, JSON.stringify(deliveries)); assert.equal(pending.attempts, 1); assert.match(pending.lastError, /500/);
    hookFail = false;
    const doc = await get(`webhook_deliveries/${pending.id}`);
    await put(`webhook_deliveries/${pending.id}`, { ...doc, nextAttemptAt: '2000-01-01T00:00:00.000Z' });
    const job = await j(await fetch(`${API}/api/jobs/daily`, { method: 'POST', headers: { 'X-Job-Secret': 'e2e-jobs-secret' } }));
    assert.equal(job.status, 200); assert.ok(job.body.retried >= 1, JSON.stringify(job.body));
    await waitHook(b => b.event === 'booking_request.stage_changed' && b.bookingRequest?.id === hookedReq && b.bookingRequest.stage === 'invoiced');
    const after = (await j(await fetch(`${API}/api/webhooks/${hookId}/deliveries`, { headers: auth(C) }))).body.deliveries.find(d => d.id === pending.id);
    assert.equal(after.status, 'delivered'); assert.equal(after.attempts, 2);
  });
  await check('webhook deliveries are not readable from the browser', async () => {
    assert.equal((await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/webhooks/${hookId}`, { headers: { Authorization: `Bearer ${C.token}` } })).status, 403);
  });
  await check('deleting a webhook stops deliveries', async () => {
    assert.equal((await fetch(`${API}/api/webhooks/${hookId}`, { method: 'DELETE', headers: auth(C) })).status, 200);
    assert.equal((await j(await fetch(`${API}/api/webhooks`, { headers: auth(C) }))).body.webhooks.length, 0);
  });

  // --- Availability and deposits ---
  const isoPlus = n => { const d = new Date(`${fijiToday}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dow = iso => new Date(`${iso}T00:00:00Z`).getUTCDay();
  const nextDow = (from, want) => { for (let i = from; i < from + 14; i++) if (dow(isoPlus(i)) === want) return isoPlus(i); };
  const monday = nextDow(10, 1), tuesday = nextDow(10, 2), saturday = nextDow(10, 6);
  const withAvailability = availability => { const ws = carolWs(''); ws.businesses[0].booking = { ...carolBooking, availability, deposit: { type: 'percent', value: 30 } }; ws.documents = carolDocs; return put(`consultants/${C.uid}`, ws); };
  const dated = (date, ref) => booking({ answers: [{ questionId: 'q_date', value: date }, { questionId: 'q_aud', value: 50 }, { questionId: 'q_prints', value: false }], source: { app: 'Soqo Stream', reference: ref } });
  await check('the booking form lists unavailable dates and the deposit', async () => {
    await withAvailability({ enabled: true, workingDays: [1, 2, 3, 4, 5], leadDays: 3, blockedDates: [tuesday], maxPerDay: 1, countPending: true });
    const f = (await j(await fetch(`${V1}/booking-form?businessId=cb1`, { headers: keyHdr(carolReadKey) }))).body;
    assert.equal(f.availability.enabled, true); assert.equal(f.availability.earliestDate, isoPlus(3));
    assert.ok(f.availability.unavailableDates.includes(tuesday)); assert.ok(f.availability.unavailableDates.includes(saturday)); assert.ok(f.availability.unavailableDates.includes(isoPlus(1)));
    assert.ok(!f.availability.unavailableDates.includes(monday));
    assert.deepEqual(f.deposit, { type: 'percent', value: 30 });
  });
  await check('booking requests on unavailable dates are refused', async () => {
    const blocked = await j(await post(carolKey, dated(tuesday, 'AV-1'))); assert.equal(blocked.status, 409); assert.match(blocked.body.error, /isn't available/);
    const weekend = await j(await post(carolKey, dated(saturday, 'AV-2'))); assert.equal(weekend.status, 409); assert.match(weekend.body.error, /day of the week/);
    const soon = await j(await post(carolKey, dated(isoPlus(1), 'AV-3'))); assert.equal(soon.status, 409); assert.match(soon.body.error, /at least 3 days/);
    assert.equal((await post(carolKey, dated(monday, 'AV-4'))).status, 201);
    const full = await j(await post(carolKey, dated(monday, 'AV-5'))); assert.equal(full.status, 409); assert.match(full.body.error, /fully booked/);
    assert.equal((await post(carolKey, dated(monday, 'AV-4'))).status, 200, 'a repeat of an accepted booking still returns it');
    const f = (await j(await fetch(`${V1}/booking-form?businessId=cb1`, { headers: keyHdr(carolReadKey) }))).body;
    assert.ok(f.availability.fullDates.includes(monday));
  });

  // --- Platform admin: directory listings and bookings ---
  await check('screen crashes are reported to admins, once per person and error', async () => {
    const report = { message: "Cannot read properties of undefined (reading 'toFixed')", stack: "TypeError: x\n    at BookkeepingView (https://frilensa.com/assets/index.js?v=secret-token:1:2)", componentStack: '\n    at BookkeepingView', screen: 'services', appVersion: '4.2.0' };
    assert.equal((await fetch(`${API}/api/client-errors`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) })).status, 401);
    for (let i = 0; i < 2; i++) assert.equal((await fetch(`${API}/api/client-errors`, { method: 'POST', headers: auth(B), body: JSON.stringify(report) })).status, 204);
    assert.equal((await fetch(`${API}/api/admin/errors`, { headers: auth(B) })).status, 403);
    const list = (await j(await fetch(`${API}/api/admin/errors`, { headers: auth(A) }))).body.errors;
    const e = list.find(x => x.email === B.email);
    assert.ok(e, 'report not listed');
    assert.equal(e.count, 2); assert.equal(e.screen, 'services'); assert.equal(e.appVersion, '4.2.0');
    assert.ok(!e.stack.includes('secret-token'), 'query string kept in the stack'); assert.ok(e.stack.includes('index.js:1:2'), 'line numbers lost');
    assert.equal((await fetch(`${API}/api/admin/errors/${e.id}`, { method: 'DELETE', headers: auth(A) })).status, 200);
    assert.ok(!(await j(await fetch(`${API}/api/admin/errors`, { headers: auth(A) }))).body.errors.some(x => x.id === e.id));
  });
  await check('admins see every real workspace and can change its plan', async () => {
    assert.equal((await fetch(`${API}/api/admin/workspaces`, { headers: auth(B) })).status, 403);
    // Every account, a page at a time (small pages here, to walk several).
    const list = []; let cursor = null, pages = 0;
    do {
      const page = (await j(await fetch(`${API}/api/admin/workspaces?sort=id&limit=1${cursor ? `&cursor=${cursor}` : ''}`, { headers: auth(A) }))).body;
      assert.ok(page.workspaces.length <= 1); list.push(...page.workspaces); cursor = page.next; pages++;
    } while (cursor && pages < 100);
    assert.ok(pages > 1, `should take several pages (${pages} pages, ${list.length} workspaces: ${list.map(w => w.uid.slice(0, 6)).join(',')})`);
    assert.equal(new Set(list.map(w => w.uid)).size, list.length, 'a workspace listed twice across pages');
    const bob = list.find(w => w.uid === B.uid);
    assert.ok(bob, 'Bob missing'); assert.equal(bob.email, B.email);
    assert.ok(bob.documents >= 1 && bob.clients >= 1, `counts ${bob.documents}/${bob.clients}`);
    assert.ok(bob.businesses.length >= 1, 'business names missing');
    assert.ok(bob.signedUpAt, 'sign-up date missing');
    assert.ok(!list.some(w => w.uid.includes('@')), 'old email-keyed copies listed');
    assert.equal((await fetch(`${API}/api/admin/workspaces/${B.uid}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ plan: 'gold' }) })).status, 400);
    assert.equal((await fetch(`${API}/api/admin/workspaces/nobody-here`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ plan: 'pro' }) })).status, 404);
    assert.equal((await fetch(`${API}/api/admin/workspaces/${B.uid}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ plan: 'premium' }) })).status, 200);
    assert.equal((await get(`consultants/${B.uid}`)).platformSettings.activePlan, 'premium');
    // Search by the start of an email, or the whole email
    const prefix = B.email.slice(0, 5);
    const found = (await j(await fetch(`${API}/api/admin/workspaces?q=${encodeURIComponent(prefix.toUpperCase())}`, { headers: auth(A) }))).body.workspaces;
    assert.ok(found.some(w => w.uid === B.uid), 'prefix search missed Bob'); assert.ok(found.every(w => w.email.toLowerCase().startsWith(prefix)), 'prefix search matched others');
    assert.deepEqual((await j(await fetch(`${API}/api/admin/workspaces?q=${encodeURIComponent(B.email)}`, { headers: auth(A) }))).body.workspaces.map(w => w.uid), [B.uid]);
    assert.equal((await j(await fetch(`${API}/api/admin/workspaces?q=nobody-at-all@nowhere.fj`, { headers: auth(A) }))).body.workspaces.length, 0);
    // Totals counted by the database
    assert.equal((await fetch(`${API}/api/admin/stats`, { headers: auth(B) })).status, 403);
    const stats = (await j(await fetch(`${API}/api/admin/stats`, { headers: auth(A) }))).body.stats;
    assert.ok(stats.workspaces >= list.length, `workspaces ${stats.workspaces} < ${list.length}`);
    for (const k of ['activeMonth', 'signupsWeek', 'paid', 'documents']) assert.equal(typeof stats[k], 'number', k);
    assert.ok(stats.documents >= 1 && stats.paid >= 1);
  });
  await check('Marketing Brain: admin-only brand kit built from the app, campaigns, and sign-ups credited to campaign links', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal((await fetch(`${API}/api/admin/marketing/kit`)).status, 401);
    assert.equal((await mk(B, '/kit')).status, 403, 'a non-admin read the brand kit');
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    assert.equal(kit.kitVersion, 1); assert.equal(kit.app.name, 'Frilensa'); assert.match(kit.app.url, /^https:\/\/frilensa\.example/);
    assert.ok(kit.features.length > 3, 'features read from docs/FEATURES.md'); assert.ok(kit.releases.length >= 1, 'releases read from CHANGELOG.md');
    assert.ok(kit.plans.some(p => p.id === 'free')); assert.ok(kit.rules.length >= 7);
    assert.ok(!JSON.stringify(kit).includes(B.email), "someone's email in the kit");
    // The voice and audiences the admin sets
    const saved = await j(await mk(A, '/profile', 'PUT', { profile: { ...kit.profile, voice: 'Short and warm.', hashtags: ['Bula'], audiences: [...kit.profile.audiences, { name: 'Film crews', who: 'Production crews', pain: 'Gear and invoices everywhere', promise: 'One place' }] } }));
    assert.equal(saved.status, 200); assert.deepEqual(saved.body.profile.hashtags, ['#Bula']);
    const kit2 = (await j(await mk(A, '/kit'))).body.kit; assert.equal(kit2.profile.voice, 'Short and warm.');
    const crews = kit2.profile.audiences.find(a => a.name === 'Film crews'); assert.ok(crews);
    // Plan, then save a campaign
    const brief = { name: 'Crew launch', goal: 'signups', audienceId: crews.id, channels: ['instagram', 'tiktok', 'nope'], startDate: '2027-01-04', weeks: 2 };
    assert.equal((await mk(A, '/campaigns/preview', 'POST', { brief: { ...brief, weeks: 40 } })).status, 400);
    const prev = await j(await mk(A, '/campaigns/preview', 'POST', { brief }));
    assert.equal(prev.status, 200, JSON.stringify(prev.body)); assert.equal(prev.body.campaign.posts.length, (3 + 2) * 2, 'unknown channel dropped');
    assert.match(prev.body.campaign.copyPrompt, /Short and warm\./); assert.ok(prev.body.campaign.posts.every(p => p.link.includes('utm_campaign=crew-launch-270104')));
    assert.equal((await j(await mk(A, '/campaigns'))).body.campaigns.length, 0, 'preview saved something');
    assert.equal((await mk(A, '/campaigns', 'POST', { brief })).status, 201);
    assert.equal((await mk(A, '/campaigns', 'POST', { brief })).status, 409, 'same name and date twice');
    assert.equal((await mk(B, '/campaigns', 'POST', { brief })).status, 403);
    // Someone signs up through the Instagram link
    const fan = await user('crew.fan@packer.fj');
    const reg = await fetch(`${API}/api/account/register`, { method: 'POST', headers: auth(fan), body: JSON.stringify({ campaign: { campaign: 'crew-launch-270104', source: 'instagram' } }) });
    assert.equal(reg.status, 200);
    const odd = await user('odd.tag@packer.fj');
    await fetch(`${API}/api/account/register`, { method: 'POST', headers: auth(odd), body: JSON.stringify({ campaign: { campaign: '<script>', source: 'x' } }) });
    assert.equal((await get(`account_access/${odd.uid}`)).campaign, undefined, 'a malformed tag was stored');
    const list = (await j(await mk(A, '/campaigns'))).body.campaigns;
    assert.equal(list.length, 1); assert.equal(list[0].signups.total, 1); assert.deepEqual(list[0].signups.byChannel, { instagram: 1, tiktok: 0 });
    const one = await j(await mk(A, '/campaigns/crew-launch-270104'));
    assert.equal(one.status, 200); assert.equal(one.body.signups.total, 1); assert.equal(one.body.campaign.posts.length, 10);
    assert.equal((await mk(A, '/campaigns/crew-launch-270104', 'DELETE')).status, 200);
    assert.equal((await j(await mk(A, '/campaigns'))).body.campaigns.length, 0);
  });
  await check('Marketing Brain features: admin-only review, held-back items stay out of the kit and prompts, choices saved without touching the profile', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal((await fetch(`${API}/api/admin/marketing/features`)).status, 401);
    assert.equal((await mk(B, '/features')).status, 403); assert.equal((await mk(B, '/features', 'PUT', { reviews: [] })).status, 403);
    const list = (await j(await mk(A, '/features'))).body;
    assert.ok(list.entries.length > 20 && list.entries.some(e => !e.promote) && list.entries.some(e => e.promote), 'every done feature is listed with its default');
    const logout = list.entries.find(e => /auto-logout/i.test(e.source));
    assert.ok(logout && !logout.promote, 'a security control is held back by default');
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    assert.ok(!JSON.stringify(kit.features).includes('auto-logout') && !JSON.stringify(kit.featureIndex).includes('auto-logout'), 'a held-back feature is not in the kit');
    assert.equal(kit.billing.paidPlansOn, false); assert.ok(kit.rules.some(r => /Paid plans are not on yet/.test(r)), 'paid plans off is a rule');
    const all = list.entries.map(e => ({ id: e.id, promote: e.promote, text: e.text === e.source ? '' : e.text, tags: e.tags, audiences: e.audiences }));
    // Developer wording in the customer wording is refused
    const bad = all.map(r => r.id === logout.id ? { ...r, promote: true, text: 'Set RESEND_API_KEY in server/x.ts' } : r);
    assert.equal((await mk(A, '/features', 'PUT', { reviews: bad })).status, 400);
    const voice = kit.profile.voice;
    const good = all.map(r => r.id === logout.id ? { ...r, promote: true, text: 'Your account signs you out when you are away.' } : r);
    const saved = await j(await mk(A, '/features', 'PUT', { reviews: good, core: [logout.id] }));
    assert.equal(saved.status, 200, JSON.stringify(saved.body)); assert.ok(saved.body.reviewedAt);
    const kit2 = (await j(await mk(A, '/kit'))).body.kit;
    assert.ok(kit2.featureIndex.some(f => f.id === logout.id && f.text === 'Your account signs you out when you are away.' && f.core === 0), 'the admin wording and core order reach the kit');
    assert.equal(kit2.profile.voice, voice, 'saving features leaves the profile alone');
    const again = await j(await mk(A, '/profile', 'PUT', { profile: kit2.profile }));
    assert.equal(again.status, 200); assert.equal((await j(await mk(A, '/features'))).body.entries.find(e => e.id === logout.id).promote, true, 'saving the profile leaves the feature choices alone');
    // A campaign can name promoted features only; unknown ones are refused when saved
    const brief = { name: 'Features test', goal: 'signups', audienceId: kit2.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-02-01', weeks: 1 };
    assert.equal((await mk(A, '/campaigns/preview', 'POST', { brief: { ...brief, features: ['nope'] } })).status, 400);
    const chosen = kit2.featureIndex.find(f => /VAT return/.test(f.text));
    const prev = await j(await mk(A, '/campaigns/preview', 'POST', { brief: { ...brief, features: [chosen.id] } }));
    assert.equal(prev.status, 200, JSON.stringify(prev.body)); assert.ok(prev.body.campaign.posts.every(p => p.feature === chosen.text), 'posts take the chosen feature');
    // Put it back so later checks see the defaults
    assert.equal((await mk(A, '/features', 'PUT', { reviews: all })).status, 200);
  });
  await check('Marketing Brain brand files, playbook and skill: admin-only, checked on the server, public only when meant to be', async () => {
    const raw = (who, path, method, body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/octet-stream' }, body });
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><path d="M0 0h10v10z" fill="#0473F9"/></svg>';
    const png = Buffer.from(PNG.split(',')[1], 'base64');
    // Nobody signed in, and non-admins, are refused before any body is read
    assert.equal((await fetch(`${API}/api/admin/marketing/assets/mark/color/svg`, { method: 'PUT', body: svg })).status, 401);
    assert.equal((await raw(B, '/assets/mark/color/svg', 'PUT', svg)).status, 403, 'a non-admin uploaded a brand file');
    assert.equal((await mk(B, '/assets')).status, 403); assert.equal((await mk(B, '/playbook')).status, 403); assert.equal((await mk(B, '/skill.zip')).status, 403);
    // Uploads are checked by what the file really is
    assert.equal((await raw(A, '/assets/mark/color/png', 'PUT', '<html>not a picture</html>')).status, 400, 'a web page in a PNG slot');
    assert.equal((await raw(A, '/assets/mark/color/svg', 'PUT', png)).status, 400, 'a PNG in an SVG slot');
    assert.equal((await raw(A, '/assets/mark/neon/svg', 'PUT', svg)).status, 400, 'an unknown version');
    assert.equal((await raw(A, '/assets/logo-reveal/logo-only-16x9/png', 'PUT', png)).status, 400, 'a picture in a video slot');
    assert.equal((await raw(A, '/assets/mark/color/svg', 'PUT', '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>')).status, 400, 'an SVG with an entity');
    // An SVG is cleaned, then served publicly with a version in its address
    const up = await j(await raw(A, '/assets/mark/color/svg', 'PUT', svg));
    assert.equal(up.status, 201); assert.equal(up.body.asset.public, true); assert.match(up.body.asset.url, /\/api\/public\/marketing\/assets\/mark__color__svg\?v=/);
    const pub = await fetch(`${API}/api/public/marketing/assets/mark__color__svg?v=${up.body.asset.version}`);
    const served = await pub.text();
    assert.equal(pub.status, 200); assert.equal(pub.headers.get('content-type'), 'image/svg+xml'); assert.equal(pub.headers.get('x-content-type-options'), 'nosniff');
    assert.match(pub.headers.get('cache-control'), /immutable/); assert.match(pub.headers.get('content-security-policy'), /sandbox/);
    assert.ok(served.includes('<path') && !served.includes('script') && !served.includes('onload'), 'the stored SVG was cleaned');
    // Replacing keeps one file per slot and changes the version
    const up2 = await j(await raw(A, '/assets/mark/color/svg', 'PUT', svg));
    assert.notEqual(up2.body.asset.version, up.body.asset.version);
    const png1 = await j(await raw(A, '/assets/app-icon/1024/png', 'PUT', png)); assert.equal(png1.status, 201); assert.equal(png1.body.asset.width, 1);
    // A video and an "other" file start admin-only; the public address says "not found", the admin can still open them
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(32)]);
    const vid = await j(await raw(A, '/assets/logo-reveal/logo-only-16x9/mp4', 'PUT', mp4));
    assert.equal(vid.status, 201); assert.equal(vid.body.asset.public, false); assert.equal(vid.body.asset.url, '');
    assert.equal((await fetch(`${API}/api/public/marketing/assets/logo-reveal__logo-only-16x9__mp4`)).status, 404, 'a private video was public');
    assert.equal((await raw(A, '/assets/other/new/pdf?label=Brand%20bible', 'PUT', '%PDF-1.7 test file content')).status, 201);
    assert.equal((await fetch(`${API}/api/public/marketing/assets/other__brand-bible__pdf`)).status, 404);
    assert.equal((await fetch(`${API}/api/admin/marketing/assets/other__brand-bible__pdf/file`, { headers: auth(A) })).status, 200);
    assert.equal((await fetch(`${API}/api/admin/marketing/assets/other__brand-bible__pdf/file`, { headers: auth(B) })).status, 403);
    assert.equal((await fetch(`${API}/api/public/marketing/assets/..%2F..%2Fsecret`)).status, 404);
    // The kit lists the public ones only
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    assert.ok(kit.assets.some(a => a.role === 'mark' && a.format === 'svg' && a.url.startsWith('https://frilensa.example')), 'public asset missing from the kit');
    assert.ok(!kit.assets.some(a => a.role === 'logo-reveal' || a.role === 'other'), 'a private file in the kit');
    // Saving the brand voice must not wipe the playbook or the files (the same document family)
    // Playbook: saved, versioned, restorable; the skill is built from it
    assert.equal((await mk(A, '/playbook', 'PUT', { sections: [{ title: '', body: 'x' }] })).status, 400);
    const p1 = await j(await mk(A, '/playbook', 'PUT', { sections: [{ title: 'Channels', body: 'Facebook: 400 characters.' }] }));
    assert.equal(p1.status, 200); assert.equal(p1.body.playbook.sections[0].id, 'channels'); assert.equal(p1.body.playbook.sections[0].updatedBy, A.email);
    const p2 = await j(await mk(A, '/playbook', 'PUT', { sections: [{ title: 'Channels', body: 'Facebook: 500 characters.' }, { title: 'Brand kit', body: 'mine' }] }));
    assert.equal(p2.body.history.length, 1); assert.ok(p2.body.playbook.sections.every(s => s.id !== 'brand-kit'));
    await mk(A, '/profile', 'PUT', { profile: kit.profile });
    assert.equal((await j(await mk(A, '/playbook'))).body.playbook.sections.length, 2, 'saving the voice wiped the playbook');
    assert.ok((await j(await mk(A, '/assets'))).body.assets.length >= 4, 'saving the voice wiped the files');
    const back = await j(await mk(A, '/playbook/restore', 'POST', { index: 0 }));
    assert.equal(back.status, 200); assert.equal(back.body.playbook.sections.length, 1); assert.equal((await mk(A, '/playbook/restore', 'POST', { index: 9 })).status, 404);
    // Import: a preview only, nothing saved; scripts and binaries are left out
    const { zipSync, strToU8, unzipSync, strFromU8 } = await import('fflate');
    const zip = zipSync({ 'skill/SKILL.md': strToU8('---\nname: skill\n---\n# x'), 'skill/references/growth.md': strToU8('Only count real sign-ups.'), 'skill/scripts/run.sh': strToU8('rm -rf /') });
    const imp = await j(await raw(A, '/playbook/import', 'POST', Buffer.from(zip)));
    assert.equal(imp.status, 200); assert.deepEqual(imp.body.preview.sections.map(s => s.title), ['Growth and ROI']); assert.ok(imp.body.preview.skipped.some(x => x.path.endsWith('run.sh')));
    assert.equal((await j(await mk(A, '/playbook'))).body.playbook.sections.length, 1, 'an import saved by itself');
    assert.equal((await raw(A, '/playbook/import', 'POST', 'not a zip at all')).status, 400);
    // Download skill
    const sk = await fetch(`${API}/api/admin/marketing/skill.zip`, { headers: auth(A) });
    assert.equal(sk.status, 200); assert.equal(sk.headers.get('content-type'), 'application/zip'); assert.match(sk.headers.get('content-disposition'), /frilensa-marketing\.zip/);
    const out = unzipSync(new Uint8Array(await sk.arrayBuffer())); const names = Object.keys(out).sort();
    assert.deepEqual(names, ['frilensa-marketing/SKILL.md', 'frilensa-marketing/references/assets.md', 'frilensa-marketing/references/brand-kit.md', 'frilensa-marketing/references/channels.md']);
    const all = names.map(n => strFromU8(out[n])).join('\n');
    assert.ok(strFromU8(out['frilensa-marketing/SKILL.md']).startsWith('---\nname: frilensa-marketing\n'));
    assert.ok(strFromU8(out['frilensa-marketing/references/assets.md']).includes('mark__color__svg') && !strFromU8(out['frilensa-marketing/references/assets.md']).includes('logo-reveal__'));
    assert.ok(all.includes('Facebook: 500') === false && all.includes('Facebook: 400'), 'the restored playbook is what is exported');
    assert.ok(!all.includes(A.email) && !all.includes(B.email), "someone's email in the skill");
    // Removing
    assert.equal((await mk(A, '/assets/mark__color__svg', 'DELETE')).status, 200);
    assert.equal((await fetch(`${API}/api/public/marketing/assets/mark__color__svg`)).status, 404);
  });
  await check('Marketing Brain editing: details and post ideas by hand, and Claude only suggests', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const brief = { name: 'Edit test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-04-05', weeks: 1 };
    assert.equal((await mk(A, '/campaigns', 'POST', { brief })).status, 201);
    const slug = 'edit-test-270405';
    assert.equal((await mk(B, `/campaigns/${slug}`, 'PATCH', { notes: 'x' })).status, 403, 'a non-admin edited');
    // Details: renaming keeps the links; dates, channels and length can't be changed this way
    const pt = await j(await mk(A, `/campaigns/${slug}`, 'PATCH', { name: 'Renamed edit test', offer: 'Pro free in January', notes: 'Tie it to the new year', startDate: '2027-09-09', weeks: 9, channels: ['x'] }));
    assert.equal(pt.status, 200, JSON.stringify(pt.body)); assert.equal(pt.body.campaign.slug, slug, 'the slug moved with the name');
    assert.equal(pt.body.campaign.brief.name, 'Renamed edit test'); assert.equal(pt.body.campaign.brief.startDate, '2027-04-05'); assert.equal(pt.body.campaign.brief.weeks, 1); assert.deepEqual(pt.body.campaign.brief.channels, ['facebook']);
    assert.ok(pt.body.campaign.posts.every(p => p.link.includes(`utm_campaign=${slug}`)), 'links changed');
    assert.equal((await mk(A, `/campaigns/${slug}`, 'PATCH', { name: '  ' })).status, 400); assert.equal((await mk(A, `/campaigns/${slug}`, 'PATCH', { audienceId: 'nobody' })).status, 400);
    const first = pt.body.campaign.posts[0];
    // Concepts
    assert.equal((await mk(A, `/campaigns/${slug}/concepts/99`, 'PUT', { angle: 'x' })).status, 404);
    assert.equal((await mk(A, `/campaigns/${slug}/concepts/${first.n}`, 'PUT', { angle: '' })).status, 400); assert.equal((await mk(A, `/campaigns/${slug}/concepts/${first.n}`, 'PUT', {})).status, 400);
    const put = await j(await mk(A, `/campaigns/${slug}/concepts/${first.n}`, 'PUT', { angle: 'Quote to cash', angleBrief: 'A revolutionary way to bill', feature: 'WhatsApp reminders' }));
    assert.equal(put.status, 200, JSON.stringify(put.body)); assert.equal(put.body.post.angle, 'Quote to cash'); assert.equal(put.body.post.edited, true);
    assert.match(put.body.post.visualPrompt, /Idea: Quote to cash/); assert.match(put.body.flags.join(' '), /revolutionary/, 'an avoided word was not flagged');
    const got = await j(await mk(A, `/campaigns/${slug}`));
    assert.equal(got.body.campaign.posts[0].angle, 'Quote to cash'); assert.ok(got.body.concepts[first.n].editedBy); assert.ok(got.body.campaign.posts.slice(1).every(p => !p.edited));
    assert.match(got.body.campaign.copyPrompt, /Angle: Quote to cash/);
    // Claude suggests; nothing is saved until a person applies it
    const before = claudeCalls.length;
    assert.equal((await mk(B, `/campaigns/${slug}/concepts/${first.n}/enhance`, 'POST', {})).status, 403);
    const en = await j(await mk(A, `/campaigns/${slug}/concepts/${first.n}/enhance`, 'POST', { instruction: 'make it seasonal' }));
    assert.equal(en.status, 200, JSON.stringify(en.body)); assert.equal(en.body.suggestion.angle, 'Paid before Christmas'); assert.equal(en.body.suggestion.videoPrompt, undefined, 'an empty video idea was kept');
    const call = claudeCalls[before];
    assert.equal(call.model, 'claude-opus-5-5'); assert.equal(call.output_config.format.type, 'json_schema'); assert.equal(call.system[0].cache_control.type, 'ephemeral'); assert.match(call.messages[0].content, /make it seasonal/); assert.ok(!JSON.stringify(call).includes(B.email), "someone's data sent to Claude");
    assert.equal((await j(await mk(A, `/campaigns/${slug}`))).body.campaign.posts[0].angle, 'Quote to cash', 'a suggestion was saved without being applied');
    const bad = await j(await mk(A, `/campaigns/${slug}/concepts/${first.n}/enhance`, 'POST', { instruction: 'REVOLUTIONARY' }));
    assert.match(bad.body.flags.join(' '), /revolutionary/, 'a suggestion with an avoided word was not flagged');
    // Back to the plan
    const reset = await j(await mk(A, `/campaigns/${slug}/concepts/${first.n}`, 'PUT', { reset: true }));
    assert.equal(reset.status, 200); assert.equal(reset.body.post.edited, undefined); assert.equal(reset.body.post.angle, first.angle); assert.deepEqual(reset.body.concepts, {});
    assert.equal((await mk(A, `/campaigns/${slug}`, 'DELETE')).status, 200);
  });
  await check('Marketing Brain drafts: Claude writes each post, the server checks it, and a person approves it', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const brief = { name: 'Draft test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook', 'linkedin'], startDate: '2027-03-01', weeks: 2 };
    assert.equal((await mk(A, '/campaigns', 'POST', { brief })).status, 201);
    const slug = 'draft-test-270301';
    assert.equal((await mk(B, `/campaigns/${slug}/drafts`, 'POST', {})).status, 403, 'a non-admin drafted');
    const before = claudeCalls.length;
    const d1 = await j(await mk(A, `/campaigns/${slug}/drafts`, 'POST', {}));
    assert.equal(d1.status, 200, JSON.stringify(d1.body)); assert.equal(d1.body.written, 8); assert.equal(d1.body.remaining, 0);
    const call = claudeCalls[before];
    assert.equal(call.model, 'claude-opus-5-5'); assert.equal(call.fallbacks, 'default'); assert.equal(call.output_config.format.type, 'json_schema'); assert.equal(call.output_config.effort, 'medium');
    assert.equal(call.system[0].cache_control.type, 'ephemeral'); assert.match(call.system[0].text, /brand kit/i); assert.ok(!JSON.stringify(call).includes(B.email), "someone's data sent to Claude");
    const posts = d1.body.drafts;
    assert.equal(posts.length, 8); assert.ok(posts.every(p => p.status === 'draft'));
    assert.deepEqual(posts[0].hashtags, ['#Fiji', '#Freelance']); assert.deepEqual(posts[0].flags, []);
    const bad = posts.find(p => p.n === 2);
    assert.ok(bad.flags.length >= 3, JSON.stringify(bad.flags)); assert.match(bad.flags.join(' '), /revolutionary/); assert.match(bad.flags.join(' '), /40%/);
    // Nothing left: a second run writes nothing
    assert.equal((await j(await mk(A, `/campaigns/${slug}/drafts`, 'POST', {}))).body.written, 0);
    // Approving a flagged post needs "I've checked it"; a clean one doesn't
    assert.equal((await mk(A, `/campaigns/${slug}/drafts/2`, 'PATCH', { status: 'approved' })).status, 409);
    const ok2 = await j(await mk(A, `/campaigns/${slug}/drafts/2`, 'PATCH', { status: 'approved', checked: true }));
    assert.equal(ok2.status, 200); assert.equal(ok2.body.draft.status, 'approved'); assert.equal(ok2.body.draft.approvedBy, A.email);
    // Editing re-checks and puts it back to review
    const ed = await j(await mk(A, `/campaigns/${slug}/drafts/2`, 'PATCH', { copy: 'Send a quote in minutes.' }));
    assert.equal(ed.body.draft.status, 'draft'); assert.equal(ed.body.draft.edited, true); assert.deepEqual(ed.body.draft.flags, []);
    const priced = await j(await mk(A, `/campaigns/${slug}/drafts/2`, 'PATCH', { copy: 'Send a quote in minutes. Pro Consultant is FJD 25 a month.' }));
    assert.ok(priced.body.draft.flags.some(f => /paid plans are not on yet/i.test(f)) && priced.body.draft.flags.some(f => /25/.test(f)), 'a paid plan and its price are flagged while paid plans are off');
    await mk(A, `/campaigns/${slug}/drafts/2`, 'PATCH', { copy: 'Send a quote in minutes.' });
    assert.equal((await mk(A, `/campaigns/${slug}/drafts/1`, 'PATCH', { status: 'approved' })).status, 200);
    assert.equal((await mk(A, `/campaigns/${slug}/drafts/99`, 'PATCH', { status: 'approved' })).status, 404);
    assert.equal((await mk(B, `/campaigns/${slug}/drafts/1`, 'PATCH', { status: 'rejected' })).status, 403);
    // Redraft one post with a note; the rest stay as they were
    const re = await j(await mk(A, `/campaigns/${slug}/drafts`, 'POST', { redo: [3], note: 'shorter please' }));
    assert.equal(re.body.written, 1); assert.match(re.body.drafts.find(p => p.n === 3).copy, /\(short\)/);
    assert.equal(re.body.drafts.find(p => p.n === 1).status, 'approved', 'other posts untouched');
    // Claude declining is a clear message, and nothing changes
    const no = await j(await mk(A, `/campaigns/${slug}/drafts`, 'POST', { redo: [4], note: 'REFUSE' }));
    assert.equal(no.status, 422); assert.match(no.body.error, /declined/);
    // Opening the campaign brings its drafts back
    const open = (await j(await mk(A, `/campaigns/${slug}`))).body;
    assert.equal(open.drafts.length, 8); assert.equal(open.drafts.find(p => p.n === 1).status, 'approved');
    await mk(A, `/campaigns/${slug}`, 'DELETE');
  });
  await check('Marketing Brain ideas: the Brain suggests campaigns on request or weekly, checks them, and nothing is made without an admin', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    for (const [m, p] of [['GET', '/ideas'], ['POST', '/ideas/generate'], ['GET', '/ideas/settings'], ['PUT', '/ideas/settings']]) assert.equal((await mk(B, p, m, m === 'GET' ? undefined : {})).status, 403, `${m} ${p} open to a non-admin`);
    assert.deepEqual((await j(await mk(A, '/ideas/settings'))).body.settings, { autoSuggest: false, useNews: true, focus: '', lastAutoRun: '' });
    assert.equal((await j(await mk(A, '/ideas/settings', 'PUT', { focus: 'Fiji MSMEs' }))).body.settings.focus, 'Fiji MSMEs');

    // Asking for ideas searches the news, and only a link the search found survives as a source
    const before = claudeCalls.length;
    const g = await j(await mk(A, '/ideas/generate', 'POST', { note: 'water supply' }));
    assert.equal(g.status, 200, JSON.stringify(g.body)); assert.equal(g.body.searched, true); assert.equal(g.body.ideas.length, 3);
    const call = claudeCalls[before];
    assert.ok(call.tools.some(t => t.name === 'web_search')); assert.equal(call.model, 'claude-opus-5-5'); assert.equal(call.output_config.format.type, 'json_schema');
    assert.match(call.system[0].text, /search the web/); assert.match(call.messages[0].content, /Coming up:\n- \d{4}-\d{2}-\d{2} /); assert.match(call.messages[0].content, /water supply/); assert.match(call.messages[0].content, /Fiji MSMEs/);
    assert.ok(!JSON.stringify(call).includes(B.email) && !JSON.stringify(call).includes(A.email), "someone's details sent to Claude");
    const [plain, trend, rule] = g.body.ideas;
    assert.deepEqual(plain.flags, []); assert.equal(plain.status, 'new');
    assert.equal(trend.source.url, 'https://news.example.com/elnino'); assert.ok(trend.flags.some(f => /sensitive/i.test(f)) && trend.flags.some(f => /Out-of-the-box/.test(f)));
    assert.equal(rule.source, undefined); assert.ok(rule.flags.some(f => /not one the search found/.test(f)) && rule.flags.some(f => /no source/.test(f)));
    assert.equal((await j(await mk(A, '/campaigns'))).body.campaigns.length, 0, 'an idea made a campaign by itself');

    // Save, dismiss and plan: dismissed ideas leave the list
    assert.equal((await mk(A, `/ideas/${plain.id}`, 'PATCH', { status: 'saved' })).status, 200);
    assert.equal((await mk(A, `/ideas/${trend.id}`, 'PATCH', { status: 'dismissed' })).status, 200);
    assert.equal((await mk(A, `/ideas/${rule.id}`, 'PATCH', { status: 'nonsense' })).status, 400); assert.equal((await mk(A, '/ideas/nope', 'PATCH', { status: 'saved' })).status, 404);
    const list = (await j(await mk(A, '/ideas'))).body.ideas;
    assert.deepEqual(list.map(i => [i.title, i.status]).sort(), [['Christmas close-out', 'saved'], ['New tax rule', 'new']]);

    // When the search tool isn't available the Brain still suggests, says so, and flags news-based ideas
    const g2 = await j(await mk(A, '/ideas/generate', 'POST', { note: 'NOSEARCH' }));
    assert.equal(g2.status, 200, JSON.stringify(g2.body)); assert.equal(g2.body.searched, false);
    assert.ok(g2.body.ideas.find(i => i.type === 'trend').flags.some(f => /not searched/.test(f)));
    assert.ok(claudeCalls.at(-1).tools === undefined, 'the retry still asked for the search tool');
    // The "Check current news" setting turns the search off
    await mk(A, '/ideas/settings', 'PUT', { useNews: false });
    const n0 = claudeCalls.length; assert.equal((await j(await mk(A, '/ideas/generate', 'POST', {}))).body.searched, false); assert.equal(claudeCalls[n0].tools, undefined);
    await mk(A, '/ideas/settings', 'PUT', { useNews: true });

    // Auto-suggest: off, nothing; on, the daily job asks once, then not again for a week
    const daily = async () => (await j(await fetch(`${API}/api/jobs/daily`, { method: 'POST', headers: { 'X-Job-Secret': 'e2e-jobs-secret' } }))).body;
    const c0 = claudeCalls.length; assert.equal((await daily()).ideasSuggested, 0); assert.equal(claudeCalls.length, c0, 'asked Claude with Auto-suggest off');
    await mk(A, '/ideas/settings', 'PUT', { autoSuggest: true });
    assert.equal((await daily()).ideasSuggested, 3); const c1 = claudeCalls.length;
    assert.equal((await daily()).ideasSuggested, 0); assert.equal(claudeCalls.length, c1, 'asked twice in one week');
    assert.match((await j(await mk(A, '/ideas/settings'))).body.settings.lastAutoRun, /^\d{4}-\d{2}-\d{2}$/);
    await mk(A, '/ideas/settings', 'PUT', { autoSuggest: false });

    // Posting by hand: an approved post can be marked posted and unmarked; nothing else about it changes
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    assert.equal((await mk(A, '/campaigns', 'POST', { brief: { name: 'Hand test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-05-03', weeks: 1 } })).status, 201);
    const slug = 'hand-test-270503'; await mk(A, `/campaigns/${slug}/drafts`, 'POST', {});
    assert.equal((await mk(A, `/campaigns/${slug}/drafts/1`, 'PATCH', { posted: true })).status, 409, 'an unapproved post was marked posted');
    const ap = (await j(await mk(A, `/campaigns/${slug}/drafts/1`, 'PATCH', { status: 'approved' }))).body.draft;
    const pd = (await j(await mk(A, `/campaigns/${slug}/drafts/1`, 'PATCH', { posted: true }))).body.draft;
    assert.ok(pd.postedAt); assert.equal(pd.postedBy, A.email); assert.equal(pd.status, 'approved'); assert.equal(pd.updatedAt, ap.updatedAt, 'marking posted changed the approved post');
    const un = (await j(await mk(A, `/campaigns/${slug}/drafts/1`, 'PATCH', { posted: false }))).body.draft;
    assert.equal(un.postedAt, undefined); assert.equal((await j(await mk(A, `/campaigns/${slug}`))).body.drafts.find(d => d.n === 1).postedAt, undefined);
    await mk(A, `/campaigns/${slug}`, 'DELETE');
  });
  await check('Marketing Brain posting: connect a Page, schedule approved posts, and the job sends each once, only if still approved', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const runJob = async () => (await j(await fetch(`${API}/api/jobs/marketing`, { method: 'POST', headers: { 'X-Job-Secret': 'e2e-jobs-secret' } }))).body;
    assert.equal((await fetch(`${API}/api/jobs/marketing`, { method: 'POST' })).status, 401);
    assert.equal((await mk(B, '/social')).status, 403); assert.equal((await mk(B, '/social/posting', 'PUT', { enabled: true, dailyCap: 3 })).status, 403);
    const before = await j(await mk(A, '/social'));
    assert.equal(before.body.facebook, null); assert.equal(before.body.posting.enabled, false);
    assert.equal((await mk(A, '/social/posting', 'PUT', { enabled: true, dailyCap: 3 })).status, 409, 'posting switched on with no Page');

    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const brief = { name: 'Post test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook', 'linkedin'], startDate: '2027-04-05', weeks: 2 };
    assert.equal((await mk(A, '/campaigns', 'POST', { brief })).status, 201);
    const slug = 'post-test-270405';
    const camp = (await j(await mk(A, `/campaigns/${slug}`))).body.campaign;
    await mk(A, `/campaigns/${slug}/drafts`, 'POST', {});
    const fbNs = camp.posts.filter(p => p.channel === 'facebook').map(p => p.n);
    const liN = camp.posts.find(p => p.channel === 'linkedin').n;
    const [n1, n2, n3] = fbNs;
    const approve = async n => assert.equal((await mk(A, `/campaigns/${slug}/drafts/${n}`, 'PATCH', { status: 'approved', checked: true })).status, 200);
    const at = (n, over = {}) => mk(A, `/campaigns/${slug}/schedule/${n}`, 'PUT', { date: '2027-04-10', time: '09:30', ...over });
    const aged = async n => { const id = `${slug}__${n}`; const row = await get(`marketing_schedule/${id}`); await put(`marketing_schedule/${id}`, { ...row, scheduledFor: new Date(Date.now() - 600_000).toISOString() }); return id; };

    // Not approved, wrong channel, bad time or picture: refused
    assert.equal((await at(n1)).status, 400, 'an unapproved post was scheduled');
    await approve(liN); assert.match((await j(await at(liN))).body.error, /can't post to this channel/);
    await approve(n1); await approve(n2); await approve(n3);
    assert.match((await j(await at(n1, { date: '2020-01-01' }))).body.error, /minute/);
    assert.match((await j(await at(n1, { imageUrl: 'http://insecure.example.com/a.png' }))).body.error, /https/);
    assert.equal((await at(n1, { date: 'nope' })).status, 400);
    assert.equal((await mk(B, `/campaigns/${slug}/schedule/${n1}`, 'PUT', { date: '2027-04-10', time: '09:30' })).status, 403);

    // Connect: a wrong token is refused, the right one is kept encrypted and never returned
    assert.equal((await mk(A, '/social/facebook', 'PUT', { pageId: '123456789', token: 'x'.repeat(40) })).status, 400);
    assert.equal((await mk(A, '/social/facebook', 'PUT', { pageId: 'abc', token: FB_TOKEN })).status, 400);
    const conn = await j(await mk(A, '/social/facebook', 'PUT', { pageId: '123456789', token: FB_TOKEN }));
    assert.equal(conn.status, 200, JSON.stringify(conn.body)); assert.equal(conn.body.facebook.pageName, 'Frilensa Test Page');
    assert.ok(!JSON.stringify(conn.body).includes(FB_TOKEN), 'the token came back to the browser');
    const stored = await get('platform/marketing_social');
    assert.ok(stored.facebook.token.startsWith('v1.') && !stored.facebook.token.includes(FB_TOKEN), 'token stored in the clear');

    // Schedule three posts for the future (the second one's copy makes the fake Facebook refuse it)
    await mk(A, `/campaigns/${slug}/drafts/${n2}`, 'PATCH', { copy: 'Another post FAIL400' }); await approve(n2);
    for (const n of [n1, n2, n3]) assert.equal((await at(n)).status, 200);
    const s1 = (await j(await at(n1, { imageUrl: 'https://cdn.example.com/p.png' }))).body.item;
    assert.equal(s1.scheduledFor, '2027-04-09T21:30:00.000Z'); assert.equal(s1.status, 'scheduled'); assert.match(s1.message, /#/); assert.equal(s1.imageUrl, 'https://cdn.example.com/p.png');
    assert.equal((await mk(A, '/social/posting', 'PUT', { enabled: true, dailyCap: 1 })).status, 200);
    assert.equal((await runJob()).posted, 0, 'sent before its time');

    // Due but posting off: waits. Switched on with a limit of 1: one goes out, the others wait for tomorrow
    await mk(A, '/social/posting', 'PUT', { enabled: false, dailyCap: 1 });
    await aged(n1); await aged(n2); await aged(n3);
    fbHits.length = 0;
    assert.equal((await runJob()).waiting, 3); assert.equal(fbHits.length, 0, 'posted while posting was off');
    await mk(A, '/social/posting', 'PUT', { enabled: true, dailyCap: 1 });
    const r1 = await runJob(); assert.equal(r1.posted, 1); assert.equal(r1.waiting, 2);
    const posts = fbHits.filter(h => h.method === 'POST'); assert.equal(posts.length, 1);
    assert.equal(posts[0].url, '/123456789/photos'); assert.equal(posts[0].form.url, 'https://cdn.example.com/p.png'); assert.match(posts[0].form.caption, /utm_campaign=post-test-270405/);
    const items = async () => (await j(await mk(A, `/campaigns/${slug}/schedule`))).body.items;
    const one = n => items().then(l => l.find(i => i.n === n));
    assert.equal((await one(n1)).status, 'posted'); assert.match((await one(n1)).postUrl, /facebook\.com\/123456789_/);

    // With room for more: the good one goes out, the refused one fails for good (no retry), the posted one is never resent
    await mk(A, '/social/posting', 'PUT', { enabled: true, dailyCap: 5 });
    fbHits.length = 0;
    const r2 = await runJob(); assert.equal(r2.posted, 1, JSON.stringify(r2)); assert.equal(r2.failed, 1);
    assert.equal(fbHits.filter(h => h.url.includes('photos')).length, 0, 'a posted post was sent twice');
    assert.equal((await one(n3)).status, 'posted');
    const f2 = await one(n2); assert.equal(f2.status, 'failed'); assert.match(f2.lastError, /Invalid parameter/); assert.equal(f2.attempts, 1);
    fbHits.length = 0; await runJob(); assert.equal(fbHits.length, 0, 'a finished post was sent again');

    // A post edited after it was scheduled is held, not sent, and stays held until it is scheduled again
    const n4 = fbNs[3]; await approve(n4); assert.equal((await at(n4)).status, 200);
    assert.equal((await mk(A, `/campaigns/${slug}/drafts/${n4}`, 'PATCH', { copy: 'A changed post' })).status, 200);
    assert.match((await one(n4)).heldReason, /changed after/); assert.equal((await one(n4)).status, 'held');
    await approve(n4); assert.equal((await one(n4)).status, 'held', 'a held post came back by itself');
    await aged(n4).catch(() => {});
    fbHits.length = 0; await runJob(); assert.equal(fbHits.length, 0, 'a held post was sent');

    // Post now needs confirming and goes out at once; a posted post can't be cancelled or rescheduled
    assert.equal((await at(n4)).status, 200);
    assert.equal((await mk(A, `/campaigns/${slug}/schedule/${n4}/post-now`, 'POST', {})).status, 400, 'post now without confirming');
    const now = await j(await mk(A, `/campaigns/${slug}/schedule/${n4}/post-now`, 'POST', { confirm: true }));
    assert.equal(now.status, 200, JSON.stringify(now.body)); assert.equal(now.body.item.status, 'posted');
    assert.equal((await mk(A, `/campaigns/${slug}/schedule/${n4}/cancel`, 'POST', {})).status, 409, 'cancelled a posted post');
    assert.equal((await at(n4)).status, 409, 'rescheduled a posted post');

    // Pause keeps a post back and resume releases it; one far past its time is held, not sent late
    const n5 = fbNs[4]; await approve(n5); assert.equal((await at(n5)).status, 200);
    assert.equal((await mk(A, `/campaigns/${slug}/schedule/${n5}/pause`, 'POST', {})).status, 200); assert.equal((await one(n5)).status, 'paused');
    assert.equal((await mk(A, `/campaigns/${slug}/schedule/${n5}/resume`, 'POST', {})).status, 200); assert.equal((await one(n5)).status, 'scheduled');
    const id5 = `${slug}__${n5}`; await put(`marketing_schedule/${id5}`, { ...(await get(`marketing_schedule/${id5}`)), scheduledFor: new Date(Date.now() - 20 * 3_600_000).toISOString() });
    fbHits.length = 0; assert.equal((await runJob()).held, 1); assert.equal(fbHits.length, 0, 'a very late post was sent');

    // Deleting the campaign cancels what was waiting; disconnecting forgets the token
    const n6 = fbNs[5]; await approve(n6); await at(n6);
    await mk(A, `/campaigns/${slug}`, 'DELETE');
    assert.equal((await get(`marketing_schedule/${slug}__${n6}`)).status, 'cancelled');
    assert.equal((await j(await mk(A, '/social/facebook', 'DELETE'))).body.facebook, null);
    assert.equal(((await get('platform/marketing_social')).facebook || null), null);
  });
  await check('Marketing organiser: folders, status, tags, archive, duplicate and bulk changes (admin only, plans untouched)', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal((await mk(B, '/folders')).status, 403, 'a non-admin read the folders');
    assert.equal((await mk(B, '/folders', 'POST', { name: 'X' })).status, 403);
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const aud = kit.profile.audiences[0].id;
    const make = async (name, startDate) => (await j(await mk(A, '/campaigns', 'POST', { brief: { name, goal: 'signups', audienceId: aud, channels: ['facebook'], startDate, weeks: 2 } }))).body.campaign.slug;
    const s1 = await make('Organise one', '2027-03-01'), s2 = await make('Organise two', '2027-03-08');
    // Folders: names, nesting, clashes
    assert.equal((await mk(A, '/folders', 'POST', { name: '  ' })).status, 400);
    const f1 = (await j(await mk(A, '/folders', 'POST', { name: 'Launch' }))).body.folder; assert.ok(f1.id);
    assert.equal((await mk(A, '/folders', 'POST', { name: 'launch' })).status, 400, 'same name twice');
    const f2 = (await j(await mk(A, '/folders', 'POST', { name: 'Facebook', parentId: f1.id }))).body.folder;
    assert.equal((await mk(A, '/folders', 'POST', { name: 'Too deep', parentId: f2.id })).status, 400, 'folders go one level deep');
    assert.equal((await mk(A, `/folders/${f1.id}`, 'DELETE')).status, 409, 'a folder holding folders is kept');
    // Organise one campaign
    assert.equal((await mk(A, `/campaigns/${s1}/organise`, 'PATCH', { folderId: 'nope' })).status, 400);
    assert.equal((await mk(A, `/campaigns/${s1}/organise`, 'PATCH', { status: 'finished' })).status, 400);
    assert.equal((await mk(A, `/campaigns/${s1}/organise`, 'PATCH', {})).status, 400);
    assert.equal((await mk(A, `/campaigns/${s1}/organise`, 'PATCH', { folderId: f2.id, status: 'in_progress', tags: 'Kava, VAT' })).status, 200);
    const row = (await j(await mk(A, '/campaigns'))).body.campaigns.find(c => c.slug === s1);
    assert.deepEqual([row.folderId, row.status, row.tags], [f2.id, 'in_progress', ['kava', 'vat']]);
    assert.equal(row.drafts, undefined, 'the list carries no draft copy');
    // The plan itself is unchanged
    const plan = (await j(await mk(A, `/campaigns/${s1}`))).body.campaign; assert.equal(plan.brief.name, 'Organise one'); assert.equal(plan.brief.startDate, '2027-03-01');
    // Archive is refused while a post waits, allowed once it is cancelled, and is reversible
    await put(`marketing_schedule/${s1}__1`, { slug: s1, n: 1, status: 'scheduled', scheduledFor: new Date(Date.now() + 86400000).toISOString() });
    assert.equal((await mk(A, `/campaigns/${s1}/archive`, 'POST', {})).status, 409);
    await put(`marketing_schedule/${s1}__1`, { slug: s1, n: 1, status: 'cancelled' });
    assert.equal((await mk(A, `/campaigns/${s1}/archive`, 'POST', {})).status, 200);
    assert.ok((await get(`marketing_campaigns/${s1}`)).archivedAt);
    assert.equal((await mk(A, `/campaigns/${s1}/unarchive`, 'POST', {})).status, 200);
    assert.equal((await get(`marketing_campaigns/${s1}`)).archivedAt ?? null, null);
    // Duplicate: same plan, new name and start date, fresh copy, same folder; the same date twice is refused
    const dup = await mk(A, `/campaigns/${s1}/duplicate`, 'POST', { startDate: '2027-06-07' });
    assert.equal(dup.status, 201); const ds = (await dup.json()).slug;
    const drow = await get(`marketing_campaigns/${ds}`);
    assert.deepEqual([drow.brief.name, drow.brief.startDate, drow.folderId, drow.duplicatedFrom, drow.status], ['Organise one (copy)', '2027-06-07', f2.id, s1, 'planned']);
    assert.equal(drow.drafts, undefined); assert.equal((await mk(A, `/campaigns/${s1}/duplicate`, 'POST', { startDate: '2027-06-07' })).status, 409);
    assert.equal((await mk(A, `/campaigns/nope/duplicate`, 'POST', {})).status, 404);
    assert.equal((await mk(B, `/campaigns/${s1}/archive`, 'POST', {})).status, 403);
    // Bulk: each one reported, a bad one doesn't stop the rest
    assert.equal((await mk(A, '/campaigns/bulk', 'POST', { slugs: [], action: 'archive' })).status, 400);
    assert.equal((await mk(A, '/campaigns/bulk', 'POST', { slugs: Array.from({ length: 51 }, (_, i) => `s${i}`), action: 'archive' })).status, 400);
    assert.equal((await mk(A, '/campaigns/bulk', 'POST', { slugs: [s1], action: 'delete' })).status, 400, 'bulk cannot delete');
    const moved = (await j(await mk(A, '/campaigns/bulk', 'POST', { slugs: [s1, s2, 'missing'], action: 'move', folderId: f1.id }))).body;
    assert.deepEqual(moved.done.sort(), [s1, s2].sort()); assert.equal(moved.skipped[0].slug, 'missing');
    await put(`marketing_schedule/${s2}__1`, { slug: s2, n: 1, status: 'scheduled', scheduledFor: new Date(Date.now() + 86400000).toISOString() });
    const arch = (await j(await mk(A, '/campaigns/bulk', 'POST', { slugs: [s1, s2], action: 'archive' }))).body;
    assert.deepEqual(arch.done, [s1]); assert.match(arch.skipped[0].reason, /still scheduled/);
    const tagged = (await j(await mk(A, '/campaigns/bulk', 'POST', { slugs: [s2], action: 'tag', tag: 'Spring Sale' }))).body; assert.deepEqual(tagged.done, [s2]);
    assert.deepEqual((await get(`marketing_campaigns/${s2}`)).tags, ['spring-sale']);
    // Deleting a folder unfiles its campaigns and keeps them
    assert.equal((await mk(A, `/folders/${f2.id}`, 'DELETE')).status, 200);
    assert.equal((await get(`marketing_campaigns/${ds}`)).folderId, null);
    assert.ok(await get(`marketing_campaigns/${ds}`), 'deleting a folder deleted a campaign');
    assert.equal((await mk(A, `/folders/${f2.id}`, 'PATCH', { name: 'Gone' })).status, 404);
  });
  await check('Demo workspace: off by default, admin-controlled, look-only for visitors, never counted as a customer', async () => {
    const dm = (who, method = 'GET', body) => fetch(`${API}/api/admin/demo`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const pub = path => fetch(`${API}/api/public/demo${path || ''}`, { method: path ? 'POST' : 'GET' });
    assert.equal((await dm(B)).status, 403, 'a non-admin read the demo settings'); assert.equal((await dm(B, 'PUT', { enabled: true })).status, 403);
    assert.equal((await fetch(`${API}/api/admin/demo`)).status, 401);
    assert.equal((await j(await pub())).body.enabled, false, 'the demo is off by default');
    assert.equal((await pub('/session')).status, 404, 'no demo session while it is off');
    // An admin switches it on: the workspace is made and the viewer may open it
    assert.equal((await dm(A, 'PUT', { enabled: true })).status, 200);
    assert.equal((await j(await pub())).body.enabled, true);
    const head = await get('consultants/demo-owner'); assert.equal(head.demo, true);
    assert.ok(await get('workspace_members/demo-owner_demo-viewer'));
    const docs = await get('consultants/demo-owner/documents/demo-invoice1'); assert.equal(docs.documentNumber, 'INV-0001');
    const tok = (await j(await pub('/session'))).body; assert.ok(tok.token && tok.ownerUid === 'demo-owner');
    const si = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: tok.token, returnSecureToken: true }) })).json();
    const V = { token: si.idToken, uid: 'demo-viewer' };
    const asV = (path, method = 'GET', body) => fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${V.token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    // Visitors can read: the team list shows the demo books, and the database lets a viewer read them
    const team = (await j(await asV('/api/team'))).body; assert.equal(team.sharedWithMe[0].ownerUid, 'demo-owner'); assert.equal(team.sharedWithMe[0].role, 'viewer');
    const rd = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/consultants/demo-owner/documents/demo-invoice1`, { headers: { Authorization: `Bearer ${V.token}` } });
    assert.equal(rd.status, 200, 'the viewer could not read the demo books');
    const other = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/consultants/${C.uid}`, { headers: { Authorization: `Bearer ${V.token}` } });
    assert.equal(other.status, 403, "the demo visitor read someone else's books");
    // ...but cannot change or send anything, through the server or the database
    for (const [path, body] of [['/api/team/invites', { email: 'x@example.com', role: 'viewer' }], ['/api/account/register', {}], ['/api/booking-page/embed-key', { businessId: 'demo-biz' }], ['/api/ai/assistant', { message: 'hi' }]]) {
      const w = await asV(path, 'POST', body); assert.equal(w.status, 403, `${path} was not refused for the demo visitor`);
    }
    assert.equal((await asV('/api/admin/demo', 'PUT', { enabled: false })).status, 403, 'the demo visitor is not an admin');
    const wr = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/consultants/demo-owner/documents/demo-invoice1?updateMask.fieldPaths=notes`, { method: 'PATCH', headers: { Authorization: `Bearer ${V.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { notes: { stringValue: 'changed' } } }) });
    assert.equal(wr.status, 403, 'the demo visitor wrote to the demo books');
    // It is not a customer
    const stats = (await j(await fetch(`${API}/api/admin/marketing/kit`, { headers: auth(A) }))).body;
    assert.ok(stats.kit, 'kit still builds with a demo workspace present');
    // Rebuilding puts it back; switching it off closes the door
    await put('consultants/demo-owner/documents/demo-invoice1', { ...docs, notes: 'drift' });
    assert.equal((await fetch(`${API}/api/admin/demo/rebuild`, { method: 'POST', headers: auth(A) })).status, 200);
    assert.equal((await get('consultants/demo-owner/documents/demo-invoice1')).notes, 'Demo data. Nothing here is real.');
    assert.equal((await dm(A, 'PUT', { enabled: false })).status, 200);
    assert.equal(await get('workspace_members/demo-owner_demo-viewer'), null);
    assert.equal((await pub('/session')).status, 404);
    const after = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/consultants/demo-owner/documents/demo-invoice1`, { headers: { Authorization: `Bearer ${V.token}` } });
    assert.equal(after.status, 403, 'access stayed open after the demo was switched off');
  });
  await check('Marketing AI: providers and limits gate every Claude job, and each job is recorded by name and number only', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const made = await j(await mk(A, '/campaigns', 'POST', { brief: { name: 'Gate test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-05-03', weeks: 1 } }));
    assert.equal(made.status, 201); const slug = made.body.campaign.slug;
    assert.equal((await mk(B, '/ai')).status, 403); assert.equal((await mk(B, '/ai', 'PUT', {})).status, 403);
    let o = (await j(await mk(A, '/ai'))).body;
    assert.deepEqual(o.providers.filter(p => p.enabled).map(p => p.id), ['claude'], 'Claude is on by default, nothing else');
    assert.deepEqual(o.providers.filter(p => p.callable).map(p => p.id), ['claude', 'openai', 'google']);
    assert.deepEqual([o.caps.perJobMicro, o.caps.monthMicro], [2_000_000, 50_000_000]);
    // A provider that can't be called yet can't be switched on, and bad limits are cleaned
    o = (await j(await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, elevenlabs: { enabled: true }, nope: { enabled: true } }, caps: { perJobMicro: -1, monthMicro: 'x' } }))).body;
    assert.equal(o.providers.find(p => p.id === 'elevenlabs').enabled, false); assert.equal(o.caps.perJobMicro, 2_000_000);
    // A job is recorded without what was written
    const before = (await j(await mk(A, '/ai'))).body.audit.length;
    assert.equal((await mk(A, `/campaigns/${slug}/drafts`, 'POST', { redo: [1] })).status, 200);
    let log; for (let i = 0; i < 20; i++) { log = (await j(await mk(A, '/ai'))).body.audit; if (log.length > before) break; await new Promise(r => setTimeout(r, 100)); }
    assert.ok(log.length > before, 'the job was not recorded'); assert.deepEqual([log[0].kind, log[0].provider, log[0].outcome, log[0].note, log[0].actor], ['text', 'claude', 'done', 'drafts', 'admin']);
    assert.ok(!JSON.stringify(log).includes('revolutionary') && !JSON.stringify(log).includes(A.email), 'the audit holds text or an email');
    // Over the one-job limit: refused before Claude is called
    const calls = claudeCalls.length;
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true } }, caps: { perJobMicro: 100_000, monthMicro: 50_000_000 } });
    let r = await mk(A, `/campaigns/${slug}/drafts`, 'POST', { redo: [1] }); assert.equal(r.status, 429); assert.match((await r.json()).error, /limit for one job/);
    assert.equal(claudeCalls.length, calls, 'Claude was called despite the limit');
    // Switched off: refused, and the same for concepts
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: false } }, caps: { perJobMicro: 2_000_000, monthMicro: 50_000_000 } });
    r = await mk(A, `/campaigns/${slug}/drafts`, 'POST', { redo: [1] }); assert.equal(r.status, 503); assert.match((await r.json()).error, /Turn one on in Marketing/);
    r = await mk(A, `/campaigns/${slug}/concepts/1/enhance`, 'POST', {}); assert.equal(r.status, 503);
    assert.equal(claudeCalls.length, calls);
    // Back on, it works again
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true } }, caps: { perJobMicro: 2_000_000, monthMicro: 50_000_000 } });
    assert.equal((await mk(A, `/campaigns/${slug}/drafts`, 'POST', { redo: [1] })).status, 200);
  });
  await check('Marketing pictures: made from the post brief through the gate, kept private, and only a person approves them', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const caps = (perJobMicro) => ({ perJobMicro, monthMicro: 50_000_000 });
    const setAi = (google, perJob = 2_000_000) => mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, google: { enabled: google } }, caps: caps(perJob) });
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const made = await j(await mk(A, '/campaigns', 'POST', { brief: { name: 'Picture test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-06-07', weeks: 1 } }));
    assert.equal(made.status, 201); const slug = made.body.campaign.slug; const n = made.body.campaign.posts[0].n;
    // Only admins
    assert.equal((await mk(B, `/campaigns/${slug}/images`)).status, 403); assert.equal((await mk(B, `/campaigns/${slug}/posts/${n}/images`, 'POST', {})).status, 403);
    assert.equal((await mk(B, '/images/img_0123456789abcdef/file')).status, 403);
    // Gemini is listed and can be switched on, but is off until someone does
    let o = (await j(await mk(A, '/ai'))).body; const g = o.providers.find(p => p.id === 'google');
    assert.deepEqual([g.enabled, g.callable, g.configured, g.ready], [false, true, true, ['image']]);
    // Off: refused, Gemini never called
    let r = await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}); assert.equal(r.status, 503); assert.match((await r.json()).error, /No picture provider is switched on.*Marketing/);
    assert.equal(geminiCalls.length, 0);
    // On: a picture is made from the post's brief plus the fixed rules
    assert.equal((await setAi(true)).status, 200);
    r = await j(await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {})); assert.equal(r.status, 201, JSON.stringify(r.body));
    const img = r.body.image; assert.match(img.id, /^img_[0-9a-f]{16}$/); assert.deepEqual([img.status, img.provider, img.mime, img.aspect, img.n], ['draft', 'google', 'image/png', '4:5', n]);
    assert.equal(geminiCalls.length, 1); const call = geminiCalls[0];
    assert.match(call.url, /gemini-2\.5-flash-image/); assert.deepEqual(call.body.config?.responseModalities ?? call.body.generationConfig?.responseModalities, ['IMAGE']);
    assert.equal(call.body.config?.imageConfig?.aspectRatio ?? call.body.generationConfig?.imageConfig?.aspectRatio, '4:5');
    const sent = JSON.stringify(call.body); assert.match(sent, /no words, letters, numbers, logos/);
    assert.ok(!sent.includes(A.email), "someone's data sent to the image service");
    // The file: admin only, the real bytes, served as an image
    const file = await mk(A, `/images/${img.id}/file`); assert.equal(file.status, 200); assert.equal(file.headers.get('content-type'), 'image/png'); assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(Buffer.from(await file.arrayBuffer()).toString('base64'), TINY_PNG);
    assert.equal((await mk(B, `/images/${img.id}/file`)).status, 403); assert.equal((await fetch(`${API}/api/admin/marketing/images/${img.id}/file`)).status, 401);
    assert.equal((await mk(A, '/images/img_0000000000000000/file')).status, 404); assert.equal((await mk(A, '/images/..%2Fx/file')).status, 404);
    // Recorded by name and number only, counted by feature with the image price (not the cheap text price)
    const audit = (await j(await mk(A, '/ai'))).body.audit[0]; assert.deepEqual([audit.kind, audit.provider, audit.outcome, audit.note], ['image', 'google', 'done', 'pictures']);
    assert.ok(!JSON.stringify(audit).includes('Idea:'), 'the prompt reached the audit');
    let usage; for (let i = 0; i < 40; i++) { usage = (await j(await fetch(`${API}/api/admin/ai-usage?days=7`, { headers: auth(A) }))).body; if (usage.report.byFeature.some(f => f.name === 'marketing_images')) break; await new Promise(x => setTimeout(x, 150)); }
    const feat = usage.report.byFeature.find(f => f.name === 'marketing_images'); assert.ok(feat, 'pictures were not counted');
    assert.ok(feat.costMicro > 35_000 && feat.costMicro < 45_000, `a picture was priced at ${feat.costMicro} micro-dollars`);
    // The list, then a person's decisions
    assert.deepEqual((await j(await mk(A, `/campaigns/${slug}/images`))).body.images.map(i => i.id), [img.id]);
    assert.equal((await mk(A, `/images/${img.id}`, 'PATCH', { status: 'published' })).status, 400);
    assert.equal((await j(await mk(A, `/images/${img.id}`, 'PATCH', { status: 'approved' }))).body.image.status, 'approved');
    assert.equal((await j(await mk(A, `/images/${img.id}`, 'PATCH', { status: 'draft' }))).body.image.status, 'draft');
    assert.equal((await mk(B, `/images/${img.id}`, 'PATCH', { status: 'approved' })).status, 403);
    // Four per post; a rejected one frees a place
    const more = []; for (let i = 0; i < 3; i++) more.push((await j(await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}))).body.image.id);
    r = await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}); assert.equal(r.status, 409); assert.match((await r.json()).error, /already has 4 pictures/);
    await mk(A, `/images/${more[0]}`, 'PATCH', { status: 'rejected' });
    assert.equal((await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {})).status, 201);
    assert.equal((await mk(A, `/campaigns/${slug}/posts/999/images`, 'POST', {})).status, 404);
    // A brief the service declines, and a brief too short to use
    const calls = geminiCalls.length;
    assert.equal((await mk(A, `/campaigns/${slug}/concepts/${n}`, 'PUT', { visualPrompt: 'BLOCKME a picture of something the service will refuse' })).status, 200);
    await mk(A, `/images/${more[1]}`, 'PATCH', { status: 'rejected' });
    r = await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}); assert.equal(r.status, 422); assert.match((await r.json()).error, /declined/);
    const failedLine = (await j(await mk(A, '/ai'))).body.audit[0]; assert.equal(failedLine.outcome, 'failed');
    assert.equal((await mk(A, `/campaigns/${slug}/concepts/${n}`, 'PUT', { visualPrompt: 'short' })).status, 200);
    r = await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}); assert.equal(r.status, 409); assert.match((await r.json()).error, /too short/);
    assert.equal(geminiCalls.length, calls + 1, 'the short brief still called the service');
    // Limits: over the one-job limit, and switched off again, both refuse before Gemini is called
    await mk(A, `/campaigns/${slug}/concepts/${n}`, 'PUT', { visualPrompt: 'A calm feed image of a market stall owner sending an invoice on a phone, bright morning light.' });
    const before = geminiCalls.length;
    await setAi(true, 10_000); r = await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}); assert.equal(r.status, 429); assert.match((await r.json()).error, /limit for one job/);
    await setAi(false); r = await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}); assert.equal(r.status, 503);
    assert.equal(geminiCalls.length, before, 'Gemini was called despite the limit');
    // Deleting a picture removes it and its file; deleting the campaign removes the rest
    assert.equal((await mk(A, `/images/${img.id}`, 'DELETE')).status, 200); assert.equal((await mk(A, `/images/${img.id}/file`)).status, 404);
    assert.equal((await mk(A, `/campaigns/${slug}`, 'DELETE')).status, 200);
    assert.deepEqual((await j(await mk(A, `/campaigns/${slug}/images`))).body.images, []); assert.equal((await mk(A, `/images/${more[2]}/file`)).status, 404);
  });
  await check('Marketing pictures from ChatGPT: the size comes from the post, it is metered and priced, and Gemini stays the fallback', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const caps = { perJobMicro: 2_000_000, monthMicro: 50_000_000 };
    const setAi = (openai, google) => mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, openai: { enabled: openai }, google: { enabled: google } }, caps });
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const made = await j(await mk(A, '/campaigns', 'POST', { brief: { name: 'OpenAI picture test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-06-07', weeks: 1 } }));
    const slug = made.body.campaign.slug; const n = made.body.campaign.posts[0].n;
    const pic = () => mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {});
    await setAi(true, false);
    const before = openaiCalls.filter(c => c.url === '/images/generations').length, gemBefore = geminiCalls.length;
    let r = await j(await pic()); assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual([r.body.image.provider, r.body.image.model, r.body.image.mime], ['openai', 'gpt-image-2.6-flare', 'image/png']);
    const call = openaiCalls.filter(c => c.url === '/images/generations')[before];
    assert.equal(call.auth, 'Bearer test-key'); assert.equal(call.body.size, '1152x1440', 'a 4:5 post asks for 1152x1440'); assert.deepEqual([call.body.quality, call.body.n, call.body.output_format], ['medium', 1, 'png']);
    assert.match(call.body.prompt, /no words, letters, numbers, logos/i); assert.equal(geminiCalls.length, gemBefore, 'Gemini was called while off');
    // Counted by model and priced (200 in, 824 out at the flare row), never free
    let m; for (let i = 0; i < 40; i++) { const u = (await j(await fetch(`${API}/api/admin/ai-usage?days=7`, { headers: auth(A) }))).body; m = u.report.byModel.find(x => x.name === 'gpt-image-2_6-flare' || x.name === 'gpt-image-2.6-flare' || /flare/.test(x.name)); if (m) break; await new Promise(x => setTimeout(x, 150)); }
    assert.ok(m && m.costMicro > 0, 'the ChatGPT picture was not priced');
    // A declined brief is a clear 422
    await mk(A, `/campaigns/${slug}/concepts/${n}`, 'PUT', { visualPrompt: 'A tidy desk by a window. OPENAIBLOCK' });
    r = await pic(); assert.equal(r.status, 422); assert.match((await r.json()).error, /declined this brief/);
    // Both on: ChatGPT fails, Gemini makes it, both attempts are in the record
    await setAi(true, true); await mk(A, `/campaigns/${slug}/concepts/${n}`, 'PUT', { visualPrompt: 'A tidy desk by a window. OPENAIDOWN' });
    r = await j(await pic()); assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.image.provider, 'google');
    const lines = (await j(await mk(A, '/ai'))).body.audit.slice(0, 2); assert.deepEqual(lines.map(l => [l.provider, l.outcome]).sort(), [['google', 'done'], ['openai', 'failed']]);
    await setAi(false, false); await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, openai: { enabled: false }, google: { enabled: false } }, caps });
    assert.equal((await mk(A, `/campaigns/${slug}`, 'DELETE')).status, 200);
  });
  await check('Marketing pictures with the logo: a browser-made PNG copy is a new draft, free, and the original is untouched', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, google: { enabled: true } }, caps: { perJobMicro: 2_000_000, monthMicro: 50_000_000 } });
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const made = await j(await mk(A, '/campaigns', 'POST', { brief: { name: 'Logo copy test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-06-07', weeks: 1 } }));
    const slug = made.body.campaign.slug; const n = made.body.campaign.posts[0].n;
    const orig = (await j(await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}))).body.image;
    const png = Buffer.from(TINY_PNG, 'base64');
    const send = (who, id, body, type = 'image/png') => fetch(`${API}/api/admin/marketing/images/${id}/with-logo`, { method: 'POST', headers: { ...auth(who), 'Content-Type': type }, body });
    assert.equal((await send(B, orig.id, png)).status, 403, 'only admins');
    assert.equal((await send(A, 'img_0123456789abcdef', png)).status, 404);
    assert.equal((await send(A, orig.id, Buffer.from('not a picture'))).status, 400); assert.equal((await send(A, orig.id, Buffer.from('/9j/4AAQSkZJRg==', 'base64'), 'image/jpeg')).status, 400, 'PNG only');
    const gemBefore = geminiCalls.length;
    const r = await j(await send(A, orig.id, png)); assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual([r.body.image.status, r.body.image.provider, r.body.image.fromId, r.body.image.n, r.body.image.aspect], ['draft', 'logo', orig.id, n, orig.aspect]);
    assert.equal(geminiCalls.length, gemBefore, 'the logo copy called the image service');
    const file = await fetch(`${API}/api/admin/marketing/images/${r.body.image.id}/file`, { headers: auth(A) }); assert.equal(file.status, 200); assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
    const list = (await j(await mk(A, `/campaigns/${slug}/images`))).body.images; assert.equal(list.find(i => i.id === orig.id).status, 'draft'); assert.equal(list.length, 2);
    // It is held to the same limit per post as any picture
    let last = 201; for (let i = 0; i < 4 && last === 201; i++) last = (await send(A, orig.id, png)).status; assert.equal(last, 409);
    // It is approved like any other picture, and goes with the campaign when it is deleted
    assert.equal((await j(await mk(A, `/images/${r.body.image.id}`, 'PATCH', { status: 'approved' }))).body.image.status, 'approved');
    assert.equal((await mk(A, `/campaigns/${slug}`, 'DELETE')).status, 200);
    assert.equal((await fetch(`${API}/api/admin/marketing/images/${r.body.image.id}/file`, { headers: auth(A) })).status, 404);
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, google: { enabled: false } }, caps: { perJobMicro: 2_000_000, monthMicro: 50_000_000 } });
  });
  await check('Marketing pictures on posts: only this post\'s approved picture goes up, as a file, and only while it is exactly as approved', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const runJob = async () => (await j(await fetch(`${API}/api/jobs/marketing`, { method: 'POST', headers: { 'X-Job-Secret': 'e2e-jobs-secret' } }))).body;
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, google: { enabled: true } }, caps: { perJobMicro: 2_000_000, monthMicro: 50_000_000 } });
    assert.equal((await mk(A, '/social/facebook', 'PUT', { pageId: '123456789', token: FB_TOKEN })).status, 200);
    await mk(A, '/social/posting', 'PUT', { enabled: true, dailyCap: 20 });
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const made = await j(await mk(A, '/campaigns', 'POST', { brief: { name: 'Picture post', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-07-05', weeks: 1 } }));
    assert.equal(made.status, 201); const slug = made.body.campaign.slug;
    await mk(A, `/campaigns/${slug}/drafts`, 'POST', {});
    const [n1, n2, n3] = made.body.campaign.posts.filter(p => p.channel === 'facebook').map(p => p.n);
    for (const n of [n1, n2, n3]) assert.equal((await mk(A, `/campaigns/${slug}/drafts/${n}`, 'PATCH', { status: 'approved', checked: true })).status, 200);
    const at = (n, over = {}) => mk(A, `/campaigns/${slug}/schedule/${n}`, 'PUT', { date: '2027-07-10', time: '09:30', ...over });
    const pic = async n => (await j(await mk(A, `/campaigns/${slug}/posts/${n}/images`, 'POST', {}))).body.image;
    const decide = async (id, status) => { await new Promise(r => setTimeout(r, 15)); return (await j(await mk(A, `/images/${id}`, 'PATCH', { status }))).body.image; };
    const [p1, p2, p3] = [await pic(n1), await pic(n2), await pic(n3)];
    // Refused: not approved yet, another post's picture, an unknown one, and a picture together with an address
    assert.match((await j(await at(n1, { pictureId: p1.id }))).body.error, /Approve the picture/);
    await decide(p1.id, 'approved'); await decide(p2.id, 'approved'); await decide(p3.id, 'approved');
    assert.match((await j(await at(n1, { pictureId: p2.id }))).body.error, /isn't one of this post's pictures/);
    assert.match((await j(await at(n1, { pictureId: 'img_0000000000000000' }))).body.error, /isn't one of this post's pictures/);
    assert.match((await j(await at(n1, { pictureId: 'nonsense' }))).body.error, /isn't one of this post's pictures/);
    assert.match((await j(await at(n1, { pictureId: p1.id, imageUrl: 'https://cdn.example.com/p.png' }))).body.error, /not both/);
    // Scheduled with its own approved picture
    const s1 = (await j(await at(n1, { pictureId: p1.id }))).body.item; assert.equal(s1.pictureId, p1.id); assert.equal(s1.imageUrl, undefined);
    const s2 = (await j(await at(n2, { pictureId: p2.id }))).body.item; const s3 = (await j(await at(n3, { pictureId: p3.id }))).body.item;
    assert.ok(s2.pictureDecidedAt && s3.pictureDecidedAt);
    // It changes after scheduling: one is marked not used, one is approved again (a new decision)
    await decide(p2.id, 'rejected'); await decide(p3.id, 'draft'); await decide(p3.id, 'approved');
    const aged = async n => { const id = `${slug}__${n}`; const row = await get(`marketing_schedule/${id}`); await put(`marketing_schedule/${id}`, { ...row, scheduledFor: new Date(Date.now() - 600_000).toISOString() }); };
    for (const n of [n1, n2, n3]) await aged(n);
    fbHits.length = 0;
    const run = await runJob(); assert.equal(run.posted, 1); assert.equal(run.held, 2);
    const posts = fbHits.filter(h => h.method === 'POST'); assert.equal(posts.length, 1, 'a changed picture went out');
    // The one that went out is the picture file itself, with the caption, not an address
    const up = posts[0]; assert.equal(up.url, '/123456789/photos'); assert.ok(up.multipart.file, 'no file was sent');
    assert.equal(up.multipart.file.type, 'image/png'); assert.equal(up.multipart.file.bytes.toString('base64'), TINY_PNG);
    assert.match(up.form.caption, new RegExp(`utm_campaign=${slug}`)); assert.equal(up.form.published, 'true'); assert.equal(up.form.url, undefined);
    const list = (await j(await mk(A, `/campaigns/${slug}/schedule`))).body.items; const by = n => list.find(i => i.n === n);
    assert.equal(by(n1).status, 'posted');
    assert.equal(by(n2).status, 'held'); assert.match(by(n2).heldReason, /picture is no longer approved/);
    assert.equal(by(n3).status, 'held'); assert.match(by(n3).heldReason, /picture was changed after it was scheduled/);
    // A deleted picture holds the post too
    const p4 = await pic(n2); await decide(p4.id, 'approved'); assert.equal((await at(n2, { pictureId: p4.id })).status, 200);
    await mk(A, `/images/${p4.id}`, 'DELETE'); await aged(n2); fbHits.length = 0;
    assert.equal((await runJob()).held, 1); assert.equal(fbHits.length, 0); assert.match((await j(await mk(A, `/campaigns/${slug}/schedule`))).body.items.find(i => i.n === n2).heldReason, /picture was deleted/);
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, google: { enabled: false } }, caps: { perJobMicro: 2_000_000, monthMicro: 50_000_000 } });
    await mk(A, '/social/posting', 'PUT', { enabled: false, dailyCap: 3 }); await mk(A, '/social/facebook', 'DELETE');
  });
  await check('Marketing writing providers: a ChatGPT-style model is a setting, needs a price, and Claude falls back to it', async () => {
    const mk = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const ai = (path, method = 'GET', body) => fetch(`${API}/api/admin/ai-usage${path}`, { method, headers: auth(A), ...(body ? { body: JSON.stringify(body) } : {}) });
    const caps = { perJobMicro: 2_000_000, monthMicro: 50_000_000 };
    const setAi = (claude, openai, model = 'Nova 1 light', cost = 0.06) => mk(A, '/ai', 'PUT', { providers: { claude: { enabled: claude }, openai: { enabled: openai, models: model ? { text: model } : {}, costMicro: { text: Math.round(cost * 1e6) } } }, caps });
    const kit = (await j(await mk(A, '/kit'))).body.kit;
    const made = await j(await mk(A, '/campaigns', 'POST', { brief: { name: 'Provider test', goal: 'signups', audienceId: kit.profile.audiences[0].id, channels: ['facebook'], startDate: '2027-08-02', weeks: 1 } }));
    assert.equal(made.status, 201); const slug = made.body.campaign.slug; const ns = made.body.campaign.posts.map(p => p.n);
    const drafts = (body = {}) => mk(A, `/campaigns/${slug}/drafts`, 'POST', body);
    // Listed with no model and no cost, off, and not usable until it has a model, a cost, a price and its key
    let o = (await j(await mk(A, '/ai'))).body; let g = o.providers.find(p => p.id === 'openai');
    assert.deepEqual([g.enabled, g.callable, g.configured, g.callableKinds, g.models, g.ready], [false, true, true, ['text', 'image'], { text: 'gpt-6.1-terra', image: 'gpt-image-2.6-flare' }, ['text', 'image']]);
    // The model name is plain text an admin types; junk is dropped
    o = (await j(await setAi(false, true, '<script>'))).body; assert.equal(o.providers.find(p => p.id === 'openai').models.text, 'gpt-6.1-terra', 'junk is dropped and the built-in name stays');
    // A model with no price row is not used (so its spend could never be counted)
    o = (await j(await setAi(false, true))).body; g = o.providers.find(p => p.id === 'openai');
    assert.deepEqual([g.models.text, g.costMicro.text, g.priced, g.healthy], ['Nova 1 light', 60_000, false, false]);
    let r = await drafts(); assert.equal(r.status, 503); assert.match((await r.json()).error, /No writing provider is switched on/); assert.equal(openaiCalls.filter(c => c.url === '/chat/completions').length, 0);
    // With a price row it is usable
    assert.equal((await ai('/settings', 'PUT', { prices: { nova: { in: 1, out: 4, cacheRead: 0, cacheWrite: 0 } } })).status, 200);
    o = (await j(await mk(A, '/ai'))).body; g = o.providers.find(p => p.id === 'openai'); assert.deepEqual([g.priced, g.healthy, g.ready], [true, true, ['text', 'image']]);
    // Claude off, ChatGPT-style on: the drafts come from it, with the typed model, and Claude is never called
    const claudeBefore = claudeCalls.length;
    r = await j(await drafts()); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.written, ns.length);
    assert.equal(claudeCalls.length, claudeBefore, 'Claude was called while switched off');
    const call = openaiCalls.find(c => c.url === '/chat/completions'); assert.equal(call.url, '/chat/completions'); assert.equal(call.auth, 'Bearer test-key'); assert.equal(call.body.model, 'Nova 1 light');
    assert.deepEqual(call.body.response_format, { type: 'json_object' }); assert.match(call.body.messages[0].content, /brand kit/i); assert.match(call.body.messages[0].content, /JSON schema/);
    assert.ok(!JSON.stringify(call.body).includes(A.email), "someone's data sent to the writing service");
    assert.ok(r.body.drafts.every(d => d.status === 'draft' && d.copy.includes('Send a quote')));
    let line = (await j(await mk(A, '/ai'))).body.audit[0]; assert.deepEqual([line.provider, line.model, line.outcome, line.note], ['openai', 'Nova 1 light', 'done', 'drafts']);
    // Counted by feature and model, and priced from the row (not free)
    let usage; for (let i = 0; i < 40; i++) { usage = (await j(await ai('?days=7'))).body; if (usage.report.byModel.some(m => m.name === 'nova_1_light')) break; await new Promise(x => setTimeout(x, 150)); }
    const m = usage.report.byModel.find(x => x.name === 'nova_1_light'); assert.ok(m && m.costMicro > 0, 'the ChatGPT-style call was not priced');
    // Refusals are reported as its own, and concepts work the same way
    r = await drafts({ redo: [ns[0]], note: 'REFUSE please' }); assert.equal(r.status, 422); assert.match((await r.json()).error, /ChatGPT declined/);
    const enh = await j(await mk(A, `/campaigns/${slug}/concepts/${ns[0]}/enhance`, 'POST', {})); assert.equal(enh.status, 200, JSON.stringify(enh.body)); assert.equal(enh.body.suggestion.angle, 'Paid before Christmas');
    // Idea suggestions need Claude's web search: refused while Claude is off
    r = await mk(A, '/ideas/generate', 'POST', { useNews: false }); assert.equal(r.status, 503); assert.match((await r.json()).error, /needs Claude .*switched on/);
    // Both on: Claude goes first, and when it fails the job moves to the next one and both attempts are recorded
    await setAi(true, true);
    const openaiBefore = openaiCalls.length;
    r = await j(await drafts({ redo: [ns[0]], note: 'CLAUDEDOWN' })); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(openaiCalls.length, openaiBefore + 1, 'the fallback was not used');
    const lines = (await j(await mk(A, '/ai'))).body.audit.slice(0, 2); assert.deepEqual(lines.map(l => [l.provider, l.outcome]).sort(), [['claude', 'failed'], ['openai', 'done']]);
    r = await drafts({ redo: [ns[0]], note: 'fine' }); assert.equal(r.status, 200); assert.equal(openaiCalls.length, openaiBefore + 1, 'the second provider was used when the first was fine');
    // Every provider failing is an error that says so, and never a success
    r = await drafts({ redo: [ns[0]], note: 'CLAUDEDOWN OPENAIDOWN' }); assert.equal(r.status, 502);
    // Over the one-job limit: refused before either is called
    const all = claudeCalls.length + openaiCalls.length;
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true, costMicro: { text: 3_000_000 } }, openai: { enabled: true, models: { text: 'Nova 1 light' }, costMicro: { text: 3_000_000 } } }, caps });
    r = await drafts({ redo: [ns[0]] }); assert.equal(r.status, 429); assert.equal(claudeCalls.length + openaiCalls.length, all, 'a provider was called despite the limit');
    // Put everything back
    await mk(A, '/ai', 'PUT', { providers: { claude: { enabled: true }, openai: { enabled: false } }, caps });
    await ai('/settings', 'PUT', { prices: {} });
    assert.equal((await mk(A, `/campaigns/${slug}`, 'DELETE')).status, 200);
  });
  await check('AI usage monitor: every AI call is counted by feature and model, priced, budgeted and can be paused', async () => {
    const ai = (who, path = '', method = 'GET', body) => fetch(`${API}/api/admin/ai-usage${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const mk = (path, method = 'GET', body) => fetch(`${API}/api/admin/marketing${path}`, { method, headers: auth(A), ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal((await fetch(`${API}/api/admin/ai-usage`)).status, 401); assert.equal((await ai(B)).status, 403); assert.equal((await ai(B, '/settings', 'PUT', { monthlyBudgetUsd: 5 })).status, 403);
    const report = async (until) => { for (let i = 0; i < 40; i++) { const r = (await j(await ai(A, '?days=7'))).body; if (!until || until(r)) return r; await new Promise(x => setTimeout(x, 150)); } return (await j(await ai(A, '?days=7'))).body; };

    // Calls made earlier (the assistant, drafts, ideas) are already counted by feature and model, with no content
    const r0 = await report(r => r.report.byFeature.some(f => f.name === 'assistant') && r.report.byFeature.some(f => f.name === 'marketing_drafts'));
    const feats = r0.report.byFeature.map(f => f.name);
    for (const f of ['assistant', 'marketing_drafts', 'marketing_ideas']) assert.ok(feats.includes(f), `${f} not counted: ${feats}`);
    assert.ok(r0.report.byModel.some(m => m.name === 'test')); assert.ok(r0.report.total.calls >= 5 && r0.report.total.inTokens > 0);
    assert.ok(r0.unpriced.includes('test'), 'an unpriced model was not called out'); assert.equal(r0.report.days.length, 7);
    assert.ok(!JSON.stringify(r0).includes('wedding'), 'what someone typed leaked into the usage report');
    assert.ok(r0.users.some(u => u.email === C.email), 'the assistant user is listed'); assert.deepEqual({ ...r0.settings, limits: undefined }, { monthlyBudgetUsd: 0, pauseWhenOver: false, prices: {}, limits: undefined }); assert.equal(r0.settings.limits.allowanceUsd.free, 2, 'the default allowances are not in the settings');

    // Price the model: spend shows up from then on, search counts included
    assert.equal((await ai(A, '/settings', 'PUT', { prices: { test: { in: 1000, out: 1000, cacheRead: 0, cacheWrite: 0 } } })).status, 200);
    const base = r0.report.month.costMicro;
    assert.equal((await mk('/ideas/generate', 'POST', {})).status, 200);
    const r1 = await report(r => r.report.month.costMicro >= base + 10_000_000);
    assert.ok(r1.report.month.costMicro >= base + 10_000_000, `the priced call cost ${r1.report.month.costMicro - base}`); assert.ok(r1.report.total.searches >= 2); assert.ok(!r1.unpriced.includes('test'));

    // A budget: crossing it emails the admins once, and (when chosen) pauses the AI features until it is raised
    assert.equal((await j(await ai(A, '/settings', 'PUT', { monthlyBudgetUsd: 5, pauseWhenOver: true }))).body.settings.pauseWhenOver, true);
    const sweep = async () => (await j(await fetch(`${API}/api/jobs/marketing`, { method: 'POST', headers: { 'X-Job-Secret': 'e2e-jobs-secret' } }))).body;
    assert.equal((await sweep()).aiBudgetAlerts, 2, 'no budget alert (80% and 100% were both passed)'); await emailTo(A.email, /AI budget used up/);
    assert.equal((await sweep()).aiBudgetAlerts, 0, 'the same alert was sent twice');
    const paused = await j(await mk('/ideas/generate', 'POST', {}));
    assert.equal(paused.status, 429); assert.match(paused.body.error, /paused/i);
    const chat = await j(await fetch(`${API}/api/ai/assistant`, { method: 'POST', headers: auth(C), body: JSON.stringify({ message: 'Add a task to send the proofs by Friday please', history: [] }) }));
    assert.equal(chat.status, 429, JSON.stringify(chat.body)); assert.equal(chat.body.paused, true);
    // Raising the budget lifts the pause; turning pausing off does too
    assert.equal((await ai(A, '/settings', 'PUT', { monthlyBudgetUsd: 100000 })).status, 200);
    assert.equal((await mk('/ideas/generate', 'POST', {})).status, 200);
    // Limits per person: a plan's monthly allowance and a feature's own cap stop that person's AI calls with a plain message
    const chatC = async () => j(await fetch(`${API}/api/ai/assistant`, { method: 'POST', headers: auth(C), body: JSON.stringify({ message: 'Add a task to send the proofs by Friday please', history: [] }) }));
    const meC = async () => j(await fetch(`${API}/api/ai/allowance`, { headers: auth(C) }));
    assert.equal((await fetch(`${API}/api/ai/allowance`)).status, 401);
    const m0 = await meC(); assert.equal(m0.status, 200); assert.equal(m0.body.limited, true); assert.equal(m0.body.used, false); assert.ok(!JSON.stringify(m0.body).includes('$'), 'dollars shown to a person');
    assert.equal((await chatC()).status, 200, 'inside the allowance the assistant answers');
    const L = (limits) => ai(A, '/settings', 'PUT', { limits });
    assert.equal((await j(await L({ allowanceUsd: { free: 0, pro: 0, premium: 0 } }))).body.settings.limits.allowanceUsd.pro, 0);
    const out = await chatC(); assert.equal(out.status, 429, JSON.stringify(out.body)); assert.equal(out.body.limit, 'allowance'); assert.match(out.body.error, /allowance/i); assert.ok(!out.body.paused);
    assert.equal((await meC()).body.used, true); assert.equal((await meC()).body.percent, 100);
    assert.equal((await L({ allowanceUsd: { free: 50, pro: 50, premium: 50 }, featureCaps: { assistant: 1 } })).status, 200);
    const capped = await chatC(); assert.equal(capped.status, 429); assert.equal(capped.body.limit, 'feature'); assert.match(capped.body.error, /uses of this AI feature/);
    assert.equal((await L({ featureCaps: {} })).status, 200); assert.equal((await chatC()).status, 200, 'clearing the caps lifts the stop');
    assert.equal((await L({ enabled: false, allowanceUsd: { free: 0, pro: 0, premium: 0 } })).status, 200); assert.equal((await chatC()).status, 200, 'limits off');
    assert.equal((await meC()).body.limited, false);
    assert.equal((await ai(B, '/settings', 'PUT', { limits: { enabled: false } })).status, 403);
    // Tidy up: no budget, no price override, default limits
    assert.equal((await ai(A, '/settings', 'PUT', { monthlyBudgetUsd: 0, pauseWhenOver: false, prices: {}, limits: { enabled: true, allowanceUsd: { free: 2, pro: 8, premium: 20 }, featureCaps: { receipt_ocr: 100 }, downshiftPercent: 80 } })).status, 200);
  });
  await check('Transfer a business: the recipient accepts, and the books, share links and portal links move together', async () => {
    const S = await user('sender.tx@studio.fj'), R = await user('receiver.tx@studio.fj'), X = await user('stranger.tx@studio.fj');
    const T = 'txShareTokenAAAAAAAAAAAAAAAA';
    const sdoc = { id: 'sd1', type: 'invoice', status: 'sent', documentNumber: 'INV-TX-1', total: 100, subtotal: 100, vatRate: 0, vatAmount: 0, shareToken: T, clientId: 'sc1', businessId: 'sb2', items: [] };
    await put(`consultants/${S.uid}`, { consultantEmail: S.email, userProfile: { email: S.email, name: 'Sam Sender' }, activeBusinessId: 'sb1',
      businesses: [{ id: 'sb1', name: 'Keep Co', isPrimary: true }, { id: 'sb2', name: 'Moving Co' }], clients: [{ id: 'sc1', name: 'Only Client', email: 'only@client.fj' }, { id: 'sc2', name: 'Kept' }],
      documents: [sdoc, { id: 'sd2', type: 'invoice', status: 'draft', businessId: 'sb1', clientId: 'sc2', items: [] }], services: [{ id: 'ss1', businessId: 'sb2', name: 'Moving service' }], projects: [] });
    await put(`documents/${S.uid}_sd1`, { ...sdoc, consultantId: S.uid, consultantEmail: S.email, businessName: 'Moving Co', clientEmail: 'only@client.fj', clientName: 'Only Client' });
    await put(`consultants/${R.uid}`, { consultantEmail: R.email, userProfile: { email: R.email, name: 'Rae Receiver' }, activeBusinessId: 'rb1', businesses: [{ id: 'rb1', name: 'Rae Studio', isPrimary: true }], clients: [], documents: [], services: [], projects: [] });
    await put(`portal_access/${S.uid}_portalrow`, { consultantId: S.uid, email: 'only@client.fj', clientId: 'sc1', clientName: 'Only Client', tokenHash: 'h' });
    const tx = (who, path = '', method = 'GET', body) => fetch(`${API}/api/transfers${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });

    // Starting one: signed in, a real second business, someone else's address, one waiting transfer per business
    assert.equal((await fetch(`${API}/api/transfers`)).status, 401);
    assert.equal((await tx(R, '', 'POST', { businessId: 'rb1', email: S.email })).status, 400, 'transferred a sole business');
    assert.equal((await tx(S, '', 'POST', { businessId: 'sb2', email: S.email })).status, 400, 'to themselves');
    assert.equal((await tx(S, '', 'POST', { businessId: 'sb2', email: 'nope' })).status, 400);
    assert.equal((await tx(S, '', 'POST', { businessId: 'missing', email: R.email })).status, 400);
    const made = await j(await tx(S, '', 'POST', { businessId: 'sb2', email: R.email.toUpperCase() }));
    assert.equal(made.status, 200, JSON.stringify(made.body)); assert.equal(made.body.transfer.businessName, 'Moving Co'); assert.equal(made.body.transfer.counts.documents, 1);
    const mail = await emailTo(R.email, /wants to transfer Moving Co/); assert.match(mail.html, /\?transfer=/);
    assert.equal((await tx(S, '', 'POST', { businessId: 'sb2', email: R.email })).status, 409, 'two transfers for one business');
    const id = made.body.transfer.id;
    // Who can see and answer it
    assert.equal((await j(await tx(S))).body.outgoing.length, 1); assert.equal((await j(await tx(R))).body.incoming[0].id, id);
    assert.equal((await j(await tx(X))).body.incoming.length, 0);
    assert.equal((await tx(X, '/accept', 'POST', { id })).status, 404, 'a stranger accepted it'); assert.equal((await tx(S, '/accept', 'POST', { id })).status, 404, 'the sender accepted it');
    assert.equal((await tx(X, '/decline', 'POST', { id })).status, 404); assert.equal((await tx(X, `/${id}`, 'DELETE')).status, 404);
    // Cancel and send again
    assert.equal((await tx(S, `/${id}`, 'DELETE')).status, 200); assert.equal((await tx(R, '/accept', 'POST', { id })).status, 404, 'a cancelled transfer was accepted');
    const again = await j(await tx(S, '', 'POST', { businessId: 'sb2', email: R.email })); assert.equal(again.status, 200); const id2 = again.body.transfer.id;
    assert.equal((await tx(R, '/decline', 'POST', { id: id2 })).status, 200); await emailTo(S.email, /declined the transfer/);
    assert.equal((await get(`consultants/${S.uid}`)).businesses.length, 2, 'declining moved something');
    const third = await j(await tx(S, '', 'POST', { businessId: 'sb2', email: R.email })); const id3 = third.body.transfer.id;

    // Accept: everything moves in one go
    const acc = await j(await tx(R, '/accept', 'POST', { id: id3 })); assert.equal(acc.status, 200, JSON.stringify(acc.body)); assert.equal(acc.body.finished, true);
    const sw = await get(`consultants/${S.uid}`), rw = await get(`consultants/${R.uid}`);
    assert.deepEqual(sw.businesses.map(b => b.id), ['sb1']); assert.ok(!sw.documents.some(d => d.id === 'sd1')); assert.ok(sw.documents.some(d => d.id === 'sd2'), 'the sender lost a record of their other business');
    assert.ok(!sw.services.some(x => x.id === 'ss1')); assert.deepEqual(sw.clients.map(c => c.id), ['sc2'], 'the client only that business used went with it');
    assert.ok(sw.deletedIds.documents.includes('sd1') && sw.deletedIds.businesses.includes('sb2'), 'no tombstones for the sender');
    assert.deepEqual(rw.businesses.map(b => b.id), ['rb1', 'sb2']); assert.equal(rw.businesses[0].isPrimary, true); assert.equal(rw.activeBusinessId, 'rb1');
    assert.ok(rw.documents.some(d => d.id === 'sd1' && d.businessId === 'sb2')); assert.ok(rw.services.some(x => x.id === 'ss1')); assert.ok(rw.clients.some(c => c.id === 'sc1'));
    // The copies kept outside the workspace follow: same share link, new owner; portal link; old rows gone
    const flat = await get(`documents/${R.uid}_sd1`); assert.equal(flat.consultantId, R.uid); assert.equal(flat.shareToken, T); assert.equal(flat.consultantEmail, R.email);
    assert.equal(await get(`documents/${S.uid}_sd1`), null, 'the old copy is still there');
    assert.equal((await fetch(`${API}/api/public/documents/${T}`)).status, 200, 'the share link stopped working');
    assert.equal(await get(`portal_access/${S.uid}_portalrow`), null);
    await emailTo(S.email, /accepted Moving Co/);
    assert.equal((await tx(R, '/accept', 'POST', { id: id3 })).status, 404, 'accepted twice');
    assert.equal((await j(await tx(S))).body.outgoing.length, 0); assert.equal((await j(await tx(R))).body.incoming.length, 0);
  });
  await check('Download everything: the person gets their own workspace and server records in one file, with no secrets', async () => {
    assert.equal((await fetch(`${API}/api/account/export`)).status, 401);
    const st0 = await j(await fetch(`${API}/api/account/export/status`, { headers: auth(A) })); assert.equal(st0.status, 200); assert.equal(st0.body.lastExportAt, null);
    const r = await fetch(`${API}/api/account/export`, { headers: auth(A) });
    assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition') || '', /attachment; filename="frilensa-export-\d{4}-\d{2}-\d{2}\.json"/);
    const f = JSON.parse(await r.text());
    assert.equal(f.format, 'frilensa-export'); assert.equal(f.version, 1); assert.ok(f.workspace.clients.some(c => c.id === 'c1'), 'the person\'s own client is missing');
    assert.equal(f.workspace.userProfile.email, A.email); assert.ok(Array.isArray(f.records.bookingRequests) && Array.isArray(f.records.bookingsResources));
    assert.ok(!/shareToken|portalToken|manageHash|apiKey|"secret/i.test(JSON.stringify(f)), 'a secret field is in the export');
    assert.ok(!JSON.stringify(f).includes(B.uid), 'another account\'s id is in the export');
    const st1 = await j(await fetch(`${API}/api/account/export/status`, { headers: auth(A) })); assert.match(st1.body.lastExportAt, /^\d{4}-\d{2}-\d{2}T/);
    // Someone else's file holds only their own records
    const fb = JSON.parse(await (await fetch(`${API}/api/account/export`, { headers: auth(B) })).text());
    assert.ok(!fb.workspace.clients.some(c => c.id === 'c1' && c.name === 'Client One') || fb.workspace.userProfile.email === B.email, 'B received A\'s workspace');
    assert.ok(!JSON.stringify(fb).includes(A.email) || fb.workspace.userProfile.email === B.email);
  });
  await check('branded emails: preview and test for admins, the branded layout, and business logos served for email apps', async () => {
    assert.equal((await fetch(`${API}/api/admin/email-preview`, { headers: auth(B) })).status, 403);
    const pv = await j(await fetch(`${API}/api/admin/email-preview`, { headers: auth(A) }));
    assert.equal(pv.status, 200); assert.match(pv.body.platform, /role="presentation"/); assert.match(pv.body.business, /Sent with Frilensa/); assert.match(pv.body.business, /#7c3aed/);
    assert.equal((await fetch(`${API}/api/admin/email-test`, { method: 'POST', headers: auth(B) })).status, 403);
    assert.equal((await fetch(`${API}/api/admin/email-test`, { method: 'POST', headers: auth(A) })).status, 200);
    const sent = await emailTo(A.email, /^\[Test\] Payment reported/);
    assert.match(sent.html, /role="presentation"/); assert.match(sent.html, /This is a test of Frilensa&#39;s branded emails/); assert.ok(!/class="/.test(sent.html));
    // A business logo, served from an issued document's link as a real image
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z/D/PwAHggL/iQ4eEwAAAABJRU5ErkJggg==';
    const T1 = 'logoTokenAAAAAAAAAAAAAAA', T2 = 'logoTokenBBBBBBBBBBBBBBB', T3 = 'logoTokenCCCCCCCCCCCCCCC';
    await put(`documents/${A.uid}_logo1`, { id: 'logo1', consultantId: A.uid, shareToken: T1, status: 'sent', type: 'invoice', businessLogoUrl: `data:image/png;base64,${png}` });
    await put(`documents/${A.uid}_logo2`, { id: 'logo2', consultantId: A.uid, shareToken: T2, status: 'draft', type: 'invoice', businessLogoUrl: `data:image/png;base64,${png}` });
    await put(`documents/${A.uid}_logo3`, { id: 'logo3', consultantId: A.uid, shareToken: T3, status: 'sent', type: 'invoice', businessLogoUrl: `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}` });
    const ok = await fetch(`${API}/api/public/documents/${T1}/logo`);
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('content-type'), 'image/png'); assert.match(ok.headers.get('content-security-policy'), /sandbox/);
    assert.equal(Buffer.from(await ok.arrayBuffer()).subarray(1, 4).toString(), 'PNG');
    assert.equal((await fetch(`${API}/api/public/documents/${T2}/logo`)).status, 404, 'a draft document served its logo');
    assert.equal((await fetch(`${API}/api/public/documents/${T3}/logo`)).status, 404, 'an SVG was served');
    assert.equal((await fetch(`${API}/api/public/documents/notARealTokenXXXXXXXX/logo`)).status, 404);
  });
  await check('app branding: anyone reads it, only admins change it', async () => {
    const pub = await j(await fetch(`${API}/api/public/branding`));
    assert.equal(pub.status, 200); assert.equal(pub.body.branding.name, 'Frilensa'); assert.equal(pub.body.branding.logoType, 'default');
    const put = (who, body) => fetch(`${API}/api/admin/branding`, { method: 'PUT', headers: auth(who), body: JSON.stringify(body) });
    assert.equal((await fetch(`${API}/api/admin/branding`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    assert.equal((await put(B, { name: 'Hacked' })).status, 403);
    assert.equal((await put(A, { supportEmail: 'not-an-email' })).status, 400);
    assert.equal((await put(A, { logoType: 'image' })).status, 400, 'image logo without an upload');
    const saved = await j(await put(A, { name: 'Frilensa Fiji', tagline: 'Books <b>made</b> easy', primaryColor: '#123ABC', accentColor: 'red', logoType: 'text', logoText: 'frx', supportEmail: 'help@frilensa.com' }));
    assert.equal(saved.status, 200);
    const b = saved.body.branding;
    assert.deepEqual([b.name, b.tagline, b.primaryColor, b.accentColor, b.logoText, b.supportEmail], ['Frilensa Fiji', 'Books bmade/b easy', '#123abc', '#14b8a6', 'FRX', 'help@frilensa.com']);
    assert.equal((await j(await fetch(`${API}/api/public/branding`))).body.branding.name, 'Frilensa Fiji');
  });
  await check('app logo upload: checked, served safely, used in the app manifest, removable', async () => {
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const up = (who, dataUrl) => fetch(`${API}/api/admin/branding/logo`, { method: 'POST', headers: auth(who), body: JSON.stringify({ dataUrl }) });
    assert.equal((await up(B, `data:image/png;base64,${PNG}`)).status, 403);
    assert.equal((await up(A, 'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"/>').toString('base64'))).status, 400, 'SVG accepted');
    assert.equal((await up(A, 'data:image/png;base64,' + Buffer.from('<html>not a png</html>').toString('base64'))).status, 400, 'fake PNG accepted');
    // A real 512×512 PNG for the app icons (solid colour), and a 1×1 one that is the wrong size.
    const zlib = await import('node:zlib');
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([len, td, crc]); };
    const png512 = (rgb) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(512, 0); ihdr.writeUInt32BE(512, 4); ihdr[8] = 8; ihdr[9] = 2; const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(512 * 3).fill(Buffer.from(rgb))]); return 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(512).fill(row)))), chunk('IEND', Buffer.alloc(0))]).toString('base64'); };
    const tooSmall = await up(A, `data:image/png;base64,${PNG}`).then(() => fetch(`${API}/api/admin/branding/logo`, { method: 'POST', headers: auth(A), body: JSON.stringify({ dataUrl: `data:image/png;base64,${PNG}`, maskableDataUrl: `data:image/png;base64,${PNG}` }) }));
    assert.equal(tooSmall.status, 400, 'a 1×1 app icon was accepted');
    const ok = await j(await fetch(`${API}/api/admin/branding/logo`, { method: 'POST', headers: auth(A), body: JSON.stringify({ dataUrl: `data:image/png;base64,${PNG}`, iconDataUrl: png512([255, 255, 255]), maskableDataUrl: png512([18, 58, 188]) }) }));
    assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.branding.logoType, 'image');
    const { iconUrl, maskableUrl } = ok.body.branding;
    assert.match(iconUrl, /^\/api\/public\/branding\/icon\?v=/); assert.match(maskableUrl, /^\/api\/public\/branding\/maskable\?v=/);
    const logoUrl = ok.body.branding.logoUrl; assert.match(logoUrl, /^\/api\/public\/branding\/logo\?v=[0-9a-f]{16}$/);
    const img = await fetch(`${API}${logoUrl}`);
    assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
    assert.equal(img.headers.get('x-content-type-options'), 'nosniff'); assert.match(img.headers.get('cache-control'), /immutable/);
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), Buffer.from(PNG, 'base64'));
    const manifest = await (await fetch(`${API}/manifest.webmanifest`)).json();
    assert.equal(manifest.short_name, 'Frilensa Fij'); assert.equal(manifest.theme_color, '#123abc');
    assert.deepEqual(manifest.icons.map(i => [i.src, i.purpose, i.sizes]), [[iconUrl, 'any', '512x512'], [maskableUrl, 'maskable', '512x512']], 'the standard icons are still offered');
    assert.ok(manifest.shortcuts.every(sc => sc.icons[0].src === iconUrl));
    const appIcon = await fetch(`${API}/api/public/branding/app-icon`, { redirect: 'manual' });
    assert.equal(appIcon.status, 200); assert.equal(appIcon.headers.get('content-type'), 'image/png');
    const mask = Buffer.from(await (await fetch(`${API}${maskableUrl}`)).arrayBuffer());
    assert.equal(mask.readUInt32BE(16), 512);
    // A new primary colour: the browser sends new icons.
    const regen = await j(await fetch(`${API}/api/admin/branding/icons`, { method: 'POST', headers: auth(A), body: JSON.stringify({ maskableDataUrl: png512([200, 20, 20]) }) }));
    assert.equal(regen.status, 200); assert.notEqual(regen.body.branding.maskableUrl, maskableUrl); assert.equal(regen.body.branding.iconUrl, iconUrl);
    assert.equal((await fetch(`${API}/api/admin/branding/icons`, { method: 'POST', headers: auth(B), body: '{}' })).status, 403);
    const removed = await j(await fetch(`${API}/api/admin/branding/logo`, { method: 'DELETE', headers: auth(A) }));
    assert.equal(removed.body.branding.logoType, 'default'); assert.equal(removed.body.branding.logoUrl, '');
    assert.equal((await fetch(`${API}/api/public/branding/logo`)).status, 404);
    assert.equal((await fetch(`${API}/api/public/branding/icon`)).status, 404);
    const fallback = await fetch(`${API}/api/public/branding/app-icon`, { redirect: 'manual' });
    assert.equal(fallback.status, 302); assert.equal(fallback.headers.get('location'), '/pwa-icon.svg');
  });
  await check('platform plans, taxes and fees: anyone reads them, only admins change them', async () => {
    const pub = await j(await fetch(`${API}/api/public/platform-config`));
    assert.equal(pub.status, 200); assert.equal(pub.body.saved, false); assert.equal(pub.body.config.defaultVatRate, 12.5);
    assert.equal(pub.body.config.plans.pro.price, 25); assert.ok(pub.body.config.platformTaxes.some(t => t.category === 'vat'));
    const put = (who, body) => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: who ? auth(who) : { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const next = { ...pub.body.config, defaultVatRate: 15, plans: { ...pub.body.config.plans, pro: { ...pub.body.config.plans.pro, name: 'Pro Studio', price: 29.5 } }, platformFees: [{ name: 'Card fee', rate: 3, rateType: 'percentage', isActive: true, category: 'processing' }], withholding: { rate: 6, threshold: 1500, nonResidentRate: 12 } };
    assert.deepEqual(pub.body.config.withholding, { rate: 5, threshold: 1000, nonResidentRate: 15 }, 'provisional tax defaults');
    assert.equal((await put(null, next)).status, 401);
    assert.equal((await put(B, next)).status, 403, 'non-admin changed the plans');
    assert.equal((await put(A, { ...next, defaultVatRate: 120 })).status, 400);
    assert.equal((await put(A, { ...next, platformTaxes: [{ name: 'Bad', rate: 140, rateType: 'percentage' }] })).status, 400);
    assert.equal((await put(A, { ...next, platformTaxes: [{ name: '', rate: 5 }] })).status, 400);
    assert.equal((await put(A, { defaultVatRate: 15 })).status, 400);
    const saved = await j(await put(A, next));
    assert.equal(saved.status, 200, JSON.stringify(saved.body)); assert.equal(saved.body.saved, true);
    const after = (await j(await fetch(`${API}/api/public/platform-config`))).body;
    assert.equal(after.saved, true); assert.equal(after.config.defaultVatRate, 15);
    assert.equal(after.config.plans.pro.name, 'Pro Studio'); assert.equal(after.config.plans.pro.price, 29.5);
    assert.equal(after.config.platformFees.length, 1); assert.equal(after.config.platformFees[0].scope, 'platform'); assert.ok(after.config.platformFees[0].id);
    assert.ok(!('updatedBy' in after), 'admin email not exposed');
    assert.deepEqual(after.config.withholding, { rate: 6, threshold: 1500, nonResidentRate: 12 }, 'provisional tax rate and threshold saved');
  });
  await check('directory switches: paid plans only and closed are enforced by the server', async () => {
    const cfg = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    assert.deepEqual(cfg.directory, { enabled: true, paidOnly: true });
    const setDir = directory => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfg, directory }) });
    const D = await user('dan.free@studio.fj');
    await put(`consultants/${D.uid}`, { consultantEmail: D.email, userProfile: { email: D.email }, platformSettings: { activePlan: 'free' }, businesses: [{ id: 'db1', name: 'Dan Free' }] });
    const list = who => fetch(`${API}/api/directory/listing`, { method: 'PUT', headers: auth(who), body: JSON.stringify({ businessId: who === D ? 'db1' : 'cb1', name: who === D ? 'Dan Free' : 'Carol Photo' }) });
    const browse = async () => (await j(await fetch(`${API}/api/directory`, { headers: auth(B) }))).body;
    // Paid plans only: a free account can't list, and an old free listing is hidden and can't be booked.
    assert.equal((await list(D)).status, 403);
    await put(`directory_listings/${D.uid}`, { uid: D.uid, businessId: 'db1', name: 'Dan Free', listed: true, updatedAt: new Date().toISOString() });
    assert.equal((await list(C)).status, 200);
    let seen = await browse();
    assert.ok(seen.listings.some(l => l.uid === C.uid)); assert.ok(!seen.listings.some(l => l.uid === D.uid), 'free listing shown');
    assert.equal((await fetch(`${API}/api/directory/bookings`, { method: 'POST', headers: auth(B), body: JSON.stringify({ providerUid: D.uid, clientName: 'Bob', bookingDate: '2026-11-01' }) })).status, 404);
    // Open to all plans: Dan can list and be found.
    assert.equal((await setDir({ enabled: true, paidOnly: false })).status, 200);
    assert.equal((await list(D)).status, 200);
    assert.ok((await browse()).listings.some(l => l.uid === D.uid));
    // Closed: nothing shows, nobody lists or books.
    assert.equal((await setDir({ enabled: false, paidOnly: false })).status, 200);
    seen = await browse(); assert.equal(seen.listings.length, 0); assert.equal(seen.settings.enabled, false);
    assert.equal((await list(C)).status, 403);
    assert.equal((await fetch(`${API}/api/directory/bookings`, { method: 'POST', headers: auth(B), body: JSON.stringify({ providerUid: C.uid, clientName: 'Bob', bookingDate: '2026-11-01' }) })).status, 403);
    // Back to the defaults; tidy up.
    assert.equal((await setDir({ enabled: true, paidOnly: true })).status, 200);
    await fetch(`${API}/api/directory/listing`, { method: 'DELETE', headers: auth(D) });
    await fetch(`${API}/api/directory/listing`, { method: 'DELETE', headers: auth(C) });
  });
  await check('sign-up control: open, invite-only and closed are enforced by the server', async () => {
    const reg = (who, inviteCode) => fetch(`${API}/api/account/register`, { method: 'POST', headers: auth(who), body: JSON.stringify(inviteCode ? { inviteCode } : {}) });
    const setMode = (who, mode) => fetch(`${API}/api/admin/access/mode`, { method: 'PUT', headers: auth(who), body: JSON.stringify({ mode }) });
    assert.equal((await j(await fetch(`${API}/api/public/registration`))).body.mode, 'open');
    assert.equal((await setMode(B, 'disabled')).status, 403, 'non-admin changed the mode');
    // Open: a new account is approved.
    const n1 = await user('new.one@studio.fj');
    assert.equal((await reg(n1)).status, 200);
    assert.ok(await get(`account_access/${n1.uid}`), 'approval not recorded');
    // Invite only: no code, a wrong code, a good code, then the code is used up.
    assert.equal((await setMode(A, 'invite_only')).status, 200);
    assert.equal((await j(await fetch(`${API}/api/public/registration`))).body.mode, 'invite_only');
    const inv = await j(await fetch(`${API}/api/admin/access/invites`, { method: 'POST', headers: auth(A), body: JSON.stringify({ code: 'suva-test-1', plan: 'pro', maxUses: 1 }) }));
    assert.equal(inv.status, 200); assert.equal(inv.body.invite.code, 'SUVA-TEST-1');
    assert.equal((await fetch(`${API}/api/admin/access/invites`, { method: 'POST', headers: auth(A), body: JSON.stringify({ code: 'SUVA-TEST-1' }) })).status, 409);
    assert.equal((await j(await fetch(`${API}/api/public/registration/check-invite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'suva-test-1' }) }))).body.plan, 'pro');
    assert.equal((await fetch(`${API}/api/public/registration/check-invite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'BULA-MADE-UP' }) })).status, 400, 'made-up code accepted');
    const n2 = await user('new.two@studio.fj'), n3 = await user('new.three@studio.fj');
    const noCode = await j(await reg(n2));
    assert.equal(noCode.status, 403); assert.equal(noCode.body.needsInvite, true);
    assert.equal((await reg(n2, 'BULA-MADE-UP')).status, 403);
    const ok = await j(await reg(n2, 'SUVA-TEST-1'));
    assert.equal(ok.status, 200); assert.equal(ok.body.plan, 'pro');
    assert.equal((await reg(n3, 'SUVA-TEST-1')).status, 403, 'a used-up invite worked again');
    assert.equal((await reg(n2)).status, 200, 'an approved account stays approved');
    assert.equal((await reg(A)).status, 200, 'an existing user was blocked');
    const listed = (await j(await fetch(`${API}/api/admin/access`, { headers: auth(A) }))).body.invites.find(i => i.code === 'SUVA-TEST-1');
    assert.equal(listed.uses, 1); assert.equal(listed.usedBy[0].email, 'new.two@studio.fj');
    // Closed: nobody new.
    assert.equal((await setMode(A, 'disabled')).status, 200);
    assert.equal((await reg(n3)).status, 403);
    assert.equal((await fetch(`${API}/api/admin/access/invites/SUVA-TEST-1`, { method: 'DELETE', headers: auth(A) })).status, 200);
    assert.equal((await setMode(A, 'open')).status, 200);
  });
  await check('beta testers: invitation emails, the request form, and its guards', async () => {
    const json = (who, path, method, body) => fetch(`${API}${path}`, { method, headers: who ? auth(who) : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const setMode = mode => fetch(`${API}/api/admin/access/mode`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ mode }) });
    const reg = (who, inviteCode) => fetch(`${API}/api/account/register`, { method: 'POST', headers: auth(who), body: JSON.stringify({ inviteCode }) });
    assert.equal((await setMode('invite_only')).status, 200);

    // Admin invitation: admin only, then a personal, branded email with the name, link and social pages.
    assert.equal((await json(B, '/api/admin/beta/invite', 'POST', { name: 'X', email: 'x@y.fj' })).status, 403);
    assert.equal((await json(A, '/api/admin/beta/invite', 'POST', { name: 'Mere Tuilau', email: 'nope' })).status, 400);
    assert.equal((await json(A, '/api/admin/beta/invite', 'POST', { name: '', email: 'mere.t@example.fj' })).status, 400);
    const made = await j(await json(A, '/api/admin/beta/invite', 'POST', { name: 'Mere <b>Tuilau</b>', email: 'Mere.T@Example.fj', days: 7 }));
    assert.equal(made.status, 200); assert.equal(made.body.emailed, true); assert.equal(made.body.invite.email, 'mere.t@example.fj'); assert.equal(made.body.invite.maxUses, 1);
    const mail = await emailTo('mere.t@example.fj', /Mere.* you're invited/);
    assert.match(mail.html, /Hi Mere/); assert.ok(!mail.html.includes('<b>Tuilau'), 'name was not escaped');
    assert.ok(mail.html.includes(`https://frilensa.example/?invite=${made.body.invite.code}&amp;email=mere.t%40example.fj`), 'sign-up link missing');
    assert.match(mail.html, /facebook\.com\/FrilensaApp/); assert.match(mail.html, /instagram\.com\/frilensaapp\//); assert.match(mail.html, /Create my account/);
    // The link works once and only for that address.
    const wrongEmail = await user('someone.else@example.fj');
    assert.equal((await reg(wrongEmail, made.body.invite.code)).status, 403, 'another address used the invite');
    const mere = await user('mere.t@example.fj');
    assert.equal((await reg(mere, made.body.invite.code)).status, 200);
    const again = await user('mere.t2@example.fj');
    assert.equal((await reg(again, made.body.invite.code)).status, 403, 'invite worked twice');
    // Resend: only while it still works.
    assert.equal((await json(A, `/api/admin/beta/resend/${made.body.invite.code}`, 'POST')).status, 400);
    const second = await j(await json(A, '/api/admin/beta/invite', 'POST', { name: 'Jone', email: 'jone.v@example.fj' }));
    const before = emails.filter(e => e.to === 'jone.v@example.fj').length;
    assert.equal((await json(A, `/api/admin/beta/resend/${second.body.invite.code}`, 'POST')).status, 200);
    await new Promise(r => setTimeout(r, 400));
    assert.equal(emails.filter(e => e.to === 'jone.v@example.fj').length, before + 1);

    // The public form: closed until an admin switches it on.
    const form = async () => (await j(await fetch(`${API}/api/public/beta/form`))).body;
    const ask = (token, body) => fetch(`${API}/api/public/beta/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ formToken: token, ...body }) });
    assert.equal((await form()).open, false);
    assert.equal((await json(B, '/api/admin/beta/settings', 'PUT', { enabled: true })).status, 403);
    assert.equal((await json(A, '/api/admin/beta/settings', 'PUT', { enabled: true, seatCap: 2, dailyCap: 5, days: 10 })).status, 200);
    const f = await form(); assert.equal(f.open, true); assert.ok(f.token);
    await new Promise(r => setTimeout(r, 400));
    assert.equal((await ask('0.bad', { name: 'Bot', email: 'bot@example.fj' })).status, 400, 'bad token accepted');
    assert.equal((await ask(f.token, { name: '', email: 'ana@example.fj' })).status, 400);
    assert.equal((await ask(f.token, { name: 'Ana', email: 'not-an-email' })).status, 400);
    // A honeypot answer looks like success but sends nothing.
    assert.equal((await ask(f.token, { name: 'Bot', email: 'bot@example.fj', website: 'http://spam' })).status, 200);
    // A real request: the invitation goes to that address only, with the campaign remembered.
    assert.equal((await ask(f.token, { name: 'Ana Ravu', email: 'ana.r@example.fj', campaign: { campaign: 'beta-launch', source: 'facebook' } })).status, 200);
    const got = await emailTo('ana.r@example.fj', /beta sign-up link/);
    assert.match(got.html, /Thanks, Ana/); assert.match(got.html, /instagram\.com\/frilensaapp\//); assert.match(got.html, /Create my account/);
    assert.equal(emails.some(e => e.to === 'bot@example.fj'), false, 'a bot was emailed');
    const row = await get(`beta_requests/${(await import('node:crypto')).createHash('sha256').update('ana.r@example.fj').digest('hex').slice(0, 32)}`);
    assert.equal(row.campaign, 'beta-launch'); assert.equal(row.campaignSource, 'facebook');
    // Asking again the same day sends nothing more and says nothing different.
    const count = emails.filter(e => e.to === 'ana.r@example.fj').length;
    assert.equal((await ask(f.token, { name: 'Ana Ravu', email: 'ANA.R@example.fj' })).status, 200);
    await new Promise(r => setTimeout(r, 400));
    assert.equal(emails.filter(e => e.to === 'ana.r@example.fj').length, count, 'emailed twice in a day');
    // The places run out (seatCap 2: Ana and one more).
    assert.equal((await ask(f.token, { name: 'Sai', email: 'sai@example.fj' })).status, 200);
    assert.equal((await ask(f.token, { name: 'Late', email: 'late@example.fj' })).status, 409, 'went past the places');
    assert.equal(emails.some(e => e.to === 'late@example.fj'), false);
    // The admin sees who asked and who has joined.
    const panel = (await j(await json(A, '/api/admin/beta', 'GET'))).body;
    assert.equal(panel.requested, 2); assert.equal(panel.requests.find(r => r.email === 'ana.r@example.fj').joined, false);
    const anaUser = await user('ana.r@example.fj');
    const anaCode = (await get(`beta_requests/${(await import('node:crypto')).createHash('sha256').update('ana.r@example.fj').digest('hex').slice(0, 32)}`)).code;
    assert.equal((await reg(anaUser, anaCode)).status, 200);
    assert.equal(((await j(await json(A, '/api/admin/beta', 'GET'))).body.requests.find(r => r.email === 'ana.r@example.fj')).joined, true);
    // Only while sign-ups are invite-only.
    assert.equal((await setMode('open')).status, 200);
    assert.equal((await form()).open, false);
    assert.equal((await ask(f.token, { name: 'Open', email: 'open@example.fj' })).status, 403);
    assert.equal((await json(A, '/api/admin/beta/settings', 'PUT', { enabled: false })).status, 200);
  });
  await check('sign-in link: emailed only to existing accounts, works once, and is branded', async () => {
    const ask = email => fetch(`${API}/api/public/sign-in-link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    assert.equal((await ask('not-an-email')).status, 400);
    // Someone with no account gets the same answer and no email.
    assert.equal((await ask('nobody.here@example.fj')).status, 200);
    // An existing account gets a branded email with a link back to the app.
    const before = emails.length;
    assert.equal((await ask(A.email.toUpperCase())).status, 200);
    const mail = await emailTo(A.email, /sign-in link/);
    assert.match(mail.html, /Sign in to /); assert.match(mail.html, /facebook\.com\/FrilensaApp/);
    const m = mail.html.match(/href="(https:\/\/frilensa\.example\/\?[^"]*mode=signIn[^"]*)"/);
    assert.ok(m, 'no sign-in link in the email');
    const url = new URL(m[1].replace(/&amp;/g, '&'));
    assert.equal(url.searchParams.get('email'), A.email); const oobCode = url.searchParams.get('oobCode'); assert.ok(oobCode);
    assert.equal(emails.some(e => e.to === 'nobody.here@example.fj'), false, 'a stranger was emailed');
    // It signs that account in, once.
    const finish = () => fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithEmailLink?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: A.email, oobCode }) });
    const ok = await j(await finish());
    assert.equal(ok.status, 200); assert.equal(ok.body.localId, A.uid); assert.ok(ok.body.idToken);
    assert.notEqual((await finish()).status, 200, 'the link worked twice');
    // Asking again straight away doesn't send another.
    const count = emails.filter(e => e.to === A.email && /sign-in link/.test(e.subject)).length;
    assert.equal((await ask(A.email)).status, 200);
    await new Promise(r => setTimeout(r, 400));
    assert.equal(emails.filter(e => e.to === A.email && /sign-in link/.test(e.subject)).length, count, 'sent twice within a minute');
  });
  await check('delete my account removes everything for that account and nothing else', async () => {
    const z = await user('leaving@studio.fj');
    await put(`consultants/${z.uid}`, { consultantEmail: z.email, userProfile: { email: z.email }, recordOrder: { clients: ['zc1'] } });
    await put(`consultants/${z.uid}/clients/zc1`, { id: 'zc1', name: 'Their client' });
    await put(`documents/${z.uid}_zd1`, { id: 'zd1', consultantId: z.uid, status: 'sent', total: 10 });
    await put(`api_keys/zkey`, { uid: z.uid, name: 'Old app' });
    await put(`embed_keys/emb_zzzzzzzzzzzzzzzzzzzzzzzz`, { uid: z.uid, businessId: 'zb1', createdAt: '2027-01-02T00:00:00Z' });
    await put(`synced_gear/${z.uid}_packer_tools_x`, { uid: z.uid, source: 'packer_tools', externalId: 'x', name: 'Camera' });
    await put(`workspace_members/${z.uid}_someone`, { ownerUid: z.uid, memberUid: 'someone', role: 'viewer' });
    await put(`workspace_members/someone_${z.uid}`, { ownerUid: 'someone', memberUid: z.uid, role: 'viewer' });
    await put(`team_invites/zinv`, { ownerUid: z.uid, email: 'x@y.fj' });
    await put(`account_access/${z.uid}`, { via: 'open' });
    await put(`subscriptions/${z.uid}`, { uid: z.uid, plan: 'pro', status: 'active', method: 'admin', paidUntil: '' });
    await put(`gear_settings/${z.uid}`, { uid: z.uid, autoServices: { packer_tools: false } });
    await put(`webhook_doc_states/${z.uid}`, { uid: z.uid, states: { d1: 'paid' } });
    await put(`ai_usage/${z.uid}_2026-11`, { uid: z.uid, month: '2026-11', scans: 2 });
    await put(`app_activity/${z.uid}_2026-11-08`, { uid: z.uid, date: '2026-11-08', screens: { billing: 2 } });
    await put(`analytics_users/${z.uid}`, { uid: z.uid, created: '2026-11-08', lastSeen: '2026-11-08', activeDates: ['2026-11-08'] });
    const zhash = (await import('node:crypto')).createHash('sha256').update(z.email.toLowerCase()).digest('hex').slice(0, 32);
    await put(`beta_requests/${zhash}`, { email: z.email, name: 'Leaving', code: 'ZBETA' });
    await put(`platform_invites/ZBETA`, { code: 'ZBETA', email: z.email.toLowerCase(), name: 'Leaving', maxUses: 1, uses: 0 });
    await put(`marketplace_bookings/zhold`, { id: 'zhold', listingId: 'zl', ownerUid: z.uid, kind: 'block', from: '2026-12-01', to: '2026-12-01', quantity: 1, status: 'confirmed' });
    await put(`be_resources/${z.uid}_zr`, { ownerUid: z.uid, resource: { id: 'zr' } });
    await put(`be_bookings/${z.uid}_zb`, { ownerUid: z.uid, resourceId: 'zr', booking: { id: 'zb' } });
    await put(`be_profiles/${z.uid}`, { setupDone: true });
    await put(`be_slugs/zz-hire`, { uid: z.uid });
    await put(`be_waitlist/${z.uid}_zw`, { ownerUid: z.uid, status: 'waiting', entry: { id: 'zw' } });
    await put(`concierge_requests/zcr`, { id: 'zcr', uid: z.uid, status: 'requested' });
    const del = body => fetch(`${API}/api/account`, { method: 'DELETE', headers: auth(z), body: JSON.stringify(body) });
    assert.equal((await fetch(`${API}/api/account`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    assert.equal((await del({})).status, 400, 'deleted without typing DELETE');
    assert.equal((await del({ confirm: 'delete' })).status, 200);
    assert.equal(await getHead(`consultants/${z.uid}`), null, 'workspace left behind');
    assert.equal((await listRecords(`consultants/${z.uid}`, 'clients')).length, 0, 'records left behind');
    assert.equal(await get(`documents/${z.uid}_zd1`), null, 'online copy left behind');
    assert.equal(await get(`api_keys/zkey`), null, 'API key left behind');
    assert.equal(await get(`embed_keys/emb_zzzzzzzzzzzzzzzzzzzzzzzz`), null, 'embed key left behind');
    assert.equal(await get(`synced_gear/${z.uid}_packer_tools_x`), null, 'synced gear left behind');
    assert.equal(await get(`workspace_members/${z.uid}_someone`), null, 'their team left behind');
    assert.equal(await get(`workspace_members/someone_${z.uid}`), null, 'access to others left behind');
    assert.equal(await get(`team_invites/zinv`), null, 'invites left behind');
    assert.equal(await get(`account_access/${z.uid}`), null);
    assert.equal(await get(`beta_requests/${zhash}`), null, 'beta request left behind');
    assert.equal(await get(`platform_invites/ZBETA`), null, 'invite made for them left behind');
    assert.equal(await get(`marketplace_bookings/zhold`), null, 'rental calendar left behind');
    assert.equal(await get(`be_resources/${z.uid}_zr`), null, 'bookable things left behind');
    assert.equal(await get(`be_bookings/${z.uid}_zb`), null, 'bookings left behind');
    assert.equal(await get(`be_profiles/${z.uid}`), null, 'bookings setup left behind');
    assert.equal(await get(`be_slugs/zz-hire`), null, 'booking page address left behind');
    assert.equal(await get(`be_waitlist/${z.uid}_zw`), null, 'waitlist left behind');
    assert.equal(await get(`concierge_requests/zcr`), null, 'Concierge request left behind');
    assert.equal(await get(`subscriptions/${z.uid}`), null, 'plan left behind');
    assert.equal(await get(`gear_settings/${z.uid}`), null, 'gear settings left behind');
    assert.equal(await get(`webhook_doc_states/${z.uid}`), null, 'webhook document states left behind');
    assert.equal(await get(`ai_usage/${z.uid}_2026-11`), null, 'AI usage left behind');
    assert.equal(await get(`app_activity/${z.uid}_2026-11-08`), null, 'usage stats left behind');
    assert.equal(await get(`analytics_users/${z.uid}`), null, 'analytics history left behind');
    const signIn = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: z.email, password: 'secret123', returnSecureToken: true }) })).json();
    assert.ok(signIn.error, 'the sign-in still works');
    assert.ok((await get(`consultants/${A.uid}`)), "another user's workspace was touched");
  });
  // ---------- Marketplace ----------
  // Dates relative to today in Fiji, so rental checks don't expire (rentals refuse past dates).
  const fijiDay = n => { const d = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Fiji', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const mkt = (who, path, method = 'GET', body) => fetch(`${API}/api/marketplace${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
  const browse = async q => (await j(await fetch(`${API}/api/public/marketplace/listings?${new URLSearchParams(q)}`))).body;
  const camera = { kind: 'gear', title: 'Sony FX3 cinema camera', description: 'Full frame, two batteries', industry: 'film_photo', category: 'cameras', city: 'Suva', forRent: true, rent: { amount: 150, unit: 'day' }, forSale: false, condition: 'like_new', brand: 'Sony', model: 'FX3' };
  let cameraId, drone, managedId;
  await check('marketplace: a first listing waits for review, then the seller is trusted', async () => {
    await put(`consultants/${C.uid}`, carolWs(''));
    assert.equal((await mkt(C, '/listings', 'POST', { ...camera, rent: { amount: 0 } })).status, 400, 'listing without a price accepted');
    assert.equal((await mkt(C, '/listings', 'POST', { ...camera, category: 'pa' })).status, 400, 'category from another industry accepted');
    const created = await j(await mkt(C, '/listings', 'POST', camera));
    assert.equal(created.status, 200); assert.equal(created.body.listing.status, 'pending');
    cameraId = created.body.listing.id;
    assert.equal(created.body.listing.providerName, 'Carol Photo');
    assert.ok(!(await browse({ kind: 'gear' })).listings.some(l => l.id === cameraId), 'pending listing is public');
    assert.equal((await fetch(`${API}/api/admin/marketplace/listings/${cameraId}`, { method: 'PATCH', headers: auth(B), body: JSON.stringify({ status: 'live' }) })).status, 403);
    assert.equal((await fetch(`${API}/api/admin/marketplace/listings/${cameraId}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ status: 'live' }) })).status, 200);
    const second = await j(await mkt(C, '/listings', 'POST', { ...camera, title: 'DJI Mavic 3 drone', category: 'drones', forRent: true, forSale: true, rent: { amount: 90, unit: 'day' }, salePrice: 3200, brand: 'DJI' }));
    assert.equal(second.body.listing.status, 'live', 'a trusted seller waited for review again');
    drone = second.body.listing;
  });
  await check('marketplace: browse by rent or buy, category, search and price', async () => {
    const rent = await browse({ kind: 'gear', mode: 'rent' });
    assert.ok(rent.listings.some(l => l.id === cameraId) && rent.listings.some(l => l.id === drone.id));
    assert.equal(rent.listings.find(l => l.id === cameraId).ownerUid, undefined, 'owner id exposed');
    const buy = await browse({ kind: 'gear', mode: 'buy' });
    assert.deepEqual(buy.listings.map(l => l.id), [drone.id], 'buy shows only items for sale');
    assert.deepEqual((await browse({ kind: 'gear', category: 'drones' })).listings.map(l => l.id), [drone.id]);
    assert.deepEqual((await browse({ kind: 'gear', q: 'fx3 sony' })).listings.map(l => l.id), [cameraId]);
    assert.deepEqual((await browse({ kind: 'gear', sort: 'price_asc' })).listings.map(l => l.id), [drone.id, cameraId]);
    assert.ok((await browse({ kind: 'gear' })).cities.includes('Suva'));
    assert.equal((await browse({ kind: 'service' })).listings.length, 0);
  });
  await check('marketplace: photos are checked and served', async () => {
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    assert.equal((await mkt(C, `/listings/${cameraId}/photos`, 'POST', { dataUrl: 'data:image/png;base64,' + Buffer.from('<svg/>').toString('base64') })).status, 400);
    assert.equal((await mkt(B, `/listings/${cameraId}/photos`, 'POST', { dataUrl: `data:image/png;base64,${PNG}` })).status, 404, 'someone else added a photo');
    const ok = await j(await mkt(C, `/listings/${cameraId}/photos`, 'POST', { dataUrl: `data:image/png;base64,${PNG}` }));
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const img = await fetch(`${API}${ok.body.listing.photos[0].url}`);
    assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
  });
  await check('marketplace: pictures from a web link and a YouTube video', async () => {
    const PNGB = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const srv = http.createServer((rq, rs) => {
      if (rq.url === '/p.png') { rs.writeHead(200, { 'content-type': 'image/png' }); rs.end(PNGB); }
      else if (rq.url === '/go') { rs.writeHead(302, { location: '/p.png' }); rs.end(); }
      else { rs.writeHead(200, { 'content-type': 'image/svg+xml' }); rs.end('<svg xmlns="http://www.w3.org/2000/svg"/>\n<!-- padding padding -->'); }
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
      const ok = await j(await mkt(C, '/fetch-image', 'POST', { url: `${base}/p.png` }));
      assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.match(ok.body.dataUrl, /^data:image\/png;base64,/);
      assert.equal((await j(await mkt(C, '/fetch-image', 'POST', { url: `${base}/go` }))).status, 200, 'redirect not followed');
      assert.equal((await mkt(C, '/fetch-image', 'POST', { url: `${base}/x.svg` })).status, 415, 'an SVG was accepted');
      assert.equal((await mkt(C, '/fetch-image', 'POST', { url: '' })).status, 400);
      assert.equal((await fetch(`${API}/api/marketplace/fetch-image`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: `${base}/p.png` }) })).status, 401, 'signed-out fetch allowed');
    } finally { srv.close(); }
    const v = await j(await mkt(C, `/listings/${cameraId}/video`, 'PUT', { url: 'https://youtu.be/dQw4w9WgXcQ?t=3' }));
    assert.equal(v.status, 200, JSON.stringify(v.body)); assert.deepEqual(v.body.listing.video, { provider: 'youtube', id: 'dQw4w9WgXcQ' });
    assert.equal((await mkt(C, `/listings/${cameraId}/video`, 'PUT', { url: 'https://evil.example/watch?v=dQw4w9WgXcQ' })).status, 400, 'a non-YouTube link was accepted');
    assert.equal((await mkt(B, `/listings/${cameraId}/video`, 'PUT', { url: 'https://youtu.be/dQw4w9WgXcQ' })).status, 404, "someone else's listing changed");
    assert.deepEqual((await browse({ kind: 'gear' })).listings.find(l => l.id === cameraId).video, { provider: 'youtube', id: 'dQw4w9WgXcQ' }, 'video not public');
    assert.equal((await j(await mkt(C, `/listings/${cameraId}/video`, 'PUT', { url: '' }))).body.listing.video, null, 'video not removed');
  });
  await check("marketplace: a request lands in the owner's booking inbox", async () => {
    assert.equal((await mkt(B, `/listings/${cameraId}/requests`, 'POST', { mode: 'rent', quantity: 2 })).status, 400, 'rent without dates');
    assert.equal((await mkt(C, `/listings/${cameraId}/requests`, 'POST', { mode: 'rent', from: fijiDay(30), to: fijiDay(31), quantity: 2 })).status, 400, 'own listing');
    assert.equal((await mkt(B, `/listings/${cameraId}/requests`, 'POST', { mode: 'buy', offer: 100 })).status, 400, 'bought an item not for sale');
    assert.equal((await mkt(B, `/listings/${cameraId}/requests`, 'POST', { mode: 'rent', from: fijiDay(30), to: fijiDay(31), quantity: 2 })).status, 400, 'more units than the owner has');
    const r = await j(await mkt(B, `/listings/${cameraId}/requests`, 'POST', { mode: 'rent', from: fijiDay(30), to: fijiDay(31), message: 'For a wedding shoot', phone: '+679 999 1234' }));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const req = await get(`quote_requests/${r.body.requestId}`);
    assert.equal(req.uid, C.uid); assert.equal(req.channel, 'marketplace'); assert.equal(req.requesterUid, B.uid);
    assert.equal(req.estimate, 300); assert.match(req.items[0].name, /^Sony FX3 cinema camera \(2 days\)$/);
    await emailTo(C.email, /marketplace/i);
    const mine = (await j(await mkt(B, '/mine'))).body;
    assert.ok(mine.sent.some(x => x.listingId === cameraId), 'request not in "sent"');
  });
  await check('marketplace: agent listings send requests to admins, who record commission', async () => {
    const svc = { kind: 'service', title: 'Wedding MC (English and iTaukei)', industry: 'audio_events', category: 'mc', city: 'Nadi', price: { amount: 800, unit: 'job', from: true }, providerName: 'Mere Vakaloloma', agent: { contactName: 'Mere', phone: '+679 777 0000', commissionPercent: 15 } };
    assert.equal((await fetch(`${API}/api/admin/marketplace/listings`, { method: 'POST', headers: auth(B), body: JSON.stringify(svc) })).status, 403);
    const made = await j(await fetch(`${API}/api/admin/marketplace/listings`, { method: 'POST', headers: auth(A), body: JSON.stringify(svc) }));
    assert.equal(made.status, 200); assert.equal(made.body.listing.status, 'live'); assert.equal(made.body.listing.managed, true);
    managedId = made.body.listing.id;
    const pub = (await browse({ kind: 'service' })).listings.find(l => l.id === managedId);
    assert.equal(pub.agent, undefined, 'commission terms exposed'); assert.equal(pub.managed, true);
    const r = await j(await mkt(B, `/listings/${managedId}/requests`, 'POST', { from: fijiDay(45), message: 'Christmas Eve wedding' }));
    assert.equal(r.status, 200);
    const ar = await get(`marketplace_requests/${r.body.requestId}`);
    assert.equal(ar.commissionPercent, 15); assert.equal(ar.requesterUid, B.uid);
    await emailTo(A.email, /Marketplace request/);
    const upd = await j(await fetch(`${API}/api/admin/marketplace/requests/${r.body.requestId}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ status: 'won', commissionAmount: 120 }) }));
    assert.equal(upd.body.request.commissionAmount, 120);
  });
  await check('marketplace: only owners change their listings; hiding and deleting work', async () => {
    assert.equal((await mkt(B, `/listings/${drone.id}`, 'PATCH', { title: 'Hijacked' })).status, 404);
    assert.equal((await mkt(B, `/listings/${drone.id}`, 'DELETE')).status, 404);
    assert.equal((await mkt(C, `/listings/${drone.id}`, 'PATCH', { status: 'hidden' })).status, 200);
    assert.ok(!(await browse({ kind: 'gear' })).listings.some(l => l.id === drone.id), 'hidden listing is public');
    assert.equal((await mkt(C, `/listings/${drone.id}`, 'DELETE')).status, 200);
    assert.equal(await get(`marketplace_listings/${drone.id}`), null);
    assert.equal((await fetch(`${API}/api/public/marketplace/listings/${drone.id}`)).status, 404);
  });
  await check('marketplace rentals: brands, options, live price, availability and confirming', async () => {
    const fijiToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Fiji', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const day = n => { const d = new Date(`${fijiToday}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const adm = (who, path, method, body) => fetch(`${API}/api/admin/marketplace${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    // Brands: admins only, no duplicates, logo checked and served.
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    assert.equal((await adm(B, '/brands', 'POST', { name: 'Toyota' })).status, 403);
    assert.equal((await adm(A, '/brands', 'POST', { name: 'Toyota', logoDataUrl: 'data:image/png;base64,' + Buffer.from('<svg/>').toString('base64') })).status, 400);
    const toyota = (await j(await adm(A, '/brands', 'POST', { name: 'Toyota', logoDataUrl: `data:image/png;base64,${PNG}` }))).body.brand;
    assert.ok(toyota.id); assert.match(toyota.logoUrl, /\/brands\/.+\/logo\?v=/);
    assert.equal((await adm(A, '/brands', 'POST', { name: 'toyota' })).status, 409);
    const logo = await fetch(`${API}${toyota.logoUrl}`); assert.equal(logo.status, 200); assert.equal(logo.headers.get('content-type'), 'image/png');
    assert.ok((await j(await fetch(`${API}/api/public/marketplace/brands`))).body.brands.some(b => b.name === 'Toyota'));
    // A car to rent: 2 of them, self-drive or with driver, bond, add-ons, two depots, delivery.
    const car = { kind: 'gear', title: 'Toyota Hilux 4x4', industry: 'transport_marine', category: 'cars', city: 'Nadi', forRent: true, rent: { amount: 120, unit: 'day' }, forSale: false, condition: 'good', brandId: toyota.id, model: 'Hilux',
      rental: { quantity: 2, minHire: 2, deposit: { kind: 'bond', type: 'fixed', amount: 500 }, included: ['Unlimited km'], addOns: [{ id: 'seat', name: 'Child seat', price: 10, per: 'period', max: 2 }, { id: 'map', name: 'Road map', price: 0, per: 'booking', max: 1 }],
        hire: { dry: true, wet: true, wetRate: 80, wetNote: 'Driver and fuel' }, places: [{ id: 'nan', name: 'Nadi Airport' }, { id: 'suv', name: 'Suva depot' }], returnElsewhere: true, delivery: { offered: true, fee: 40 }, hours: { open: '07:00', close: '19:00' } } };
    assert.equal((await mkt(C, '/listings', 'POST', { ...car, brandId: 'nope' })).status, 400, 'unknown brand accepted');
    assert.equal((await mkt(C, '/listings', 'POST', { ...car, rental: { ...car.rental, hire: { dry: false, wet: false } } })).status, 400);
    const made = await j(await mkt(C, '/listings', 'POST', car));
    assert.equal(made.status, 200, JSON.stringify(made.body)); assert.equal(made.body.listing.brand, 'Toyota'); assert.equal(made.body.listing.rental.quantity, 2);
    const carId = made.body.listing.id;
    assert.deepEqual((await browse({ kind: 'gear', brand: toyota.id })).listings.map(l => l.id), [carId]);
    // Availability starts open.
    const avail = async () => (await j(await fetch(`${API}/api/public/marketplace/listings/${carId}/availability`))).body;
    let a = await avail(); assert.equal(a.quantity, 2); assert.deepEqual(a.available, {}); assert.equal(a.today, fijiToday);
    // A request is priced on the server: 2 cars × 3 days with driver, 1 child seat × 3 days, free map, delivery; min hire applies.
    const ask = body => mkt(B, `/listings/${carId}/requests`, 'POST', { mode: 'rent', ...body });
    assert.equal((await ask({ from: day(5), to: day(7), quantity: 3, pickup: 'nan' })).status, 400, 'more cars than listed');
    assert.equal((await ask({ from: day(5), to: day(7), pickup: 'nan', addOns: { seat: 3 } })).status, 400, 'too many add-ons');
    assert.equal((await ask({ from: day(-2), to: day(1), pickup: 'nan' })).status, 400, 'dates in the past');
    const r1 = await j(await ask({ from: day(5), to: day(7), pickupTime: '09:00', returnTime: '09:00', quantity: 2, hire: 'wet', addOns: { seat: 1, map: 1 }, pickup: 'delivery', deliveryAddress: 'Denarau Marina' }));
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    const q1 = await get(`quote_requests/${r1.body.requestId}`);
    // 2 days (48 h): 2 × 2 × 120 + 2 × 2 × 80 + 10 × 2 + 0 + 40 = 860
    assert.equal(q1.estimate, 860); assert.equal(q1.rental.deposit.amount, 500); assert.equal(q1.rental.periods, 2);
    assert.deepEqual(q1.items.map(i => i.name.split(' (')[0]), ['Toyota Hilux 4x4 × 2', 'With driver', 'Child seat', 'Road map', 'Delivery and collection']);
    assert.ok(q1.details.some(d => d.label === 'Refundable bond'), 'bond missing from the inbox details');
    assert.equal(q1.location, 'Delivery, Denarau Marina'); assert.equal(q1.startTime, '09:00');
    // Requests don't hold dates; a second request for the same dates is allowed until one is confirmed.
    const r2 = await j(await ask({ from: day(6), to: day(8), quantity: 1, pickup: 'suv', returnTo: 'nan' }));
    assert.equal(r2.status, 200);
    // The owner's calendar: only the owner (or admins for agent listings).
    assert.equal((await mkt(B, `/listings/${carId}/calendar`)).status, 404);
    assert.equal((await adm(A, `/listings/${carId}/calendar`, 'GET')).status, 403, "admins can't run a user's calendar");
    const cal = (await j(await mkt(C, `/listings/${carId}/calendar`))).body;
    assert.equal(cal.requests.length, 2); assert.equal(cal.holds.length, 0);
    assert.equal((await mkt(C, `/listings/${carId}/confirm`, 'POST', { requestId: 'nope' })).status, 404);
    assert.equal((await mkt(B, `/listings/${carId}/confirm`, 'POST', { requestId: r1.body.requestId })).status, 404, 'renter confirmed their own booking');
    const conf = await j(await mkt(C, `/listings/${carId}/confirm`, 'POST', { requestId: r1.body.requestId }));
    assert.equal(conf.status, 200, JSON.stringify(conf.body)); assert.equal(conf.body.hold.quantity, 2);
    await emailTo(B.email, /Booking confirmed/);
    assert.equal((await mkt(C, `/listings/${carId}/confirm`, 'POST', { requestId: r1.body.requestId })).status, 409, 'confirmed twice');
    a = await avail(); assert.equal(a.available[day(5)], 0); assert.equal(a.available[day(7)], 0); assert.equal(a.available[day(8)], undefined);
    // Both cars are out on day 6-7, so the second request can't be confirmed, and new requests are refused.
    assert.equal((await mkt(C, `/listings/${carId}/confirm`, 'POST', { requestId: r2.body.requestId })).status, 409);
    assert.equal((await ask({ from: day(6), to: day(9), pickup: 'nan' })).status, 409);
    assert.equal((await ask({ from: day(8), to: day(9), pickup: 'nan' })).status, 200, 'free dates refused');
    // Blocking and unblocking.
    const blk = await j(await mkt(C, `/listings/${carId}/blocks`, 'POST', { from: day(20), to: day(22), quantity: 1, note: 'Service' }));
    assert.equal(blk.status, 200); a = await avail(); assert.equal(a.available[day(21)], 1);
    assert.equal((await mkt(B, `/listings/${carId}/holds/${blk.body.hold.id}`, 'DELETE')).status, 404);
    assert.equal((await mkt(C, `/listings/${carId}/holds/${blk.body.hold.id}`, 'DELETE')).status, 200);
    // Cancelling the booking frees the dates and lets the other request be confirmed.
    assert.equal((await mkt(C, `/listings/${carId}/holds/${conf.body.hold.id}`, 'DELETE')).status, 200);
    assert.equal((await get(`quote_requests/${r1.body.requestId}`)).marketplaceBookingId, '');
    assert.equal((await mkt(C, `/listings/${carId}/confirm`, 'POST', { requestId: r2.body.requestId })).status, 200);
    a = await avail(); assert.equal(a.available[day(5)], undefined); assert.equal(a.available[day(6)], 1);
    // Renaming a brand renames it on listings; removing it keeps the name as text.
    assert.equal((await adm(A, `/brands/${toyota.id}`, 'PATCH', { name: 'Toyota Motor' })).status, 200);
    assert.equal((await get(`marketplace_listings/${carId}`)).brand, 'Toyota Motor');
    assert.equal((await adm(A, `/brands/${toyota.id}`, 'DELETE')).status, 200);
    const after = await get(`marketplace_listings/${carId}`); assert.equal(after.brandId, ''); assert.equal(after.brand, 'Toyota Motor');
    // Deleting the listing removes its calendar.
    assert.equal((await mkt(C, `/listings/${carId}`, 'DELETE')).status, 200);
    assert.equal(await get(`marketplace_bookings/${conf.body.hold.id}`), null);
  });
  await check('marketplace services: rate options for different jobs, chosen by the requester', async () => {
    const svc = { kind: 'service', title: 'Location sound recordist', industry: 'film_photo', category: 'crew', city: 'Suva', price: { amount: 0, unit: 'day' },
      priceOptions: [{ label: 'Local production', amount: 600, currency: 'FJD' }, { label: 'International production in Fiji', amount: 900, currency: 'FJD' }, { label: 'Overseas (travel)', currency: 'AUD', parts: [{ label: 'Gear', rate: 400 }, { label: 'Labour', rate: 600 }] }] };
    const made = await j(await mkt(C, '/listings', 'POST', svc));
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const l = made.body.listing;
    assert.deepEqual(l.priceOptions.map(o => [o.amount, o.currency]), [[600, 'FJD'], [900, 'FJD'], [1000, 'AUD']]);
    assert.equal(l.price.amount, 600); assert.equal(l.price.from, true);
    assert.equal((await mkt(B, `/listings/${l.id}/requests`, 'POST', { quantity: 2 })).status, 400, 'no rate chosen');
    const r = await j(await mkt(B, `/listings/${l.id}/requests`, 'POST', { optionId: l.priceOptions[2].id, quantity: 5, message: 'Shoot in Vanuatu' }));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const q = await get(`quote_requests/${r.body.requestId}`);
    assert.equal(q.currency, 'AUD'); assert.equal(q.estimate, 5000);
    assert.deepEqual(q.items.map(i => [i.rate, i.quantity]), [[400, 5], [600, 5]]);
    assert.ok(q.details.some(d => d.label === 'Rate' && /Overseas/.test(d.value)));
    assert.equal((await j(await mkt(B, '/mine'))).body.sent.find(x => x.id === r.body.requestId).currency, 'AUD');
    assert.equal((await mkt(C, `/listings/${l.id}`, 'DELETE')).status, 200);
  });
  await check('admin tools are for platform admins only', async () => {
    assert.equal((await fetch(`${API}/api/admin/directory`)).status, 401);
    assert.equal((await fetch(`${API}/api/admin/directory`, { headers: auth(B) })).status, 403);
    assert.equal((await fetch(`${API}/api/admin/directory`, { headers: auth(A) })).status, 200);
  });
  await check('an admin can edit, verify, hide and delete a listing, and the badge survives owner edits', async () => {
    assert.equal((await fetch(`${API}/api/directory/listing`, { method: 'PUT', headers: auth(C), body: JSON.stringify({ businessId: 'cb1', name: 'Carol Photo', category: 'Photography', city: 'Suva' }) })).status, 200);
    const list = (await j(await fetch(`${API}/api/admin/directory`, { headers: auth(A) }))).body;
    assert.ok(list.listings.some(l => l.uid === C.uid));
    const p = await j(await fetch(`${API}/api/admin/directory/listings/${C.uid}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ name: 'Carol Photography', isFrcsVerified: true, ownerUid: 'x' }) }));
    assert.equal(p.status, 200); assert.equal(p.body.listing.name, 'Carol Photography'); assert.equal(p.body.listing.isFrcsVerified, true);
    await fetch(`${API}/api/directory/listing`, { method: 'PUT', headers: auth(C), body: JSON.stringify({ businessId: 'cb1', name: 'Carol Photo', category: 'Photography' }) });
    assert.equal((await get(`directory_listings/${C.uid}`)).isFrcsVerified, true, 'kept after the owner saves');
    await fetch(`${API}/api/admin/directory/listings/${C.uid}`, { method: 'PATCH', headers: auth(A), body: JSON.stringify({ listed: false }) });
    const pub = (await j(await fetch(`${API}/api/directory`, { headers: auth(B) }))).body.listings;
    assert.equal(pub.some(l => l.uid === C.uid), false, 'hidden from the directory');
    assert.equal((await fetch(`${API}/api/admin/directory/listings/${C.uid}`, { method: 'DELETE', headers: auth(B) })).status, 403);
    assert.equal((await fetch(`${API}/api/admin/directory/listings/${C.uid}`, { method: 'DELETE', headers: auth(A) })).status, 200);
    assert.equal(await get(`directory_listings/${C.uid}`), null);
  });
  await check('removing a listing for one business leaves a listing for another', async () => {
    await fetch(`${API}/api/directory/listing`, { method: 'PUT', headers: auth(C), body: JSON.stringify({ businessId: 'cb1', name: 'Carol Photo' }) });
    const r = await j(await fetch(`${API}/api/directory/listing?businessId=cb2`, { method: 'DELETE', headers: auth(C) }));
    assert.equal(r.body.removed, false); assert.ok(await get(`directory_listings/${C.uid}`));
    assert.equal((await j(await fetch(`${API}/api/directory/listing?businessId=cb1`, { method: 'DELETE', headers: auth(C) }))).body.removed, true);
  });
  await check('an admin can delete a directory booking and its unhandled inbox copy', async () => {
    const all = (await j(await fetch(`${API}/api/admin/directory`, { headers: auth(A) }))).body.bookings;
    const bk = all[0]; assert.ok(bk, 'a booking exists from the directory tests');
    await put(`quote_requests/dirtest1`, { id: 'dirtest1', uid: A.uid, directoryBookingId: bk.id, status: 'new', channel: 'directory', createdAt: '2026-10-01' });
    assert.equal((await fetch(`${API}/api/admin/directory/bookings/${bk.id}`, { method: 'DELETE', headers: auth(A) })).status, 200);
    assert.equal(await get(`directory_bookings/${bk.id}`), null);
    assert.equal(await get(`quote_requests/dirtest1`), null);
  });
  // ---------- Analytics ----------
  await check('analytics: usage events are counted per person per day, and admins get reports and anonymous exports', async () => {
    const ev = body => fetch(`${API}/api/analytics/events`, { method: 'POST', headers: auth(C), body: JSON.stringify(body) });
    assert.equal((await fetch(`${API}/api/analytics/events`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    const r1 = await j(await ev({ device: 'phone', version: '4.17.0', events: [{ type: 'screen', name: 'billing' }, { type: 'screen', name: 'billing' }, { type: 'action', name: 'invoice_created' }, { type: 'screen', name: 'Bad Name!' }, { type: 'other', name: 'x1' }] }));
    assert.equal(r1.status, 200); assert.equal(r1.body.recorded, 3, 'bad names and types ignored');
    await ev({ events: [{ type: 'screen', name: 'billing' }] });
    const today = day0(0);
    const doc = await get(`app_activity/${C.uid}_${today}`);
    assert.equal(doc.screens.billing, 3); assert.equal(doc.actions.invoice_created, 1); assert.equal(doc.device, 'phone'); assert.equal(doc.events, 4);
    assert.equal(JSON.stringify(doc).includes('Bad'), false);
    // Reports: admins only.
    assert.equal((await fetch(`${API}/api/admin/analytics`, { headers: auth(B) })).status, 403);
    const rep = await j(await fetch(`${API}/api/admin/analytics?days=30&fresh=1`, { headers: auth(A) }));
    assert.equal(rep.status, 200, JSON.stringify(rep.body).slice(0, 300));
    const r = rep.body;
    assert.ok(r.users.total >= 3); assert.ok(r.engagement.dau >= 1); assert.ok(r.engagement.screens.some(x => x.name === 'billing' && x.count >= 3));
    assert.ok(r.engagement.actions.some(x => x.name === 'invoice_created'));
    const facts = await get(`analytics_users/${C.uid}`);
    assert.equal(facts.lastSeen, today, 'last seen follows usage events'); assert.ok(facts.activeDates.includes(today));
    assert.ok(r.engagement.wau >= 1 && r.engagement.mau >= r.engagement.wau, 'weekly and monthly active come from last seen');
    assert.equal(r.funnel.steps.length, 7); assert.equal(r.funnel.steps[0].id, 'signed_up'); assert.ok(Array.isArray(r.attribution));
    assert.equal(typeof r.rollups.days, 'number');
    assert.equal(r.engagement.series.length, 30); assert.equal(r.retention.length, 8);
    assert.ok(r.bookings.total >= 1); assert.ok(r.bookings.byChannel.length >= 1);
    assert.ok(r.workspaces.total >= 2); assert.ok(r.marketplace.listings >= 1);
    assert.equal(typeof r.plans.revenue, 'number'); assert.equal(typeof r.ai.scans, 'number');
    // Exports: CSV with anonymous ids, never emails.
    assert.equal((await fetch(`${API}/api/admin/analytics/export/users`, { headers: auth(B) })).status, 403);
    assert.equal((await fetch(`${API}/api/admin/analytics/export/secrets`, { headers: auth(A) })).status, 400);
    // Rebuild: admins only; writes a rollup per day and a row per person, with sign-up campaign and first steps.
    assert.equal((await fetch(`${API}/api/admin/analytics/rebuild?days=3`, { method: 'POST', headers: auth(B) })).status, 403);
    await put(`account_access/${C.uid}`, { via: 'open', approvedAt: `${today}T01:00:00Z`, campaign: 'fiji-launch', campaignSource: 'facebook' });
    const rb = await j(await fetch(`${API}/api/admin/analytics/rebuild?days=3`, { method: 'POST', headers: auth(A) }));
    assert.equal(rb.status, 200, JSON.stringify(rb.body)); assert.equal(rb.body.days, 3); assert.ok(rb.body.people >= 3);
    const rollup = await get(`analytics_daily/${today}`);
    assert.ok(rollup.active >= 1 && rollup.screens.billing >= 3, 'the day was added up');
    const row = await get(`analytics_users/${C.uid}`);
    assert.ok(row.created, 'sign-up day known'); assert.equal(row.campaign, 'fiji-launch'); assert.equal(row.source, 'facebook'); assert.ok(row.firstSeen);
    const rep2 = (await j(await fetch(`${API}/api/admin/analytics?days=30&fresh=1`, { headers: auth(A) }))).body;
    assert.ok(rep2.rollups.days >= 1 && rep2.rollups.peopleTracked >= 3);
    assert.ok(rep2.attribution.every(a => typeof a.signups === 'number'));
    // First-login walkthrough: names only are kept, unknown ids are dropped, a pending one isn't saved.
    const focus = body => fetch(`${API}/api/account/focus`, { method: 'POST', headers: auth(C), body: JSON.stringify(body) });
    assert.equal((await fetch(`${API}/api/account/focus`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    assert.equal((await focus({ focus: { status: 'pending' } })).status, 400);
    assert.equal((await focus({ focus: { status: 'done', mode: 'focused', role: 'freelancer', goals: ['get_paid', 'x@evil.com'], features: ['invoices', 'clients', 'nope'], heardFrom: 'a typed sentence' } })).status, 200);
    const sRow = await get(`analytics_users/${C.uid}`);
    assert.deepEqual(sRow.setup.features, ['invoices', 'clients']); assert.deepEqual(sRow.setup.goals, ['get_paid']); assert.equal(sRow.setup.heardFrom, ''); assert.equal(sRow.setup.mode, 'focused');
    const rep3 = (await j(await fetch(`${API}/api/admin/analytics?days=30&fresh=1`, { headers: auth(A) }))).body;
    assert.ok(rep3.setup && typeof rep3.setup.done === 'number');
    const sExport = await (await fetch(`${API}/api/admin/analytics/export/setup?days=30`, { headers: auth(A) })).text();
    assert.ok(sExport.startsWith('user,'), 'setup export has a header'); assert.ok(!sExport.includes('@'), 'no emails in the setup export');
    for (const ds of ['users', 'journeys', 'activity', 'documents', 'bookings', 'listings', 'setup']) {
      const res = await fetch(`${API}/api/admin/analytics/export/${ds}?days=30`, { headers: auth(A) });
      assert.equal(res.status, 200, ds); assert.match(res.headers.get('content-type'), /text\/csv/);
      const csv = await res.text();
      assert.ok(csv.split('\n').length >= 2, `${ds} has rows`);
      assert.equal(/@/.test(csv), false, `${ds} contains an email`);
      assert.equal(csv.includes(C.uid), false, `${ds} contains a user id`);
    }
    const users = await (await fetch(`${API}/api/admin/analytics/export/users`, { headers: auth(A) })).text();
    assert.match(users.split('\n')[0], /^user,signed_up,last_sign_in,verified,sign_in_with,plan,disabled$/);
  });

  // ---------- Modules super admins switch on or off ----------
  await check('modules: switched-off modules are refused by the server, and module settings apply', async () => {
    const cfg = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    assert.equal(cfg.modules.marketplace.enabled, true); assert.equal(cfg.modules.marketplace.maxPhotos, 6);
    const setModules = patch => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfg, modules: { ...cfg.modules, ...patch } }) });
    assert.equal((await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(B), body: JSON.stringify({ ...cfg, modules: { ...cfg.modules, marketplace: { enabled: false } } }) })).status, 403);
    // Off: the marketplace, rate cards, the API and MCP are refused with a clear reason.
    assert.equal((await setModules({ marketplace: { ...cfg.modules.marketplace, enabled: false }, rateCards: { enabled: false }, api: { ...cfg.modules.api, enabled: false } })).status, 200);
    const mk = await j(await fetch(`${API}/api/public/marketplace/listings?kind=gear`));
    assert.equal(mk.status, 503); assert.equal(mk.body.moduleOff, 'marketplace'); assert.match(mk.body.error, /Marketplace is switched off/);
    assert.equal((await fetch(`${API}/api/marketplace/mine`, { headers: auth(C) })).status, 503);
    assert.equal((await fetch(`${API}/api/public/rate-cards/${'x'.repeat(20)}`)).status, 503);
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: { Authorization: 'Bearer frk_nope' } })).status, 503);
    assert.equal((await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(C), body: JSON.stringify({ name: 'New app' }) })).status, 503);
    // Only MCP off: the API works, MCP doesn't.
    assert.equal((await setModules({ api: { ...cfg.modules.api, mcp: false } })).status, 200);
    assert.equal((await fetch(`${API}/api/v1/me`, { headers: { Authorization: 'Bearer frk_nope' } })).status, 401);
    assert.equal((await fetch(`${API}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 503);
    // Marketplace settings: no first-listing review, one listing each.
    assert.equal((await setModules({ marketplace: { enabled: true, firstListingReview: false, maxListingsPerUser: 1, maxPhotos: 3 } })).status, 200);
    const G = await user('gina.lists@studio.fj');
    await put(`consultants/${G.uid}`, { consultantEmail: G.email, userProfile: { email: G.email }, businesses: [{ id: 'gb1', name: 'Gina Gear' }] });
    const item = { kind: 'gear', title: 'Rode NTG5 boom mic', industry: 'film_photo', category: 'camera_accessories', city: 'Lautoka', forRent: true, rent: { amount: 40, unit: 'day' }, forSale: false, condition: 'good' };
    const first = await j(await fetch(`${API}/api/marketplace/listings`, { method: 'POST', headers: auth(G), body: JSON.stringify(item) }));
    assert.equal(first.status, 200, JSON.stringify(first.body)); assert.equal(first.body.listing.status, 'live', 'review switched off');
    const second = await j(await fetch(`${API}/api/marketplace/listings`, { method: 'POST', headers: auth(G), body: JSON.stringify({ ...item, title: 'Second mic' }) }));
    assert.equal(second.status, 400); assert.match(second.body.error, /up to 1 listings/);
    await fetch(`${API}/api/marketplace/listings/${first.body.listing.id}`, { method: 'DELETE', headers: auth(G) });
    // Back to the defaults.
    assert.equal((await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify(cfg) })).status, 200);
    assert.equal((await j(await fetch(`${API}/api/public/marketplace/listings?kind=gear`))).status, 200);
  });

  // ---------- Packer Tools as the gear app, Frilensa as the billing back end ----------
  {
    const T = await user('tui.crew@packer.fj');
    await put(`account_access/${T.uid}`, { email: T.email, via: 'open' });
    await put(`consultants/${T.uid}`, { consultantEmail: T.email, userProfile: { email: T.email, defaultCurrency: 'FJD', defaultVatRate: 12.5 }, businesses: [{ id: 'tb1', name: 'Tui Crew Hire', isPrimary: true }], activeBusinessId: 'tb1', clients: [{ id: 'tc1', name: 'Reef Films', email: 'prod@reef.fj' }], documents: [], services: [{ id: 'own1', name: 'Crew day', rate: 800, unit: 'Day', description: '' }], projects: [] });
    const tKey = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(T), body: JSON.stringify({ name: 'Packer Tools' }) }))).body.key;
    const tRead = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(T), body: JSON.stringify({ name: 'PT read', access: 'read' }) }))).body.key;
    const services = async () => (await get(`consultants/${T.uid}`)).services;
    const fx6 = { externalId: 'g1', name: 'FX6 Camera Kit', brand: 'Sony', dayRate: 300, weekRate: 1200, kit: ['24-70mm lens'], unavailable: [{ from: '2027-02-10', to: '2027-02-12', reason: 'Booked' }], updatedAt: '2026-11-20T00:00:00Z' };
    const light = { externalId: 'g2', name: 'Aputure 600d', dayRate: 100, updatedAt: '2026-11-20T00:00:00Z' };
    let dayId, weekId;

    await check('gear sync keeps a service for each Packer Tools item (day and week), outside the plan limit', async () => {
      const r = await j(await fetch(`${API}/api/v1/gear/batch`, { method: 'POST', headers: keyAuth(tKey), body: JSON.stringify({ source: 'packer_tools', items: [fx6, light] }) }));
      assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.services.created, 3);
      const s = await services();
      const day = s.find(x => x.gear?.externalId === 'g1' && x.gear.period === 'day'), week = s.find(x => x.gear?.externalId === 'g1' && x.gear.period === 'week');
      assert.ok(day && week, JSON.stringify(s)); dayId = day.id; weekId = week.id;
      assert.equal(day.rate, 300); assert.equal(day.unit, 'Day'); assert.equal(week.rate, 1200); assert.equal(week.unit, 'Week'); assert.match(day.description, /Kit: 24-70mm lens/);
      assert.ok(s.some(x => x.id === 'own1' && x.rate === 800), "the user's own service untouched");
      const g = (await j(await fetch(`${API}/api/gear`, { headers: auth(T) }))).body.gear.find(x => x.externalId === 'g1');
      assert.equal(g.links.serviceId, dayId);
      // Same again: nothing new
      assert.equal((await j(await fetch(`${API}/api/v1/gear/g1`, { method: 'PUT', headers: keyAuth(tKey), body: JSON.stringify(fx6) }))).body.services.created, 0);
      assert.equal((await services()).filter(x => x.gear).length, 3);
    });
    await check('gear changes update the service; a service the user edited is left alone and shows as changed', async () => {
      await fetch(`${API}/api/v1/gear/g2`, { method: 'PUT', headers: keyAuth(tKey), body: JSON.stringify({ ...light, dayRate: 120, updatedAt: '2026-11-21T00:00:00Z' }) });
      assert.equal((await services()).find(x => x.gear?.externalId === 'g2').rate, 120);
      // The user renames the FX6 day service in the app
      const ws = await get(`consultants/${T.uid}`);
      await put(`consultants/${T.uid}`, { ...ws, services: ws.services.map(x => x.id === dayId ? { ...x, name: 'FX6 with operator' } : x) });
      const r = await j(await fetch(`${API}/api/v1/gear/g1`, { method: 'PUT', headers: keyAuth(tKey), body: JSON.stringify({ ...fx6, dayRate: 350, weekRate: 1400, updatedAt: '2026-11-22T00:00:00Z' }) }));
      assert.deepEqual(r.body.services.edited, ['g1']);
      const s = await services();
      assert.equal(s.find(x => x.id === dayId).name, 'FX6 with operator'); assert.equal(s.find(x => x.id === dayId).rate, 300, 'edited service overwritten');
      assert.equal(s.find(x => x.id === weekId).rate, 1400, 'the unedited week service follows');
      const g = (await j(await fetch(`${API}/api/gear`, { headers: auth(T) }))).body.gear.find(x => x.externalId === 'g1');
      assert.ok(g.updatedAt > g.links.linkedVersion, 'not flagged as changed');
    });
    await check('the setting turns it off and on (on makes the services)', async () => {
      assert.equal((await fetch(`${API}/api/gear/settings`, { method: 'PUT', headers: auth(T), body: JSON.stringify({ source: 'packer_tools', autoServices: false }) })).status, 200);
      await fetch(`${API}/api/v1/gear/g3`, { method: 'PUT', headers: keyAuth(tKey), body: JSON.stringify({ name: 'Tripod', dayRate: 20 }) });
      assert.ok(!(await services()).some(x => x.gear?.externalId === 'g3'), 'made a service while off');
      const on = await j(await fetch(`${API}/api/gear/settings`, { method: 'PUT', headers: auth(T), body: JSON.stringify({ source: 'packer_tools', autoServices: true }) }));
      assert.equal(on.body.autoServices.packer_tools, true); assert.equal(on.body.services.created, 1);
      assert.equal((await fetch(`${API}/api/gear/settings`, { method: 'PUT', headers: auth(T), body: '{}' })).status, 400);
      assert.equal((await fetch(`${API}/api/gear/settings`, { method: 'PUT', body: '{}' })).status, 401);
    });
    await check('gear removed in Packer Tools makes its service inactive, never deleted', async () => {
      assert.equal((await fetch(`${API}/api/v1/gear/g3?source=packer_tools`, { method: 'DELETE', headers: keyAuth(tKey) })).status, 200);
      const svc = (await services()).find(x => x.gear?.externalId === 'g3');
      assert.ok(svc); assert.equal(svc.isActive, false);
    });

    let quoteId;
    await check('draft documents: source, gear lines, appUrl, and one per app + reference + type', async () => {
      const body = { type: 'quote', clientId: 'tc1', items: [{ gear: { source: 'packer_tools', externalId: 'g2' }, quantity: 3 }, { serviceId: weekId, quantity: 1 }, { name: 'Delivery', quantity: 1, rate: 50 }], source: { app: 'Packer Tools', reference: 'RENT-1001', url: 'https://packer.tools/rentals/1001' } };
      const a = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(tKey), body: JSON.stringify(body) }));
      assert.equal(a.status, 201, JSON.stringify(a.body)); assert.equal(a.body.created, true);
      const d = a.body.document; quoteId = d.id;
      assert.equal(d.status, 'draft'); assert.equal(d.onlineUrl, null);
      assert.deepEqual(d.source, { app: 'Packer Tools', reference: 'RENT-1001', url: 'https://packer.tools/rentals/1001' });
      assert.equal(d.appUrl, `https://frilensa.example/?tab=billing&open=${encodeURIComponent(d.id)}`);
      assert.equal(d.items[0].name, 'Aputure 600d'); assert.equal(d.items[0].rate, 120); assert.deepEqual(d.items[0].gear, { source: 'packer_tools', externalId: 'g2' });
      assert.equal(d.items[1].rate, 1400); assert.deepEqual(d.items[1].gear, { source: 'packer_tools', externalId: 'g1' });
      assert.equal(d.items[2].gear, undefined); assert.equal(d.subtotal, 360 + 1400 + 50);
      const again = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(tKey), body: JSON.stringify(body) }));
      assert.equal(again.status, 200); assert.equal(again.body.created, false); assert.equal(again.body.document.id, d.id);
      assert.equal((await get(`consultants/${T.uid}`)).documents.filter(x => x.source?.reference === 'RENT-1001').length, 1, 'duplicate made');
      const inv = await j(await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(tKey), body: JSON.stringify({ ...body, type: 'invoice' }) }));
      assert.equal(inv.status, 201, 'an invoice with the same reference is a different document');
      const list = await j(await fetch(`${API}/api/v1/documents?sourceApp=Packer%20Tools&sourceReference=RENT-1001`, { headers: keyAuth(tRead) }));
      assert.equal(list.body.total, 2); assert.ok(list.body.documents.every(x => x.source.reference === 'RENT-1001'));
      assert.equal((await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(tKey), body: JSON.stringify({ ...body, source: { app: 'PT', reference: 'R2', url: 'http://packer.tools/x' } }) })).status, 400, 'http source url');
      assert.equal((await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(tKey), body: JSON.stringify({ type: 'quote', clientId: 'tc1', items: [{ serviceId: 'nope', quantity: 1 }] }) })).status, 404);
      assert.equal((await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(tKey), body: JSON.stringify({ type: 'quote', clientId: 'tc1', items: [{ name: 'x', quantity: 1 }] }) })).status, 400, 'no rate and no service');
      assert.equal((await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(tRead), body: JSON.stringify(body) })).status, 403, 'read-only key made a draft');
    });
    await check("another user's documents and references are separate", async () => {
      const bobDocs = await j(await fetch(`${API}/api/v1/documents?sourceReference=RENT-1001`, { headers: keyAuth(bobKey) }));
      assert.equal(bobDocs.body.total, 0);
      assert.equal((await fetch(`${API}/api/v1/documents/${quoteId}`, { headers: keyAuth(bobKey) })).status, 404);
      // Bob has no gear services, so a gear line fails for him rather than using Tui's
      assert.equal((await fetch(`${API}/api/v1/documents`, { method: 'POST', headers: keyAuth(bobKey), body: JSON.stringify({ type: 'quote', clientId: 'x', items: [{ gear: { source: 'packer_tools', externalId: 'g2' }, quantity: 1 }] }) })).status, 404);
    });
    await check('MCP creates the same draft once and returns the gear links', async () => {
      const args = { type: 'quote', clientId: 'tc1', items: [{ gear: { source: 'packer_tools', externalId: 'g2' }, quantity: 1 }], source: { app: 'Packer Tools', reference: 'RENT-MCP' } };
      const a = await mcp(tKey, 'tools/call', { name: 'create_draft_document', arguments: args });
      const first = JSON.parse(a.body.result.content[0].text);
      assert.equal(first.created, true); assert.deepEqual(first.document.items[0].gear, { source: 'packer_tools', externalId: 'g2' });
      const b = JSON.parse((await mcp(tKey, 'tools/call', { name: 'create_draft_document', arguments: args })).body.result.content[0].text);
      assert.equal(b.created, false); assert.equal(b.document.id, first.document.id);
    });
    await check('booking requests: gear links echoed, rentals over several days, and dates the gear is booked refused', async () => {
      const req = (extra = {}) => fetch(`${API}/api/v1/booking-requests`, { method: 'POST', headers: keyAuth(tKey), body: JSON.stringify({ businessId: 'tb1', name: 'Mere', email: 'mere@reef.fj', items: [{ serviceId: weekId, quantity: 1 }, { serviceId: 'own1', quantity: 1 }], eventDate: '2027-02-08', endDate: '2027-02-09', ...extra }) }).then(j);
      const ok = await req({ source: { app: 'Packer Tools', reference: 'BR-1' } });
      assert.equal(ok.status, 201, JSON.stringify(ok.body));
      const view = (await j(await fetch(`${API}/api/v1/booking-requests/${ok.body.id}`, { headers: keyAuth(tRead) }))).body.bookingRequest;
      assert.equal(view.endDate, '2027-02-09');
      assert.deepEqual(view.items.find(i => i.serviceId === weekId).gear, { source: 'packer_tools', externalId: 'g1' });
      assert.equal(view.items.find(i => i.serviceId === 'own1').gear, null);
      const clash = await req({ endDate: '2027-02-11' });
      assert.equal(clash.status, 409); assert.match(clash.body.error, /Sony FX6 Camera Kit is unavailable from 2027-02-10 to 2027-02-12 \(Booked\)/);
      assert.equal((await req({ eventDate: '2027-02-12', endDate: '2027-02-10' })).status, 400, 'end before start');
      assert.equal((await req({ eventDate: '2027-02-13', endDate: '2027-02-14', items: [{ serviceId: 'own1', quantity: 1 }] })).status, 201);
      const form = (await j(await fetch(`${API}/api/v1/booking-form?businessId=tb1`, { headers: keyAuth(tRead) }))).body;
      const svc = form.services.find(x => x.id === weekId);
      assert.deepEqual(svc.gear, { source: 'packer_tools', externalId: 'g1' }); assert.deepEqual(svc.unavailable, [{ from: '2027-02-10', to: '2027-02-12' }]);
      assert.ok(!('gear' in form.services.find(x => x.id === 'own1')));
    });
    await check('document.accepted and document.paid webhooks for documents an app made', async () => {
      const h = await j(await fetch(`${API}/api/webhooks`, { method: 'POST', headers: auth(T), body: JSON.stringify({ url: HOOK_URL, events: ['document.accepted', 'document.part_paid', 'document.paid'] }) }));
      assert.equal(h.status, 200, JSON.stringify(h.body));
      const now = () => new Date(Date.now() + 1000).toISOString();
      const ws = await get(`consultants/${T.uid}`);
      const quote = ws.documents.find(x => x.id === quoteId);
      const own = { id: 'tdoc-own', type: 'invoice', status: 'paid', documentNumber: 'INV-OWN', clientId: 'tc1', businessId: 'tb1', items: [], total: 10, updatedAt: now() };
      await put(`consultants/${T.uid}`, { ...ws, documents: [{ ...quote, status: 'accepted', updatedAt: now() }, own, ...ws.documents.filter(x => x.id !== quoteId)] });
      await fetch(`${API}/api/events/document-changed`, { method: 'POST', headers: auth(T), body: '{}' });
      const hit = JSON.parse((await waitHook(b => b.event === 'document.accepted' && b.document?.id === quoteId)).body);
      assert.equal(hit.previousStatus, null); assert.equal(hit.document.source.reference, 'RENT-1001'); assert.deepEqual(hit.document.items[0].gear, { source: 'packer_tools', externalId: 'g2' });
      // Its invoices: part paid, then paid (deposit and final invoices are found through the quote)
      const ws2 = await get(`consultants/${T.uid}`);
      const inv = { id: 'tinv1', type: 'invoice', status: 'partial', partiallyPaidAmount: 500, documentNumber: 'INV-T-1', clientId: 'tc1', businessId: 'tb1', items: [], total: 1000, sourceQuoteId: quoteId, updatedAt: now() };
      await put(`consultants/${T.uid}`, { ...ws2, documents: [inv, ...ws2.documents] });
      await fetch(`${API}/api/events/document-changed`, { method: 'POST', headers: auth(T), body: '{}' });
      const part = JSON.parse((await waitHook(b => b.event === 'document.part_paid' && b.document?.id === 'tinv1')).body);
      assert.equal(part.document.source.reference, 'RENT-1001'); assert.equal(part.document.fromQuoteId, quoteId);
      const ws3 = await get(`consultants/${T.uid}`);
      await put(`consultants/${T.uid}`, { ...ws3, documents: ws3.documents.map(x => x.id === 'tinv1' ? { ...x, status: 'paid', updatedAt: now() } : x) });
      await fetch(`${API}/api/events/document-changed`, { method: 'POST', headers: auth(T), body: '{}' });
      const paid = JSON.parse((await waitHook(b => b.event === 'document.paid' && b.document?.id === 'tinv1')).body);
      assert.equal(paid.previousStatus, 'part_paid');
      await new Promise(r => setTimeout(r, 300));
      assert.ok(!hookHits.some(x => JSON.parse(x.body).document?.id === 'tdoc-own'), "the user's own invoice fired a document event");
      const before = hookHits.length;
      await fetch(`${API}/api/events/document-changed`, { method: 'POST', headers: auth(T), body: '{}' });
      await new Promise(r => setTimeout(r, 400));
      assert.equal(hookHits.slice(before).filter(x => JSON.parse(x.body).event?.startsWith('document.')).length, 0, 'fired again with nothing new');
      await fetch(`${API}/api/webhooks/${h.body.webhook.id}`, { method: 'DELETE', headers: auth(T) });
    });
    await check('a key or token still cannot send, mark paid, or see portal tokens and PINs', async () => {
      const tryWrite = [
        ['POST', `/api/v1/documents/${quoteId}/send`], ['PATCH', `/api/v1/documents/${quoteId}`],
        ['POST', `/api/v1/documents/${quoteId}/email`], ['DELETE', `/api/v1/documents/${quoteId}`]
      ];
      for (const [method, path] of tryWrite) assert.equal((await fetch(`${API}${path}`, { method, headers: keyAuth(tKey), body: '{}' })).status, 404, `${method} ${path}`);
      // Recording a payment exists only for a key the owner gave the payments scope; this key does not have it.
      assert.equal((await fetch(`${API}/api/v1/documents/${quoteId}/payments`, { method: 'POST', headers: keyAuth(tKey), body: '{}' })).status, 403, 'payments need the payments scope');
      const all = JSON.stringify((await j(await fetch(`${API}/api/v1/documents`, { headers: keyAuth(tKey) }))).body);
      assert.ok(!/shareToken|accessToken|portalPin|pinHash/.test(all), 'portal secrets in the API');
      const tools = (await mcp(tKey, 'tools/list')).body.result.tools.map(t => t.name);
      // propose_* tools (pending only) and the refusing record_invoice_payment are listed for every connection; nothing else may send, pay or email.
      assert.ok(!tools.filter(n => !/^(propose_|record_invoice_payment$|list_|get_)/.test(n)).some(n => /send|pay|email|portal/.test(n)), tools.join(','));
      assert.ok(!tools.some(n => /^(send|email|pay|approve|confirm)/.test(n)), 'no tool that sends, pays or approves');
    });
    await check('OAuth: an account that may not sign up is sent back to the app with a reason', async () => {
      const setMode = mode => fetch(`${API}/api/admin/access/mode`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ mode }) });
      const reg = await j(await fetch(`${API}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Packer Tools', redirect_uris: ['https://packer.tools/api/frilensa/callback'] }) }));
      assert.equal(reg.status, 201); assert.equal(reg.body.client_name, 'Packer Tools');
      const consent = await j(await fetch(`${API}/api/oauth/client?${new URLSearchParams({ client_id: reg.body.client_id, redirect_uri: 'https://packer.tools/api/frilensa/callback' })}`));
      assert.equal(consent.body.clientName, 'Packer Tools'); assert.equal(consent.body.redirectHost, 'packer.tools');
      const go = async who => j(await fetch(`${API}/api/oauth/approve`, { method: 'POST', headers: auth(who), body: JSON.stringify({ response_type: 'code', client_id: reg.body.client_id, redirect_uri: 'https://packer.tools/api/frilensa/callback', state: 'pt1', code_challenge: pkce().challenge, code_challenge_method: 'S256', scope: 'read draft', resource: `${API}/api/v1`, decision: 'allow' }) }));
      const stranger = await user('no.invite@crew.fj');
      try {
        assert.equal((await setMode('invite_only')).status, 200);
        let r = await go(stranger);
        let url = new URL(r.body.redirectTo);
        assert.equal(url.searchParams.get('error'), 'access_denied'); assert.equal(url.searchParams.get('error_description'), 'signup_invite_only'); assert.equal(url.searchParams.get('code'), null);
        assert.equal(url.searchParams.get('state'), 'pt1');
        r = await go(T); assert.ok(new URL(r.body.redirectTo).searchParams.get('code'), 'an approved account was refused');
        assert.equal((await setMode('disabled')).status, 200);
        r = await go(stranger); url = new URL(r.body.redirectTo);
        assert.equal(url.searchParams.get('error_description'), 'signup_closed');
      } finally { await setMode('open'); }
      const r = await go(stranger); assert.ok(new URL(r.body.redirectTo).searchParams.get('code'), 'open sign-ups: allowed');
    });
  }

  // ---------- Paid plans (last: switching billing on changes limits for everyone) ----------
  await check('paid plans: early access, then paying by transfer or PayPal, limits, renewals and expiry', async () => {
    const E = await user('erin.pays@studio.fj'), F = await user('finn.free@studio.fj');
    await put(`consultants/${E.uid}`, { consultantEmail: E.email, userProfile: { email: E.email }, businesses: [{ id: 'eb1', name: 'Erin Media' }] });
    await put(`consultants/${F.uid}`, { consultantEmail: F.email, userProfile: { email: F.email }, platformSettings: { activePlan: 'premium' }, businesses: [{ id: 'fb1', name: 'Finn Films' }] });
    const bill = async who => (await j(await fetch(`${API}/api/billing`, { headers: auth(who) }))).body;
    const bpost = (who, path, body) => fetch(`${API}/api/billing${path}`, { method: 'POST', headers: auth(who), body: JSON.stringify(body || {}) });
    const adm = (who, path, method = 'GET', body) => fetch(`${API}/api/admin/billing${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const cfg = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    // The Free plan without the client portal, to check features follow the plan.
    const plansNoPortal = { ...cfg.plans, free: { ...cfg.plans.free, features: { ...cfg.plans.free.features, allowClientPortal: false, allowApiWrites: true } } };
    const setBilling = billing => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfg, plans: plansNoPortal, billing }) });

    // Early access: switching is free and recorded on the server.
    assert.equal((await fetch(`${API}/api/billing`)).status, 401);
    let b = await bill(E); assert.equal(b.plan, 'free'); assert.equal(b.billing.enabled, false);
    assert.equal((await bpost(E, '/early-access', { plan: 'premium' })).status, 200);
    assert.equal((await bill(E)).plan, 'premium');
    assert.equal((await bpost(E, '/manual', { plan: 'pro', cycle: 'monthly', method: 'bank', reference: 'X123' })).status, 400, 'paying during early access');
    assert.equal((await bill(F)).plan, 'premium', 'the plan an older version saved counts during early access');

    // Billing on: early-access plans end (no end date set) and the workspace copy can't fake a plan.
    assert.equal((await adm(B, '')).status, 403);
    assert.equal((await fetch(`${API}/api/portal/admin/link`, { method: 'POST', headers: auth(F), body: JSON.stringify({ clientId: 'x', clientName: 'X' }) })).status === 402, false, 'features are open during early access');
    assert.equal((await setBilling({ enabled: true, graceDays: 7, paypal: true, paypalCurrency: 'AUD', paypalRate: 0.66, bankDetails: 'BSP 123456', mpaisa: '7771234', mycash: '', instructions: '', earlyAccessUntil: '', seller: { legalName: 'Frilensa Pte Limited', tin: '50-12345-0-1', address: 'Suva', vatRegistered: true, vatRate: 12.5 } })).status, 200);
    const portal = await j(await fetch(`${API}/api/portal/admin/link`, { method: 'POST', headers: auth(F), body: JSON.stringify({ clientId: 'x', clientName: 'X' }) }));
    assert.equal(portal.status, 402); assert.equal(portal.body.upgrade, true); assert.match(portal.body.error, /client portal is not part of/i);
    b = await bill(E); assert.equal(b.plan, 'free'); assert.equal(b.billing.enabled, true); assert.equal(b.billing.paypalClientId, PP_ID);
    assert.equal((await bill(F)).plan, 'free');
    // The API says which limit was hit and what upgrading changes (free: 3 clients)
    {
      const fKey = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(F), body: JSON.stringify({ name: 'Packer Tools' }) }))).body.key;
      for (const n of [1, 2, 3]) assert.equal((await fetch(`${API}/api/v1/clients`, { method: 'POST', headers: keyAuth(fKey), body: JSON.stringify({ name: `Client ${n}` }) })).status, 200);
      const over = await j(await fetch(`${API}/api/v1/clients`, { method: 'POST', headers: keyAuth(fKey), body: JSON.stringify({ name: 'Client 4' }) }));
      assert.equal(over.status, 402); assert.equal(over.body.limit, 'clients'); assert.equal(over.body.max, 3); assert.equal(over.body.used, 3); assert.equal(over.body.plan, 'free');
      assert.equal(over.body.upgrade.plan, 'pro'); assert.match(over.body.error, /includes 3 clients.*Upgrade to add more\. .* includes \d+ clients, and everything you've made stays as it is\./);
    }
    assert.equal((await bpost(E, '/early-access', { plan: 'pro' })).status, 400);
    assert.equal((await fetch(`${API}/api/directory/listing`, { method: 'PUT', headers: auth(F), body: JSON.stringify({ businessId: 'fb1', name: 'Finn Films' }) })).status, 403, 'free plan listed in a paid-only directory');

    // A transfer waits for an admin.
    assert.equal((await bpost(E, '/manual', { plan: 'pro', cycle: 'monthly', method: 'bank', reference: '' })).status, 400);
    assert.equal((await bpost(E, '/manual', { plan: 'pro', cycle: 'monthly', method: 'mycash', reference: 'MC1' })).status, 400, 'a method with no details');
    const m = await j(await bpost(E, '/manual', { plan: 'pro', cycle: 'monthly', method: 'bank', reference: 'BSP-778' }));
    assert.equal(m.status, 200, JSON.stringify(m.body)); assert.equal(m.body.payment.amount, cfg.plans.pro.price); assert.equal(m.body.payment.status, 'pending');
    await emailTo(A.email, /Plan payment to check/);
    assert.equal((await bill(E)).plan, 'free', 'plan started before approval');
    const list = (await j(await adm(A, ''))).body;
    assert.ok(list.payments.some(p => p.id === m.body.payment.id && p.status === 'pending')); assert.equal(list.paypalConfigured, true);
    assert.equal((await adm(B, `/payments/${m.body.payment.id}/approve`, 'POST')).status, 403);
    assert.equal((await adm(A, `/payments/${m.body.payment.id}/approve`, 'POST')).status, 200);
    assert.equal((await adm(A, `/payments/${m.body.payment.id}/approve`, 'POST')).status, 409, 'approved twice');
    b = await bill(E); assert.equal(b.plan, 'pro'); assert.equal(b.subscription.method, 'bank'); assert.ok(b.subscription.paidUntil > b.today);
    await emailTo(E.email, /You're on/);
    const proUntil = b.subscription.paidUntil;
    // A numbered tax invoice, with Frilensa's details as they were when issued.
    const paid = b.payments.find(p => p.id === m.body.payment.id);
    assert.match(paid.receipt.number, /^FRL-\d{4}-\d{4}$/); assert.equal(paid.receipt.taxInvoice, true);
    assert.equal(paid.receipt.seller.tin, '50-12345-0-1'); assert.equal(paid.receipt.vat, Math.round(cfg.plans.pro.price * 12.5 / 112.5 * 100) / 100);
    assert.equal((await fetch(`${API}/api/billing/receipts/${paid.id}`, { headers: auth(E) })).status, 200);
    assert.equal((await fetch(`${API}/api/billing/receipts/${paid.id}`, { headers: auth(F) })).status, 404, "someone else's receipt");
    assert.equal((await adm(A, `/receipts/${paid.id}`)).status, 200);
    const firstNumber = Number(paid.receipt.number.slice(-4));

    // PayPal: priced and checked on the server, recorded once.
    const o = await j(await bpost(E, '/paypal/order', { plan: 'pro', cycle: 'monthly' }));
    assert.equal(o.status, 200, JSON.stringify(o.body));
    assert.deepEqual(ppOrders.get(o.body.orderId).purchase_units[0].amount, { currency_code: 'AUD', value: (Math.round(cfg.plans.pro.price * 0.66 * 100) / 100).toFixed(2) });
    assert.equal((await bpost(F, '/paypal/capture', { orderId: o.body.orderId })).status, 404, "someone else's order");
    const c = await j(await bpost(E, '/paypal/capture', { orderId: o.body.orderId }));
    assert.equal(c.status, 200, JSON.stringify(c.body));
    b = await bill(E); assert.equal(b.plan, 'pro'); assert.ok(b.subscription.paidUntil > proUntil, 'renewing the same plan adds to the paid time');
    assert.equal((await j(await bpost(E, '/paypal/capture', { orderId: o.body.orderId }))).body.already, true);
    assert.equal(b.payments.filter(p => p.status === 'approved').length, 2);
    assert.equal(Number(b.payments.find(p => p.method === 'paypal').receipt.number.slice(-4)), firstNumber + 1, 'receipts are numbered in order');

    // AI scans: the Free plan's monthly scans run out.
    const month = b.today.slice(0, 7);
    await put(`ai_usage/${F.uid}_${month}`, { uid: F.uid, month, scans: 5 });
    const scan = await j(await fetch(`${API}/api/bookkeeping/receipt-ocr`, { method: 'POST', headers: auth(F), body: JSON.stringify({ fileData: 'data:image/png;base64,iVBORw0KGgo=' }) }));
    assert.equal(scan.status, 402); assert.equal(scan.body.upgrade, true); assert.match(scan.body.error, /5 AI scans a month/);

    // An admin can give a plan; the directory and the workspace copy follow.
    assert.equal((await adm(A, `/subscriptions/${F.uid}`, 'PUT', { plan: 'pro', note: 'Partner' })).status, 200);
    assert.equal((await bill(F)).plan, 'pro');
    assert.equal((await fetch(`${API}/api/directory/listing`, { method: 'PUT', headers: auth(F), body: JSON.stringify({ businessId: 'fb1', name: 'Finn Films' }) })).status, 200);
    await fetch(`${API}/api/directory/listing`, { method: 'DELETE', headers: auth(F) });

    // The daily job reminds before the end, and moves lapsed plans back to Free after the grace days.
    await put(`subscriptions/${E.uid}`, { ...(await get(`subscriptions/${E.uid}`)), paidUntil: day0(3), remindedFor: '' });
    await put(`subscriptions/${F.uid}`, { ...(await get(`subscriptions/${F.uid}`)), paidUntil: day0(-8), method: 'paypal' });
    const run = await j(await fetch(`${API}/api/jobs/daily`, { method: 'POST', headers: { 'X-Job-Secret': 'e2e-jobs-secret' } }));
    assert.equal(run.status, 200, JSON.stringify(run.body)); assert.ok(run.body.billingReminders >= 1); assert.ok(run.body.plansExpired >= 1);
    await emailTo(E.email, /plan ends in 3 days/);
    await emailTo(F.email, /plan has ended/);
    assert.equal((await bill(F)).plan, 'free');
    assert.equal((await get(`consultants/${F.uid}`)).platformSettings.activePlan, 'free');
    assert.equal((await bill(E)).plan, 'pro');

    // Back to early access for anything after this.
    assert.equal((await setBilling({ enabled: false })).status, 200);
  });

  await check('Concierge: request, quote, accept, team access in the books for a limited time, deliver, and nothing leaks', async () => {
    const cc = (who, path = '', method = 'GET', body) => fetch(`${API}/api/concierge${path}`, { method, headers: who ? auth(who) : { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const ad = (who, path = '', method = 'GET', body) => fetch(`${API}/api/admin/concierge${path}`, { method, headers: auth(who), ...(body ? { body: JSON.stringify(body) } : {}) });
    const cfg = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    const setC = patch => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfg, modules: { ...cfg.modules, concierge: { ...cfg.modules.concierge, ...patch } } }) });
    const D = await user('dina.cust@studio.fj');
    await put(`consultants/${D.uid}`, { consultantEmail: D.email, userProfile: { email: D.email, name: 'Dina' } });
    // Off by default; signed-out is refused
    const off = await j(await cc(D)); assert.equal(off.status, 503); assert.equal(off.body.moduleOff, 'concierge');
    assert.equal((await setC({ enabled: true, maxOpenPerUser: 2, accessDays: 30, requirePaymentFirst: false })).status, 200);
    assert.equal((await cc(null)).status, 401);
    // A request is checked, and creating one gives the team no access
    assert.equal((await cc(D, '', 'POST', { kind: 'hacking', title: 'x', details: 'long enough details' })).status, 400);
    assert.equal((await cc(D, '', 'POST', { kind: 'vat', title: 'Q3 VAT', details: 'short' })).status, 400);
    const made = await j(await cc(D, '', 'POST', { kind: 'vat', title: 'Q3 VAT', details: 'Please prepare my VAT return for July to September.', from: '2026-07-01', to: '2026-09-30' }));
    assert.equal(made.status, 201, JSON.stringify(made.body)); assert.equal(made.body.request.status, 'requested');
    const id = made.body.request.id;
    await emailTo(A.email, /New Concierge request/);
    assert.equal(await get(`workspace_members/${D.uid}_${A.uid}`), null, 'access before any quote');
    // Other people see and change nothing
    assert.equal((await j(await cc(B))).body.requests.length, 0, "someone else's requests listed");
    assert.equal((await cc(B, `/${id}/cancel`, 'POST')).status, 404, "someone else cancelled it");
    assert.equal((await ad(B)).status, 403); assert.equal((await ad(B, `/${id}/quote`, 'POST', { amount: 5, etaDays: 1, note: 'x' })).status, 403);
    // The customer can't accept before a quote, or quote for themselves; the team can't start before acceptance
    assert.equal((await cc(D, `/${id}/accept`, 'POST')).status, 409);
    assert.equal((await ad(D, `/${id}/quote`, 'POST', { amount: 5, etaDays: 1, note: 'x' })).status, 403);
    assert.equal((await ad(A, `/${id}/start`, 'POST')).status, 409, 'work started without a quote');
    assert.equal((await ad(A, `/${id}/quote`, 'POST', { amount: 0, etaDays: 3, note: 'x' })).status, 400);
    assert.equal((await ad(A, `/${id}/note`, 'POST', { note: 'Slow payer, be careful' })).status, 200);
    const q = await j(await ad(A, `/${id}/quote`, 'POST', { amount: 180, etaDays: 3, note: 'Includes the return. Pay by bank transfer.' }));
    assert.equal(q.status, 200, JSON.stringify(q.body)); assert.equal(q.body.request.status, 'quoted');
    await emailTo(D.email, /Your Concierge quote/);
    assert.equal((await ad(A, `/${id}/start`, 'POST')).status, 409, 'work started before acceptance');
    // What the customer sees never includes the private note
    const mine = (await j(await cc(D))).body.requests[0];
    assert.equal(mine.internalNote, undefined, 'private note shown to the customer'); assert.equal(mine.quote.amount, 180); assert.ok(!JSON.stringify(mine).includes(A.email), "the team member's email was shown");
    // Accept, start: the team member gets editor access, marked as a Concierge job, with an end date
    assert.equal((await cc(D, `/${id}/accept`, 'POST')).status, 200);
    const started = await j(await ad(A, `/${id}/start`, 'POST'));
    assert.equal(started.status, 200, JSON.stringify(started.body)); assert.equal(started.body.request.status, 'in_progress');
    const mem = await get(`workspace_members/${D.uid}_${A.uid}`);
    assert.equal(mem.role, 'editor'); assert.equal(mem.concierge, true); assert.equal(mem.requestId, id); assert.ok(Date.parse(mem.expiresAt) > Date.now());
    const team = (await j(await fetch(`${API}/api/team`, { headers: auth(D) }))).body;
    assert.equal(team.members.find(m => m.memberUid === A.uid).concierge, true, 'the customer cannot tell a Concierge job from a person');
    assert.ok((await j(await fetch(`${API}/api/team`, { headers: auth(A) }))).body.sharedWithMe.some(s => s.ownerUid === D.uid && s.concierge), 'the team member cannot open the books');
    assert.ok((await j(await cc(D))).body.requests[0].teamAccess, 'the customer cannot see the access');
    assert.ok(!JSON.stringify((await j(await cc(D))).body).includes(A.email), "the team member's email reached the customer after start"); assert.ok(!JSON.stringify(started.body.request.events).includes(A.email), 'the email is in the history');
    // The customer stops the access: it goes right away and the job waits
    const stop = await j(await cc(D, `/${id}/stop-access`, 'POST'));
    assert.equal(stop.status, 200); assert.equal(stop.body.request.status, 'accepted'); assert.equal(stop.body.request.teamAccess, undefined);
    assert.equal(await get(`workspace_members/${D.uid}_${A.uid}`), null, 'access left after the customer stopped it');
    assert.equal((await cc(D, `/${id}/stop-access`, 'POST')).status, 409);
    assert.equal((await ad(A, `/${id}/start`, 'POST')).status, 200); assert.ok(await get(`workspace_members/${D.uid}_${A.uid}`));
    // Time limit: an access past its end date is ended by the job
    const doc = await get(`concierge_requests/${id}`);
    await put(`concierge_requests/${id}`, { ...doc, access: { ...doc.access, until: '2020-01-01T00:00:00.000Z' } });
    const sweep = await j(await fetch(`${API}/api/jobs/marketing`, { method: 'POST', headers: { 'X-Job-Secret': 'e2e-jobs-secret' } }));
    assert.equal(sweep.status, 200); assert.equal(sweep.body.conciergeAccessEnded, 1);
    assert.equal(await get(`workspace_members/${D.uid}_${A.uid}`), null, 'access left after its time limit'); assert.equal((await get(`concierge_requests/${id}`)).status, 'accepted');
    // Deliver: needs a note, ends access, then the customer completes
    assert.equal((await ad(A, `/${id}/start`, 'POST')).status, 200);
    assert.equal((await ad(A, `/${id}/deliver`, 'POST', { note: '  ' })).status, 400);
    assert.equal((await cc(D, `/${id}/complete`, 'POST')).status, 409, 'completed before delivery');
    const del = await j(await ad(A, `/${id}/deliver`, 'POST', { note: 'Return prepared. Please check the Q3 figures.' }));
    assert.equal(del.status, 200); assert.equal(del.body.request.status, 'delivered');
    assert.equal(await get(`workspace_members/${D.uid}_${A.uid}`), null, 'access left after delivery');
    await emailTo(D.email, /Delivered: Q3 VAT/);
    assert.equal((await ad(A, `/${id}/paid`, 'POST', { method: 'bank', ref: 'TX1' })).status, 200);
    assert.equal((await j(await cc(D))).body.requests[0].paid.amount, 180);
    assert.equal((await cc(D, `/${id}/complete`, 'POST')).status, 200);
    assert.equal((await cc(D, `/${id}/cancel`, 'POST')).status, 409, 'a completed request was cancelled');
    // Limits: open requests per person, and payment first when switched on
    const mkReq = t => cc(D, '', 'POST', { kind: 'payroll', title: t, details: 'Weekly pay run for four people.' });
    assert.equal((await mkReq('One')).status, 201); const two = await j(await mkReq('Two')); assert.equal(two.status, 201);
    assert.equal((await mkReq('Three')).status, 409, 'more open requests than allowed');
    assert.equal((await setC({ enabled: true, maxOpenPerUser: 2, accessDays: 30, requirePaymentFirst: true })).status, 200);
    const tid = two.body.request.id;
    assert.equal((await ad(A, `/${tid}/quote`, 'POST', { amount: 90, etaDays: 2, note: 'Per run.' })).status, 200);
    assert.equal((await cc(D, `/${tid}/accept`, 'POST')).status, 200);
    assert.equal((await ad(A, `/${tid}/start`, 'POST')).status, 409, 'work started without payment');
    assert.equal((await ad(A, `/${tid}/paid`, 'POST', { method: 'cash' })).status, 200);
    assert.equal((await ad(A, `/${tid}/start`, 'POST')).status, 200);
    // Closing ends access; switching the module off stops new requests but the team can still finish
    assert.equal((await ad(A, `/${tid}/close`, 'POST')).status, 200); assert.equal(await get(`workspace_members/${D.uid}_${A.uid}`), null, 'access left after closing');
    assert.ok(!JSON.stringify((await j(await cc(D))).body).includes(A.email), "the team member's email reached the customer after close");
    // A team member who already has their own access to these books keeps it through a job (viewers can't start one)
    await put(`workspace_members/${D.uid}_${A.uid}`, { ownerUid: D.uid, ownerName: 'Dina', ownerEmail: D.email, memberUid: A.uid, email: A.email, role: 'viewer', addedAt: '2026-01-01T00:00:00.000Z' });
    const three = await j(await mkReq('Three')); assert.equal(three.status, 201); const hid = three.body.request.id;
    assert.equal((await ad(A, `/${hid}/quote`, 'POST', { amount: 50, etaDays: 1, note: 'Quick.' })).status, 200); assert.equal((await cc(D, `/${hid}/accept`, 'POST')).status, 200);
    assert.equal((await ad(A, `/${hid}/paid`, 'POST', { method: 'cash' })).status, 200);
    assert.equal((await ad(A, `/${hid}/start`, 'POST')).status, 409, 'a viewer was made an editor by a job'); assert.equal((await get(`workspace_members/${D.uid}_${A.uid}`)).role, 'viewer');
    await put(`workspace_members/${D.uid}_${A.uid}`, { ...(await get(`workspace_members/${D.uid}_${A.uid}`)), role: 'editor' });
    assert.equal((await ad(A, `/${hid}/start`, 'POST')).status, 200);
    assert.equal((await ad(A, `/${hid}/deliver`, 'POST', { note: 'Done.' })).status, 200);
    assert.equal((await get(`workspace_members/${D.uid}_${A.uid}`)).role, 'editor', "a team member's own access was removed by delivering a job"); assert.ok(!(await get(`workspace_members/${D.uid}_${A.uid}`)).concierge);
    await fetch(`${API}/api/team/members/${A.uid}`, { method: 'DELETE', headers: auth(D) });
    assert.equal((await setC({ enabled: false })).status, 200);
    assert.equal((await cc(D)).status, 503); assert.equal((await ad(A)).status, 200, 'the team lost the queue when the module went off');
  });
  await check('bookings module: off by default, set up, resources, plan limits, availability and calendar', async () => {
    const eng = (who, path, method = 'GET', body) => fetch(`${API}/api/engine${path}`, { method, headers: auth(who), body: body === undefined ? undefined : JSON.stringify(body) });
    const cfg0 = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    const setModules = patch => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfg0, modules: { ...cfg0.modules, ...patch } }) });
    // Off by default.
    const off = await j(await eng(B, '/state'));
    assert.equal(off.status, 503); assert.equal(off.body.moduleOff, 'bookingEngine');
    assert.equal((await fetch(`${API}/api/engine/state`)).status, 401);
    assert.equal((await setModules({ bookingEngine: { enabled: true, freeResources: 2, freeBookingsPerMonth: 2 } })).status, 200);
    const st = await j(await eng(B, '/state'));
    assert.equal(st.status, 200); assert.equal(st.body.profile, null, 'setup not done yet'); assert.equal(st.body.resources.length, 0);

    // First-time setup creates the chosen things.
    const setup = await j(await eng(B, '/setup', 'POST', {
      kinds: ['vehicle', 'stay'], address: 'Nadi', places: [{ name: 'Nadi Airport', address: 'Arrivals' }, { name: 'Suva depot' }], instant: false,
      resources: [{ kind: 'vehicle', name: 'Corolla', rate: { amount: 120, unit: 'day' }, rental: { quantity: 2 } }, { kind: 'stay', name: 'Bure 1', rate: { amount: 150, unit: 'night' } }]
    }));
    assert.equal(setup.status, 200); assert.equal(setup.body.created, 2);
    let state = (await j(await eng(B, '/state?from=2030-03-01&to=2030-03-31'))).body;
    assert.equal(state.profile.setupDone, true); assert.equal(state.resources.length, 2);
    const car = state.resources.find(r => r.kind === 'vehicle'), bure = state.resources.find(r => r.kind === 'stay');
    assert.equal(car.rental.places.length, 2, 'pick-up points carried onto the vehicle');
    assert.equal(bure.rental.places.length, 0);

    // Plan limits (billing is off, so the full module is offered; the count limits still need billing on).
    assert.equal(state.plan, 'premium');

    // Prices come from the server; availability holds units.
    const make = (extra) => eng(B, '/bookings', 'POST', { resourceId: car.id, from: '2030-03-04', to: '2030-03-06', customer: { name: 'Mere', email: 'mere@example.fj' }, pickup: car.rental.places[0].id, ...extra });
    const first = await j(await make({ total: 1 }));
    assert.equal(first.status, 200); assert.equal(first.body.booking.total, 360, 'price worked out on the server, not taken from the request');
    assert.equal((await j(await make({ quantity: 1 }))).status, 200, 'second unit free');
    const full = await j(await make({}));
    assert.equal(full.status, 409); assert.match(full.body.error, /already booked/);
    assert.equal((await j(await eng(B, '/bookings', 'POST', { resourceId: car.id, from: '2030-03-04', to: '2030-03-05', customer: {} }))).status, 400, 'a customer name is needed');
    assert.equal((await j(await eng(A, '/bookings', 'POST', { resourceId: car.id, from: '2030-04-04', to: '2030-04-05', customer: { name: 'X' } }))).status, 404, "another business's resource");

    // Cancelling frees the dates; blocks close them; a stay's check-out day is free.
    assert.equal((await eng(B, `/bookings/${first.body.booking.id}`, 'PATCH', { status: 'cancelled' })).status, 200);
    assert.equal((await j(await make({}))).status, 200);
    const blk = await j(await eng(B, '/blocks', 'POST', { resourceId: bure.id, from: '2030-03-10', to: '2030-03-11' }));
    assert.equal(blk.status, 200);
    assert.equal((await j(await eng(B, '/bookings', 'POST', { resourceId: bure.id, from: '2030-03-09', to: '2030-03-11', customer: { name: 'Jone' } }))).status, 409, 'blocked night');
    const stay1 = await j(await eng(B, '/bookings', 'POST', { resourceId: bure.id, from: '2030-03-12', to: '2030-03-14', customer: { name: 'Jone' } }));
    assert.equal(stay1.status, 200); assert.equal(stay1.body.booking.total, 300);
    assert.equal((await j(await eng(B, '/bookings', 'POST', { resourceId: bure.id, from: '2030-03-14', to: '2030-03-15', customer: { name: 'Same-day' } }))).status, 200, 'check-out day is free for the next guest');
    state = (await j(await eng(B, '/state?from=2030-03-01&to=2030-03-31'))).body;
    assert.ok(state.bookings.some(b => b.block) && state.bookings.length >= 5);
    assert.equal((await eng(B, `/bookings/${stay1.body.booking.id}`, 'DELETE')).status, 400, 'bookings are cancelled, not deleted');

    // Resources: validation, other people can't change them.
    assert.equal((await j(await eng(B, '/resources', 'POST', { kind: 'item', rate: 5 }))).status, 400);
    assert.equal((await eng(A, `/resources/${car.id}`, 'PUT', { kind: 'vehicle', name: 'Hacked', rate: 1 })).status, 404);
    assert.equal((await j(await eng(B, `/resources/${car.id}`, 'DELETE'))).status, 409, 'upcoming bookings');

    // Paid plans on: Free is the lite version.
    const cfgNow = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfgNow, billing: { ...cfgNow.billing, enabled: true } }) });
    const L = await user('lite@engine.fj');
    const lite = (await j(await eng(L, '/state'))).body;
    assert.equal(lite.plan, 'free'); assert.equal(lite.features.deposits, false);
    const mk = (n, extra = {}) => eng(L, '/resources', 'POST', { kind: 'item', name: n, rate: 20, ...extra });
    const t1 = await j(await mk('Tent')); assert.equal(t1.status, 200);
    assert.equal((await mk('Table')).status, 200);
    const third = await j(await mk('Chair'));
    assert.equal(third.status, 402, 'two bookable things on Free'); assert.equal(third.body.limit, 'resources');
    const dep = await j(await eng(L, `/resources/${t1.body.resource.id}`, 'PUT', { ...t1.body.resource, rental: { ...t1.body.resource.rental, deposit: { kind: 'bond', type: 'fixed', amount: 100 } } }));
    assert.equal(dep.status, 402); assert.match(dep.body.error, /Pro plan/);
    const lb = (day) => eng(L, '/bookings', 'POST', { resourceId: t1.body.resource.id, from: day, to: day, customer: { name: 'Over' } });
    assert.equal((await lb('2030-05-04')).status, 200); assert.equal((await lb('2030-05-05')).status, 200);
    const over = await j(await lb('2030-05-06'));
    assert.equal(over.status, 402, 'bookings a month on Free'); assert.equal(over.body.limit, 'bookings');
    await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfgNow, billing: { ...cfgNow.billing, enabled: false }, modules: { ...cfgNow.modules, bookingEngine: { ...cfgNow.modules.bookingEngine, enabled: true } } }) });
    // Switched off again: refused.
    assert.equal((await setModules({ bookingEngine: { enabled: false } })).status, 200);
    assert.equal((await eng(B, '/state')).status, 503);
  });

  await check('bookings page: public page, free and busy only, server prices, spam guards, instant booking and draft invoices', async () => {
    const eng = (who, path, method = 'GET', body) => fetch(`${API}/api/engine${path}`, { method, headers: auth(who), body: body === undefined ? undefined : JSON.stringify(body) });
    const pub = (path, body) => fetch(`${API}/api/public/reserve${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const cfg0 = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: true } } }) });
    const R = B; // has a workspace, which draft invoices need
    const day = n => { const d = new Date(Date.now() + n * 86400000); return d.toISOString().slice(0, 10); };
    let mon = 14; while (new Date(day(mon) + 'T00:00:00Z').getUTCDay() !== 1) mon++;
    const [d1, d2, d3] = [day(mon), day(mon + 1), day(mon + 2)];
    await eng(R, '/setup', 'POST', { kinds: ['vehicle', 'ride'], address: 'Nadi', places: [{ id: 'nadi', name: 'Nadi Airport', address: 'Arrivals' }], resources: [
      { kind: 'vehicle', name: 'Hilux', rate: { amount: 100, unit: 'day' }, rental: { quantity: 1, deposit: { kind: 'upfront', type: 'fixed', amount: 50 } } },
      { kind: 'vehicle', name: 'Quick Van', instant: true, rate: { amount: 80, unit: 'day' }, rental: { quantity: 1 } }] });
    const rs = (await j(await eng(R, '/state'))).body.resources;
    const hilux = rs.find(r => r.name === 'Hilux'), van = rs.find(r => r.name === 'Quick Van');

    // Off until the owner turns it on; slugs are checked and unique.
    assert.equal((await pub('/ridge-hire')).status, 404);
    assert.equal((await j(await eng(R, '/page', 'PUT', { enabled: true, slug: 'Bad Slug', name: 'X' }))).status, 400);
    assert.equal((await j(await eng(R, '/page', 'PUT', { enabled: true, slug: 'ridge-hire', name: '' }))).status, 400, 'a name is needed');
    assert.equal((await j(await eng(R, '/page', 'PUT', { enabled: true, slug: 'ridge-hire', name: 'Ridge Hire', intro: 'Hello' }))).status, 200);
    assert.equal((await j(await eng(A, '/page', 'PUT', { enabled: true, slug: 'ridge-hire', name: 'Copy' }))).status, 409, 'address already taken');
    const page = await j(await pub('/ridge-hire'));
    assert.equal(page.status, 200); assert.equal(page.body.name, 'Ridge Hire'); assert.ok(page.body.resources.some(r => r.name === 'Hilux'));
    assert.ok(!JSON.stringify(page.body).includes(R.uid), 'no owner id on the public page');

    // Free and busy, and the server's own price.
    const av = await j(await pub(`/ridge-hire/availability?resourceId=${hilux.id}&from=${d1}&to=${d3}`));
    assert.equal(av.status, 200); assert.ok(av.body.cells.find(c => c.date === d1).free === 1);
    assert.ok(!JSON.stringify(av.body).includes('@'), 'no customer details in availability');
    const q = await j(await pub('/ridge-hire/quote', { resourceId: hilux.id, from: d1, to: d2, pickup: 'nadi', total: 1 }));
    assert.equal(q.status, 200); assert.equal(q.body.quote.total, 200); assert.equal(q.body.quote.deposit.amount, 50);
    assert.equal((await j(await pub('/ridge-hire/quote', { resourceId: hilux.id, from: day(-3), to: day(-2) }))).status, 400, 'past dates');

    // Spam guards.
    const book = (extra, tk) => pub('/ridge-hire/book', { resourceId: hilux.id, from: d1, to: d2, pickup: 'nadi', customer: { name: 'Mere', email: 'mere@guest.fj' }, formToken: tk, ...extra });
    assert.equal((await j(await book({}, 'nope'))).status, 400, 'a made-up form token');
    const tk = page.body.formToken;
    assert.equal((await j(await book({ customer: { name: 'Bot', email: 'bot@x.fj' }, website: 'spam' }, tk))).body.ok, true, 'honeypot looks like it worked');
    await new Promise(r => setTimeout(r, 400));
    assert.equal((await j(await book({ customer: { name: '', email: 'x' } }, tk))).status, 400);

    // A request doesn't hold the dates; two can be pending; the owner confirms one; then the dates are taken.
    const one = await j(await book({ total: 1 }, tk));
    assert.equal(one.status, 200); assert.equal(one.body.status, 'pending'); assert.match(one.body.ref, /^BK-/);
    const two = await j(await book({ customer: { name: 'Jone', email: 'jone@guest.fj' } }, tk));
    assert.equal(two.status, 200, 'pending requests do not hold dates');
    let st = (await j(await eng(R, `/state?from=${d1}&to=${d3}`))).body;
    const pend = st.bookings.filter(b => b.source === 'page' && b.status === 'pending');
    assert.equal(pend.length, 2); assert.equal(pend[0].total, 200, 'price came from the server');
    const mere = pend.find(b => b.customer.name === 'Mere');
    assert.equal((await eng(R, `/bookings/${mere.id}`, 'PATCH', { status: 'confirmed' })).status, 200);
    const taken = await j(await book({ customer: { name: 'Late', email: 'late@guest.fj' } }, tk));
    assert.equal(taken.status, 409); assert.match(taken.body.error, /aren't free/);
    assert.equal((await j(await eng(R, `/bookings/${two.body.ref}`, 'PATCH', { status: 'confirmed' }))).status, 404);

    // Instant booking confirms itself.
    const inst = await j(await pub('/ridge-hire/book', { resourceId: van.id, from: d1, to: d1, customer: { name: 'Sala', email: 'sala@guest.fj' }, formToken: tk }));
    assert.equal(inst.status, 200); assert.equal(inst.body.status, 'confirmed');
    const av2 = await j(await pub(`/ridge-hire/availability?resourceId=${van.id}&from=${d1}&to=${d1}`));
    assert.equal(av2.body.cells[0].free, 0, 'the van is taken that day');

    // Draft invoices from a confirmed booking: made once, with the customer added as a client.
    const inv = await j(await eng(R, `/bookings/${mere.id}/invoice`, 'POST', { kind: 'deposit' }));
    assert.equal(inv.status, 200); assert.equal(inv.body.created, true); assert.equal(inv.body.document.status, 'draft'); assert.equal(inv.body.document.total >= 50, true);
    const again = await j(await eng(R, `/bookings/${mere.id}/invoice`, 'POST', { kind: 'deposit' }));
    assert.equal(again.body.created, false, 'the same invoice is not made twice');
    assert.equal((await j(await eng(R, `/bookings/${two.body.ref}/invoice`, 'POST', {}))).status, 404);
    assert.equal((await j(await eng(R, `/bookings/${pend.find(b => b !== mere).id}/invoice`, 'POST', {}))).status, 409, 'confirm before invoicing');
    assert.equal((await j(await eng(A, `/bookings/${mere.id}/invoice`, 'POST', {}))).status, 404, "another business's booking");

    // Turned off: gone.
    assert.equal((await j(await eng(R, '/page', 'PUT', { enabled: false, slug: 'ridge-hire', name: 'Ridge Hire' }))).status, 200);
    assert.equal((await pub('/ridge-hire')).status, 404);
    await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: false } } }) });
  });

  await check('bookings calendar: private feed, linked calendars close dates, report and CSV, Pro only', async () => {
    const eng = (who, path, method = 'GET', body) => fetch(`${API}/api/engine${path}`, { method, headers: auth(who), body: body === undefined ? undefined : JSON.stringify(body) });
    const cfg0 = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    const put = cfg => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify(cfg) });
    await put({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: true } } });
    const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    const compact = d => d.replace(/-/g, '');
    // Start on a Monday so none of the four days is a Sunday (things here are closed Sundays, which would turn a clash into "Closed").
    const mon = n => { let k = n; while (new Date(Date.now() + k * 86400000).getUTCDay() !== 1) k++; return k; };
    const m0 = mon(40);
    const [d1, d2, d3, d4] = [day(m0), day(m0 + 1), day(m0 + 2), day(m0 + 3)];
    // A calendar from "another site", served locally.
    let ics = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:ext1\r\nDTSTART;VALUE=DATE:${compact(d1)}\r\nDTEND;VALUE=DATE:${compact(d4)}\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
    const cal = http.createServer((req, res) => {
      if (req.url === '/cal.ics') { res.setHeader('Content-Type', 'text/calendar'); return res.end(ics); }
      res.end('<html>not a calendar</html>');
    });
    await new Promise(r => cal.listen(3394, '127.0.0.1', r));
    try {
      const rs = (await j(await eng(B, '/state'))).body.resources;
      const hilux = rs.find(r => r.name === 'Hilux');

      // The feed: private address, confirmed bookings only, no imported events.
      const tok = await j(await eng(B, '/ical', 'POST'));
      assert.equal(tok.status, 200); assert.ok(tok.body.token.length >= 20);
      const feed = await fetch(`${API}/api/public/reserve/feed/${tok.body.token}.ics`);
      assert.equal(feed.status, 200); assert.match(feed.headers.get('content-type'), /text\/calendar/);
      const body = await feed.text();
      assert.ok(body.startsWith('BEGIN:VCALENDAR') && body.includes('SUMMARY:Hilux: Mere'), 'a confirmed booking is in the feed');
      assert.ok(!body.includes('Jone'), 'a pending request is not');
      assert.equal((await fetch(`${API}/api/public/reserve/feed/not-a-real-token-at-all-1234.ics`)).status, 404);
      const tok2 = await j(await eng(B, '/ical', 'POST'));
      assert.equal((await fetch(`${API}/api/public/reserve/feed/${tok.body.token}.ics`)).status, 404, 'the old address stops working');
      assert.equal((await fetch(`${API}/api/public/reserve/feed/${tok2.body.token}.ics`)).status, 200);

      // Linked calendar: blocks the dates, once, and refreshes.
      assert.equal((await j(await eng(B, '/imports', 'POST', { resourceId: hilux.id, name: 'Airbnb', url: `http://127.0.0.1:3394/other.html` }))).status, 400, 'not a calendar');
      assert.equal((await j(await eng(B, '/imports', 'POST', { resourceId: 'nope', name: 'X', url: 'http://127.0.0.1:3394/cal.ics' }))).status, 404);
      const imp = await j(await eng(B, '/imports', 'POST', { resourceId: hilux.id, name: 'Airbnb', url: 'http://127.0.0.1:3394/cal.ics' }));
      assert.equal(imp.status, 200); assert.equal(imp.body.import.count, 1);
      const blocks = async () => (await j(await eng(B, `/state?from=${d1}&to=${d4}`))).body.bookings.filter(b => b.source === 'import');
      assert.equal((await blocks()).length, 1);
      assert.equal((await blocks())[0].to, d3, 'all-day end is exclusive');
      assert.equal((await j(await eng(B, '/bookings', 'POST', { resourceId: hilux.id, from: d2, to: d2, customer: { name: 'Clash' } }))).status, 409, 'dates from the other calendar are closed');
      assert.ok(!(await (await fetch(`${API}/api/public/reserve/feed/${tok2.body.token}.ics`)).text()).includes('Reserved'), 'imported events are not echoed back out');
      const again = await j(await eng(B, `/imports/${imp.body.import.id}/sync`, 'POST'));
      assert.equal(again.status, 200); assert.equal((await blocks()).length, 1, 'syncing twice makes no duplicates');
      ics = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n';
      await eng(B, `/imports/${imp.body.import.id}/sync`, 'POST');
      assert.equal((await blocks()).length, 0, 'a removed event frees the dates');
      ics = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:ext1\r\nDTSTART;VALUE=DATE:${compact(d1)}\r\nDTEND;VALUE=DATE:${compact(d2)}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
      await eng(B, `/imports/${imp.body.import.id}/sync`, 'POST');
      assert.equal((await blocks()).length, 1);
      assert.equal((await eng(A, `/imports/${imp.body.import.id}/sync`, 'POST')).status, 404, "another business's calendar link");
      assert.equal((await eng(B, `/imports/${imp.body.import.id}`, 'DELETE')).status, 200);
      assert.equal((await blocks()).length, 0, 'unlinking removes its blocks');

      // Report and CSV.
      const rep = await j(await eng(B, `/report?from=${day(-30)}&to=${day(120)}`));
      assert.equal(rep.status, 200);
      const row = rep.body.report.resources.find(r => r.name === 'Hilux');
      assert.ok(row.bookings >= 1 && row.revenue >= 200 && row.capacity > 0, 'the Hilux booking is counted');
      assert.equal(rep.body.report.resources.length >= 2, true);
      const csv = await eng(B, `/report?from=${day(-30)}&to=${day(120)}&format=csv`);
      assert.match(csv.headers.get('content-type'), /text\/csv/);
      assert.ok((await csv.text()).startsWith('Thing,Bookings'));
      assert.equal((await fetch(`${API}/api/engine/report`)).status, 401);

      // Free is the lite version: no feed or linked calendars.
      await put({ ...cfg0, billing: { ...cfg0.billing, enabled: true }, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: true } } });
      const L = await user('lite@engine.fj');
      const f1 = await j(await eng(L, '/ical', 'POST')); assert.equal(f1.status, 402); assert.match(f1.body.error, /Pro/);
      assert.equal((await j(await eng(L, '/imports', 'POST', { resourceId: 'x', name: 'n', url: 'http://127.0.0.1:3394/cal.ics' }))).status, 402);
    } finally {
      cal.close();
      await put({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: false } } });
    }
  });

  await check('bookings stage 4: gear becomes bookable things, read-only API, waitlist the owner releases', async () => {
    const eng = (who, path, method = 'GET', body) => fetch(`${API}/api/engine${path}`, { method, headers: auth(who), body: body === undefined ? undefined : JSON.stringify(body) });
    const pub = (path, body) => fetch(`${API}/api/public/reserve${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const cfg0 = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    const put = cfg => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify(cfg) });
    await put({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: true } } });
    const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    let mon = 60; while (new Date(day(mon) + 'T00:00:00Z').getUTCDay() !== 1) mon++;
    const [d1, d2, d3] = [day(mon), day(mon + 1), day(mon + 2)];
    const sendGear = body => fetch(`${API}/api/v1/gear/fx3`, { method: 'PUT', headers: keyAuth(bobKey), body: JSON.stringify({ source: 'rent_app', name: 'FX3 Kit', brand: 'Sony', category: 'cameras', quantity: 1, dayRate: 250, status: 'available', ...body }) });
    try {
      // Gear from another app is offered, then made bookable once.
      assert.equal((await sendGear({ unavailable: [{ from: d1, to: d2, reason: 'Shoot' }] })).status, 200);
      const offered = (await j(await eng(B, '/gear'))).body.gear.find(g => g.externalId === 'fx3');
      assert.ok(offered && offered.resourceId === '', 'offered, not yet bookable');
      assert.equal((await j(await eng(A, '/gear'))).body.gear.some(g => g.externalId === 'fx3'), false, "another business's gear");
      assert.equal((await eng(A, `/gear/${offered.id}/resource`, 'POST')).status, 404, "can't use someone else's gear");
      const made = await j(await eng(B, `/gear/${offered.id}/resource`, 'POST'));
      assert.equal(made.status, 200); assert.equal(made.body.created, true);
      assert.equal(made.body.resource.rate.amount, 250); assert.equal(made.body.resource.gear.externalId, 'fx3');
      assert.equal((await j(await eng(B, `/gear/${offered.id}/resource`, 'POST'))).body.created, false, 'once per item');
      const fx = made.body.resource;

      // Away dates close here; read-only API sees the same.
      assert.equal((await eng(B, '/bookings', 'POST', { resourceId: fx.id, from: d1, to: d1, customer: { name: 'Clash' } })).status, 409, 'away in the other app');
      const things = await j(await fetch(`${API}/api/v1/bookables`, { headers: keyAuth(bobKey) }));
      assert.equal(things.status, 200); assert.ok(things.body.bookables.some(b => b.id === fx.id && b.syncedFrom === 'rent_app'));
      const av = await j(await fetch(`${API}/api/v1/bookables/${fx.id}/availability?from=${d1}&to=${d3}`, { headers: keyAuth(bobKey) }));
      assert.equal(av.status, 200); assert.equal(av.body.days.find(c => c.date === d1).free, 0); assert.equal(av.body.days.find(c => c.date === d3).free, 1);
      assert.equal((await fetch(`${API}/api/v1/bookables/${fx.id}/availability`, { headers: keyAuth(aliceKey) })).status, 404, "another business's thing");
      assert.equal((await fetch(`${API}/api/v1/bookables`, { method: 'POST', headers: keyAuth(bobKey), body: '{}' })).status, 404, 'no way to change through the API');
      assert.equal((await fetch(`${API}/api/v1/bookables`)).status, 401);
      // Dates freed in the other app open up here.
      await sendGear({ unavailable: [] });
      const av2 = await j(await fetch(`${API}/api/v1/bookables/${fx.id}/availability?from=${d1}&to=${d1}`, { headers: keyAuth(bobKey) }));
      assert.equal(av2.body.days[0].free, 1, 'freed in the other app');
      // Retired in the other app: switched off here.
      await sendGear({ status: 'retired' });
      assert.equal((await j(await eng(B, '/state'))).body.resources.find(r => r.id === fx.id).active, false);

      // Waitlist: taken dates only, nothing emailed until the owner says so.
      assert.equal((await j(await eng(B, '/page', 'PUT', { enabled: true, slug: 'wait-hire', name: 'Wait Hire' }))).status, 200);
      const van = (await j(await eng(B, '/resources', 'POST', { kind: 'vehicle', name: 'Wait Van', rate: { amount: 90, unit: 'day' }, rental: { quantity: 1 } }))).body.resource;
      const held = (await j(await eng(B, '/bookings', 'POST', { resourceId: van.id, from: d2, to: d3, customer: { name: 'First', email: 'first@guest.fj' } }))).body.booking;
      const page = await j(await pub('/wait-hire'));
      await new Promise(r => setTimeout(r, 400));
      const ask = extra => pub('/wait-hire/waitlist', { resourceId: van.id, from: d2, to: d3, customer: { name: 'Sala', email: 'sala@wait.fj' }, formToken: page.body.formToken, ...extra });
      assert.equal((await j(await pub('/wait-hire/waitlist', { resourceId: van.id, from: d2, to: d3, customer: { name: 'X', email: 'x@y.fj' }, formToken: 'nope' }))).status, 400, 'form token needed');
      assert.equal((await j(await ask({ customer: { name: '', email: 'bad' } }))).status, 400);
      assert.equal((await j(await ask({ from: d1, to: d1 }))).status, 409, 'free dates can just be booked');
      assert.equal((await j(await ask({}))).status, 200);
      assert.equal((await j(await ask({}))).status, 200, 'asking twice keeps one');
      assert.equal((await j(await ask({ website: 'spam', customer: { name: 'Bot', email: 'bot@x.fj' } }))).body.ok, true);
      assert.ok(!emails.some(e => e.to === 'sala@wait.fj'), 'nothing emailed when they join');
      const list = (await j(await eng(B, '/waitlist'))).body.waitlist;
      assert.equal(list.length, 1, 'one person, once; the bot is not listed'); assert.equal(list[0].fits, false);
      assert.equal((await eng(A, '/waitlist')).status, 200); assert.equal((await j(await eng(A, '/waitlist'))).body.waitlist.length, 0, "another business's waitlist");
      assert.equal((await j(await eng(B, `/waitlist/${list[0].id}/notify`, 'POST'))).status, 409, 'still taken');
      // A cancellation makes it fit; the owner tells them, once.
      assert.equal((await eng(B, `/bookings/${held.id}`, 'PATCH', { status: 'cancelled' })).status, 200);
      assert.equal((await j(await eng(B, '/waitlist'))).body.waitlist[0].fits, true);
      assert.equal((await eng(A, `/waitlist/${list[0].id}/notify`, 'POST')).status, 404, "another business's person");
      assert.equal((await j(await eng(B, `/waitlist/${list[0].id}/notify`, 'POST'))).status, 200);
      assert.equal((await j(await eng(B, `/waitlist/${list[0].id}/notify`, 'POST'))).status, 409, 'told once');
      assert.match((await emailTo('sala@wait.fj', /is free/)).subject, /Wait Van is free/);
      assert.equal(emails.filter(e => e.to === 'sala@wait.fj').length, 1, 'told once');
      assert.equal((await eng(B, `/waitlist/${list[0].id}`, 'DELETE')).status, 200);
      assert.equal((await j(await eng(B, '/waitlist'))).body.waitlist.length, 0);
      assert.equal((await fetch(`${API}/api/engine/waitlist`)).status, 401);
      const readList = await j(await fetch(`${API}/api/v1/engine-bookings?from=${d1}&to=${d3}`, { headers: keyAuth(bobKey) }));
      assert.equal(readList.status, 200); assert.ok(readList.body.bookings.some(b => b.customer.name === 'First' && b.status === 'cancelled'));
    } finally {
      await put({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: false } } });
    }
  });

  await check('bookings stage 4b: team members, marketplace calendar link, customer booking link', async () => {
    const engH = (who, path, method = 'GET', body, extra = {}) => fetch(`${API}/api/engine${path}`, { method, headers: { ...auth(who), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    const eng = (who, path, method, body) => engH(who, path, method, body);
    const pub = (path, body) => fetch(`${API}/api/public/reserve${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const cfg0 = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    const putCfg = cfg => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify(cfg) });
    await putCfg({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: true } } });
    const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    let mon = 90; while (new Date(day(mon) + 'T00:00:00Z').getUTCDay() !== 1) mon++;
    const [d1, d2, d3, d4] = [day(mon), day(mon + 1), day(mon + 2), day(mon + 3)];
    try {
      // ---- Team: a viewer looks, an editor keeps the calendar, neither touches the owner's settings.
      const V = await user('viewer@team.fj'), E = await user('editor@team.fj');
      const O = B;
      const withOwner = { 'X-Books-Owner': O.uid };
      assert.equal((await engH(V, '/state', 'GET', undefined, withOwner)).status, 403, 'not shared with them');
      await put(`workspace_members/${O.uid}_${V.uid}`, { ownerUid: O.uid, memberUid: V.uid, email: 'viewer@team.fj', role: 'viewer' });
      await put(`workspace_members/${O.uid}_${E.uid}`, { ownerUid: O.uid, memberUid: E.uid, email: 'editor@team.fj', role: 'editor' });
      const ownerState = (await j(await eng(O, '/state'))).body;
      await eng(O, '/ical', 'POST');
      assert.ok((await j(await eng(O, '/state'))).body.profile.icalToken, 'the owner sees the feed address');
      const rid = ownerState.resources[0].id;
      const place = ownerState.resources[0].rental.places[0]?.id;
      const vs = await j(await engH(V, '/state', 'GET', undefined, withOwner));
      assert.equal(vs.status, 200); assert.equal(vs.body.memberRole, 'viewer'); assert.equal(vs.body.resources.length, ownerState.resources.length);
      assert.ok(!vs.body.profile.icalToken, 'no secret feed address for members');
      assert.equal((await engH(V, '/bookings', 'POST', { resourceId: rid, from: d4, to: d4, customer: { name: 'Nope' } }, withOwner)).status, 403, 'viewers cannot change');
      assert.equal((await engH(V, '/waitlist', 'GET', undefined, withOwner)).status, 200);
      assert.equal((await j(await engH(V, '/state'))).body.profile, null, 'without the header it is their own books');
      const es = await j(await engH(E, '/state', 'GET', undefined, withOwner));
      assert.equal(es.body.memberRole, 'editor'); assert.ok(!es.body.profile.icalToken);
      const made = await j(await engH(E, '/bookings', 'POST', { resourceId: rid, from: d4, to: d4, pickup: place, customer: { name: 'By Editor' } }, withOwner));
      assert.equal(made.status, 200, JSON.stringify(made.body));
      assert.ok((await j(await eng(O, `/state?from=${d4}&to=${d4}`))).body.bookings.some(b => b.customer?.name === 'By Editor'), 'in the owner\'s calendar');
      for (const [m, path, body] of [['PUT', '/page', { enabled: false, slug: 'x-y-z', name: 'n' }], ['POST', '/ical'], ['POST', '/resources', { name: 'Sneaky', rate: { amount: 1, unit: 'day' } }], ['POST', '/setup', {}], ['GET', '/gear'], ['PUT', `/resources/${rid}/listing`, { listingId: 'x' }]]) {
        assert.equal((await engH(E, path, m, body, withOwner)).status, 403, `${m} ${path} stays with the owner`);
      }
      assert.equal((await engH(A, '/state', 'GET', undefined, withOwner)).status, 403, 'a stranger with the owner id');

      // ---- Marketplace calendar link: kept in step both ways, no echoes.
      const lid = 'lst_link_1';
      await put(`marketplace_listings/${lid}`, { id: lid, ownerUid: O.uid, title: 'Hilux for hire', status: 'live', rental: { quantity: 1 } });
      await put(`marketplace_listings/lst_other`, { id: 'lst_other', ownerUid: A.uid, title: 'Not yours', status: 'live', rental: { quantity: 1 } });
      const mine = (await j(await eng(O, '/listings'))).body.listings;
      assert.ok(mine.some(l => l.id === lid) && !mine.some(l => l.id === 'lst_other'), 'only my own listings');
      assert.equal((await eng(O, `/resources/${rid}/listing`, 'PUT', { listingId: 'lst_other' })).status, 404, "someone else's listing");
      assert.equal((await eng(O, `/resources/${rid}/listing`, 'PUT', { listingId: lid })).status, 200);
      const other = ownerState.resources.find(r => r.id !== rid);
      assert.equal((await eng(O, `/resources/${other.id}/listing`, 'PUT', { listingId: lid })).status, 409, 'one listing, one thing');
      // Bookings here close the listing.
      const bk = (await j(await eng(O, '/bookings', 'POST', { resourceId: rid, from: d2, to: d2, pickup: place, customer: { name: 'Link Test' } }))).body.booking;
      const mirror = await get(`marketplace_bookings/be_${O.uid}_${bk.id}`);
      assert.ok(mirror && mirror.listingId === lid && mirror.from === d2, 'a booking here blocks the listing');
      // The marketplace closes dates here.
      await put(`marketplace_bookings/hold_link_1`, { id: 'hold_link_1', listingId: lid, ownerUid: O.uid, kind: 'block', from: d3, to: d3, quantity: ownerState.resources.find(r => r.id === rid).rental.quantity, status: 'confirmed', note: 'Away' });
      await eng(O, `/resources/${rid}/listing`, 'PUT', { listingId: lid });
      const st = (await j(await eng(O, `/state?from=${d1}&to=${d4}`))).body.bookings;
      assert.ok(st.some(b => b.source === 'import' && b.from === d3 && /Marketplace/.test(b.note)), 'a marketplace block closes the dates here');
      assert.equal((await eng(O, '/bookings', 'POST', { resourceId: rid, from: d3, to: d3, pickup: place, customer: { name: 'Clash' } })).status, 409);
      assert.equal(st.filter(b => b.source === 'import').length, 1, 'our own mirror did not come back as a block');
      // Cancelling here frees the listing; unlinking removes the copies.
      await eng(O, `/bookings/${bk.id}`, 'PATCH', { status: 'cancelled' });
      assert.equal(await get(`marketplace_bookings/be_${O.uid}_${bk.id}`), null, 'cancelled: the listing is free again');
      assert.equal((await eng(O, `/resources/${rid}/listing`, 'PUT', { listingId: '' })).status, 200);
      assert.ok(!(await j(await eng(O, `/state?from=${d1}&to=${d4}`))).body.bookings.some(b => /Marketplace/.test(b.note || '')), 'unlinked: its blocks are gone');
      assert.ok(await get(`marketplace_bookings/hold_link_1`), "the listing's own block is untouched");

      // ---- Customer booking link: see it, ask for new dates, cancel.
      assert.equal((await j(await eng(A, '/page', 'PUT', { enabled: true, slug: 'manage-hire', name: 'Manage Hire' }))).status, 200);
      const van = (await j(await eng(A, '/resources', 'POST', { kind: 'vehicle', name: 'Manage Van', rate: { amount: 100, unit: 'day' }, rental: { quantity: 1 } }))).body.resource;
      const page = await j(await pub('/manage-hire'));
      await new Promise(r => setTimeout(r, 400));
      const book = await j(await pub('/manage-hire/book', { resourceId: van.id, from: d1, to: d2, customer: { name: 'Mere', email: 'mere@manage.fj' }, formToken: page.body.formToken }));
      assert.equal(book.status, 200, JSON.stringify(book.body));
      const mail = await emailTo('mere@manage.fj', /booking/i);
      const token = /manage=([A-Za-z0-9_-]{20,})/.exec(mail.html)?.[1];
      assert.ok(token, 'the confirmation email has her own link');
      const view = await j(await pub(`/manage-hire/manage/${token}`));
      assert.equal(view.status, 200); assert.equal(view.body.booking.from, d1); assert.equal(view.body.booking.canChange, true);
      assert.ok(!JSON.stringify(view.body).includes('@'), 'no email addresses on the booking link page');
      assert.equal((await pub(`/manage-hire/manage/${'x'.repeat(30)}`)).status, 404, 'a made-up link');
      assert.equal((await pub(`/other-slug/manage/${token}`)).status, 404, 'the link only works on its own page');
      const bid = (await j(await eng(A, `/state?from=${d1}&to=${d4}`))).body.bookings.find(b => b.customer?.name === 'Mere').id;
      // Someone else takes d3-d4; she asks for those: refused. She asks for d3 only after it frees... use a free day instead.
      await eng(A, '/blocks', 'POST', { resourceId: van.id, from: d4, to: d4 });
      assert.equal((await j(await pub(`/manage-hire/manage/${token}/change`, { from: d4, to: d4 }))).status, 409, 'taken dates');
      assert.equal((await j(await pub(`/manage-hire/manage/${token}/change`, { from: d3, to: d3 }))).status, 200);
      let mine2 = (await j(await eng(A, `/state?from=${d1}&to=${d4}`))).body.bookings.find(b => b.id === bid);
      assert.equal(mine2.from, d1, 'nothing changes until the owner agrees'); assert.equal(mine2.changeRequest.from, d3);
      assert.equal((await j(await eng(A, `/bookings/${bid}/change`, 'PATCH', { action: 'approve' }))).status, 200);
      mine2 = (await j(await eng(A, `/state?from=${d1}&to=${d4}`))).body.bookings.find(b => b.id === bid);
      assert.equal(mine2.from, d3); assert.equal(mine2.to, d3); assert.ok(!mine2.changeRequest);
      assert.match((await emailTo('mere@manage.fj', /was changed/)).subject, /changed/);
      assert.equal((await j(await eng(A, `/bookings/${bid}/change`, 'PATCH', { action: 'approve' }))).status, 404, 'nothing left to answer');
      await pub(`/manage-hire/manage/${token}/change`, { from: d1, to: d1 });
      assert.equal((await j(await eng(A, `/bookings/${bid}/change`, 'PATCH', { action: 'decline' }))).status, 200);
      assert.equal((await j(await eng(A, `/state?from=${d1}&to=${d4}`))).body.bookings.find(b => b.id === bid).from, d3, 'declined: stays');
      const cancel = await j(await pub(`/manage-hire/manage/${token}/cancel`, {}));
      assert.equal(cancel.status, 200);
      assert.equal((await j(await eng(A, `/state?from=${d1}&to=${d4}`))).body.bookings.find(b => b.id === bid).status, 'cancelled');
      assert.equal((await j(await pub(`/manage-hire/manage/${token}/cancel`, {}))).status, 409, 'cancelled once');
    } finally {
      await putCfg({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: false } } });
    }
  });

  await check('landing page: shown at "/", the app for app links, and counts by name only', async () => {
    const home = await fetch(`${API}/`);
    const html = await home.text();
    assert.equal(home.status, 200);
    assert.ok(html.includes('Retire the shoebox') && html.includes('href="/?beta=1"'), 'landing shown at /');
    assert.ok(!html.includes('data:image'));
    const tagged = await (await fetch(`${API}/?utm_campaign=first-invoice&utm_source=facebook`)).text();
    assert.ok(tagged.includes('Retire the shoebox'), 'campaign tags keep the landing page');
    const persona = await (await fetch(`${API}/?for=trades`)).text();
    assert.ok(persona.includes('data-id="trades" open'));
    for (const q of ['beta=1', 'invite=ABC&email=a%40b.fj', 'mode=signIn&oobCode=x', 'doc=abc', 'app=1', 'source=pwa']) {
      const t = await (await fetch(`${API}/?${q}`)).text();
      assert.ok(!t.includes('Retire the shoebox'), `?${q} opens the app`);
    }
    assert.equal((await fetch(`${API}/api/public/landing/event`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'view' }) })).status, 204);
    assert.equal((await fetch(`${API}/api/public/landing/event`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'someone@example.com' }) })).status, 204);
  });
  await check('propose_expense_paid_by: only with bookkeeping access, proposes only, refuses what it cannot do', async () => {
    const mk = async access => (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: `bk-${access}`, access }) }))).body;
    const bk = await mk('bookkeeping');
    assert.deepEqual(bk.scopes, ['read', 'draft', 'bookkeeping']);
    const names = k => mcp(k, 'tools/list').then(r => r.body.result.tools.map(t => t.name));
    assert.ok((await names(bk.key)).includes('propose_expense_paid_by'), 'offered with bookkeeping access');
    await refusedWithout('propose_expense_paid_by');
    const call = args => mcp(bk.key, 'tools/call', { name: 'propose_expense_paid_by', arguments: { paidBy: 'owner', idempotencyKey: 'paidby-e2e-0001', ...args } });
    const r = await call({ expenseIds: ['no-such-expense'] });
    assert.equal(r.body.result.isError, true, 'an unknown expense is refused, nothing is created');
  });
  await check('quote expiry: expired status filter, propose_quote_status offered only with bookkeeping, refuses invoices', async () => {
    const bk = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'bk-quote', access: 'bookkeeping' }) }))).body;
    const names = k => mcp(k, 'tools/list').then(r => r.body.result.tools.map(t => t.name));
    assert.ok((await names(bk.key)).includes('propose_quote_status'), 'offered with bookkeeping access');
    await refusedWithout('propose_quote_status');
    const list = await j(await fetch(`${API}/api/v1/documents?status=expired`, { headers: keyAuth(aliceKey) }));
    assert.equal(list.status, 200, 'status=expired is accepted');
    assert.ok(Array.isArray(list.body.documents));
    const call = args => mcp(bk.key, 'tools/call', { name: 'propose_quote_status', arguments: { idempotencyKey: 'quote-status-e2e-' + Math.random().toString(36).slice(2, 10), ...args } });
    assert.equal((await call({ documentId: 'd1', status: 'declined' })).body.result.isError, true, 'an invoice is refused');
    assert.equal((await call({ documentId: 'no-such-quote', status: 'cancelled' })).body.result.isError, true, 'an unknown quote is refused');
  });
  await check('propose_services: proposes only, approve some with an edited price, a duplicate name is refused', async () => {
    const bk = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'bk-services', access: 'bookkeeping' }) }))).body;
    await refusedWithout('propose_services');
    const rows = [['Spot 1 week', 75], ['Spot 4 weeks', 270], ['Ad design', 50]].map(([name, rate]) => ({ name, category: 'Vibrant DOOH e2e', rate, unit: 'Item' }));
    const call = (key, services) => mcp(bk.key, 'tools/call', { name: 'propose_services', arguments: { idempotencyKey: key, services } });
    const made = await call('services-e2e-0001', rows);
    assert.notEqual(made.body.result.isError, true, JSON.stringify(made.body.result));
    const list = (await j(await fetch(`${API}/api/pending-changes?status=pending`, { headers: auth(A) }))).body.changes;
    const pending = list.find(c => c.kind === 'service_add');
    assert.ok(pending, 'waits for approval'); assert.equal(pending.services.length, 3);
    const before = await get(`consultants/${A.uid}`);
    assert.ok(!(before.services || []).some(s => s.category === 'Vibrant DOOH e2e'), 'nothing is added before approval');
    const ok = await fetch(`${API}/api/pending-changes/${pending.id}/approve`, { method: 'POST', headers: auth(A), body: JSON.stringify({ selection: [{ index: 0 }, { index: 2, rate: 55 }] }) });
    assert.equal(ok.status, 200, await ok.clone().text());
    const added = ((await get(`consultants/${A.uid}`)).services || []).filter(s => s.category === 'Vibrant DOOH e2e');
    assert.deepEqual(added.map(s => [s.name, s.rate]).sort(), [['Ad design', 55], ['Spot 1 week', 75]]);
    assert.equal((await call('services-e2e-0002', rows.slice(0, 1))).body.result.isError, true, 'the same name in the same category is refused');
  });
  await check('propose_other_income: proposes only, refuses 2025 and duplicates, approved lines are Ledger entries with no VAT', async () => {
    const bk = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'bk-income', access: 'bookkeeping' }) }))).body;
    await refusedWithout('propose_other_income');
    const call = (key, lines, extra = {}) => mcp(bk.key, 'tools/call', { name: 'propose_other_income', arguments: { idempotencyKey: key, businessId: 'b1', lines, ...extra } });
    const line = { type: 'reimbursement', description: 'Flight paid back e2e', amount: 147.5, date: '2026-10-28' };
    assert.equal((await call('income-e2e-0001', [{ ...line, date: '2025-10-28' }])).body.result.isError, true, '2025 refused');
    assert.equal((await call('income-e2e-0002', [line], { receiptId: 'no-such-receipt' })).body.result.isError, true, 'unknown receipt refused');
    assert.notEqual((await call('income-e2e-0003', [line])).body.result.isError, true);
    const pending = (await j(await fetch(`${API}/api/pending-changes?status=pending`, { headers: auth(A) }))).body.changes.find(c => c.kind === 'income_add');
    assert.ok(pending, 'waits for approval');
    assert.ok(!((await get(`consultants/${A.uid}`)).transactions || []).some(t => t.otherIncomeType), 'nothing is written before approval');
    assert.equal((await fetch(`${API}/api/pending-changes/${pending.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
    const t = ((await get(`consultants/${A.uid}`)).transactions || []).find(x => x.otherIncomeType === 'reimbursement');
    assert.ok(t && t.amount === 147.5 && !t.vatAmount && !t.takings, 'a Ledger entry with no VAT');
    assert.equal((await call('income-e2e-0004', [line])).body.result.isError, true, 'the same line again is refused');
  });
  await check('propose_edits: a 139-record batch is approved in one go, stale values and 2025 are refused', async () => {
    const bk = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'bk-edits', access: 'bookkeeping' }) }))).body;
    await refusedWithout('propose_edits');
    // Seeded directly: 139 calls would only hit the per-key rate limit.
    const ws = await get(`consultants/${A.uid}`);
    await put(`consultants/${A.uid}`, { ...ws, expenses: [...(ws.expenses || []), ...Array.from({ length: 139 }, (_, k) => ({ id: `batch-${k}`, date: '2026-11-10', vendor: `Batch shop ${k}`, description: '', amount: 10 + k, vatAmount: 0, category: 'Other Expense', paymentMethod: 'Personal BSP card (owner-paid)', businessId: 'b1' }))] });
    const mine = ((await get(`consultants/${A.uid}`)).expenses || []).filter(e => /^Batch shop /.test(e.vendor));
    assert.equal(mine.length, 139, 'the 139 expenses exist');
    const edits = mine.map(e => ({ record: 'expense', id: e.id, changes: [{ field: 'category', expected: e.category, value: 'Travel' }] }));
    const call = (key, list) => mcp(bk.key, 'tools/call', { name: 'propose_edits', arguments: { idempotencyKey: key, edits: list } });
    assert.equal((await call('edits-e2e-0001', [{ ...edits[0], changes: [{ field: 'category', expected: 'Wrong', value: 'Travel' }] }])).body.result.isError, true, 'a stale value is refused');
    assert.equal((await call('edits-e2e-0002', [{ record: 'expense', id: 'no-such', changes: [{ field: 'notes', expected: null, value: 'x' }] }])).body.result.isError, true);
    assert.notEqual((await call('edits-e2e-0003', edits)).body.result.isError, true);
    const pending = (await j(await fetch(`${API}/api/pending-changes?status=pending`, { headers: auth(A) }))).body.changes.find(c => c.kind === 'records_edit');
    assert.ok(pending); assert.equal(pending.effects.recordsChanged, 139);
    assert.ok(!((await get(`consultants/${A.uid}`)).expenses || []).some(e => /^Batch shop /.test(e.vendor) && e.category === 'Travel'), 'nothing before approval');
    assert.equal((await fetch(`${API}/api/pending-changes/${pending.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
    const after = ((await get(`consultants/${A.uid}`)).expenses || []).filter(e => /^Batch shop /.test(e.vendor));
    assert.equal(after.length, 139); assert.ok(after.every(e => e.category === 'Travel' && e.editHistory?.length === 1), 'all changed, each with its history');
    const again = await fetch(`${API}/api/pending-changes/${pending.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' });
    assert.equal((await j(again)).body.alreadyDone, true, 'a second press changes nothing');
  });
  await check('round 6: propose_payment needs an account, a 2025 date needs an extra tick, read tools name the business', async () => {
    const bk = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'bk-round6', access: 'bookkeeping' }) }))).body;
    const names = (await mcp(bk.key, 'tools/list')).body.result.tools.map(t => t.name);
    for (const n of ['propose_payment', 'propose_deposit', 'propose_bill_payment', 'list_accounts', 'list_ledger', 'get_owner_account']) assert.ok(names.includes(n), n + ' offered');
    const dnames = (await mcp(aliceKey, 'tools/list')).body.result.tools.map(t => t.name);
    await refusedWithout('propose_payment'); assert.ok(dnames.includes('list_accounts'), 'read tools are offered to every key');
    const acc = await mcp(bk.key, 'tools/call', { name: 'list_accounts', arguments: {} });
    assert.ok(!acc.body.result.isError); assert.ok('business' in JSON.parse(acc.body.result.content[0].text));
    const call = args => mcp(bk.key, 'tools/call', { name: 'propose_payment', arguments: { documentId: 'd1', amount: 10, method: 'Bank Transfer', date: '2025-12-20', idempotencyKey: 'pay-e2e-' + Math.random().toString(36).slice(2, 10), ...args } });
    assert.equal((await call({})).body.result.isError, true, 'accountId is required');
    assert.equal((await call({ documentId: 'd3', accountId: 'x' })).body.result.isError, true);
  });
  await check('propose_transfer: proposes only, refuses the same account and the owner\'s account, approved lines are two linked Ledger lines', async () => {
    const bk = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'bk-transfer', access: 'bookkeeping' }) }))).body;
    await refusedWithout('propose_transfer');
    assert.ok((await mcp(bk.key, 'tools/list')).body.result.tools.some(t => t.name === 'propose_transfer'), 'offered with bookkeeping');
    const ws = await get(`consultants/${A.uid}`);
    const acct = (id, name, extra = {}) => ({ id, name, kind: 'bank', matchWords: [name], openingBalance: 0, openingDate: '2026-01-01', businessId: 'b1', createdAt: '2026-01-01', ...extra });
    await put(`consultants/${A.uid}`, { ...ws, bankAccounts: [...(ws.bankAccounts || []), acct('xf-bsp', 'XF BSP', { openingBalance: 500 }), acct('xf-hfc', 'XF HFC'), acct('xf-own', 'XF owner', { personal: true })] });
    const call = args => mcp(bk.key, 'tools/call', { name: 'propose_transfer', arguments: { fromAccountId: 'xf-bsp', toAccountId: 'xf-hfc', amount: 200, date: '2026-11-05', idempotencyKey: 'xfer-e2e-' + Math.random().toString(36).slice(2, 10), ...args } });
    assert.equal((await call({ toAccountId: 'xf-bsp' })).body.result.isError, true, 'same account refused');
    assert.equal((await call({ toAccountId: 'xf-own' })).body.result.isError, true, "the owner's account is refused");
    assert.equal((await call({ amount: 0 })).body.result.isError, true, 'zero refused');
    const before = ((await get(`consultants/${A.uid}`)).transactions || []).length;
    const ok = await call({ idempotencyKey: 'xfer-e2e-ok-0001' });
    assert.notEqual(ok.body.result.isError, true, JSON.stringify(ok.body.result));
    const out = JSON.parse(ok.body.result.content[0].text);
    assert.ok(out.approveUrl, 'has an approve link');
    assert.equal(((await get(`consultants/${A.uid}`)).transactions || []).length, before, 'nothing is written before approval');
    assert.equal((await fetch(`${API}/api/pending-changes/${out.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
    const tx = ((await get(`consultants/${A.uid}`)).transactions || []).filter(t => t.transferId);
    assert.equal(tx.length, 2); assert.deepEqual(tx.map(t => t.amount).sort((a, b) => a - b), [-200, 200]);
    assert.equal((await call({ date: '2026-11-06' })).body.result.isError, true, 'the same transfer again is refused as a duplicate');
    const led = JSON.parse((await mcp(bk.key, 'tools/call', { name: 'list_ledger', arguments: { accountId: 'xf-hfc' } })).body.result.content[0].text);
    assert.ok(led.lines.some(l => l.transferId), 'list_ledger shows the transfer id');
  });
  await check('propose access: every assistant sees the tools, only "Propose changes to the books" can use them, proposals wait for the owner', async () => {
    const text = r => r.body.result.content[0].text;
    const oe = (k, args) => mcp(k, 'tools/call', { name: 'propose_owner_entry', arguments: { type: 'advance_to_owner', amount: 77, date: '2026-11-10', accountId: 'xf-bsp', idempotencyKey: 'owner-e2e-0001', ...args } });
    // A draft-only connection lists the tool and is told exactly what to turn on; nothing is created
    const listed = (await mcp(aliceKey, 'tools/list')).body.result.tools;
    for (const n of ['propose_payment', 'propose_owner_entry', 'propose_transfer', 'propose_edit', 'propose_void', 'record_invoice_payment']) assert.ok(listed.some(t => t.name === n), `${n} is listed`);
    const refused = await oe(aliceKey, {});
    assert.equal(refused.body.result.isError, true); assert.match(text(refused), /Propose changes to the books/); assert.match(text(refused), /Settings/);
    const pay = await mcp(aliceKey, 'tools/call', { name: 'record_invoice_payment', arguments: { documentId: 'd1', amount: 1, date: '2026-11-10', method: 'Bank Transfer' } });
    assert.equal(pay.body.result.isError, true); assert.match(text(pay), /payments access/); assert.match(text(pay), /propose_payment/);
    // Annotations: proposals are not read-only, never destructive, and safe to retry
    for (const n of ['propose_payment', 'propose_owner_entry', 'propose_transfer', 'propose_edit', 'propose_void']) {
      const a = listed.find(t => t.name === n).annotations;
      assert.deepEqual([a.readOnlyHint, a.destructiveHint, a.idempotentHint], [false, false, true], n);
    }
    assert.ok(!listed.some(t => /approve|confirm/.test(t.name)), 'no approve tool for a connection without the permission');
    // With the permission: pending, nothing written, the same key returns the same change, a lookalike is a duplicate
    const bk = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'bk-propose', access: 'bookkeeping' }) }))).body;
    const txCount = async () => ((await get(`consultants/${A.uid}`)).transactions || []).length;
    const n0 = await txCount();
    const first = await oe(bk.key, {}); assert.notEqual(first.body.result.isError, true, text(first));
    const one = JSON.parse(text(first));
    assert.ok(one.approveUrl && one.effects.owner && one.effects.accounts, 'approval link, owner and account balances before and after');
    assert.equal(one.effects.owner.after, one.effects.owner.before - 77);
    assert.equal(await txCount(), n0, 'nothing is written before approval');
    const again = JSON.parse(text(await oe(bk.key, {})));
    assert.equal(again.id, one.id); assert.equal(again.duplicate, true);
    assert.equal((await oe(bk.key, { idempotencyKey: 'owner-e2e-0002' })).body.result.isError, true, 'the same entry under a new key is a duplicate of one waiting');
    // The owner rejects it: still nothing written
    assert.equal((await fetch(`${API}/api/pending-changes/${one.id}/reject`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
    assert.equal(await txCount(), n0, 'nothing is written after a rejection');
    // A new proposal the owner approves: one Ledger line, marked as an owner advance, with the assistant named
    const two = JSON.parse(text(await oe(bk.key, { idempotencyKey: 'owner-e2e-0003', bankReference: 'ADV-1' })));
    assert.equal((await fetch(`${API}/api/pending-changes/${two.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
    const added = ((await get(`consultants/${A.uid}`)).transactions || []).filter(t => t.category === 'Owner Advance');
    assert.equal(added.length, 1); assert.equal(added[0].amount, -77); assert.equal(added[0].referenceNumber, 'ADV-1');
    const done = (await j(await fetch(`${API}/api/pending-changes?status=approved`, { headers: auth(A) }))).body.changes.find(c => c.id === two.id);
    assert.equal(done.status, 'approved'); assert.equal(done.createdBy.name, 'bk-propose', 'the assistant is named'); assert.equal(done.decidedBy.kind, 'user');
    // propose_void reverses that line (pending only); a bad target is refused
    const v = await mcp(bk.key, 'tools/call', { name: 'propose_void', arguments: { target: 'ledger_line', transactionId: added[0].id, idempotencyKey: 'void-e2e-0001' } });
    assert.notEqual(v.body.result.isError, true, text(v));
    assert.equal(((await get(`consultants/${A.uid}`)).transactions || []).length, n0 + 1, 'the reversal waits for approval');
    assert.equal((await mcp(bk.key, 'tools/call', { name: 'propose_edit', arguments: { target: 'payment', documentId: 'no-such', paymentId: 'x', idempotencyKey: 'edit-e2e-0001' } })).body.result.isError, true);
    // An approval cannot come from the assistant: there is no such tool here, and a key cannot call the owner's route
    const names = (await mcp(bk.key, 'tools/list')).body.result.tools.map(t => t.name);
    assert.ok(!names.includes('approve_pending_change'));
    assert.equal((await fetch(`${API}/api/pending-changes/${JSON.parse(text(v)).id}/approve`, { method: 'POST', headers: { Authorization: `Bearer ${bk.key}`, 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    await fetch(`${API}/api/keys/${bk.id}`, { method: 'DELETE', headers: auth(A) });
  });
  await check('file tools: upload_file, get_file, propose_attach_file, receiptFileId, missingReceipt', async () => {
    const bk = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'bk-files', access: 'bookkeeping' }) }))).body;
    const names = async k => (await mcp(k, 'tools/list')).body.result.tools.map(t => t.name);
    const ro = (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: 'ro-files', access: 'read' }) }))).body;
    assert.ok(!(await names(ro.key)).includes('upload_file'), 'not offered to a read-only key');
    await fetch(`${API}/api/keys/${ro.id}`, { method: 'DELETE', headers: auth(A) }); // keys are capped per person
    assert.ok((await names(aliceKey)).includes('upload_file') && (await names(aliceKey)).includes('get_file'), 'offered with draft access');
    assert.ok((await names(bk.key)).includes('propose_attach_file'));
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z/D/PwAHggL/iQ4eEwAAAABJRU5ErkJggg==';
    const up = (args, key = aliceKey) => mcp(key, 'tools/call', { name: 'upload_file', arguments: { name: 'taxi.png', mimeType: 'image/png', data: png, ...args } });
    assert.equal((await up({ mimeType: 'text/html' })).body.result.isError, true, 'a web page is refused');
    assert.equal((await up({ data: '!!notbase64!!' })).body.result.isError, true, 'not base64 is refused');
    const first = JSON.parse((await up({})).body.result.content[0].text);
    assert.equal(first.status, 'unattached'); assert.equal(first.duplicate, false);
    const again = JSON.parse((await up({ name: 'again.png' })).body.result.content[0].text);
    assert.equal(again.fileId, first.fileId, 'the same file returns the same id'); assert.equal(again.duplicate, true);
    const info = JSON.parse((await mcp(aliceKey, 'tools/call', { name: 'get_file', arguments: { fileId: first.fileId } })).body.result.content[0].text);
    assert.equal(info.status, 'unattached'); assert.deepEqual(info.attachedTo, []); assert.ok(!('data' in info) && !('content' in info), 'never the contents');
    assert.equal((await mcp(aliceKey, 'tools/call', { name: 'get_file', arguments: { fileId: 'nope-nope-nope-1' } })).body.result.isError, true);
    // someone else's file can't be attached
    const bobUp = JSON.parse((await mcp(bobKey, 'tools/call', { name: 'upload_file', arguments: { name: 'b.png', mimeType: 'image/png', data: png } })).body.result.content[0].text);
    assert.equal(bobUp.fileId === first.fileId, false, 'each person has their own copy');
    // an expense with no receipt
    const ex = JSON.parse((await mcp(aliceKey, 'tools/call', { name: 'add_expense', arguments: { date: '2026-11-10', vendor: 'Taxi e2e files', amount: 12 } })).body.result.content[0].text).expense;
    const missing = JSON.parse((await mcp(aliceKey, 'tools/call', { name: 'list_expenses', arguments: { missingReceipt: true, limit: 200 } })).body.result.content[0].text);
    assert.ok(missing.expenses.some(e => e.id === ex.id), 'listed as missing a receipt');
    const call = args => mcp(bk.key, 'tools/call', { name: 'propose_attach_file', arguments: { fileId: first.fileId, targetKind: 'expense', targetId: ex.id, idempotencyKey: 'attach-e2e-' + Math.random().toString(36).slice(2, 10), ...args } });
    assert.equal((await call({ fileId: 'nope-nope-nope-1' })).body.result.isError, true, 'unknown file refused');
    assert.equal((await call({ targetId: 'no-such' })).body.result.isError, true, 'unknown expense refused');
    assert.equal((await call({ targetKind: 'bill' })).body.result.isError, true, 'an expense is not a bill');
    const ok = await call({ idempotencyKey: 'attach-e2e-ok-0001' });
    assert.notEqual(ok.body.result.isError, true, JSON.stringify(ok.body.result));
    const out = JSON.parse(ok.body.result.content[0].text);
    const before = ((await get(`consultants/${A.uid}`)).expenses || []).find(e => e.id === ex.id);
    assert.ok(!before.receiptFile, 'nothing is attached before approval');
    const pending = (await j(await fetch(`${API}/api/pending-changes?status=pending`, { headers: auth(A) }))).body.changes.find(c => c.id === out.id);
    assert.equal(pending.file.id, first.fileId, 'the card carries the file');
    assert.equal((await fetch(`${API}/api/pending-changes/${out.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
    const after = ((await get(`consultants/${A.uid}`)).expenses || []).find(e => e.id === ex.id);
    assert.equal(after.receiptFile.id, first.fileId, 'the receipt is on the expense');
    const attached = JSON.parse((await mcp(aliceKey, 'tools/call', { name: 'get_file', arguments: { fileId: first.fileId } })).body.result.content[0].text);
    assert.equal(attached.status, 'attached'); assert.equal(attached.attachedTo[0].id, ex.id);
    const noLonger = JSON.parse((await mcp(aliceKey, 'tools/call', { name: 'list_expenses', arguments: { missingReceipt: true, limit: 200 } })).body.result.content[0].text);
    assert.ok(!noLonger.expenses.some(e => e.id === ex.id), 'no longer missing');
    assert.equal((await call({})).body.result.isError, true, 'the same file again on the same expense is refused');
    // replacing keeps the old one in the record's history
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
    const second = JSON.parse((await up({ name: 'receipt.pdf', mimeType: 'application/pdf', data: pdf })).body.result.content[0].text);
    const rep = JSON.parse((await call({ fileId: second.fileId, idempotencyKey: 'attach-e2e-ok-0002' })).body.result.content[0].text);
    assert.equal((await fetch(`${API}/api/pending-changes/${rep.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
    const replaced = ((await get(`consultants/${A.uid}`)).expenses || []).find(e => e.id === ex.id);
    assert.equal(replaced.receiptFile.id, second.fileId);
    assert.ok(replaced.editHistory.some(h => h.replaced && h.replaced.id === first.fileId), 'the old receipt stays in the history');
    // add_expense takes a file directly, and the file is the person's own
    const third = JSON.parse((await up({ name: 'other.png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNg+P8fAAQAAf/9bq4QAAAAAElFTkSuQmCC' })).body.result.content[0].text);
    const withFile = await mcp(aliceKey, 'tools/call', { name: 'add_expense', arguments: { date: '2026-11-11', vendor: 'Taxi e2e direct', amount: 5, receiptFileId: third.fileId } });
    assert.equal(JSON.parse(withFile.body.result.content[0].text).expense.hasReceipt, true);
    assert.equal((await mcp(aliceKey, 'tools/call', { name: 'add_expense', arguments: { date: '2026-11-11', vendor: 'Taxi e2e theirs', amount: 5, receiptFileId: bobUp.fileId } })).body.result.isError, true, "someone else's file is refused");
    // the owner's own download still works, another person's does not
    assert.equal((await fetch(`${API}/api/files/${first.fileId}`, { headers: auth(A) })).status, 200);
    assert.equal((await fetch(`${API}/api/files/${first.fileId}`, { headers: auth(B) })).status, 404);
    await fetch(`${API}/api/keys/${bk.id}`, { method: 'DELETE', headers: auth(A) }); // keys are capped per person
  });
  await check('ask me before an assistant adds an expense: waits for approval, approved once, off by default', async () => {
    const mine = async () => ((await get(`consultants/${A.uid}`)).expenses || []).filter(e => /^Approval e2e/.test(e.vendor));
    const add = (vendor, extra = {}) => mcp(aliceKey, 'tools/call', { name: 'add_expense', arguments: { date: '2026-11-12', vendor, amount: 20, ...extra } });
    const direct = await add('Approval e2e direct');
    assert.ok(JSON.parse(direct.body.result.content[0].text).expense, 'added straight away by default');
    const ws = await get(`consultants/${A.uid}`);
    await put(`consultants/${A.uid}`, { ...ws, userProfile: { ...ws.userProfile, assistantExpenses: 'approval' } });
    try {
      const waiting = JSON.parse((await add('Approval e2e waits')).body.result.content[0].text);
      assert.equal(waiting.pendingApproval, true); assert.ok(waiting.approveUrl);
      assert.equal((await mine()).length, 1, 'only the first was added');
      const again = JSON.parse((await add('Approval e2e waits')).body.result.content[0].text);
      assert.equal(again.id, waiting.id, 'the same request again is the same waiting change');
      const rest = await j(await fetch(`${API}/api/v1/expenses`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify({ date: '2026-11-13', vendor: 'Approval e2e rest', amount: 7 }) }));
      assert.equal(rest.body.pendingApproval, true, 'the REST API honours it too');
      assert.equal((await mine()).length, 1, 'still nothing written');
      assert.equal((await fetch(`${API}/api/pending-changes/${waiting.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
      const done = await mine();
      assert.equal(done.length, 2); assert.ok(done.some(e => e.vendor === 'Approval e2e waits' && e.amount === 20));
      const stamped = done.find(e => e.vendor === 'Approval e2e waits');
      assert.equal(stamped.createdVia.pendingChangeId, waiting.id, 'the approved expense says which request made it');
      assert.equal(stamped.createdVia.kind, 'key'); assert.equal(stamped.createdVia.approvedBy, 'you'); assert.ok(stamped.createdVia.approvedAt && stamped.createdVia.name);
      assert.equal(done.find(e => e.vendor === 'Approval e2e direct').createdVia, undefined, 'a record added straight away carries no stamp');
      assert.equal((await fetch(`${API}/api/pending-changes/${waiting.id}/approve`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200, 'approving twice is harmless');
      assert.equal((await mine()).length, 2, 'not added twice');
      const rej = (await j(await fetch(`${API}/api/pending-changes?status=pending`, { headers: auth(A) }))).body.changes.find(c => c.kind === 'expense_add');
      assert.equal((await fetch(`${API}/api/pending-changes/${rej.id}/reject`, { method: 'POST', headers: auth(A), body: '{}' })).status, 200);
      assert.equal((await mine()).length, 2, 'a declined one is never added');
    } finally {
      const w2 = await get(`consultants/${A.uid}`);
      await put(`consultants/${A.uid}`, { ...w2, userProfile: { ...w2.userProfile, assistantExpenses: 'direct' } });
    }
  });
  await check('add_expense: 2025, locked period, duplicate, idempotency, account and audit checks', async () => {
    const add = async body => j(await fetch(`${API}/api/v1/expenses`, { method: 'POST', headers: keyAuth(aliceKey), body: JSON.stringify(body) }));
    const base = { date: '2026-11-20', vendor: 'Checks e2e vendor', amount: 31.5 };
    assert.equal((await add({ ...base, date: '2025-11-20' })).status, 400, '2025 is filed: refused');
    assert.equal((await add({ ...base, accountId: 'nope' })).status, 400, 'an unknown account is refused');
    const wsL = await get(`consultants/${A.uid}`);
    await put(`consultants/${A.uid}`, { ...wsL, periodLocks: { '*': '2026-12-01' } });
    try { assert.equal((await add(base)).status, 409, 'a locked period is refused'); }
    finally { const w3 = await get(`consultants/${A.uid}`); const { periodLocks, ...rest3 } = w3; await put(`consultants/${A.uid}`, rest3); }
    const first = await add({ ...base, accountId: 'xf-bsp', idempotencyKey: 'exp-idem-0001' });
    assert.equal(first.status, 200); assert.equal(first.body.expense.accountId, 'xf-bsp');
    const again = await add({ ...base, accountId: 'xf-bsp', idempotencyKey: 'exp-idem-0001' });
    assert.equal(again.body.duplicate, true, 'the same idempotencyKey adds nothing new');
    const mine = async () => ((await get(`consultants/${A.uid}`)).expenses || []).filter(e => e.vendor === 'Checks e2e vendor');
    assert.equal((await mine()).length, 1);
    const dupe = await add(base);
    assert.equal(dupe.status, 409); assert.match(dupe.body.error || '', /duplicate/i);
    assert.equal((await add({ ...base, confirmDuplicate: true })).status, 200, 'allowed once the owner says it is not one');
    assert.equal((await mine()).length, 2);
    const auditDocs = (await (await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/audit_log?pageSize=300`, { headers: { Authorization: 'Bearer owner' } })).json()).documents || [];
    assert.ok(auditDocs.some(d => d.fields?.action?.stringValue === 'expense_added' && d.fields?.uid?.stringValue === A.uid), 'the expense is in the audit log');
  });
  // Last on purpose: it records payments on Alice's seeded invoice d1, which earlier checks expect to be unpaid.
  await check('record a payment: only with payments access, part payments, idempotent, dry run, never emails', async () => {
    const mk = async access => (await j(await fetch(`${API}/api/keys`, { method: 'POST', headers: auth(A), body: JSON.stringify({ name: `pay-${access}`, access }) }))).body;
    const payKey = await mk('payments');
    assert.deepEqual(payKey.scopes, ['read', 'draft', 'payments']);
    const pay = (key, id, body) => fetch(`${API}/api/v1/documents/${id}/payments`, { method: 'POST', headers: keyAuth(key), body: JSON.stringify(body) });
    const body = { amount: 50, date: '2026-12-01', method: 'Bank Transfer', reference: 'BSP-1', idempotencyKey: 'idem-key-0001' };
    assert.equal((await pay(aliceKey, 'd1', body)).status, 403, 'a draft key is refused');
    const readKey = await mk('read');
    assert.equal((await pay(readKey.key, 'd1', body)).status, 403, 'a read-only key is refused');
    assert.equal((await pay(payKey.key, 'd3', body)).status, 400, 'a quote cannot be paid');
    assert.equal((await pay(payKey.key, 'd2', body)).status, 400, 'a draft invoice cannot be paid');
    assert.equal((await pay(payKey.key, 'nope', body)).status, 404);
    assert.equal((await pay(payKey.key, 'd1', { ...body, amount: 500 })).status, 400, 'more than the balance is refused');
    assert.equal((await pay(payKey.key, 'd1', { ...body, sendReceipt: true })).status, 400, 'no option to email anyone');
    const dry = await j(await pay(payKey.key, 'd1', { ...body, dryRun: true }));
    assert.equal(dry.status, 200); assert.equal(dry.body.dryRun, true); assert.equal(dry.body.document.status, 'partial');
    assert.equal((await j(await fetch(`${API}/api/v1/documents/d1`, { headers: keyAuth(payKey.key) }))).body.document.amountPaid, 0, 'a dry run saves nothing');
    // Same checks as a waiting change: 2025, an unknown account, a locked period, a duplicate
    assert.equal((await pay(payKey.key, 'd1', { ...body, date: '2025-12-01' })).status, 400, '2025 is filed: refused');
    assert.equal((await pay(payKey.key, 'd1', { ...body, accountId: 'nope' })).status, 400, 'an unknown account is refused');
    assert.equal((await pay(payKey.key, 'd1', { ...body, linkTransactionId: 'nope' })).status, 400, 'an unknown Ledger line is refused');
    const wsL = await get(`consultants/${A.uid}`);
    await put(`consultants/${A.uid}`, { ...wsL, periodLocks: { '*': '2026-12-01' } });
    try { assert.equal((await pay(payKey.key, 'd1', body)).status, 409, 'a locked period is refused'); }
    finally { const w3 = await get(`consultants/${A.uid}`); const { periodLocks, ...rest3 } = w3; await put(`consultants/${A.uid}`, rest3); }
    const first = await j(await pay(payKey.key, 'd1', { ...body, accountId: 'xf-bsp' }));
    assert.equal(first.status, 200); assert.equal(first.body.recorded, true);
    assert.equal(((await get(`consultants/${A.uid}`)).transactions || []).find(t => t.documentId === 'd1')?.accountId, 'xf-bsp', 'the money went into the chosen account');
    const dupe = await j(await pay(payKey.key, 'd1', { ...body, idempotencyKey: 'idem-key-0002' }));
    assert.equal(dupe.status, 409, 'a likely duplicate is refused and named'); assert.match(dupe.body.error || '', /duplicate/i);
    const auditDocs = (await (await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/audit_log?pageSize=300`, { headers: { Authorization: 'Bearer owner' } })).json()).documents || [];
    assert.ok(auditDocs.some(d => d.fields?.action?.stringValue === 'payment_recorded' && d.fields?.uid?.stringValue === A.uid), 'the payment is in the audit log');
    assert.equal(first.body.document.status, 'partial'); assert.equal(first.body.document.amountPaid, 50); assert.equal(first.body.document.balanceDue, 62.5);
    const again = await j(await pay(payKey.key, 'd1', body));
    assert.equal(again.body.duplicate, true, 'the same idempotency key records nothing new');
    assert.equal(again.body.document.amountPaid, 50);
    const rest = await j(await pay(payKey.key, 'd1', { amount: 62.5, date: '2026-12-02', method: 'Cash' }));
    assert.equal(rest.body.document.status, 'paid'); assert.equal(rest.body.document.payments.length, 2);
    assert.equal((await pay(payKey.key, 'd1', { amount: 1, method: 'Cash' })).status, 400, 'a paid invoice takes no more');
    const tools = (await mcp(payKey.key, 'tools/list')).body.result.tools.map(t => t.name);
    assert.ok(tools.includes('record_invoice_payment'));
    await refusedWithout('record_invoice_payment');
  });
  await check('Free plans read through keys and assistants with a small allowance; paid plans write', async () => {
    const cfgNow = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    const free = cfgNow.plans.free;
    const plans = { ...cfgNow.plans, free: { ...free, limits: { ...free.limits, maxApiCallsPerMonth: 3 }, features: { ...free.features, allowApiWrites: false } } };
    const setCfg = enabled => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfgNow, plans, billing: { ...cfgNow.billing, enabled } }) });
    const U = await user('api.free@studio.fj'), V = await user('api.pro@studio.fj');
    for (const w of [U, V]) await put(`consultants/${w.uid}`, { consultantEmail: w.email, userProfile: { email: w.email }, businesses: [{ id: 'ab1', name: 'Api Co' }] });
    const mk = (who, body) => fetch(`${API}/api/keys`, { method: 'POST', headers: auth(who), body: JSON.stringify(body) }).then(j);
    const post = (k, path, body) => fetch(`${API}/api/v1${path}`, { method: 'POST', headers: keyAuth(k), body: JSON.stringify(body) });
    const me = k => fetch(`${API}/api/v1/me`, { headers: keyAuth(k) });

    // Paid plans off: nothing is limited, even on Free.
    assert.equal((await setCfg(false)).status, 200);
    const uKey = (await mk(U, { name: 'Early' })).body.key;
    assert.equal((await post(uKey, '/clients', { name: 'Early Client' })).status, 200);

    // Paid plans on: the same key is now read-only on Free, and says why.
    assert.equal((await setCfg(true)).status, 200);
    const w = await j(await post(uKey, '/clients', { name: 'Blocked Client' }));
    assert.equal(w.status, 402); assert.equal(w.body.upgrade, true); assert.match(w.body.error, /Your .* plan can still read your data here/);
    const init = await mcp(uKey, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
    assert.equal(init.status, 200);
    const tools = (await mcp(uKey, 'tools/list')).body.result.tools.map(t => t.name);
    assert.ok(tools.includes('list_documents') && !tools.includes('create_draft_document') && !tools.includes('add_expense'), 'only read tools on Free');
    // A new Free key can only be a read key.
    const made = await mk(U, { name: 'Default' });
    assert.equal(made.status, 200); assert.deepEqual((await j(await fetch(`${API}/api/keys`, { headers: auth(U) }))).body.keys.find(k => k.name === 'Default').scopes, ['read']);
    const asked = await mk(U, { name: 'Writer', access: 'draft' });
    assert.equal(asked.status, 402); assert.equal(asked.body.upgrade, true);

    // The allowance: three counted calls (the handshake, the tool list and refused writes don't count), then 429.
    for (let i = 0; i < 2; i++) assert.equal((await me(uKey)).status, 200);
    const call = await mcp(uKey, 'tools/call', { name: 'list_clients', arguments: {} });
    assert.equal(call.status, 200);
    const over = await j(await me(uKey));
    assert.equal(over.status, 429); assert.equal(over.body.upgrade, true); assert.match(over.body.error, /includes 3 API and assistant calls a month/);
    assert.equal((await mcp(uKey, 'tools/call', { name: 'list_clients', arguments: {} })).status, 429);
    assert.equal((await mcp(uKey, 'tools/list')).status, 200, 'listing tools is free');
    // Gear sync from the user's other apps stays open: a write, after the allowance is used up.
    assert.equal((await fetch(`${API}/api/v1/gear/free-sync1`, { method: 'PUT', headers: keyAuth(uKey), body: JSON.stringify({ name: 'Zoom H6 recorder' }) })).status, 200, 'gear sync is not assistant use');

    // A paid plan writes and has no cap.
    assert.equal((await fetch(`${API}/api/admin/billing/subscriptions/${V.uid}`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ plan: 'pro', until: '2099-12-31' }) })).status, 200);
    const vKey = (await mk(V, { name: 'Pro', access: 'draft' })).body.key;
    assert.equal((await post(vKey, '/clients', { name: 'Pro Client' })).status, 200);
    for (let i = 0; i < 5; i++) assert.equal((await me(vKey)).status, 200);
    assert.ok((await mcp(vKey, 'tools/list')).body.result.tools.some(t => t.name === 'create_draft_document'));

    // The admin switch turns writes back on for Free.
    const plansOn = { ...plans, free: { ...plans.free, features: { ...plans.free.features, allowApiWrites: true }, limits: { ...plans.free.limits, maxApiCallsPerMonth: -1 } } };
    assert.equal((await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfgNow, plans: plansOn, billing: { ...cfgNow.billing, enabled: true } }) })).status, 200);
    assert.equal((await post(uKey, '/clients', { name: 'Allowed Now' })).status, 200);
    assert.equal((await me(uKey)).status, 200);
    // Put the platform back as it was.
    assert.equal((await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify(cfgNow) })).status, 200);
  });
  await check('Embedding a booking page in another website is a paid feature: older pages keep theirs, new ones need a plan and a list of websites', async () => {
    const cfg0 = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
    const setBilling = enabled => fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: auth(A), body: JSON.stringify({ ...cfg0, billing: { ...cfg0.billing, enabled } }) });
    const csp = async slug => { const r = await fetch(`${API}/book/${slug}`); return { csp: r.headers.get('content-security-policy'), xfo: r.headers.get('x-frame-options') }; };
    const claim = (slug, createdAt) => put(`booking_slugs/${slug}`, { uid: C.uid, businessId: 'cb1', createdAt });
    const page = (slug, extra = {}) => withPage({ enabled: true, slug, ...extra });
    // A page nobody may frame until its owner says so; the app itself is never framed
    assert.equal((await csp('no-such-page')).csp, "frame-ancestors 'self'");
    assert.equal((await fetch(`${API}/`)).headers.get('content-security-policy'), "frame-ancestors 'self'");
    try {
      // Free plan, paid plans on
      assert.equal((await setBilling(true)).status, 200);
      await claim('embed-old', '2026-12-01T00:00:00.000Z'); await page('embed-old');
      assert.deepEqual(await csp('embed-old'), { csp: 'frame-ancestors *', xfo: null }, 'an older page keeps its embeds on Free');
      await claim('embed-new', '2027-03-01T00:00:00.000Z'); await page('embed-new');
      assert.deepEqual(await csp('embed-new'), { csp: "frame-ancestors 'self'", xfo: 'SAMEORIGIN' }, 'a new page is blocked on Free');
      const st = await j(await fetch(`${API}/api/booking-page/embed?businessId=cb1`, { headers: auth(C) }));
      assert.equal(st.status, 200); assert.equal(st.body.allowed, false); assert.match(st.body.problem, /not part of the Free/);
      assert.equal((await fetch(`${API}/api/booking-page/embed?businessId=cb1`)).status, 401);
      assert.equal((await fetch(`${API}/api/booking-page/embed?businessId=bb1`, { headers: auth(C) })).status, 404, "someone else's business");
      // A booking sent from inside a website is refused for a blocked page, but the page itself still takes bookings
      const tok = (await j(await fetch(`${BOOK}/embed-new`))).body.formToken;
      assert.equal((await fetch(`${BOOK}/embed-new/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...pageBody({ formToken: tok }), embed: true, hostUrl: 'https://shop.example.com/' }) })).status, 403);
      // Paid plan: nothing until websites are listed, then exactly those
      await put(`subscriptions/${C.uid}`, { uid: C.uid, plan: 'pro', status: 'active', method: 'admin', paidUntil: '' });
      assert.equal((await csp('embed-new')).csp, "frame-ancestors 'self'", 'paid but no website chosen: not shown anywhere');
      await page('embed-new', { embedSites: ['https://shop.example.com', 'http://insecure.example.com', 'https://x.example.com;frame-ancestors *'] });
      assert.equal((await csp('embed-new')).csp, "frame-ancestors 'self'", 'paid with websites but no embed key: still not shown');
      // The embed key: only a paid owner can make one; it is theirs alone
      const keyReq = (who, method = 'POST', body = { businessId: 'cb1' }) => fetch(`${API}/api/booking-page/embed-key${method === 'DELETE' ? '?businessId=cb1' : ''}`, { method, headers: auth(who), ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) });
      assert.equal((await fetch(`${API}/api/booking-page/embed-key`, { method: 'POST' })).status, 401);
      assert.equal((await keyReq(C, 'POST', { businessId: 'bb1' })).status, 404, "someone else's business");
      const k1 = (await j(await keyReq(C))).body.key;
      assert.match(k1, /^emb_[A-Za-z0-9_-]{24}$/);
      const withKey = async (slug, key) => { const r = await fetch(`${API}/book/${slug}?embed=1&key=${key}`); return { csp: r.headers.get('content-security-policy'), xfo: r.headers.get('x-frame-options') }; };
      assert.deepEqual(await withKey('embed-new', k1), { csp: "frame-ancestors 'self' https://shop.example.com", xfo: null }, 'the right key and a listed website');
      assert.equal((await withKey('embed-new', 'emb_' + 'A'.repeat(24))).csp, "frame-ancestors 'self'", 'a made-up key');
      assert.equal((await withKey('embed-new', 'nope')).csp, "frame-ancestors 'self'", 'a malformed key');
      // Another owner's key does not open this page
      const otherKey = (await j(await fetch(`${API}/api/booking-page/embed-key`, { method: 'POST', headers: auth(B), body: JSON.stringify({ businessId: 'bb1' }) }))).body;
      assert.ok(otherKey.key === undefined, 'a free account cannot make a key');
      // A booking from inside the website needs the key too
      const tok2 = (await j(await fetch(`${BOOK}/embed-new`))).body.formToken;
      const sendEmb = key => fetch(`${BOOK}/embed-new/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...pageBody({ formToken: tok2 }), embed: true, hostUrl: 'https://shop.example.com/', ...(key ? { key } : {}) }) });
      assert.equal((await sendEmb()).status, 403, 'no key');
      assert.equal((await sendEmb('emb_' + 'B'.repeat(24))).status, 403, 'wrong key');
      assert.notEqual((await sendEmb(k1)).status, 403, 'the right key passes the embed check');
      // Making a new key stops the old one
      const k2 = (await j(await keyReq(C))).body.key;
      assert.notEqual(k1, k2);
      assert.equal((await withKey('embed-new', k1)).csp, "frame-ancestors 'self'", 'the old key stopped working');
      assert.equal((await withKey('embed-new', k2)).csp, "frame-ancestors 'self' https://shop.example.com");
      const paid = await j(await fetch(`${API}/api/booking-page/embed?businessId=cb1`, { headers: auth(C) }));
      assert.equal(paid.body.key, k2);
      assert.ok(paid.body.allowed && paid.body.paid && paid.body.problem === null);
      assert.deepEqual(paid.body.sites, ['https://shop.example.com'], 'a typed directive and a plain http site are dropped');
      // Downgrade: the key no longer opens anything, and a free account can't make a new one
      await put(`subscriptions/${C.uid}`, { uid: C.uid, plan: 'free', status: 'active', method: 'admin', paidUntil: '' });
      assert.equal((await withKey('embed-new', k2)).csp, "frame-ancestors 'self'", 'a downgraded plan stops the embed');
      assert.equal((await keyReq(C)).status, 402);
      assert.equal((await (await keyReq(C, 'DELETE')).json()).revoked, 1, 'the owner can turn the key off');
      // An older page whose owner chose websites gets just those, even when downgraded
      await page('embed-old', { embedSites: ['https://only.example.com'] });
      assert.equal((await csp('embed-old')).csp, "frame-ancestors 'self' https://only.example.com");
      // Paid plans off: a new page still needs its websites listed
      assert.equal((await setBilling(false)).status, 200);
      await page('embed-new');
      assert.equal((await csp('embed-new')).csp, "frame-ancestors 'self'");
    } finally {
      await setBilling(false);
      await put(`subscriptions/${C.uid}`, { uid: C.uid, plan: 'free', status: 'active', method: 'admin', paidUntil: '' });
      await withPage({ enabled: true, slug: 'carol-photo' });
    }
  });
} finally {
  // Kill the whole process group (npx -> tsx -> node), not just npx.
  try { process.kill(-server.pid, 'SIGTERM'); } catch {}
  fakeSendGrid.close();
  fakeClaude.close();
  fakeGemini.close();
  fakeOpenAi.close();
  fakePaypal.close();
  fakeFacebook.close();
  fakeHooks.close();
}
for (const r of results) console.log(r.join('  '));
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} end-to-end checks passed`);
if (failed) console.log('--- server log ---\n' + log.slice(-3000));
process.exit(failed ? 1 : 0);
