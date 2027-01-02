# Architecture

## In one picture

```
Browser (React 19 + Vite SPA, installable PWA)
   │  Firebase Auth (sign-in)             │  /api/*  (Express, signed-in user token)
   │  Firestore (own workspace only,      ▼
   │  as allowed by firestore.rules)   Cloud Run service (Node 22, server.ts + server/)
   ▼                                      │  Firebase Admin → Firestore, Auth, Storage
 Firestore  ◄─────────────────────────────┤  Secret Manager (keys)
                                          │  Claude (Anthropic) and Gemini (Google): assistant, marketing
                                          │  Resend / SendGrid: email   PayPal: payments
                                          │  Facebook Graph: scheduled posts   Turnstile: bot checks
 Cloud Scheduler ── POST /api/jobs/* (X-Job-Secret) ─►  daily job (08:00 Fiji), marketing job (every 5 min)
```

One container serves the web app, the API and the public pages. There is no separate backend, queue or worker.

## Code layout

- `src/` browser app. `src/lib/` holds the business rules as plain TypeScript (VAT, payroll, journal, bookings, billing) shared by browser and server and covered by `tests/*.test.ts`.
- `server.ts` and `server/` the API: one file per area (billing, bookings, marketplace, concierge, transfer, …).
- `firestore.rules`, `storage.rules` access rules; `tests/firestore.rules.test.mjs` tests them.
- `scripts/deploy.sh` the deploy; `scripts/loadtest.mjs` load test; `docs/` feature and operations docs.

## Where data lives (Firestore, one database)

- **A person's workspace**: `consultants/{uid}` (head) plus one record per item for the growing lists (`SPLIT_LISTS`). The browser reads and writes only its own, as the rules allow. The server touches workspaces only through `server/workspace.ts`.
- **Server-only collections** (browser cannot read them): subscriptions and payments, API keys and OAuth grants, website embed keys (`embed_keys`: the public identifier in a paid owner's embed snippet, one per business; removed in account deletion), PayPal credentials (secret encrypted), booking requests, the bookings module, marketplace, concierge requests, transfers, AI usage, analytics, sign-up access, platform configuration. The list kept per person is `OWNED`/`KEYED_BY_UID` in `server/account.ts`.
- **Files** (logos, photos, attachments) in the Cloud Storage bucket.
- **Sign-ins** in Firebase Auth (not part of a Firestore export).

## Who can reach what

| Actor | Route in | Limits |
| --- | --- | --- |
| Signed-in person | Browser → own workspace; `/api/*` with their token | Rules + `requireUser`, per-user rate limits |
| Client of a business | `/api/portal/*` with a portal token | Never loads the consultant's workspace |
| Public visitor | `/api/public/*` (booking pages, marketplace, landing) | IP limits, honeypot, form tokens, Turnstile |
| Another app | `/api/v1/*`, `/mcp` with an API key or OAuth token | Reads and drafts only; never emails, records payments |
| Team member / accountant | `workspace_members`, as viewer or editor | Server-checked; owner-only features stay hidden |
| Platform admin | `/api/admin/*` | `ADMIN_EMAILS` |
| Scheduler | `/api/jobs/*` | `X-Job-Secret` |

## Money

Plans are charged and activated only on the server (`server/billing.ts`): manual payment approved by an admin, a PayPal capture verified on the server, or an admin grant. Customers' own PayPal keys are stored encrypted (`PAYMENT_SECRETS_KEY`). The app never holds card data.

## AI

Demo workspace (`server/demo.ts`, off until an admin switches it on in Admin → Access): `platform/demo` holds the switch, `consultants/demo-owner` is a made-up studio (`src/lib/demoWorkspace.ts`, marked `demo: true`, left out of platform totals), and `workspace_members/demo-owner_demo-viewer` exists only while the demo is on. Visitors sign in as the fixed `demo-viewer` with a Firebase custom token carrying `demo: true`; `requireUser` lets that token use GET routes only, and the rules give it the same look-only access as an accountant. No customer data is in it.

Marketing AI (`server/marketingAi.ts`, admin-only): `platform/marketing_ai` holds which AI providers are switched on and the per-job and monthly limits; `marketing_ai_audit` keeps one line per AI job (kind, provider, model, estimated cost, outcome), with no prompts, results or personal data.

Marketing folders (`marketing_folders`, admin-only: name, optional parent, one level deep) organise saved campaigns; a campaign carries `folderId`, `status`, `tags` and `archivedAt` next to its brief. No customer data is stored in either.

Marketing pictures (`server/marketingImages.ts`, admin-only): `marketing_images` holds one record per picture made for a campaign post (status draft/approved/rejected, provider, model, ratio, the brief used; no personal data); the picture files are in the files bucket under `marketing/images/`. Removed with their campaign.

Marketing brand files (logos, icon, reveal videos) are kept in the files bucket under `marketing/brand/` with their records in `platform/marketing_assets`; the marketing playbook and the admin's choices about which features to promote (`features`) are in `platform/marketing` and its last three versions in `platform/marketing_playbook_history`. All admin-only except the public logo, icon and profile-picture files at `/api/public/marketing/assets/:id`. `GET /api/admin/marketing/skill.zip` builds the marketing skill on demand.

Every AI call goes through `metered()` (`server/aiMeter.ts`), which records names and counts only, never what was sent. Per-plan allowances and a monthly budget can pause AI features. Nothing a customer typed is sent to AI for marketing.

## Personal data

Held: account email and name, a business's own clients and records, support messages, booking requests (a customer's name, email, answers). Account deletion (`server/account.ts`) removes everything a person owns, tested in `tests/server.e2e.test.mjs`. A person can download everything (`GET /api/account/export`). Analytics use names of screens and actions only, never typed content.

## Environments and tests

Production is one Cloud Run service plus Firestore/Storage in the Firebase project. There is no staging environment; the local emulators (`npm run test:e2e`, `test:rules`, `test:load`) stand in for it. Before every deploy, `scripts/deploy.sh` exports the database to a backup bucket.


## Bookkeeping assistants (pending changes, audit log, period locks)

Server-only collections `pending_changes` (what an assistant asked for, with before/after; expires after 14 days) and `audit_log` (who, which key, when, before/after). Both are removed in account deletion and kept out of the data export. Period locks are a head field (`periodLocks`) enforced by `firestore.rules` for transactions, expenses and documents, and by the app and server for the rest. No new outside service, secret or dependency. See `docs/MCP_BOOKKEEPING.md`.

Budgets (4.92.0): `budgets` is a head field on `consultants/{uid}` (category, period, amount, optional business), compared with expenses by `src/lib/budgets.ts` and shown on Home (`BudgetsCard`). No new collection, outside service, secret or dependency; it is removed with the workspace on account deletion and included in the data export.

Country packs (4.93.0): `src/lib/countryPack.ts` holds the country's currency, standard sales-tax rate, time zone, tax office and ID names, payment methods, expense categories and payroll scheme names (`FIJI_PACK`; `packFor`, `PACK_CURRENCY`, `PACK_VAT_RATE`, `PACK_TIME_ZONE`). A business's own settings still win over a pack default. The VAT return (`tax.computeReturn`, `tax.period`) and the pay rules (`payroll.paye`, `annualTax`, rates and the FNPF employer rate) are now reached through the pack; Fiji's code is in `src/lib/packs/fiji/` (`vatReturn.ts`, `payroll.ts`), and `src/lib/vatReturn.ts` and `src/lib/payroll.ts` keep their old exports as thin wrappers. The withholding rules (4.93.2: provisional tax, non-resident tax, treaties, certificates of exemption, platform settings) are in `src/lib/packs/fiji/withholding.ts` behind `withholding`; `src/lib/withholding.ts` keeps the records, yearly totals and summaries and re-exports the rules. Fiji wording in screens and emails moves in a later step. `tests/countryPack.test.ts` pins the Fiji values and fails if a new hard-coded Fiji default is added. No new collection, service, secret or dependency.
