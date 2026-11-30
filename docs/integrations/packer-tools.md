# Packer Tools ↔ Frilensa: integration contract

Frilensa is the billing and bookkeeping back end for Packer Tools: clients, quotes, invoices, deposits and
Pay now. Packer Tools stays in charge of gear, kits, holds and check-outs. Everything below is in
`docs/API.md`; this page is the subset Packer Tools builds against. Base URL `https://frilensa.com`.

## 1. Connect billing (OAuth 2.1, PKCE)

| Step | Request |
| --- | --- |
| Register once | `POST /oauth/register` `{ "client_name": "Packer Tools", "redirect_uris": ["https://packer.tools/api/frilensa/callback"] }` → `201 { client_id: "frc_…" }` (public client, no secret) |
| Send the user | `GET /oauth/authorize?response_type=code&client_id=…&redirect_uri=…&state=…&code_challenge=…&code_challenge_method=S256&scope=read%20draft&resource=https://frilensa.com/api/v1` |
| Back with a code | `redirect_uri?code=frx_…&state=…&iss=https://frilensa.com` |
| Refused | `redirect_uri?error=access_denied&state=…` and `error_description` = `signup_invite_only` or `signup_closed` when the person can't sign up; no `error_description` when they pressed Cancel |
| Tokens | `POST /oauth/token` (form) `grant_type=authorization_code&code&code_verifier&client_id&redirect_uri` → `{ access_token: "fra_…", refresh_token: "frr_…", expires_in: 3600, scope: "read draft" }` |
| Refresh | `grant_type=refresh_token&refresh_token&client_id` → a new pair; the old refresh token stops working. Using a refresh token twice ends the connection |
| Disconnect | `POST /oauth/revoke` `token=…` |

Discovery: `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`.
Scopes: `read`, `draft`. The user may narrow `read draft` to `read` on the consent page; check `scope` in the
token response. Access tokens last 1 hour, refresh tokens 30 days.

The consent page shows "Packer Tools wants to use your Frilensa workspace" and what draft access can do. A
person without an account signs up there (Google, or email and password with a verification link that comes
back to the same request), names their business and currency in one step, then presses Allow. That is a
normal Frilensa account on the free plan; upgrading later moves nothing.

Send `Authorization: Bearer <access_token>` to every `/api/v1` route.

## 2. Gear sync

| Route | Scope | Use |
| --- | --- | --- |
| `POST /api/v1/gear/batch` | draft | `{ source: "packer_tools", sourceName: "Packer Tools", items: [item…] }`, up to 100. First full sync |
| `PUT /api/v1/gear/{externalId}` | draft | One item added or changed |
| `DELETE /api/v1/gear/{externalId}?source=packer_tools` | draft | Gone from Packer Tools |
| `GET /api/v1/gear?source=packer_tools` | read | What Frilensa holds |

Item: `{ externalId, name, brand?, model?, category?, description?, serialNumber?, quantity?, dayRate?, weekRate?, currency?, replacementValue?, condition?, status?, kit?: [{ name, quantity } | "name"], unavailable?: [{ from, to, reason? }], externalUrl? (https), updatedAt? }`.

Responses: `{ added, updated, errors: [{ externalId, error }], services: { created, updated, edited: [externalId] } }`.

Services: on by default for `packer_tools` (the user can turn it off in Services → Synced gear). Each item
gets a **day** service (`rate = dayRate`, unit Day) and, when `weekRate > 0`, a **week** service
("<name> (week)", unit Week). Both carry `gear: { source: "packer_tools", externalId }`. Changes in Packer
Tools update them unless the user has edited that service (then it's listed in `edited` and left alone).
Removed or `retired` items make their services inactive. These services don't count toward plan limits.

## 3. Rental → draft quote (renter-initiated)

`POST /api/v1/documents` (draft):

```json
{ "type": "quote", "clientId": "cli-…",
  "items": [
    { "gear": { "source": "packer_tools", "externalId": "abc123" }, "quantity": 3 },
    { "gear": { "source": "packer_tools", "externalId": "abc123" }, "quantity": 1, "rate": 1200, "name": "FX6 kit, 1 week" },
    { "name": "Delivery", "quantity": 1, "rate": 50 } ],
  "source": { "app": "Packer Tools", "reference": "<rental id>", "url": "https://packer.tools/rentals/<id>" },
  "issueDate": "2026-12-01", "dueInDays": 14, "notes": "optional" }
```

- A `gear` line uses the item's day service: its name, description and rate unless you send them. A
  `serviceId` line uses that service (for the week service, send its `serviceId`, from `GET /api/v1/booking-form`
  or a document line). Plain lines need `name` and `rate`.
- **Idempotent:** one document per `source.app` + `source.reference` + `type`. A repeat returns `200`
  `{ created: false, document }` (as it is now); a new one is `201 { created: true, document, note }`.
- Create the client first if needed: `POST /api/v1/clients` `{ name, email?, phone?, currency?, … }`;
  find one with `GET /api/v1/clients?search=`.
- The response `document` has `id`, `number`, `status: "draft"`, `items[]` (each with `serviceId` and
  `gear` when linked), `subtotal`, `vatAmount`, `total`, `currency`, `source`, `onlineUrl: null` and
  **`appUrl`**. Show "Review and send in Frilensa" linking to `appUrl`: the user signs in there, checks
  the quote and sends it. The API never sends.
- Read later: `GET /api/v1/documents/{id}`, or `GET /api/v1/documents?sourceApp=Packer%20Tools&sourceReference=<rental id>`.

## 4. Public page → booking request (client-initiated)

1. `GET /api/v1/booking-form?businessId=` (read): services (gear services include `gear` and `unavailable`
   ranges to grey out), questions, rate conditions, deposit rule, business availability.
2. `POST /api/v1/booking-requests` (draft):

```json
{ "businessId": "biz-…", "name": "Mere", "email": "mere@example.com", "phone": "+679 …",
  "items": [{ "serviceId": "svc-gear-…", "quantity": 3 }],
  "eventDate": "2026-12-10", "endDate": "2026-12-12",
  "answers": [], "details": [{ "label": "Pickup", "value": "Suva depot" }],
  "source": { "app": "Packer Tools", "reference": "<request id>", "url": "https://packer.tools/requests/<id>" } }
```

- Prices come from Frilensa; any `rate` sent is ignored. `201 { id, ref, status, estimate, currency }`, or `200`
  with the existing request for a repeated app + reference.
- `409` when the dates hit a business closure or the gear's `unavailable` ranges, for example
  "Sony FX6 Camera Kit is unavailable from 2026-12-10 to 2026-12-12 (Booked)." Send the request **before**
  holding the gear in Packer Tools, or Packer Tools' own hold will refuse it.
- The customer isn't emailed by Frilensa; the business is.
- The user turns it into a quote in their Frilensa inbox; then it follows the stages below.

## 5. Status back to Packer Tools (webhooks)

The user adds Packer Tools' endpoint in Frilensa → Settings → Webhooks and pastes the `whsec_…` secret
into Packer Tools. Events:

| Event | When | Body |
| --- | --- | --- |
| `booking_request.created` | A request arrives (any channel) | `{ bookingRequest }` |
| `booking_request.stage_changed` | `new → quoted → quote_accepted → invoiced → part_paid → paid`, or `dismissed` / `cancelled` | `{ previousStage, bookingRequest }` |
| `document.accepted` | A quote made with `source` is accepted | `{ previousStatus, document }` |
| `document.part_paid` | An invoice with `source`, or made from such a quote (deposit or final), is part paid | `{ previousStatus, document }` |
| `document.paid` | Such an invoice is paid in full | `{ previousStatus, document }` |

- `bookingRequest` = `GET /api/v1/booking-requests/{id}`: `stage`, `source`, `eventDate`, `endDate`,
  `items[]` with `gear` (`{ source, externalId }` or `null`), `quote` and `invoices` (with `kind: deposit|invoice`,
  `amountPaid`, `balance`, `onlineUrl`, the Pay now page once sent).
- `document` = `GET /api/v1/documents/{id}` with `source` (the quote's, for invoices made from it) and
  `fromQuoteId` on those invoices. Lines carry `gear`.
- Suggested holds: hold on `quote_accepted` / `document.accepted`, keep through `part_paid` and `paid`,
  release on `dismissed` / `cancelled`.
- Delivery: `POST`, headers `Frilensa-Event`, `Frilensa-Delivery` (dedupe on it), `Frilensa-Timestamp`,
  `Frilensa-Signature: t=<ts>,v1=<hex HMAC-SHA256 of "<ts>.<raw body>">`. Reply `2xx` within 10 s. Retries
  at 1 min, 5 min, 30 min, 2 h, 6 h, 12 h (24 h total). Events can repeat or arrive out of order: act on
  `stage` / `status` and `updatedAt`, not on counts. A daily sweep catches anything missed. Polling
  alternative: `GET /api/v1/booking-requests?since=<ISO>&app=Packer%20Tools`.

## 6. Limits

| What | Limit |
| --- | --- |
| Requests per token or key | 120 a minute (429) |
| Requests per IP | 300 a minute |
| Booking requests per token or key | 500 a day |
| Synced gear | 2,000 items per user; 100 per batch |
| Client registration | 100 an hour per IP |
| Free plan (once paid plans are switched on) | 3 clients, 5 invoices a month, unlimited quotes; Pay now and the client portal included; one currency. Services from gear don't count |

A plan limit is `402 { error, limit: "clients" | "invoices", max, used, monthly, plan, upgrade: { plan, name, max } | null }`.
The message already says what the next plan allows. Paid plans are **not** switched on yet (early access):
no limits apply today.

## 7. What a token can never do

Send or email anything to clients, mark anything paid or record payments, edit or delete existing records,
or see client portal tokens, PINs, payment attachments or raw share tokens. The user sends quotes and
invoices from Frilensa (`appUrl`); clients accept and pay on the document's `onlineUrl` (Pay now).

## Decided differently from the brief

- **One document per app + reference + type**, not per app + reference: a rental can have both a quote and
  a directly created invoice. Deposit and final invoices made from the quote in Frilensa don't copy `source`;
  they're linked by the quote (`fromQuoteId`).
- **Week rate** is a second "(week)" service rather than a week-rate field on one service: it works in
  quotes, the rate card and booking forms without changes there.
- **Without `source`, `POST /api/v1/documents` still answers `200`** (unchanged for existing callers); with
  `source` it's `201` / `200`.
- **Document events** are `document.accepted`, `document.part_paid` and `document.paid` (part paid added so a
  deposit can be shown), and only fire for documents an app made (or invoices made from them).
- **Availability** checks dates against the gear's `unavailable` ranges only; Frilensa doesn't count
  quantities. Packer Tools decides what's free and says so in `unavailable`.
- **`appUrl`** is returned on every document, not only drafts; it opens the document for the signed-in owner.
