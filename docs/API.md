# Frilensa API and MCP server

Each Frilensa user can connect their own tools to their own workspace:

- **MCP server** for AI assistants such as Claude: `https://frilensa.com/mcp`
- **REST API** for scripts and automation tools: `https://frilensa.com/api/v1`

Claude on the web, desktop and phone connects with OAuth sign-in (see below). Everything else uses a
personal API key from **Settings → API keys and AI assistants**, sent as a header:

```
Authorization: Bearer frk_…
```

## What a key can do

| Access | Can | Can't |
| --- | --- | --- |
| **Read only** | Read the account, businesses, clients, quotes, invoices, receipts, credit notes, expenses, projects, tasks, summaries, booking forms and booking requests | Change anything |
| **Read and create drafts** | Everything above, plus add clients, create **draft** quotes and invoices, add expenses, add tasks to projects, create **booking requests**, and keep a synced copy of **gear** from an inventory app (with a service for each item, when the user has that on) | Send anything to clients, record or mark anything paid, edit or delete existing records |
| **Read, drafts and propose bookkeeping changes** | Everything in drafts, plus the `propose_*` tools. They never change the books: each works the change out on a copy (before and after, totals moved) and keeps it as **pending** until the user approves it in Frilensa (Home → Waiting for your approval). A **personal key** with this access may also `confirm_pending_change`; an **OAuth connection can ask but never approve** (the confirm tool is not offered). Locked periods and deleting posted records are refused | Change anything without approval, delete posted records, email clients, pay money out, file with FRCS, record payments |
| **Read, drafts and record payments** | Everything above, plus **record a payment received** against a sent invoice (`record_invoice_payment`, `POST /api/v1/documents/{id}/payments`). Given only when the user picks it for a personal key in Settings → API keys; never through OAuth and never by default | Send anything to clients, mark an invoice paid without an amount, pay a quote, take more than the balance, edit or delete existing records |

Drafts aren't visible to clients until the user sends them from Frilensa. Everything a key creates
appears in the activity log as "via API key "<name>"".

Keys are stored as a hash and shown once. A user can have up to 10 keys and can revoke any of them
in Settings; a revoked key stops working at once. Limit: 120 requests a minute per key.

Responses never include client portal tokens, PINs, payment attachments or raw share tokens. A sent
document includes its `onlineUrl` (the "view online" link the client already has).

## MCP

Streamable HTTP, stateless. Point any MCP client that can send an `Authorization` header at
`https://frilensa.com/mcp`. For Claude Code:

```
claude mcp add --transport http frilensa https://frilensa.com/mcp --header "Authorization: Bearer frk_…"
```

Tools:

| Tool | Access | What it does |
| --- | --- | --- |
| `get_account` | read | Name, home currency, VAT rate, businesses |
| `list_clients` | read | Clients, optional `search` |
| `get_client` | read | One client, their documents and amount owed |
| `list_documents` | read | Quotes, invoices, receipts, credit notes; filter by `type`, `status`, `clientId`, `businessId`, `from`/`to` (issue date), `overdue` |
| `get_document` | read | One document by id or number (e.g. `INV-2026-1004`) |
| `list_expenses` | read | Expenses; filter by `from`/`to`, `category`, `businessId`, `unbilledForClientId` for reimbursable expenses not yet on an invoice, or `missingReceipt: true` for those with no receipt |
| `list_projects` | read | Projects with status, budget and open tasks |
| `get_booking_form` | read | A business's bookable services, booking questions, terms and messages |
| `list_booking_requests` | read | Booking requests from every channel with their stage; filter by `since`, `app`, `channel`, `businessId` |
| `list_bookables` | read | Things the business takes calendar bookings for (Bookings module) |
| `get_bookable_availability` | read | Free units per day (or start times and seats on one day) for one bookable thing |
| `list_calendar_bookings` | read | Bookings in the Bookings module with status, customer and price; filter by `from`, `to`, `resourceId`, `status` |
| `get_booking_request` | read | One booking request with its quote, invoices and stage |
| `list_tasks` | read | Tasks across projects; filter by `projectId`, `status` (`open` = not done), `dueBefore` |
| `get_summary` | read | Cash-basis summary for a period: received, expenses, profit, outstanding, overdue, VAT collected vs claimable |
| `get_vat_return` | read | VAT return figures for a period (standard periods or `from`/`to`, invoice or payments basis), with warnings; `includeLines` for the documents and expenses behind them |
| `create_client` | drafts | Add a client |
| `create_draft_document` | drafts | Draft quote or invoice for an existing client; on invoices, `expenseIds` adds reimbursable expenses as lines |
| `create_task` | drafts | Add a to-do task to a project |
| `add_expense` | drafts | Record an expense (also takes `accountId`, `confirmDuplicate` and `idempotencyKey`: a locked period and any 2025 date are refused, a same-vendor, same-amount expense within 3 days is refused (409) unless `confirmDuplicate: true`, the same `idempotencyKey` returns the expense already added, and each expense added is written to the audit log) (if the owner has switched on "Ask me before an assistant adds an expense" in Settings, it returns `pendingApproval: true` with an `approveUrl` and is added only when the owner approves it); `billToClientId` marks it reimbursable by that client; `receiptFileId` keeps a file from `upload_file` as its receipt |
| `upload_file` | drafts | Keep a receipt, photo or PDF (`name`, `mimeType`, base64 `data`; JPG, PNG, WebP, HEIC or PDF, up to 8 MB, the same checks as the app). Returns `fileId`, status `unattached`; the same file again returns the same id; removed after 14 days if never attached. Never shown to clients |
| `get_file` | read | A file's name, type, size, status and what it is attached to. Never its contents |
| `record_invoice_payment` | payments | Record money already received on a sent invoice: `documentId` (id or number), `amount` (this payment only, not above `balanceDue`), `date?`, `method`, `reference?`, `notes?`, `accountId?` (a money account from `list_accounts`), `fjdReceived` (required on a foreign-currency invoice: the home currency that reached the account), `linkTransactionId?` (use an existing Ledger line instead of adding one), `confirmDuplicate?`, `idempotencyKey?`, `dryRun?`. A likely duplicate is refused (409) and named; a locked period and any date in 2025 are refused; each recorded payment is written to the audit log. Part payments make the invoice `partial`; each payment gets its own ledger entry and receipt. Nothing is emailed to the client |

### Claude on the web, desktop and phone (OAuth)

In Claude, open **Settings → Connectors → Add custom connector** and enter `https://frilensa.com/mcp`.
Claude opens Frilensa to sign in; the user chooses **Read only**, **Read and create drafts**, or **Read, create drafts and propose changes to your books** (off unless chosen, even when the app asked for no scopes) and
presses Allow. No key is needed. The connection appears under **Connected apps** in Settings, where
it can be disconnected.

This follows the MCP authorization spec:

| Endpoint | Purpose |
| --- | --- |
| `GET /.well-known/oauth-protected-resource` | Protected resource metadata (RFC 9728); `/mcp` returns 401 with `WWW-Authenticate: Bearer resource_metadata="…"` pointing here |
| `GET /.well-known/oauth-authorization-server` | Authorization server metadata (RFC 8414) |
| `POST /oauth/register` | Dynamic client registration (RFC 7591). Public clients; redirect URIs must be https, or http on localhost |
| `GET /oauth/authorize` | Consent page in the web app (sign-in with the user's Frilensa account) |
| `POST /oauth/token` | `authorization_code` (PKCE S256 required) and `refresh_token` grants |
| `POST /oauth/revoke` | Token revocation (RFC 7009); revoking either token ends the connection |

**Signing up while connecting.** Someone without a Frilensa account can sign up on the consent page (email
and password, or Google). An email verification link brings them back to the same connection request. A new
account first names its business and currency (one short step: a normal workspace, so nothing needs moving
when they use more of Frilensa), then sees Allow. Sign-ups follow the site's mode: when the account isn't
allowed (invite-only without an invite, or sign-ups closed), the app gets
`redirect_uri?error=access_denied&error_description=signup_invite_only` (or `signup_closed`) with its `state`,
and no code.

Scopes: `read`, `draft`, `bookkeeping` ("Propose changes to the books": the owner's own choice on the consent screen; never `payments`, which no OAuth connection can have). To add it to an existing connection the owner disconnects the app in Settings and connects it again; the list shows each connection's access. Access tokens
last 1 hour; refresh tokens 30 days and rotate on every use. Using a refresh token twice ends the
connection, in case it was stolen. Codes last 10 minutes and work once. All codes and tokens are
stored only as hashes. OAuth access tokens work on `/mcp` and `/api/v1` with the same limits as keys.

## Plans and access (once paid plans are on)

Until an admin switches paid plans on (`billing.enabled`), keys and connections work as described here on every plan. After that, each plan has two settings in Admin → Plans: **Assistant and API writes** (`allowApiWrites`) and **Assistant and API calls per month** (`maxApiCallsPerMonth`, -1 unlimited, 0 none). By default Free is read-only with 100 calls a month, and Pro and Premium write with no cap.

- A plan without writes drops every write scope from its keys and connections at request time, so a key or connection made earlier keeps reading but its draft, bookkeeping and payments routes answer **402** (`upgrade: true`), and `/mcp` lists only the read tools. New keys on such a plan can only be read-only (asking for more is a 402).
- Calls over the monthly allowance answer **429** (`upgrade: true`). Every `/api/v1` request counts; on `/mcp` only a tool call counts (not the handshake or the tool list), and a refused write doesn't. The count is `apiCalls` on the person's `ai_usage/{uid}_{YYYY-MM}` row, kept in step with the plan's month (Fiji time). Paid plans with no cap write nothing.
- Gear sync (`/api/v1/gear`) is open on every plan: it is an integration from the user's other apps, not assistant use.
- The plan is read from the server's `subscriptions` record, never the workspace copy.

## REST API

All responses are JSON. Errors are `{ "error": "message" }` with status 400 (bad input), 401 (missing or
revoked key), 402 (the account's plan limit is reached: creating a client or an invoice beyond the plan's
clients or invoices a month, or a write from a plan without API writes, once paid plans are on), 403 (read-only key), 404 (not found),
409 (conflict) or 429 (rate limit, or the plan's monthly API calls used up).

A plan-limit 402 also says which limit and what upgrading changes, so an app can show its own message:

```json
{ "error": "The Free Starter plan includes 5 invoices a month, and you've used them all. Upgrade to add more. Pro Consultant includes 50 invoices a month, and everything you've made stays as it is.",
  "limit": "invoices", "max": 5, "used": 5, "monthly": true, "plan": "free",
  "upgrade": { "plan": "pro", "name": "Pro Consultant", "max": 50 } }
```

`limit` is `invoices` (a month) or `clients`; `upgrade` is `null` on the top plan. Quotes and drafts of quotes
have no limit. Upgrading never moves or changes records: the plan is a setting on the account.

| Method and path | Access | Notes |
| --- | --- | --- |
| `GET /api/v1/me` | read | Account and businesses |
| `GET /api/v1/clients?search=&limit=` | read | |
| `GET /api/v1/clients/{id}` | read | Client with documents and `outstanding` |
| `POST /api/v1/clients` | drafts | `{ name, email?, phone?, address?, tin?, currency?, contactPerson? }` |
| `GET /api/v1/documents?type=&status=&clientId=&businessId=&from=&to=&overdue=true&sourceApp=&sourceReference=&limit=` | read | Newest first; `total` is the count before `limit` |
| `GET /api/v1/documents/{id or number}` | read | |
| `POST /api/v1/documents` | drafts | `{ type: "invoice" \| "quote", clientId, items: [{ name?, description?, quantity, rate?, serviceId?, gear?, vatCode? }], businessId?, issueDate?, dueInDays?, currency?, vatRate?, projectId?, notes?, expenseIds?, markupPercent?, chargeVatOnExpenses?, source? }` (below) |
| `GET /api/v1/expenses?from=&to=&category=&businessId=&unbilledForClientId=&limit=` | read | Each expense has `billToClientId`, `billedOn` (invoice number, if billed) and `hasReceipt` |
| `POST /api/v1/expenses` | drafts | `{ date, vendor, amount, description?, category?, paymentMethod?, vatClaimable?, vatAmount?, currency?, businessId?, projectId?, notes?, billToClientId?, originalCurrency?, originalAmount?, exchangeRate?, paidBy?, businessUsePercent? }`. `amount` is the full charge in the home currency; for a foreign charge send `originalCurrency`, `originalAmount` and `exchangeRate` together (they must agree with `amount`). `paidBy: "owner"` means the user paid personally (the business owes them). `businessUsePercent` (0 to 100) is the business share; reports and VAT use it and the full `amount` stays on the expense. Left out, the vendor's saved default is used |
| `GET /api/v1/projects` | read | |
| `GET /api/v1/tasks?projectId=&status=open&dueBefore=&limit=` | read | Soonest due first |
| `POST /api/v1/tasks` | drafts | `{ projectId, title, description?, dueDate?, priority?: "low" \| "medium" \| "high", status?: "todo" \| "in_progress" }` |
| `POST /api/v1/documents/{id or number}/payments` | payments | `{ amount, date?, method, reference?, notes?, accountId?, fjdReceived?, linkTransactionId?, confirmDuplicate?, idempotencyKey?, dryRun? }`. Invoices only (a quote returns 400); more than `balanceDue` returns 400. Same `idempotencyKey` returns the payment already recorded (`duplicate: true`); `dryRun: true` saves nothing. Documents show `amountPaid`, `balanceDue` and `payments` |
| `GET /api/v1/summary?from=&to=&businessId=` | read | Defaults to this year to date |
| `GET /api/v1/vat-return?period=last_quarter&basis=invoice&businessId=&includeLines=true` | read | Or `from=&to=` for custom dates. Same figures as Bookkeeping → VAT return |

Reimbursable expenses: `expenseIds` on `POST /api/v1/documents` (invoices only) adds each expense as a
line at cost, plus `markupPercent` if given. The expenses must be billable to that client and not yet
billed (404 if unknown, 409 if already on an invoice). Reimbursed lines carry no VAT unless
`chargeVatOnExpenses` is true. Document items show `reimbursable`, `vatCharged` and `hasReceipt`.

**VAT codes per line.** A line may carry `vatCode` (`standard`, `zero_rated`, `exempt` or `out_of_scope`; default `standard`) on a draft. VAT is worked out on Standard lines only. Documents returned by `GET /documents/{id}` show `vatCode` on the document and on each line (the code the line counts under), and `vatMissed` when the owner flagged the sale. A code can't be changed once the document exists: the API only creates drafts, and a document in a filed VAT period (or dated before 2026) is never recoded by anything. `GET /vat-return` splits sales into `standardRated`, `zeroRated`, `exempt`, `uncoded` (no VAT, no code chosen yet) and `outOfScope` (a memo, left off the return), and lists sales the owner marked "VAT was missed" in `vatMissed`.
Receipt files themselves aren't available through the API; clients see them from the issued invoice.

**Documents from another app.** Send `source: { app, reference, url? }` (the same rules as on booking
requests: `url` must be https) with your own id for the job, such as a rental id. One document is kept per
app + reference + **type**: sending it again returns the existing document with `200` and `"created": false`
(as it is now, even if it has since been sent or paid) instead of making another; a new one is `201` with
`"created": true`. A quote and an invoice can share a reference. Without `source`, the response is `200` as
before. Deposit and final invoices the user makes from a sourced quote don't copy `source`; they're found
through the quote (`fromQuoteId` in webhooks). Every document has `source` (or `null`).

**Lines from services or gear.** A line can name `serviceId` (a service on the rate card) or
`gear: { source, externalId }` (synced gear, which uses the item's day-rate service). Its name, description
and rate come from the service unless given. A line without either needs `name` and `rate`. Document lines
return `serviceId` and `gear` (`{ source, externalId }` or `null`) when they're linked to a service.

**Reviewing and sending.** The API can't send. Every document has `appUrl`
(`https://frilensa.com/?tab=billing&open=<id>`), which opens it in Frilensa after the user signs in, so an
app can offer "Review and send in Frilensa". It isn't a client link and shows nothing without the user's own
sign-in. `onlineUrl` stays `null` until the document is sent.

Draft quotes and invoices take the business's default terms (Services → Rate card & terms) for
`notes` and the due date unless `notes` or `dueInDays` are given.

Dates are `YYYY-MM-DD`. Unknown fields are rejected, so a typo can't be silently ignored.

Example:

```
curl -H "Authorization: Bearer frk_…" "https://frilensa.com/api/v1/documents?overdue=true"
```

## Gear sync (for inventory apps such as Packer Tools)

An inventory or gear app can keep a copy of the user's gear in Frilensa. The user then turns items into
services (for quotes, invoices and their rate card) or marketplace listings, in **Services → Synced
gear**, and is told when an item changes. The gear app stays in charge of the gear: syncing only changes
this copy, never the user's services, listings, documents or anything else, and nothing is sent to
anyone. Changing the copy needs draft access; reading it needs read access.

| Route | Access | Notes |
| --- | --- | --- |
| `GET /api/v1/gear?source=` | read | Items still in the gear app, by name |
| `PUT /api/v1/gear/{externalId}` | drafts | Add or update one item. `externalId` is its id in your app |
| `POST /api/v1/gear/batch` | drafts | `{ source, sourceName?, items: [ { externalId, …item } ] }`, up to 100 items. Returns `{ added, updated, errors }`; items with problems are listed in `errors` and the rest are saved |
| `DELETE /api/v1/gear/{externalId}?source=` | drafts | The item is gone from your app. Frilensa keeps it, marked removed, so services made from it still make sense |

An item:

```json
{
  "source": "packer_tools", "sourceName": "Packer Tools",
  "name": "FX6 Camera Kit", "brand": "Sony", "model": "ILME-FX6", "category": "cameras",
  "description": "Full-frame cinema camera", "serialNumber": "5012345", "quantity": 1,
  "dayRate": 450, "weekRate": 1800, "currency": "FJD", "replacementValue": 9000,
  "condition": "excellent", "status": "available",
  "kit": [{ "name": "24-70mm f/2.8 lens", "quantity": 1 }, { "name": "V-mount battery", "quantity": 4 }],
  "unavailable": [{ "from": "2026-12-01", "to": "2026-12-03", "reason": "Booked" }],
  "externalUrl": "https://packer.tools/gear/abc123",
  "updatedAt": "2026-11-10T10:00:00Z"
}
```

- Only `name` is required. `source` defaults to `packer_tools`; one user's items are kept apart by `source` and `externalId`, so sending the same id again updates it.
- `condition`: `new`, `excellent`, `good`, `fair` or `worn`. `status`: `available`, `checked_out`, `maintenance`, `missing` or `retired`.
- `kit` items can also be plain strings. `unavailable` holds dates the gear is booked or away (`YYYY-MM-DD`).
- `externalUrl` must be https; it's shown as "Open in Packer Tools".
- Send `updatedAt` when the item changes in your app: Frilensa compares it with when the user last made a service or listing from it.
- Up to 2,000 synced items per user. The usual per-key limit (120 requests a minute) applies, so use the batch route for a first full sync.

**Services kept from gear.** With **Keep a service for each item** on (Services → Synced gear; on by default
for `packer_tools`, off for other apps), each item gets a service at its day rate (unit Day), plus a second
"<name> (week)" service (unit Week) when it has a `weekRate`. Their description includes the kit. They carry
`gear: { source, externalId }` and follow changes to the item, except:

- A service the user has edited (name, description, rate, unit or on/off) is left as it is; the item shows as
  changed in Synced gear instead.
- An item removed (`DELETE`) or `retired` makes its services inactive. Nothing is deleted.
- An item the user had already turned into a service by hand is left to that service.
- These services don't count toward the plan's service limit.

The sync responses add `services: { created, updated, edited }` (`edited` lists the `externalId`s whose
services were left alone).

Example:

```
curl -X PUT -H "Authorization: Bearer frk_…" -H "Content-Type: application/json" \
  -d '{"source":"packer_tools","name":"FX6 Camera Kit","brand":"Sony","dayRate":450,"kit":["24-70mm lens"]}' \
  "https://frilensa.com/api/v1/gear/abc123"
```

## Bookings

Frilensa can be the booking engine behind a business's own website or app. The app shows the
business's booking form, sends what the customer chose, and checks how far each booking has got.
The business reviews every request in its Frilensa inbox, where it becomes a quote, then an invoice
the customer can pay online. The examples use Soqo Stream, a live-streaming platform whose
customers book streaming crews, but any app works the same way.

**Setting up (the business):** in Frilensa, put the services on the rate card, choose what's bookable
and the booking questions in **Services → Bookings**, then create a **Read and create
drafts** key named after the app (for example "Soqo Stream") and give the developer the key and the
**Business id** shown there. Keep the key in a secret store, never in code.

| Method and path | Access | Notes |
| --- | --- | --- |
| `GET /api/v1/booking-form?businessId=` | read | Everything needed to render the form. `businessId` is optional when the account has one business. Works whether or not the public rate card link is on |
| `POST /api/v1/booking-requests` | drafts | Send a booking request (below). `201` when created, `200` with the existing request when the same `source.app` + `source.reference` was sent before |
| `GET /api/v1/booking-requests/{id}` | read | The request and its progress |
| `GET /api/v1/bookables` | read | Bookings module: the things that can be booked (`503` with `moduleOff` while the module is off) |
| `GET /api/v1/bookables/{id}/availability?from=&to=&date=` | read | Free units per day (up to 62 days), or start times on `date` for time-slot things |
| `GET /api/v1/engine-bookings?from=&to=&resourceId=&status=&limit=` | read | Bookings made in the Bookings module (not service booking requests); owner blocks are left out. Read only: nothing here can make, confirm or change a booking |
| `GET /api/v1/booking-requests?since=&app=&channel=&businessId=&limit=` | read | Most recently changed first. `since` (ISO 8601) compares against the worked-out `updatedAt`, so poll with the time of your last check |

**Booking form** (`GET /api/v1/booking-form`):

```json
{
  "businessId": "biz-…",
  "business": { "name": "Vibrant Fiji", "brandSlogan": "", "colorTheme": "#0f766e", "logoType": "image", "logoUrl": "https://…", "email": "…", "phone": "…", "address": "…" },
  "currency": "FJD", "vatRate": 12.5,
  "conditions": [
    { "id": "cond-local", "name": "Local production", "description": "A Fiji-based crew", "currency": "FJD" },
    { "id": "cond-os", "name": "Overseas work (travel)", "description": "Work outside Fiji", "currency": "AUD", "noVat": true }
  ],
  "terms": { "text": "50% deposit to book.", "paymentTermsDays": 14, "quoteValidDays": 30 },
  "intro": "…", "afterMessage": "We'll reply within one working day.",
  "services": [{ "id": "srv-…", "name": "Production day", "description": "…", "rate": 1200, "unit": "Day", "category": "Live streaming", "billingInterval": "one-time", "minQuantity": 1, "maxQuantity": null, "vat": true,
    "conditionRates": [{ "conditionId": "cond-local", "rate": 600 }, { "conditionId": "cond-os", "rate": 1000, "parts": [{ "label": "Gear", "rate": 400 }, { "label": "Labour", "rate": 600 }] }] }],
  "questions": [
    { "id": "q_date", "type": "date", "label": "Event or job date", "help": "", "required": true, "options": [], "appliesToServiceIds": [] },
    { "id": "q_…", "type": "single_choice", "label": "How will people watch?", "help": "", "required": false, "options": ["Free", "Ticketed"], "appliesToServiceIds": [] }
  ]
}
```

Services kept from synced gear also have `gear: { source, externalId }` and `unavailable: [{ from, to }]`
(today onwards), so a form can grey out the days that item is booked.

`conditions` are the business's **rate conditions** (empty when it has none): the kinds of job it
charges differently for, each in its own currency, and `noVat` when no VAT is charged. Ask the customer
which fits and send its `conditionId`. A service's rate for a condition is in its `conditionRates`
(the sum of its `parts`, when it has them); with none, the service's `rate` applies if the condition is
in the business's `currency`, otherwise it's priced at 0 for the business to quote.

When the business limits bookings, the form also has `availability`
(`{ "enabled": true, "earliestDate", "latestDate", "workingDays": [1,2,3,4,5], "leadDays", "maxPerDay", "unavailableDates": [...], "fullDates": [...], "blockedDates": [...] }`
for the next 12 months; grey these out), and `deposit` (`{ "type": "percent" | "fixed", "value" }` or
`null`) so the app can say "30% deposit to book".

Question types: `short_text`, `long_text`, `number`, `date` (YYYY-MM-DD), `time` (HH:MM, 24-hour),
`single_choice`, `multi_choice` (send an array), `yes_no` (send `true`/`false`). A question with
`appliesToServiceIds` is only asked (and only required) when one of those services is chosen. The
built-in questions have fixed ids: `q_date`, `q_time`, `q_location`.

**Booking request** (`POST /api/v1/booking-requests`):

```json
{
  "businessId": "biz-…",
  "name": "Mere Tuilau",
  "email": "mere@example.com",
  "phone": "+679 999 9999",
  "company": "Suva Methodist Church",
  "message": "Anything else the customer wrote (max 3000)",
  "items": [{ "serviceId": "srv-…", "quantity": 2 }],
  "answers": [{ "questionId": "q_date", "value": "2027-03-28" }],
  "details": [{ "label": "Viewing", "value": "Free" }],
  "eventDate": "2027-03-28",
  "endDate": "2027-03-30",
  "startTime": "10:00",
  "location": "Centenary Church, Suva",
  "conditionId": "cond-local",
  "source": { "app": "Soqo Stream", "reference": "SQB-7Q2K4M", "url": "https://soqo.stream/admin/collections/bookings/12" }
}
```

- **Prices always come from Frilensa.** Any `rate` sent on an item is ignored. With `conditionId`,
  prices come from that condition and the request (and its `estimate` and `currency`) is in its
  currency; an unknown `conditionId` is `400`. Unknown or non-bookable
  services are dropped, and quantities are kept within each service's minimum and maximum.
- **Answers are checked** against the business's questions (required, type, choices, service
  conditions). A failure is `400` naming the question. Answers are stored with the business's labels.
- `details`: extra facts the app collects itself, shown as-is (up to 30; label up to 60 characters,
  value up to 500).
- `eventDate`, `startTime`, `location` fill the built-in questions when they're on, and are kept anyway.
- `source.url` must be https. It appears in the inbox as "Open in Soqo Stream".
- A date that's closed, too soon, blocked or full is refused with `409` and a clear message (for
  example "2027-03-28: That date is fully booked."). Resending a request already received returns it.
- `endDate` (optional, on or after `eventDate`) is the last day of a booking over several days, such as a rental.
- For services kept from synced gear, the dates (`eventDate` to `endDate`) must not overlap the item's
  `unavailable` ranges: `409` "Sony FX6 Camera Kit is unavailable from 2027-02-10 to 2027-02-12 (Booked)."
  The gear app stays in charge of holds; send the booking request before you hold the gear for it.
- Unknown fields are rejected. Limits: the key's 120 a minute, plus 500 booking requests a day per key.
- It doesn't email the customer, create documents or record payments. The business is emailed
  ("New booking request … via Soqo Stream").

Response: `201 { "id", "ref": "QR-1A2B3C", "status": "new", "estimate": 1380, "currency": "FJD" }`.
`estimate` is before VAT.

**Progress** (`GET /api/v1/booking-requests/{id}`):

```json
{
  "bookingRequest": {
    "id": "…", "ref": "QR-1A2B3C", "channel": "api", "status": "new | quoted | dismissed",
    "stage": "new | quoted | quote_accepted | invoiced | part_paid | paid | dismissed | cancelled",
    "source": { "app": "Soqo Stream", "reference": "SQB-7Q2K4M", "url": "https://…" },
    "name": "…", "email": "…", "estimate": 1380, "currency": "FJD",
    "items": [{ "serviceId": "svc-gear-…", "name": "Sony FX6 Camera Kit", "unit": "Day", "rate": 300, "quantity": 3, "gear": { "source": "packer_tools", "externalId": "abc123" } }],
    "details": [{ "label": "Event or job date", "value": "2027-03-28" }],
    "eventDate": "2027-03-28", "endDate": "2027-03-30", "startTime": "10:00", "location": "…",
    "createdAt": "…", "updatedAt": "…",
    "quote": { "id": "…", "number": "QT-2027-0012", "status": "draft | sent | accepted | cancelled", "total": 1380, "currency": "FJD", "onlineUrl": "https://frilensa.com/?doc=…" },
    "invoices": [{ "id": "…", "number": "INV-2027-0031", "kind": "deposit | invoice", "status": "sent | partial | paid | cancelled", "total": 1380, "currency": "FJD", "amountPaid": 690, "balance": 690, "dueDate": "2027-03-14", "onlineUrl": "…" }]
  }
}
```

`stage` is worked out by Frilensa when you read it, from the quote and the invoices made from it, so
every app gets the same answer: dismissed → `dismissed`; quote cancelled → `cancelled`; every
(non-draft) invoice paid, and more than just a deposit → `paid`; some paid → `part_paid`; an invoice sent → `invoiced`; quote
accepted → `quote_accepted`; a quote exists → `quoted`; otherwise `new`. `onlineUrl` is only given
for documents that have been sent; it's the page where the customer accepts the quote or pays the
invoice (Pay now). `updatedAt` is the latest change to the request, its quote or its invoices.

`channel` is where the request came from: `rate_card`, `directory`, `api`, `booking_page`, `widget`.

**Deposits.** When the business asks for a deposit, it opens the accepted quote and presses
**Create deposit invoice**. That invoice appears in `invoices` with `"kind": "deposit"`; once sent, its
`onlineUrl` is the page where the customer pays it (Pay now), so an app can show it as "Pay deposit".
The final invoice subtracts the deposit. A paid deposit alone makes the stage `part_paid`.

### Webhooks

Instead of polling, an app can be told the moment something happens. In **Settings → Webhooks** the
user adds an https endpoint, chooses events, and copies the signing secret (`whsec_…`, shown once).

| Event | When |
| --- | --- |
| `booking_request.created` | A booking request arrives on any channel |
| `booking_request.stage_changed` | Its `stage` changes (quoted, quote accepted, invoiced, part paid, paid, dismissed, cancelled) |
| `document.accepted` | A quote made through the API with `source` is accepted (online by the client, or marked by the user) |
| `document.part_paid` | An invoice made with `source`, or made from such a quote (deposit or final), is part paid |
| `document.paid` | Such an invoice is paid in full |

Document events carry `{ "previousStatus": null | "accepted" | "part_paid", "document": { …same as GET /api/v1/documents/{id}, with "source" and, for invoices made from a sourced quote, "fromQuoteId" } }`.
Documents the user makes without an app don't fire them.

Each delivery is a `POST` with a JSON body:

```json
{ "id": "<delivery id>", "event": "booking_request.stage_changed", "createdAt": "…", "previousStage": "quoted", "bookingRequest": { "…": "same as GET /api/v1/booking-requests/{id}" } }
```

Booking request items and document lines include `gear` (`{ source, externalId }` or `null`), so a gear app
knows what to hold or release.

Headers: `Frilensa-Event`, `Frilensa-Delivery` (unique per delivery; use it to ignore repeats),
`Frilensa-Timestamp`, and `Frilensa-Signature: t=<timestamp>,v1=<hex>`, where `v1` is
HMAC-SHA256 with the secret over `"<timestamp>.<raw body>"`. Check it, and reject old timestamps:

```js
import crypto from 'crypto';
function verify(rawBody, header, secret) {
  const [, t, v1] = header.match(/^t=(\d+),v1=([0-9a-f]{64})$/) || [];
  if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(v1, 'hex'), Buffer.from(expected, 'hex'));
}
```

Reply with any `2xx` within 10 seconds. Anything else is retried with backoff (1 minute, 5 minutes,
30 minutes, 2 hours, 6 hours, 12 hours) for up to 24 hours. Settings shows recent deliveries and has a
**Send test** button. Changes made on Frilensa's server (API bookings, quotes accepted online, PayPal
payments) fire at once; changes the business makes in the app fire right after they're saved, and a
daily check catches anything missed. Events can arrive more than once or out of order: use `stage`
and `updatedAt` in the payload rather than counting events. Up to 10 endpoints per user.

Routes (signed-in user): `GET/POST /api/webhooks`, `DELETE /api/webhooks/{id}`,
`POST /api/webhooks/{id}/test`, `GET /api/webhooks/{id}/deliveries`, and
`POST /api/events/document-changed` (the app calls it after saving documents).

### Without writing code: booking page and widget

A business can turn on a hosted booking page at `https://frilensa.com/book/<slug>` (Services →
Bookings → Booking page). It shows the same form (services, prices, questions) with the business's
colours and logo. To add it to any website, paste:

```html
<div data-frilensa-booking="<slug>"></div>
<script src="https://frilensa.com/embed/booking.js" async></script>
```

The script shows a **Book now** button that opens the booking page in an overlay (an iframe of
`/book/<slug>?embed=1`). No keys or server are needed. Optional attributes: `data-service="<serviceId>"`
(preselect a service), `data-label="Book a stream"`, `data-colour="#7c3aed"`. When a booking is sent,
the element fires a `frilensa:booking` DOM event with `{ ref, slug }` in `event.detail`, so the site
can show its own thank-you:

```js
document.querySelector('[data-frilensa-booking]').addEventListener('frilensa:booking', e => console.log(e.detail.ref));
```

The page sends `postMessage` only to the host page's origin, and the script only accepts messages from
Frilensa's origin. Widget bookings arrive with `channel: "widget"` and the host page in `source.url`.

Routes behind the page (public, no key):

| Method and path | Notes |
| --- | --- |
| `GET /api/public/book/{slug}` | The booking form, a signed `formToken`, and `turnstileSiteKey` when Turnstile is on. 404 when the page is off |
| `POST /api/public/book/{slug}/request` | `{ name, email, phone?, company?, message?, items, answers, formToken, turnstileToken?, embed?, hostUrl? }`. Checked like `POST /api/v1/booking-requests` |
| `PUT /api/booking-page` | Signed-in user: `{ businessId, slug }` claims an address (409 if taken, 400 if reserved) |

Spam guards: IP limits, a hidden honeypot field, a form token that must be at least a few seconds old
(and under a day), a daily cap per business (50), and Cloudflare Turnstile when the server has
`TURNSTILE_SECRET` and `TURNSTILE_SITE_KEY` set. The business can choose to email the customer a copy of
their request ("We've got your booking request"); API requests never do.

## For developers

- Keys: `server/apiKeys.ts` (collection `api_keys`, server-only; document id is the SHA-256 of the key).
- OAuth: `server/oauth.ts` (collections `oauth_clients`, `oauth_codes`, `oauth_grants`, `oauth_tokens`, server-only) and the consent page `src/components/OAuthConsent.tsx`.
- Gear: `server/gearSync.ts` (`synced_gear`, and `gear_settings` for automatic services, server-only) and `src/lib/gearSync.ts` (`planGearServices`, `unavailableClash`).
- Document webhooks: `syncDocumentEvents` in `server/webhooks.ts` (last reported status in the server-only `webhook_doc_states`).
- Bookings: `server/bookings.ts` (requests in the server-only `quote_requests` collection), `server/bookingPage.ts` (hosted page, slugs in `booking_slugs`), `server/webhooks.ts` (`webhooks`, `webhook_deliveries`), `public/embed/booking.js` (widget) and `src/lib/bookings.ts` (questions, checking, stages).
- Operations: `server/apiService.ts`, shared by `server/apiV1.ts` (REST) and `server/mcp.ts` (MCP).
- Workspace reads and transactional writes: `server/workspace.ts`.
- Tests: `tests/server.e2e.test.mjs` (keys, REST, MCP, scopes, isolation between users, revocation).


## Bookkeeping tools (bookkeeping scope)

Read tools (any key): `get_period_locks`, `list_audit_log`, `list_pending_changes`, `get_pending_change`, `get_reconciliation`, `get_books_health` (findings with the tool that would fix each), `parse_bank_statement`, `suggest_statement_matches`.

`list_documents` and `GET /documents` accept `status: "expired"` and show `expired` and `validUntil` on quotes. Expired is worked out (a quote still marked sent whose valid-until date is before today in Fiji time), never stored. Say "expired" for quotes, "overdue" only for unpaid invoices.

Every `propose_*` tool, `propose_edit`, `propose_void`, `reject_pending_change` and `record_invoice_payment` is listed for every connection (the server is stateless, so it cannot push a tool-list-changed notification: after a connection gains a permission, reconnect the app to refresh its tool list). Without the permission the tool answers 403 naming it ("Propose changes to the books", or "payments access" for `record_invoice_payment`) and where to turn it on; nothing is created. `propose_owner_entry` takes `type`: `owner_funding`, `repayment_to_owner` (refused above what the business owes the owner), `advance_to_owner` (the owner's account may go below zero: the owner owes the business) or `drawings`, plus `bankReference`; none is income or an expense. `propose_edit` and `propose_void` (`target`: `ledger_line` or `payment`) route to the existing ledger and payment tools. Every tool result carries `approveUrl` and the before and after (`effects`: money accounts, owner's account, invoices). The app has no manual journal entry: the journal is derived from the records, so closest fits are the Ledger tools above.

Propose tools (bookkeeping scope, each needs an `idempotencyKey`, 8 to 100 characters; the same key returns the same pending change): `propose_ledger_edit`, `propose_ledger_reversal`, `propose_owner_entry`, `propose_payment_link`, `propose_payment_edit`, `propose_payment_void`, `propose_payment_split`, `propose_statement_match`, `propose_bank_statement_import`, `propose_payment` (optional `receiptFileId`: proof of payment on the invoice), `propose_deposit`, `propose_transfer`, `propose_attach_file` (`fileId`, `targetKind` expense, bill, payment or ledger, `targetId`), `propose_bill_payment` (money received on a sent invoice into a named account; one deposit for several invoices; a payment made on a supplier bill; foreign invoices need `fjdReceived`; duplicates refused unless `confirmDuplicate`; 2025 dates need an extra tick in the app; every proposal returns `approveUrl`), read tools `list_accounts`, `list_ledger`, `get_owner_account`, `propose_edits` (up to 200 edits to expenses, clients and draft quotes or invoices, each field with `expected` and new `value`, stale values refused; delete an unlinked expense or a draft with `expect`; 2025, filed and locked periods refused; the owner sees before and after and the owner's account, money in, expenses and VAT before and after), `propose_other_income` (reimbursements and other income as Ledger entries with no VAT, optionally listed on a receipt; duplicates and 2025 refused; `get_summary` reports `reimbursements` and `otherIncome`), `propose_services` (rate card items, up to 50; an existing name in the same category is refused and named, send `serviceId` and `expectedRate` to propose a change instead; the owner can approve all, some or edit prices in the app), `propose_quote_status` (quotes only: declined, cancelled, or sent again with a new `validUntil`; never invoices, receipts or credit notes, accepted or converted quotes, or quotes issued before 2026; nothing is emailed), `propose_expense_paid_by` (up to 200 personal-card expenses dated 2026 or later set to paid by the owner; any already in the Ledger as their own card payment are left out; money in, expenses and VAT never change; refused for 2025 and locked periods). Also `reject_pending_change`, and (personal keys only) `confirm_pending_change`.

Rules: nothing posted is deleted (reverse or void it); locked periods refuse changes; the audit log records who (which key) asked, who approved, when, and before/after; pending changes expire after 14 days and are re-checked against the live books when approved. Not available over the API or MCP, ever: emailing or sending anything to clients, paying money out, filing with FRCS. See `docs/MCP_BOOKKEEPING.md`.
