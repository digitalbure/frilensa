#!/usr/bin/env node
// A small load generator with no dependencies (Node 18+). Used two ways:
//
//   1. By tests/load.local.mjs (npm run test:load): drives a local server on the Firebase emulators, with a
//      realistic mix of visitors, invoice views, booking-page views and signed-in owners. Safe: nothing real is touched.
//
//   2. From the command line against a live address, READ-ONLY and gentle:
//        node scripts/loadtest.mjs --base https://frilensa.com --stages 2x15,5x15,10x15
//      It only fetches public pages (home page, health, branding, platform config). It never sends a write.
//      Stages are "<virtual users>x<seconds>". Above 20 users it refuses unless you add --allow-heavy.
//
// The load is "closed loop": each virtual user sends a request, waits for the answer, thinks for a moment, repeats.
// That is how people behave, and it means a slow server slows the test down instead of being buried.
import { performance } from 'node:perf_hooks';

const pct = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;
const ipFor = n => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;

/** One scenario: { name, weight, run(ctx) => Promise<Response> }. ctx: { base, visitor (a number), rand }. */
export async function runStages({ base, scenarios, stages, thinkMs = [200, 800], spreadIps = false, onStage = () => {} }) {
  const total = scenarios.reduce((s, x) => s + x.weight, 0);
  const pick = () => { let r = Math.random() * total; for (const s of scenarios) { if ((r -= s.weight) < 0) return s; } return scenarios[0]; };
  const report = [];
  let visitorCounter = 1;
  for (const stage of stages) {
    const stats = new Map(); // scenario -> { lat: number[], status: Map, errors }
    const bump = (name) => { if (!stats.has(name)) stats.set(name, { lat: [], status: new Map(), errors: 0 }); return stats.get(name); };
    const stopAt = performance.now() + stage.seconds * 1000;
    const started = performance.now();
    await Promise.all(Array.from({ length: stage.users }, async () => {
      const visitor = visitorCounter++;
      // A virtual visitor keeps one (fake) address in a local run, so per-address limits see many people, not one.
      const headers = spreadIps ? { 'X-Forwarded-For': ipFor(visitor) } : {};
      while (performance.now() < stopAt) {
        const s = pick();
        const st = bump(s.name);
        const t0 = performance.now();
        try {
          const res = await s.run({ base, visitor, headers });
          await res.arrayBuffer();
          st.lat.push(performance.now() - t0);
          st.status.set(res.status, (st.status.get(res.status) || 0) + 1);
        } catch { st.errors++; }
        await new Promise(r => setTimeout(r, thinkMs[0] + Math.random() * (thinkMs[1] - thinkMs[0])));
      }
    }));
    const seconds = (performance.now() - started) / 1000;
    const rows = [...stats].map(([name, st]) => {
      const sorted = st.lat.slice().sort((a, b) => a - b);
      const by = c => [...st.status].filter(([k]) => c(k)).reduce((s, [, n]) => s + n, 0);
      return { name, requests: sorted.length + st.errors, ok: by(k => k < 400), limited: by(k => k === 429), clientErrors: by(k => k >= 400 && k < 500 && k !== 429), serverErrors: by(k => k >= 500), failed: st.errors,
        p50: pct(sorted, 0.5), p95: pct(sorted, 0.95), p99: pct(sorted, 0.99), max: sorted[sorted.length - 1] || 0 };
    });
    const all = rows.reduce((a, r) => ({ requests: a.requests + r.requests, ok: a.ok + r.ok, limited: a.limited + r.limited, clientErrors: a.clientErrors + r.clientErrors, serverErrors: a.serverErrors + r.serverErrors, failed: a.failed + r.failed }), { requests: 0, ok: 0, limited: 0, clientErrors: 0, serverErrors: 0, failed: 0 });
    const lat = [...stats.values()].flatMap(s => s.lat).sort((a, b) => a - b);
    const result = { users: stage.users, seconds: Math.round(seconds), rps: +(all.requests / seconds).toFixed(1), ...all, p50: pct(lat, 0.5), p95: pct(lat, 0.95), p99: pct(lat, 0.99), rows };
    report.push(result);
    onStage(result);
  }
  return report;
}

const ms = n => `${Math.round(n)} ms`;
/** A readable table for a finished run. */
export function formatReport(report) {
  const out = [];
  for (const s of report) {
    out.push(`\n${s.users} users for ${s.seconds}s: ${s.rps} requests/s, ${s.requests} requests, p50 ${ms(s.p50)}, p95 ${ms(s.p95)}, p99 ${ms(s.p99)}`);
    out.push(`  ok ${s.ok}, rate-limited (429) ${s.limited}, other 4xx ${s.clientErrors}, server errors (5xx) ${s.serverErrors}, failed to connect ${s.failed}`);
    for (const r of s.rows) out.push(`  ${r.name.padEnd(28)} n=${String(r.requests).padEnd(6)} p50 ${ms(r.p50).padEnd(8)} p95 ${ms(r.p95).padEnd(8)} max ${ms(r.max).padEnd(8)} 429:${r.limited} 5xx:${r.serverErrors} fail:${r.failed}`);
  }
  return out.join('\n');
}

// ---------- Command line: live address, read-only ----------
const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : dflt; };
  const base = (arg('base', '') || '').replace(/\/$/, '');
  if (!base) { console.error('Usage: node scripts/loadtest.mjs --base https://frilensa.com [--stages 2x15,5x15,10x15] [--allow-heavy]'); process.exit(1); }
  const stages = arg('stages', '2x15,5x15,10x15').split(',').map(x => { const [u, s] = x.split('x').map(Number); return { users: u, seconds: s }; });
  if (stages.some(s => !(s.users > 0) || !(s.seconds > 0))) { console.error('Stages look like 5x15 (5 users for 15 seconds).'); process.exit(1); }
  const local = /^https?:\/\/(localhost|127\.|0\.0\.0\.0)/.test(base);
  if (!local && stages.some(s => s.users > 20) && !process.argv.includes('--allow-heavy')) { console.error('More than 20 users against a live address needs --allow-heavy. Tell anyone watching the site first.'); process.exit(1); }
  const get = path => ({ base, headers }) => fetch(base + path, { headers: { 'User-Agent': 'frilensa-loadtest', ...headers } });
  const scenarios = [
    { name: 'home page', weight: 50, run: get('/') },
    { name: 'branding', weight: 20, run: get('/api/public/branding') },
    { name: 'platform config', weight: 20, run: get('/api/public/platform-config') },
    { name: 'health', weight: 10, run: get('/api/health') }
  ];
  console.log(`Read-only load test of ${base}. Public pages only; nothing is written.`);
  const report = await runStages({ base, scenarios, stages, spreadIps: local, onStage: s => console.log(formatReport([s])) });
  const bad = report.some(s => s.serverErrors > 0 || s.failed > 0);
  console.log(bad ? '\nResult: server errors or failed connections seen. See above.' : '\nResult: no server errors.');
  process.exit(bad ? 2 : 0);
}
