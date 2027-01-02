# Frilensa: features and improvement plan

Status as of v3.7.0 (October 2026). Each feature is marked by whether it actually works in the live app:

- ✅ works
- ⚠️ works with a significant gap
- ⛔ built but not reachable, or misleading

## Feature inventory

### Sign-in and onboarding
- ✅ Email/password (with email verification) and Google sign-in.
- ✅ "I'm a Client" sign-in for the client portal (email + PIN).
- ✅ First-time onboarding wizard: account type, industry, VAT registration, currency; seeds a starter service catalogue for the chosen industry.
- ✅ Inactivity auto-logout (configurable, default 15 minutes).
- ✅ Sign-up control (open, invite-only, closed) and invite codes, enforced on the server (`server/access.ts`, Admin → Access) and by `firestore.rules`; connecting an app with OAuth follows it too. Beta testers: invite someone by name and email (they get a branded email with their name and a personal sign-up link that works once), or switch on a public "Request beta access" form for campaign posts that emails the same kind of link; Frilensa's emails now carry Facebook and Instagram links in the footer (Admin → Branding). *(4.40.0)* Sign in with an emailed link instead of a password ("No password? Email me a sign-in link"), for existing accounts, in Frilensa's branded email. *(4.41.0)*

### Dashboard ("Hub")
- ✅ Workspace switcher across multiple ventures (businesses), with venture profile editing.
- ✅ Cash summary (collected vs pending), multi-currency and inward TT remittance breakdown, six-month revenue vs expenses chart.
- ✅ Universal search across documents, clients and projects; quick actions; active projects widget; recent activity log with CSV export.

### Billing (quotes, invoices, receipts, credit notes)
- ✅ Document builder: line items, Fiji VAT (12.5% default, exempt toggle), ECAL/STT and custom taxes and fees, multi-currency with FX calculator, per-venture numbering prefixes.
- ✅ Statuses (draft, sent, partial, paid, overdue, cancelled) with a quick switcher; cancellation with automatic credit note.
- ✅ Partial payments and payment logging with FX and bank-fee deductions, plus payment attachments.
- ✅ PDF export and print, with branding, bank details and a QR code.
- ✅ Branded emails (`src/lib/emailLayout.ts`): one email-safe layout; Frilensa's emails use Admin → Branding, a business's emails its own colour and logo (logos served from the document's link, `/api/public/documents/{token}/logo`); preview and test in Admin → Branding. *(4.33.0)*
- ✅ Email to clients and users via Resend (`RESEND_API_KEY`, sender `EMAIL_FROM` on a domain verified in Resend; SendGrid still works when there's no Resend key): otherwise it says it can't send. Failures say why (unverified domain, bad key, limits). *(4.29.0)*
- ✅ "View online" links, share links and PDF QR codes open a public page for that one document (`/?doc=…`): view, download the PDF, accept a quote or report a payment. *(3.1.0)*
- ✅ Retainers and recurring invoices: auto-generate retainers are invoiced every morning on their due date; optionally emailed to the client. *(3.4.0)*
- ✅ Overdue reminders (3, 10 and 21 days after the due date), switched on in Settings. *(3.4.0)*
- ✅ Send a reminder by hand (Home → Who owes you, or an open invoice → Remind): email from Frilensa, WhatsApp, SMS, share or copy; one emailed reminder a day per invoice. *(4.94.0)*

### Clients (CRM)
- ✅ Client directory (table/grid), TIN, currency, contacts, subscriptions, outstanding-balance filter.
- ✅ Client detail drawer: documents, financial summary, message thread with the client.
- ✅ Portal access: create, copy or revoke a private link, set a PIN.

### Client portal
- ✅ Client sees their sent quotes, invoices and receipts, plus projects and messages.
- ✅ Accept quotes, report a payment, message the consultant.
- ✅ Payments inbox on the dashboard: confirm (records the payment) or reject client-reported payments; accepted quotes, unread messages and booking requests listed alongside. Email notifications when clients act. *(3.2.0)*

### Projects
- ✅ Kanban board and grid, with statuses, tasks, deliverables, time tracking and "bill hours" to an invoice.
- ✅ Industry workflow templates and an AI scope-of-work generator.
- ✅ Profitability charts (estimated vs actual cost, hours vs revenue).

### Finance (bookkeeping)
- ✅ P&L with category breakdown and VAT input/output summary.
- ✅ Search from anywhere (Ctrl/Cmd+K, sidebar, phone More sheet): clients, documents, projects, services, screens, Finance screens and Settings sections (`src/lib/globalSearch.ts`). *(4.62.0)*
- ✅ "New" button on phones: invoice, quote, client or expense from any browsing screen (`src/lib/quickCreate.ts`). *(4.61.0)*
- ✅ Finance sub-screens grouped into Reports, Pay and bills, and Books, with the last screen remembered (`src/lib/financeTabs.ts`). *(4.60.0)*
- ✅ Grouped navigation: four main screens and a More sheet on phones, grouped sidebar on computers (`src/lib/navGroups.ts`). *(4.59.0)*
- ✅ Fiscal-invoice notice (FRCS VMS) on the VAT return: a reminder for businesses in FRCS's listed industries that Frilensa is not an accredited system. *(4.58.0)*
- ✅ VAT return for any period (invoice or payments basis) with warnings, CSV and print; CSV exports for accountants. *(3.7.0)*
- ✅ Expense logging: manual, or camera/receipt OCR (Gemini, with a basic fallback parser). Receipts are kept in Cloud Storage (`FILES_BUCKET`, `server/files.ts`).
- ✅ Pay now on invoices (`server/payNow.ts`, `src/components/PayNowPanel.tsx`): bank transfer, M-PAiSA and MyCash (manual; client reports, consultant confirms) plus card and PayPal through each business's own PayPal REST app (keys in Settings, secret AES-GCM encrypted with `PAYMENT_SECRETS_KEY` in the server-only `paypal_accounts` collection). The server creates and captures orders, checks the amount and invoice, then marks the invoice paid, logs the ledger entry and issues the receipt; captures are recorded in `paypal_captures` so retries aren't double-counted. FJD and other non-PayPal currencies are charged in the business's chosen AUD/NZD/USD at its exchange rate; optional surcharge up to 10%.
- ✅ Assistant (Assistant tab, `server/assistant.ts`): Claude (`ANTHROPIC_API_KEY`, set from the Secret Manager secret `anthropic-api-key` by the deploy script). It answers from the help articles (`src/help/articles.ts`, also shown in Settings → Help) and looks up the user's data with the same reads as the public API. It proposes tasks, clients, draft quotes and invoices, and expenses, which are saved only when the user presses Confirm. It can't send, email, record payments or delete. Rate limit: 60 questions per user per hour.
- ✅ Services and rates catalogue (Bookkeeping → Services): items per business with rate tiers, cost prices and margins, starter packs, price adjustments and a rate sheet.
- ✅ Shareable rate card (`/?rates=<token>`, `server/rateCards.ts`): a business's services, rates and quote terms, printable, with a booking request form.
- ✅ Bookings (`server/bookings.ts`, `src/lib/bookings.ts`): one inbox for booking requests from the rate card, the directory and apps (`/api/v1/booking-form`, `/api/v1/booking-requests`, MCP `get_booking_form`, `list_booking_requests`, `get_booking_request`). Requests live in server-only `quote_requests` with a `channel`; prices and answers are checked on the server against the business's bookable services and booking questions (Finance → Services → Bookings). Progress (`stage`) is worked out when read from the quote (`documentId`) and invoices (`sourceQuoteId`).
- ✅ Download everything (Settings → Backups, `docs/BACKUPS.md`) and transfer a business to another account (`server/transfer.ts`): the new owner accepts, and the business, its records and share links move in one step. *(4.53.0, 4.54.0)*
- ✅ Bookings module (`server/bookingEngine.ts`, `src/lib/bookingEngine.ts`, `src/components/bookings/`, `docs/BOOKING_MODULE.md`): off by default (Admin → Modules `bookingEngine`), first-run setup wizard, resources (item, equipment, vehicle, ride, venue, stay, service) with places and hours, owner calendar with manual bookings and blocks, Free = lite, Pro/Premium = full. Server-only `be_profiles`, `be_resources`, `be_bookings`. Online booking page `/reserve/<slug>` with emails, instant booking, draft invoices and widget support (4.47.0). Reports, a Pro iCal feed and linked calendars (Airbnb, Booking.com, Google) arrived in 4.49.0. Packer Tools gear as bookable things, a waitlist and read-only API/MCP tools arrived in 4.50.0. Team access to the calendar, marketplace calendar link and a customer booking link (cancel or ask for new dates) arrived in 4.51.0.
- ✅ First-week checklist on Home (`src/lib/firstWeek.ts`, `src/components/FirstWeekCard.tsx`): seven first steps that tick from the books, tailored to the walkthrough's chosen features, hidden after three weeks, when finished or by the user.
- ✅ Hosted booking page `/book/<slug>` and website widget `/embed/booking.js` (`server/bookingPage.ts`, `src/components/BookingPageView.tsx`, `src/lib/embedAccess.ts`; showing the page inside another website is the paid plan feature `allowEmbed`, decided on the server per page: pages claimed before `EMBED_GATE_FROM` keep their embeds, new ones need a plan and a list of allowed websites, and `/book/<slug>` is otherwise never framed): unique slugs (`booking_slugs`), spam guards (honeypot, signed form token with minimum fill time, IP limits, daily cap per business, optional Turnstile), optional acknowledgement email to the customer.
- ✅ Webhooks (`server/webhooks.ts`): `booking_request.created`, `booking_request.stage_changed` and (for documents made by apps) `document.accepted`, `document.part_paid`, `document.paid`, HMAC-SHA256 signed, retried with backoff for 24 h (in-process every minute and from the daily job), stage changes from server events, `POST /api/events/document-changed` after browser saves, and the daily sweep.
- ✅ Availability (working days, lead time, blocked dates, max per day) and deposits (business or per-service rules; "Create deposit invoice" on a quote; the final invoice subtracts it).
- ✅ Default terms per business: invoice payment terms, quote validity and terms text, filled in on new quotes and invoices (app, API and retainers).
- ✅ Reimbursable expenses: bill an expense to a client and add it to their invoice at cost or with markup, without VAT by default. Clients open the receipts from the invoice or portal.
- ✅ Bank statement import (BSP/ANZ/Westpac/M-PAiSA text and CSV), with AI categorisation and VAT split.
- ✅ Transaction reconciler with AI-suggested matches, duplicate audit and clean-up, ledger history with undo.
- ✅ Simple service list and dynamic rate rules (rush, weekend, VIP modifiers).

### AI Copilot
- ✅ Chat advisor with your business context, document and image attachments, a long-term memory bank, and saved conversations.
- ✅ Email transcript (needs email set up on the server: Resend, or SendGrid).
- ✅ Reachable on phones from the "AI" tab. *(3.3.0)*

### Concierge
- ✅ Concierge Mode (`server/concierge.ts`, `docs/CONCIERGE.md`, Settings → Concierge, Admin → Concierge; off until switched on in Admin → Modules): ask the Frilensa team to do bookkeeping catch-up, invoicing and chasing, VAT prep, payroll runs, services setup or bookings setup. The team quotes, the customer accepts (their consent), a team member works in their books through time-limited Team access the customer can stop at any time, delivers, and payment is recorded by hand. *(4.57.0)*

### Marketplace
- ✅ Marketplace (`server/marketplace.ts`, `src/components/marketplace/`, taxonomy in `src/lib/marketplaceTaxonomy.ts`): gear to rent or buy and services, searchable and filterable by industry, category and town; public at `/marketplace`. Listings and photos are server-only (`marketplace_listings`, photos in `FILES_BUCKET` under `marketplace/`); a user's first listing waits for admin review (`marketplace_sellers` marks trusted sellers). Requests for a user's listing become booking requests in their inbox (`quote_requests`, channel `marketplace`); requests for listings Frilensa manages as an agent go to `marketplace_requests`, where admins track progress and commission. *(4.8.0)*

### Directory and bookings
- ✅ Shared directory: list your business, browse other Frilensa businesses, and send booking requests that reach the provider. Providers accept, decline or complete; requesters can cancel. Accepted bookings convert to a draft invoice. *(3.1.0)*
- ⚠️ No reviews or verification yet (the made-up ratings and "FRCS Verified" badges were removed in 3.1.0). Booking emails need email set up on the server (Resend, or SendGrid).
- ✅ Admin → Directory manages the shared directory (listings and bookings) through the server.

### Escrow and wallet
- ⛔ A milestone escrow and wallet module exists in code (`WalletEscrowView`) but isn't linked anywhere, and there's no real money movement behind it.

### Settings
- ✅ Venture profiles, brand designer (colours from logo), social links, document numbering, taxes and fees, working currencies and FX overrides, custom fields.
- ✅ Backup export/import (JSON) and restore from the device copy; manual cloud sync.
- ✅ Release notes generated from `CHANGELOG.md`.
- ✅ Paid plans (`server/billing.ts`): plans and limits kept on the server, paid by PayPal (verified on the server), bank, M-PAiSA or MyCash with admin approval; switched off (early access) until an admin turns billing on in Admin → Billing.
- ✅ Marketing Brain (Admin → Marketing, `docs/MARKETING_BRAIN.md`): a brand kit built live from the app, campaign plans with copy and creative prompts for Claude, Higgsfield, Adobe Express and Canva, campaign links, and sign-ups counted per campaign. *(4.31.0)* Claude drafts each post server-side, checked in code (length, avoid words, claims, quotes, numbers not in the kit), and a person edits, approves or rejects it; nothing is posted. *(4.32.0)* Approved Facebook posts can be scheduled and sent to the business's own Page by Frilensa (encrypted Page token, off until switched on, daily limit, held if edited or late, never sent twice). *(4.56.0)* Campaign details and each post's idea can be edited by hand, or improved by Claude as a suggestion you accept or discard. *(4.36.0)* Ideas: the Brain suggests campaigns from the calendar, features, industry, rules and news (web search, sources checked), on request or weekly with Auto-suggest; nothing is made or posted without an admin; posts can be marked as posted by hand. *(4.37.0)* AI usage monitor in the admin panel: tokens, estimated cost, searches and failures per day, feature, model and user, with a monthly budget, email alerts and an optional pause. *(4.38.0)*
- ✅ Settings and the Admin panel use one sectioned layout (`src/components/SectionedLayout.tsx`): a grouped, searchable menu on the left on computers, a tap-in list with back navigation on phones, the open section in the address (`?section=`, `?admin=`). *(4.30.0)*
- ✅ Admin → Workspaces pages through accounts on the server (`GET /api/admin/workspaces?limit&cursor&sort&q`), and Overview totals use database counts (`GET /api/admin/stats`). *(4.30.0)*
- ✅ First-login walkthrough (`src/lib/focusProfile.ts`, Settings → My features): use case, goals and chosen features, with "only my features" or full mode. A view preference only (hides tabs and Home cards); plans and modules are still enforced on the server. Choices are stored names on `analytics_users.setup` and reported in Admin → Analytics.
- ✅ Admin panel (for `ADMIN_EMAILS`, checked on the server): real workspaces and plans, access, branding, modules, billing, directory, marketplace, errors and analytics (usage, sign-up funnel, retention by week, campaign attribution, daily totals and anonymous exports).

### Platform
- ✅ Public landing page at frilensa.com for visitors who aren't signed in (who it's for, what it does, join the beta, updates list for other countries); campaign `?for=` headlines and tag pass-through. *(4.45.0)*
- ✅ Public REST API and MCP server for AI assistants, with personal API keys (read, or read and create drafts). *(3.5.0, see `docs/API.md`)*
- ✅ Works as a custom connector in Claude (web, desktop, phone) with OAuth sign-in; connected apps listed and removable in Settings. *(3.6.0)*
- ✅ Billing back end for gear apps such as Packer Tools (`docs/integrations/packer-tools.md`): OAuth "Connect billing" with sign-up and a one-step business setup on the consent page (refused with `signup_invite_only` / `signup_closed` when sign-ups don't allow it); synced gear kept as day and week services (`gear` link, user edits left alone, removed gear made inactive; not counted in plan limits); drafts with `source` (one per app + reference + type), `appUrl`, and lines from `serviceId` or `gear`; booking requests with `endDate` checked against the gear's unavailable dates; `gear` echoed on booking items and document lines; `document.accepted`, `document.part_paid` and `document.paid` webhooks; plan-limit 402s with `limit`, `max`, `used` and `upgrade`. *(4.28.0)*
- ✅ Installable PWA (manifest, icons, install prompt).
- ⚠️ The service worker caches nothing, so there's no real offline mode beyond Firestore's own cache.

---

## Recommended improvements

Ordered by impact on a live site. Effort: S ≈ a day, M ≈ a few days, L ≈ a week or more.

### P0: fix before promoting the site

| # | Improvement | Why | Effort |
| --- | --- | --- | --- |
| 1 | **Deploy v3.0.0 and its Firestore rules** | The live database is open to anyone until the new rules are deployed. | S |
| 2 | ~~Remove the fabricated directory listings and seeded bookings~~ | Done in 3.1.0. | — |
| 3 | ~~Make "View online" links and QR codes work~~ | Done in 3.1.0. Links on invoices sent before 3.1.0 still can't open directly; resend important ones. | — |
| 4 | **Decide on the hidden features**: link up or delete the Escrow screens (the escrow payment option was dropped in 3.1.0) | Unreachable code, and the changelog advertises features users can't reach. | S–M |
| 5 | ~~Add AI Copilot to mobile navigation~~ | Done in 3.3.0. | — |

### P1: core value for Fiji freelancers

| # | Improvement | Why | Effort |
| --- | --- | --- | --- |
| 6 | ~~Payments inbox~~ | Done in 3.2.0; automatic receipts in 3.3.0. | — |
| 7 | ~~Email notifications~~ | Done in 3.2.0. Still to do: WhatsApp/SMS, and push notifications for the installed app. | — |
| 8 | ~~Scheduled jobs on the server~~ | Done in 3.4.0: daily retainer invoices and overdue reminders. | — |
| 9 | **Online payment collection**: card payments (e.g. Stripe or Windcave), then M-PAiSA / MyCash merchant APIs where available; webhooks mark invoices paid | "Pay now" on an invoice is the biggest conversion lever. | L |
| 10 | **Real subscription billing** using the same payment provider, enforced server-side | Plans are currently free and changeable by any user. | M |
| 11 | ~~FRCS VAT return report~~ | Done in 3.7.0. | — |
| 12 | **Accountant access**: read-only invite for an accountant (CSV exports done in 3.7.0) | Small businesses hand books to an accountant. | S–M |
| 13 | **Email deliverability**: authenticate frilensa.com in SendGrid (SPF/DKIM/DMARC), and use a per-business reply-to | Invoices from an unauthenticated domain land in spam. | S |

### P2: scale, quality and operations

| # | Improvement | Why | Effort |
| --- | --- | --- | --- |
| 14 | **Split the workspace into Firestore collections** (clients, documents, expenses, etc.) | One document per user has a 1 MB cap. Active users will hit it, and receipts are already dropped to fit. | L |
| 15 | **Code-split the front end** (lazy-load each tab, PDF and chart libraries) | The main bundle is 3.3 MB (850 KB gzipped), which is slow on mobile data. | S–M |
| 16 | ~~Continuous integration~~ | Done in 3.3.0 (`.github/workflows/ci.yml`). | — |
| 17 | **Automated tests** for VAT, fee and FX calculations, the statement parser and the portal API | Money maths with no tests is the riskiest code in the app. | M |
| 18 | **Error monitoring and uptime checks** (e.g. Sentry; ping `/api/health`, which now reports the live version) | You currently find out about failures from users. | S |
| 19 | **Break up the very large screens** (Billing 4,000 lines; Bookkeeping, Projects and Settings ~3,000 each) | Hard to change safely; every edit risks side effects. | L |
| 20 | **Accessibility and readability**: raise the minimum text size (much of the UI is 9–10px), check contrast, add labels | Easier on phones and for older users; a common reason people abandon an app. | M |
| 21 | **Real offline support**: cache the app shell in the service worker and queue writes | The PWA currently needs a connection to start. | M |
| 22 | **Server-side invite codes and registration modes** | Today they're enforced only in the browser. | S |
| 23 | **Fijian and Hindi copy** for client-facing pages (portal, invoice emails) | Broadens reach with clients. | M |
| 24 | **Replace the "FRCS-FJ-…" verification hash** on PDFs and emails with a plain document reference | It looks like an FRCS-issued code, but nothing verifies it. | S |
