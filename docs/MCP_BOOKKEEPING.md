# Letting an agent keep the books: design (Part D)

Status: built (see the table below for what each tool does today). The security notes are in `CLAUDE.md` and `docs/API.md`.

## Principles

1. An agent **proposes**, a person **approves**. Bookkeeping writes from the MCP never change the books by themselves.
2. Nothing posted is ever deleted. Corrections are voids or reversing entries; the original stays visible.
3. Closed years stay closed, for the app and for agents alike.
4. Everything that changes is recorded: who, when, before, after.
5. An agent can never email a client, pay money out or file with FRCS.

## Pieces

### 1. Scopes (rule 37)
`ApiScope` becomes `read | draft | bookkeeping | payments`.

| Scope | Personal key | OAuth token |
| --- | --- | --- |
| read | yes | yes |
| draft | yes | yes |
| bookkeeping | yes | **yes, but only to create pending changes** |
| payments | yes | **never** |

- The owner chooses scopes per key (Settings → API keys) and can revoke it. The OAuth consent screen offers "Read, drafts and propose bookkeeping changes".
- `confirm_pending_change` (post a pending change by id) works for **personal keys with `bookkeeping` only**. OAuth tokens cannot call it for now; their changes wait in the app.

### 2. Pending changes (rule 34)
- Server-only collection `pending_changes/{id}`: `uid`, `businessId`, `tool`, `args` (cleaned), `before`, `after`, `effects` (the totals it will move: income, VAT, a payment's invoice, an account balance), `status` (`pending | approved | rejected | expired | failed`), `createdBy` (`{ kind: 'user' | 'key' | 'oauth', id, name }`), `idempotencyKey`, `createdAt`, `decidedAt`, `decidedBy`.
- A write tool validates, **computes the result on a copy of the workspace** (with the same pure functions the app uses: `recordPayment`, `linkPaymentToLedger`, …), stores before/after and effects, and returns the pending change id. It never writes the workspace.
- Approval: Home and Finance show "Waiting for your approval" (count badge) with each change's before/after and the totals it moves, with **Approve** and **Reject**. Approving re-runs the change on the live workspace inside a transaction (`updateWorkspace`) and fails cleanly if the books moved underneath it (the same invoice paid meanwhile, a period locked since).
- Pending changes expire after 14 days. They are included in account deletion and kept out of the data export.

### 3. Period locks (rule 35)
- `workspace head.periodLocks: { businessId?: string; through: 'YYYY-MM-DD' | 'YYYY-MM' ; note?: string; lockedAt; lockedBy }[]`. Only the owner sets them (Settings → Books → Lock a period). A lock covers every date up to and including `through` for the business.
- One pure `isLocked(data, businessId, date)` is used by every write tool, by the approval step, and by the app's own editors (they say why a date is refused).
- **Firestore rules** (user decision): the owner's writes to `consultants/{uid}` and its item records are refused when the write adds, changes or removes a record dated in a locked period. Rules can compare the old and new record's date against the locks on the head, so a stale browser or a modified client cannot edit locked years. Limits to build around: rules cannot loop over lists, so the check runs per record (each record is its own document: `transactions`, `documents`, …); `expenses` and other head-array lists are enforced per write on the head by comparing array diffs is not possible in rules, so those lists are moved behind the same per-record rule or kept read-only in locked years by the server (`readWorkspace`/`updateWorkspace`) and the app (`db.ts`). The build starts with the split lists (`SPLIT_LISTS`) and reports exactly which head lists remain app/server-enforced before turning the lock on. `npm run test:rules` gets a test per list.
- Locking 2025 for SLEDIEN is a setting the owner switches on in the app after the release; it is **not** done in code or data from here.

### 4. Audit log (rule 36)
- Server-only `audit_log/{uid}/{id}` (or a split list): `at`, `actor` (`user` with name/email, or `key`/`oauth` with the key's name), `tool`, `pendingChangeId`, `entity` (`document | payment | transaction | …` and id), `before`, `after`, `reason`.
- Written by the approval step (never by the agent directly) and by the app's own edits that already keep history. Shown in History; readable read-only over the MCP (`list_audit_log`). Included in account deletion.

### 5. Idempotency (rule 38)
Every write tool takes `idempotencyKey` (required). The first call stores `{ uid, key } → pendingChangeId` on the pending change; a retry returns the same pending change and, once posted, the same result. Posting uses the key again so a retried confirm never records a payment or line twice.

### 6. Never through the MCP (rule 39)
No tool sends email or messages, pays out money, or files with FRCS. `record_invoice_payment` keeps its current rules and personal-key-only `payments` scope; the new payment tools are *proposals* (bookkeeping scope) except that recording a payment itself still needs `payments`.

### 7. Voids, not deletes (rule 33)
`void_document`, `void_payment` and `reverse_ledger_line` create the opposite entry or mark the record voided, keep the original visible, and link the two. Drafts can still be deleted. Hard delete tools are not added.

## Tools, in build order

| # | Tool(s) | Scope | Notes |
| --- | --- | --- | --- |
| 0 | `list_pending_changes`, `get_pending_change`, `reject_pending_change`, `confirm_pending_change` (personal keys only), `list_audit_log`, `get_period_locks` | read / bookkeeping | the plumbing everything else uses |
| 40 | `import_bank_statement` (BSP CSV), `list_statement_lines`, `suggest_matches`, `propose_match`, `get_reconciliation` | bookkeeping | reuses `bankStatementParser`; per-account reconciliation status |
| 41 | `propose_payment`, `propose_payment_split`, `propose_payment_edit`, `propose_link_payment_to_ledger`, `propose_receipt_from_payment` | bookkeeping (recording itself stays `payments`) | receipts are generated from the payment so they match |
| 42 | `propose_quote_status`, `propose_convert_quote` | bookkeeping | needs the new quote statuses (Phase 2) |
| 43 | `propose_ledger_edit`, `propose_ledger_reversal` | bookkeeping | date, amount, category, account, VAT, description |
| 44 | `propose_owner_entry` | bookkeeping | money put in, repayments, drawings, costs paid personally |
| 95 | `propose_expense_paid_by` | bookkeeping | sets `paidBy: owner` on up to 200 personal-card expenses dated 2026 or later; leaves out any already in the Ledger as their own line; shows the owner's account, money in, expenses and VAT before and after; refused for 2025 and locked periods |
| 86 | `propose_quote_status` | bookkeeping | declines or cancels a quote, or sends it again with a new valid-until date (`status: sent`, `validUntil`); quotes only, not accepted or converted, not issued before 2026, locked periods refused; nothing is emailed; the approver sees the before and after |
| 96-98 | `propose_services` | bookkeeping | adds up to 50 rate card items; refuses a name already in the same category (names the existing item, offers an edit with `serviceId` + `expectedRate`); the approve screen is a table grouped by category where rows can be unticked and prices changed |
| 100-102 | `propose_other_income` | bookkeeping | records reimbursements and other income (not sales): a Ledger entry per line, no VAT, off the VAT return sales, listed on the receipt; duplicates and 2025 refused |
| 103-106 | `propose_edits` | bookkeeping | batch of up to 200 edits or deletes (expenses, clients, draft quotes/invoices); each field carries `expected` and `value`; stale values, 2025, filed VAT periods, locked periods, sent/paid/void documents and linked expenses refused; approve screen shows before/after per field and the batch totals; history kept on each record |
| 66 | `propose_payment` | bookkeeping | payment on a sent invoice into `accountId`; `fjdReceived` for foreign invoices; `linkTransactionId`; receipt saved, never sent; duplicates and overpayments refused |
| 67 | `propose_deposit` | bookkeeping | one deposit paying 2+ invoices at the bank's actual rate (the app's "One deposit, several invoices") |
| 73 | `propose_bill_payment` | bookkeeping | a payment already made on a supplier bill; balance before and after |
| 72 | `propose_transfer` | bookkeeping | money moved between two of the owner's own business accounts (fromAccountId, toAccountId, amount, date): two linked Ledger lines (`transferId`), never income, a cost or VAT; only the two balances move. Refuses the same account, the owner's own account, archived or other-business accounts; duplicate check (same accounts and amount within 3 days); 2025 warning and tick |
| 74 | `upload_file` | draft | keeps a receipt or photo (same types, 8 MB limit and code as `POST /api/files`); `status: unattached`, same file again returns the same id, removed after 14 days if never attached, at most 50 waiting; server-only, never on a client's document |
| 75 | `propose_attach_file` | bookkeeping | attach an uploaded file to an expense or bill (`receiptFile`; a replaced receipt stays in the record's history), an invoice's proof of payment, or a Ledger line (`paymentAttachments`); the card shows the file; `receiptFileId` on `add_expense` and `propose_payment` |
| 76 | `get_file`, `missingReceipt` | read | a file's status and what it is on (never its contents); `list_expenses` with `missingReceipt: true` |
| 77 | `list_accounts`, `list_ledger`, `get_owner_account` | read | accounts and balances, Ledger lines with filters, the owner's account; each names the business |
| 78 | `approveUrl` | all propose tools | opens the pending change on Home |

Expenses added by assistants (4.88.0): Settings → API and AI assistants has "Ask me before an assistant adds an expense" (`userProfile.assistantExpenses`, off by default). When on, `add_expense` over the API or MCP (never the in-app assistant, which you already confirm) makes a pending change (`expense_add`, the same record) instead of writing it.

Not built yet (round 6): `createdVia` on created records, and the `record_invoice_payment` account, home-currency and lock checks (items 69, 71, 72, 74 to 76, 79).
| 45 | `get_books_health` | read | each finding with the tool call that would fix it |

## Order of work
1. Plumbing: scopes, `pending_changes`, approval list in the app, audit log, idempotency, voids.
2. Period locks (server + app + rules + `test:rules`).
3. Tools 40 to 45 in order, each with tests and `docs/API.md` entries.
4. Update `CLAUDE.md` security notes, `docs/API.md`, due-diligence docs (new collections: `pending_changes`, `audit_log`).

## Tests
Unit tests per pure function; server tests per tool for: scope refusal, OAuth cannot confirm, idempotent retry, locked period refusal, before/after contents, "books moved underneath" failure; rules tests for locked periods.

Created via (4.89.0): when a pending change is approved, every record it creates (a payment, receipt, expense, Ledger line, transfer leg, attachment) carries `createdVia: { kind: "oauth" | "key" | "user", name, pendingChangeId, approvedBy, approvedAt }`, stamped on the server by `stampCreatedVia` (`src/lib/createdVia.ts`) inside the same write. It is shown on Ledger lines, expenses and the payments list as "Added by Claude, approved by you, 12 Dec 2026 6:40 PM" and is part of the data export. It is never changed by later edits, and records you add yourself have none.

### Access and tool list (4.97.0)
- "Propose changes to the books" is the `bookkeeping` scope. The OAuth consent screen always offers it (off unless chosen, even when the app asked for no scopes, as Claude and ChatGPT do); a personal key gets it from "Read, drafts and propose changes to the books". It is separate from `payments`, which lets a personal key write a payment straight in with `record_invoice_payment` and which OAuth never gets.
- Every `propose_*` tool, `propose_edit`, `propose_void`, `reject_pending_change` and `record_invoice_payment` is listed for every connection. Without the permission a call returns a 403 that names it and where to turn it on ("Settings, API keys and AI assistants"; for OAuth: disconnect, connect again and tick it). Approval stays in the app (or `confirm_pending_change` for a personal key with the permission); there is no approve tool for OAuth.
- `propose_owner_entry` `type`: `owner_funding`, `repayment_to_owner` (refused above what the business owes the owner), `advance_to_owner` (stored as a repayment line with category "Owner Advance"; the owner's account can go below zero) or `drawings`, with `bankReference` and a duplicate check (same account, amount, direction, date within 3 days, and any identical change already waiting). None of them is income or an expense.
- `propose_edit` / `propose_void` (`target`: `ledger_line` or `payment`) route to `ledger_edit` / `payment_edit` and `ledger_reversal` / `payment_void`.
- There is no manual journal entry tool: the journal is derived from the records (`buildJournal`), so there is nothing to post by hand.
