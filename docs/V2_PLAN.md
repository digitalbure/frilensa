# Frilensa v2: plan for sections 0 to 3

Status: **plan only, nothing here is built.** Written against the code as of v4.62 plus the "small slice" now on branch
`claude/inspiring-pascal-9v1i23` (part payments, one-count income, quotes can't be paid, record-payment API tool,
VAT treatment on ledger lines, owner-paid expenses, business-use %).

Nothing below touches live books until the owner has seen a dry-run report and approved it. Claude Code (in a
cloud session) cannot reach production Firestore, so every step that needs live data is run by the owner or from
an authenticated shell, with the output pasted back for review.

## What the code already gives us (so we don't rebuild it)

- **The journal is already derived.** `buildJournal` (`src/lib/journal.ts`) builds a balanced double-entry journal from
  every record; balances and accountant reports come only from it. That is the "one cash book": we don't need a new
  stored transactions table, we need to make everything else read from it.
- **Payments are now per-payment** (`CRMDocument.payments`, `receivedIncome()`), so partial payments and VAT by
  payment date exist. The migration for them runs at load in the browser (`normalizeWorkspace`), idempotent.
- **Several parallel calculators still exist**: `calculateBusinessFinancialStats` (dashboard), `ProfitLossOverview`
  `pnlStats`, `BookkeepingView` totals, `computeVatReturn`, the journal and `exports.ts`. Section 3 collapses them.
- Workspace writes on the server go through `server/workspace.ts` only; there is an `activityLogs` list (capped at
  500, not an audit trail) and `updatedAt` per document.

## Section 0: Safety rules (build first, before any migration)

| Rule | How we meet it |
| --- | --- |
| Backup production and prove restore | Owner runs a Firestore export to `gs://frilensa-f530d-backups/` (command in the handover) **before each live step**. Restore rehearsal: import into a scratch project/database, open it in staging, compare totals. Also back up Cloud Storage (receipts) with `gsutil rsync`. Nothing deploys until the export folder exists. |
| Staging copy | A second Firebase project (or a named Firestore database in the same project) plus a second Cloud Run service, loaded from the export. Deploy script gets `STAGING=1`. All migrations and new behaviour are exercised there first. |
| Dry run before any migration | Each migration is a pure function `plan(data) -> { changes[], needsReview[], before{totals}, after{totals} }` with **no writes**. A script runs it over every workspace and prints, per business: count of records touched, totals before and after (income, VAT, expenses, receivables, cash per account), and a "needs review" list. Owner approves the report; only then is `apply` run. |
| Never delete, renumber or lose ids | Migrations only add fields or link records. Anything unmappable gets `needsReview` (as the quote migration already does) and stays as it was. Invoice numbers are never touched. |
| Auto-rollback on any difference | `apply` recomputes the figures from the migrated data and compares with the `after` the dry run promised; any difference aborts that workspace before commit (the write is one transaction per workspace, or one batch with the snapshot stored first). |
| Rollback per migration | Each migration stores a snapshot of the exact fields it changed (`migrations/{id}/{uid}` server-only: before-values, applied-at, version) and has a tested `undo`. Rollback test: apply, undo, deep-equal to the original on fixtures. |
| Feature flags per business | `business.flags` (server-enforced where it matters, like `moduleGate`): `figuresV2`, `vatLinesV2`, `periodLocks`… A new behaviour is off until switched on for that business; switching it on is reversible. |
| Audit log | New server-only `audit_log/{uid}/{id}`: who (uid, or API key name), what (kind, record id), when, before/after of the changed fields. Written inside the same transaction as the change by a helper in `server/workspace.ts`; browser writes (which go straight to Firestore today) are covered by a thin server route for the sensitive kinds (see below). Kept in account export, removed in account deletion (`OWNED`). |
| Locked periods | `business.lockedThrough` date. Server refuses writes dated on or before it (API, MCP, jobs); the app greys them out. A migration may never change a total inside a locked period: the dry run fails if it would (the "after" comparison is made per period). |

Decision needed from the owner: **how are browser edits audited?** Today the browser writes workspace records directly
to Firestore under rules. Options: (a) route money-record writes through the server (bigger change, real audit and
lock enforcement), or (b) keep browser writes and enforce locks in `firestore.rules` plus a daily job that diffs and
logs. Recommendation: (a) for money records only (documents, payments, expenses, transactions, bank accounts),
introduced behind a flag, because locked periods and an audit trail are not trustworthy otherwise.

## Section 1: Reliability

Unknown until we see real symptoms; the plan is to measure first.

1. **Request ids and logging.** Middleware sets `X-Request-Id` (accept a client one), puts it in every log line and in
   error JSON; the app shows it in the "something went wrong" message so a report can be matched to a log entry.
2. **Find the 502s.** Pull Cloud Run logs for 502/503 (owner runs `gcloud logging read` or sends the Logs Explorer
   export): usual causes are cold starts, request timeouts, memory (large workspaces loaded whole), and unhandled
   rejections killing the instance. Fix by cause: min instances ≥ 1, higher memory/timeout for export/AI routes,
   `process.on('unhandledRejection')` that logs and keeps serving, and reading only needed lists
   (`readWorkspaceLists`) on hot routes.
3. **Idempotent writes.** Server write routes accept an `Idempotency-Key`; the key and the response are stored
   (`idempotency/{uid}_{key}`, TTL 48 h) so a retried request returns the first result. The record-payment tool already
   does this per payment; we generalise the pattern to documents, expenses, payments from the app, and bank imports.
4. **Client retries.** The app retries only idempotent calls, with backoff, and shows one clear message otherwise.
5. **Load test** scenario added to `tests/load.local.mjs` for each hot route we change.

## Section 2: The cash book and one set of figures

**Goal:** a figure appears once, is computed in one place, and every screen, export and API reads it from there.

Design (no new stored data in the first step):

- `src/lib/figures.ts` (pure, tested): `figuresFor(data, { businessId, from, to, basis })` returns one object:
  income (by payment date), invoiced, receivables, expenses (business share), VAT output/input/net by VAT treatment
  per line, owner's account, cash per account, drawings, profit. It is built **from `buildJournal` plus the VAT return
  function**, not beside them: income, expenses and cash are journal sums; the VAT return stays the one VAT calculator
  and the journal's VAT account is checked equal to it in a test.
- `server/figures.ts`: `GET /api/figures?...` (and the API/MCP `get_summary`/`get_vat_return`) call the same function
  over `readWorkspaceLists(uid, [documents, expenses, transactions, businesses])`. The app calls the server for the
  reports screens and Home totals once the flag is on; until then it uses the same function locally so the two always match.
- **Retire the parallel calculators**: `calculateBusinessFinancialStats`, `pnlStats` in `ProfitLossOverview` and
  `BookkeepingView`, `exports.ts` income/expense sums. Each is replaced by a call to `figuresFor`, one screen at a
  time, with a test that old and new agree on fixture books before the old code is deleted (the dashboard-vs-VAT-return
  test in `tests/partialPayments.test.ts` is the model).
- **Cash book = the journal's cash accounts.** A "Cash book" view lists journal lines for the cash accounts with a
  running balance, each line linking to its source record. No second copy of payments or transactions.
- **Where `transactions` still matter:** they remain the user-visible ledger for hand-entered lines, bank-statement
  lines and payment legs; they stay as records, the journal reads them. We do not merge `expenses` into
  `transactions`: the mirror transactions the app writes for expenses (same id) are a known source of double counting,
  so step one is a guard (the journal and figures skip any transaction whose id is an expense id — already true in
  `buildJournal`), step two is stopping the app from writing the mirror at all (migration removes nothing; it just
  marks mirrors `mirror: true` and the readers ignore them).
- **Acceptance test:** one fixture workspace with part payments, a zero-rated line, an owner-paid half-business expense,
  a foreign-currency expense and a bill. The dashboard, P&L, VAT return, accountant reports, CSV export and API summary
  must all produce the same income, expenses, VAT and cash numbers, asserted in one test.

Migration for section 2 is read-only (nothing stored changes) until the mirror-marking step; the dry run just prints,
per business, the old dashboard numbers next to the new `figuresFor` numbers, so the owner sees every difference and
we explain each one (typically: a double count that is now removed) before the flag is switched on.

## Section 3: VAT and part payments (extends what is already built)

Already built: payments with their own dates and receipts, VAT by payment date, zero-rated/exempt/out-of-scope on
ledger lines. Remaining for v2:

1. **VAT treatment per document line** (invoices, quotes, expenses): `vatTreatment` on each item
   (standard / zero-rated / exempt / out of scope) instead of one VAT rate per document. `lineTotals` computes VAT per
   line; the VAT return buckets sales by treatment (it already has `standardRated` and `zeroRatedOrExempt`; split
   them into four). Legacy documents with one rate map to all-standard (or all-zero if `vatRate` is 0): a pure,
   idempotent mapping, with a dry run showing any document whose recomputed total differs by even a cent (those stay
   as they are and are flagged).
2. **Part payment VAT split.** Today a payment's VAT share is `amount/total` of the invoice VAT. With mixed-rate
   lines the share must be taken per treatment bucket in proportion; the same proportion is used by the receipt, the
   journal and the VAT return (one function, `vatShareOfPayment`).
3. **Credit notes and over/under payments** follow the same per-line rules; a "remove payment" (soft delete with
   audit entry, never a hard delete) replaces the missing feature noted in the last handover.
4. **Tests**: golden cases for a mixed invoice (standard + zero-rated lines) paid in three parts across two VAT
   periods, checked against the VAT return in each period and against the journal's VAT account.

## Order of work and approvals

| Step | What | Needs from the owner |
| --- | --- | --- |
| A | Export backup + restore rehearsal; staging project | Run the export; create/approve the staging project |
| B | Request ids, 502 diagnosis and fixes (Section 1) | Paste Cloud Run error logs |
| C | `figuresFor` + dry-run comparison report (read-only) | Review the old-vs-new report per business |
| D | Switch screens to `figuresFor` behind `figuresV2`, retire old calculators | Approve per business |
| E | Per-line VAT treatment + part-payment VAT split behind `vatLinesV2` | Approve the dry-run report of recomputed documents |
| F | Audit log, server-side money writes, period locks | Decision on browser-write option (a) or (b) |

Sections 4 to 6 (owner/loan transaction types beyond the owner's account now built, categories, bank statement
reconcile, books health, UI restructure, MCP scopes and tools) are not planned here.

## Open questions

1. Is a second Firebase project acceptable for staging (cost: a second Cloud Run service and a Firestore database), or
   should staging be a named database inside `frilensa-f530d`?
2. Browser-write auditing: option (a) server for money records, or (b) rules plus a daily diff job?
3. Which businesses besides your own are on live books today, and may their (anonymised) exports be used as fixtures?
