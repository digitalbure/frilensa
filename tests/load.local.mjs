// Load test of the real server (the built dist/server.cjs) against the Firebase emulators.
// Run with: npm run test:load (needs Java; builds first). Safe: nothing real is touched.
//
// What it does: sets up an owner with a booking page and a shared invoice, then sends a realistic mix of
// visitors (home page, branding, an invoice link, the booking page and its calendar) and signed-in owners,
// in stages of growing numbers of people. It prints throughput and response times for each stage and fails
// only on server errors (5xx) or connections that fail. Slow answers are reported, not failed: numbers from
// one laptop are a guide to where it bends, not a promise about Cloud Run.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { runStages, formatReport } from '../scripts/loadtest.mjs';

const P = 'frilensa-load', AUTH = 'http://127.0.0.1:9099', FS = 'http://127.0.0.1:8085', PORT = 3301, API = `http://127.0.0.1:${PORT}`;
const j = async r => ({ status: r.status, body: await r.json().catch(() => ({})) });
const jsonHeaders = tok => ({ Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' });

async function user(email) {
  const r = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) })).json();
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${P}/accounts:update`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: r.localId, emailVerified: true }) });
  const s = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) })).json();
  return { uid: r.localId, token: s.idToken, email };
}
const fsVal = v => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? { doubleValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(fsVal) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fsVal(x)])) } };
async function put(path, data) {
  const r = await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, fsVal(v)])) }) });
  if (!r.ok) throw new Error(`seed ${path}: ${await r.text()}`);
}

try { await fetch(`${API}/api/health`); console.error(`Port ${PORT} is already in use; stop that process and rerun.`); process.exit(1); } catch {}
if (!fs.existsSync('dist/server.cjs')) { console.error('Run npm run build first (npm run test:load does).'); process.exit(1); }

const ADMIN = await user('admin@load.fj'), OWNER = await user('owner@load.fj');
const VIEWERS = []; for (let i = 0; i < 12; i++) VIEWERS.push(await user(`user${i}@load.fj`));

// A workspace with a decent amount in it (so reading it costs something real), and one shared invoice.
const TOKEN = 'loadTokenAAAAAAAAAAAAAAAAAAAA';
const items = n => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, name: `Line ${i + 1}`, quantity: 1, rate: 100, total: 100 }));
const clients = Array.from({ length: 60 }, (_, i) => ({ id: `c${i}`, name: `Client ${i}`, email: `c${i}@example.fj` }));
const docs = Array.from({ length: 150 }, (_, i) => ({ id: `d${i}`, type: 'invoice', status: i % 3 ? 'paid' : 'sent', documentNumber: `INV-2026-${1000 + i}`, total: 112.5, subtotal: 100, vatRate: 12.5, vatAmount: 12.5, clientId: `c${i % 60}`, businessId: 'b1', items: items(3), issueDate: '2026-01-15' }));
await put(`consultants/${OWNER.uid}`, { consultantEmail: OWNER.email, userProfile: { email: OWNER.email }, platformSettings: { activePlan: 'pro' }, clients, businesses: [{ id: 'b1', name: 'Load Hire Co', isPrimary: true, email: 'hire@load.fj' }], activeBusinessId: 'b1', documents: docs, projects: [] });
await put(`documents/${OWNER.uid}_dshared`, { id: 'dshared', type: 'invoice', status: 'sent', documentNumber: 'INV-2026-9001', total: 112.5, subtotal: 100, vatRate: 12.5, vatAmount: 12.5, shareToken: TOKEN, clientId: 'c1', businessId: 'b1', items: items(3), consultantId: OWNER.uid, clientEmail: 'client@one.fj', clientName: 'Client One', businessName: 'Load Hire Co', issueDate: '2026-01-15', currency: 'FJD' });
for (const v of VIEWERS) await put(`consultants/${v.uid}`, { consultantEmail: v.email, userProfile: { email: v.email }, platformSettings: { activePlan: 'free' }, clients: [], businesses: [{ id: 'b1', name: `Biz ${v.email}`, isPrimary: true }], activeBusinessId: 'b1', documents: [], projects: [] });

const server = spawn('node', ['dist/server.cjs'], { env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), FIRESTORE_EMULATOR_HOST: '127.0.0.1:8085', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', FIREBASE_PROJECT_ID: P, FIRESTORE_DATABASE_ID: '(default)', GCLOUD_PROJECT: P, PORTAL_SESSION_SECRET: 'load', APP_URL: 'https://frilensa.example', JOBS_SECRET: 'load', ADMIN_EMAILS: ADMIN.email, ANTHROPIC_API_KEY: 'test-key', SENDGRID_API_KEY: 'test-key', SENDGRID_API_URL: 'http://127.0.0.1:1/none', BOOKING_PAGE_IP_LIMIT: '100000' }, stdio: ['ignore', 'pipe', 'pipe'] });
const spawnedAt = Date.now();
let log = ''; server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
const stop = () => { try { server.kill('SIGTERM'); } catch {} };
process.on('exit', stop);
let startMs = 0;
for (let i = 0; i < 600; i++) { try { if ((await fetch(`${API}/api/health`)).ok) { startMs = Date.now() - spawnedAt; break; } } catch {} await new Promise(r => setTimeout(r, 100)); }

let exitCode = 0;
try {
  // Switch the Bookings module on, set up the owner's booking page, and take a few bookings so availability has something to read.
  const cfg0 = (await j(await fetch(`${API}/api/public/platform-config`))).body.config;
  const on = await fetch(`${API}/api/admin/platform-config`, { method: 'PUT', headers: jsonHeaders(ADMIN.token), body: JSON.stringify({ ...cfg0, modules: { ...cfg0.modules, bookingEngine: { ...cfg0.modules.bookingEngine, enabled: true } } }) });
  if (!on.ok) throw new Error(`could not switch the Bookings module on: ${on.status} ${await on.text()}`);
  const eng = (path, method = 'GET', body) => fetch(`${API}/api/engine${path}`, { method, headers: jsonHeaders(OWNER.token), body: body === undefined ? undefined : JSON.stringify(body) });
  const setup = await j(await eng('/setup', 'POST', { kinds: ['vehicle'], address: 'Nadi', places: [{ name: 'Nadi Airport', address: 'Arrivals' }], instant: false, resources: [{ kind: 'vehicle', name: 'Corolla', rate: { amount: 120, unit: 'day' }, rental: { quantity: 3 } }] }));
  if (setup.status !== 200) throw new Error(`setup failed: ${setup.status} ${JSON.stringify(setup.body)}`);
  const page = await j(await eng('/page', 'PUT', { enabled: true, slug: 'load-hire', name: 'Load Hire', intro: 'Cars from Nadi.' }));
  if (page.status !== 200) throw new Error(`page failed: ${page.status} ${JSON.stringify(page.body)}`);
  const car = (await j(await eng('/state'))).body.resources[0];
  const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  for (let k = 0; k < 20; k++) await eng('/bookings', 'POST', { resourceId: car.id, from: day(5 + k * 2), to: day(6 + k * 2), customer: { name: `Guest ${k}`, email: `g${k}@example.fj` }, pickup: car.rental.places[0]?.id });

  const get = (path, auth) => ({ base, headers, visitor }) => fetch(base + path, { headers: { ...headers, ...(auth ? { Authorization: `Bearer ${auth(visitor).token}` } : {}) } });
  const post = (path, body) => ({ base, headers }) => fetch(base + path, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const viewer = v => VIEWERS[v % VIEWERS.length];
  const scenarios = [
    { name: 'home page (GET /)', weight: 22, run: get('/') },
    { name: 'branding', weight: 10, run: get('/api/public/branding') },
    { name: 'platform config', weight: 10, run: get('/api/public/platform-config') },
    { name: 'invoice link', weight: 18, run: get(`/api/public/documents/${TOKEN}`) },
    { name: 'booking page', weight: 12, run: get('/api/public/reserve/load-hire') },
    { name: 'booking calendar', weight: 10, run: get(`/api/public/reserve/load-hire/availability?resourceId=${car.id}`) },
    { name: 'booking quote', weight: 5, run: post('/api/public/reserve/load-hire/quote', { resourceId: car.id, from: day(30), to: day(33) }) },
    { name: 'signed-in: bookings state', weight: 8, run: get('/api/engine/state', v => viewer(v)) },
    { name: 'owner: bookings state', weight: 3, run: get('/api/engine/state', () => OWNER) },
    { name: 'health', weight: 2, run: get('/api/health') }
  ];
  // Viewers have no booking setup, so their /state answers a plain 200 with no resources. Owner reads the real one.
  const stages = (process.env.LOAD_STAGES || '5x10,20x12,50x12,100x12,200x12').split(',').map(x => { const [users, seconds] = x.split('x').map(Number); return { users, seconds }; });
  console.log(`Local load test: built server on port ${PORT}, emulators for Firestore and Auth, a workspace of ${docs.length} invoices and ${clients.length} clients.`);
  const rss = () => { try { return Math.round(Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${server.pid}/status`, 'utf8'))[1]) / 1024); } catch { return null; } };
  console.log(`Server ready ${startMs} ms after start, memory ${rss()} MB before load.`);
  const report = await runStages({ base: API, scenarios, stages, spreadIps: true, onStage: s => console.log(formatReport([s])) });
  console.log(`Server memory after load: ${rss()} MB.`);
  if (process.env.LOAD_REPORT) fs.writeFileSync(process.env.LOAD_REPORT, JSON.stringify(report, null, 2));
  const errors = report.reduce((n, s) => n + s.serverErrors + s.failed, 0);
  console.log(errors ? `\nFAIL: ${errors} server errors or failed connections.` : '\nPASS: no server errors or failed connections.');
  if (errors) { exitCode = 1; console.log('--- server log (tail) ---\n' + log.split('\n').slice(-25).join('\n')); }
} catch (e) { console.error('Load test could not run:', e.message); console.error(log.split('\n').slice(-15).join('\n')); exitCode = 1; }
finally { stop(); }
process.exit(exitCode);
