# Frilensa

Invoicing, bookkeeping and bookings for freelancers and small businesses in Fiji and the Pacific. Live at **[frilensa.com](https://frilensa.com)**, currently in a private beta.

React 19 + Vite single-page app, an Express server (`server.ts`, `server/`) and Firebase Auth + Firestore, deployed on Google Cloud Run.

- [`CHANGELOG.md`](CHANGELOG.md): every release (also shown in the app under Settings → Release Notes)
- [`docs/FEATURES.md`](docs/FEATURES.md): feature inventory
- [`docs/MILESTONES.md`](docs/MILESTONES.md): where the project is and what comes next
- [`docs/LAUNCH_CHECKLIST.md`](docs/LAUNCH_CHECKLIST.md): what to check before inviting testers or opening sign-up
- [`docs/LOAD_TEST.md`](docs/LOAD_TEST.md): capacity numbers and recommended Cloud Run settings
- [`docs/API.md`](docs/API.md): public API and MCP server · [`docs/BOOKING_MODULE.md`](docs/BOOKING_MODULE.md) · [`docs/MARKETING_BRAIN.md`](docs/MARKETING_BRAIN.md) · [`AUDIT.md`](AUDIT.md) (security audit)
- [`CLAUDE.md`](CLAUDE.md): the architecture rules and security invariants every change must keep

## What it does

- **Clients, projects and tasks**, with a client portal where clients open a private link to view and accept quotes, pay or report payments, and message you.
- **Quotes, invoices, receipts and credit notes**: multi-currency, Fiji VAT, PDF export, branded emails, online payment through your own PayPal account, recurring invoices and overdue reminders.
- **Bookkeeping**: expenses, supplier bills, bank statement import, receipt scanning, money accounts, a double-entry journal and accountant reports (P&L, VAT return, balance sheet).
- **Tax and payroll for Fiji**: provisional tax on contractor payments, non-resident withholding, and payroll with PAYE, FNPF and pay runs.
- **Bookings**: a booking page and widget for services, and a bookings module for rentals and resources with a public reserve page, calendar sync (iCal), waitlist, and self-service changes for customers.
- **Marketplace and directory** for listing gear and services, and **gear sync** from other apps such as Packer Tools.
- **AI assistant and tools**: an assistant that answers questions and drafts records for you to confirm, receipt reading, categorising and scope-of-work drafts. Each person has a monthly AI allowance by plan, and every call is metered (names and counts only).
- **Team access**: invite an accountant or team member as viewer or editor.
- **Public API and MCP server** (read, and create drafts only) with personal keys or OAuth.
- **Admin**: sign-up control (open, invite-only, closed, by country), beta invites, plans and limits, modules, branding, analytics, AI usage and budget, and the Marketing Brain for drafting and scheduling posts.

## Getting started

Requires Node.js 20+.

```bash
npm install
cp .env.example .env    # fill in what you need, see below
npm run dev             # http://localhost:3000
```

### Configuration

`.env.example` lists every variable. The ones you will most often need:

| Variable | Needed for |
| --- | --- |
| `GOOGLE_APPLICATION_CREDENTIALS` | Server access to Firebase when running locally. Automatic on Cloud Run. |
| `PORTAL_SESSION_SECRET` | Client portal sessions that survive restarts. Set in production. |
| `PAYMENT_SECRETS_KEY` | Encrypts businesses' PayPal secrets. Must never change once set. |
| `JOBS_SECRET` | Checked on `/api/jobs/*` (Cloud Scheduler) via the `X-Job-Secret` header. |
| `ADMIN_EMAILS` | Who can open the Admin area (the server decides, comma separated). |
| `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` | AI features (optional; scanning and categorising fall back to built-in readers). |
| `RESEND_API_KEY`, `EMAIL_FROM` | Email to clients and users. The sender's domain must be verified with the provider. |
| `TURNSTILE_SECRET` | Bot check on public forms (optional). |

### Deploying to frilensa.com

Deploys run from **Cloud Shell** (project `frilensa-f530d`) in a clone of this repo:

```bash
cd ~/frilensa && git pull
bash scripts/deploy.sh
```

The script backs up Firestore, builds with Cloud Build, updates the Cloud Run service (keeping its settings), checks `/api/health` reports the new version, schedules the daily and marketing jobs, and then offers to publish `firestore.rules` (it asks first and prints the rollback ruleset). Deploy the app before the rules.

### Firebase setup

1. The web config is in `firebase-applet-config.json`. It is public by design; access is controlled by the rules.
2. Publish `firestore.rules` whenever it changes (the deploy script offers to).
3. In Firebase Auth enable Email/Password and Google, and add your domain to Authorized domains.
4. The server's service account needs the **Cloud Datastore User** role.

## How it is built

- A workspace is a head document `consultants/{uid}` plus one record per item for the growing lists. Server code reads and writes it only through `server/workspace.ts`.
- Browser code touches only a person's own workspace, `documents` and `support_messages`. Client credentials, other tenants and email all go through the server.
- New `/api` routes sit behind `requireUser` (or `requirePortal`) and a rate limit; `/api/jobs/*` checks the job secret.
- Plans, limits and money are decided on the server, never from what the browser says.

The full rules are in [`CLAUDE.md`](CLAUDE.md).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Express + Vite dev server |
| `npm run build` | Build the SPA and bundle the server to `dist/server.cjs` |
| `npm start` | Run the production build |
| `npm run lint` | TypeScript type check |
| `npm run test:unit` | Unit tests |
| `npm run test:rules` | Firestore security rule tests (needs Java) |
| `npm run test:e2e` | The server end to end against the Auth and Firestore emulators (needs Java) |
| `npm run test:load` | Load test against the emulators (needs Java), see `docs/LOAD_TEST.md` |

## Versioning and releases

Semantic versioning: major = needs operator or user action or breaks data or integrations, minor = new backwards-compatible feature, patch = fixes. Every change is logged under `[Unreleased]` in `CHANGELOG.md` in the same commit. To release, move that section to `## [X.Y.Z] - date`, run `npm version <major|minor|patch> --no-git-tag-version`, commit as `Release vX.Y.Z` and tag `vX.Y.Z`.

## Before every push

`npm run lint`, `npm run build`, `npm run test:unit` and `npm run test:e2e`; plus `npm run test:rules` when `firestore.rules` changes.

---

Frilensa is the property of **Street Level Digital Engagement Pte Ltd**, developed by its internal app development studio, **Digital Bure**. Author: Jone Nakasamai, with assistance from Claude (Anthropic) as an AI coding assistant. All rights reserved: see [`LICENSE`](LICENSE). Handover and review material is in [`docs/DUE_DILIGENCE/`](docs/DUE_DILIGENCE/README.md).
