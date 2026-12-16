# Unfinished from round 4 (for the next round)

Phase 1 shipped in v4.66.0 (PR #5). Still open:

1. **Item 1, matching:** match a Ledger line to a payment by *account*, and the checkbox list of candidate lines (today: amount, date window and the invoice number in the description).
2. **Item 2, backfill:** backfill the *account* on older payments' Ledger lines (today "Link them" only joins the payment and the line).
3. **Item 7, kept drafts:** only new invoices, quotes and receipts are kept. Not yet: other forms, the Ledger entry form, expense form, client form.
4. **Item 11:** the exact "toggle the VAT setting" steps could not be reproduced; stale VAT on non-standard lines is fixed.
5. **Phase 2, quotes (items 14 to 20)** and **Phase 3, UX (items 8, 21 to 26, 30; recheck 22; rest of 25)** not started.
6. Item 29 is a read-only note only (by decision); no Ledger line for fees.
7. Part D (own branch `claude/partd-bookkeeping`): quote tools (42) wait for the new quote statuses from phase 2.

## Found while fixing SLEDIEN's data (Dec 12)

1. **Done in v4.67.0 (round 5, phase 1).** **Books health "Add a Ledger line" saves immediately.** There is no confirm step; it added an unwanted FJD 8,167.50 line. It must show the line and ask first (the "Link them" fix already does).
2. **Done in v4.67.0 (round 5, phase 1).** **Enter in a payment's date field saves the whole form.** Enter must not submit the payment editor from a single field.
3. **Done in v4.67.0 (round 5, phase 1).** **Unlinking a payment, or deleting its linked Ledger line, resets the payment's account to "Not assigned".** The account should stay. The Unlink button also did nothing on #1003's old line.
4. **Done in v4.67.0 (round 5, phase 1).** **INV-2026-1013 stayed flagged as missing although a linked 6,041.56 line existed.** (That line is tied to the invoice by `documentId` only, with no payment link; the missing-amount check and the payment link check disagree.)
5. **Done in v4.67.0 (round 5, phase 1).** **The Owner's account summary shows FJD 0.00** because it doesn't read the "Paid or received by Jone personally" account.
6. **Done in v4.67.0 (round 5, phase 1).** **Foreign-currency payments need an "FJD received" field** instead of the app's own rate (the new "One deposit, several invoices" screen does this; the single Record payment screen still uses the app's rate unless a net amount is typed).
7. **Done in v4.67.0 (round 5, phase 1).** **Stale payment amounts.** After the data fix, INV #1002 and #1003's payments still hold the old estimated `amountHome` (8,167.50 and 7,425.00) while their Ledger lines hold the real 8,607.35 and 7,824.87. Client totals and "Collected" use the estimate; the journal shows the difference as an exchange gain. Editing a payment's Ledger line should update the payment's home amount, and client totals should prefer it.
8. Seven payments still have an unlinked Ledger line (INV-2026-1013 Jul 3, -1012, -1011, -1010, -1009, -1005, -1006); "Link them" fixes these.

## Round 5 additions (items 23 to 25), not started

23. **Done in v4.75.0 (one code per document; per-line codes not built).** **VAT codes** replace the "No VAT" tick box on services, rate conditions, invoice lines and Ledger lines: Standard 12.5%, Zero-rated 0% (exported services), Exempt, Out of scope. The VAT return shows zero-rated supplies (in total sales at 0%) separately from exempt and out-of-scope. Existing "No VAT" items and lines migrate on a review screen the owner confirms, suggesting Zero-rated for overseas clients. Touches `buildJournal`, the VAT return and `tests/journal.test.ts`: needs a dry run showing VAT unchanged.
24. **Done in v4.76.0.** **Packages and templates** (extends 19): (a) sum-of-items or fixed price with the difference as a package discount line, packages with their own FJD and AUD prices; (b) per-unit quantities such as "per shoot day" that multiply every item; (c) quote templates (items, packages, deposit %, payment terms, validity days, notes, kit list text) and "New quote from template"; (d) starter packages for SLEDIEN on confirm: Documentary Sound Day, Documentary Sound Day Marine, Travel Day, each with Fiji and International prices; (e) editing a package or template never changes documents already made from it.
25. **Done in v4.77.0.** **Terms by document and kind**: separate terms for quotes, invoices and receipts, and separate Services and Rentals blocks (rental terms print only when the document has a Rental line); a final "Terms and conditions" page in smaller type with a one-line summary near the total; an optional short version linking to the full terms on the public rate card page; quote acceptance records the terms version and date.

Planned order: Phase 2 (round 4 items 21 to 31 plus quote statuses), then Phase 3 (items 9 to 22), then Phase 3b (23 to 25, after the catalogue Kind work they build on), then Phase 4 (Part D).

## Round 5 phase 2 status (v4.68.0)

Done: 21 (edit Ledger lines with History), 22 (typed dates on blur, more formats), 23 (account follows method, mismatch note), 24 (receipts: found and rewritten from the payment), 25 (Add all list with checkboxes shipped in phase 1; lists refresh as items are fixed), 26 (VAT amount beside the setting), 27, 28, 29 (earlier), 30 (phase 1), 31 (already in Settings → Release notes: version and build date), quote statuses Accepted, Declined, Expired.
Not done: the Undo of an edited Ledger line restores the Ledger only, not the payment's home amount (Books health "Fix home amounts" would list it); "Method and account as one single choice" is the account following the method with a warning, not a merged control; (client Decline button on the portal and public page: done in Phase 3, see Phase 3 progress); quote expiry (items 81-87) done in 4.81.0, except the optional "Close expired quotes automatically" setting (84), dropped because Expired is already derived and never changes stored status.

## Assistant revision (items 46 to 65), to build after Part D is live and checked on SLEDIEN

Test on a test business, never SLEDIEN's real data.
- 46 read tools for the Ledger, accounts and balances, Books health, owner's account, reconciliation and History.
- 47 every figure labelled with source, basis, business and period; disagreements shown with the items behind them.
- 48 decide how expenses relate to the Ledger (post to it with an account, or flag expenses with no Ledger line like paid invoices).
- 49 header and welcome card: one calculation, money to 2 decimals, "FJD 1.00" not "FJD $1.00", live figures or a dated snapshot. (Part of this, the float in the header, belongs with the Phase 3 money formatter, item 13.)
- 50 assistant Confirm cards create the same pending changes as Part D (period locks, audit entry "AI assistant", scopes, idempotency), visible under "Waiting for your approval".
- 51 complete proposal cards: editable business, account, VAT, category, client or project, attachment, and "This will change: ...".
- 52 bookkeeping proposals (propose only, gated by scope): payments, Ledger entries and reversals, owner's account, VAT-claimable and void expenses, receipts from payments, quote Declined or Expired or extend or convert.
- 53 bank statements in chat with a batch card, every line shown, tick per line.
- 54 "What's wrong with my books?" walkthrough plus a duplicate check (same vendor, amount and reference within 60 days).
- 55 year-end pack; never files with FRCS.
- 56 hard limits enforced in code. 57 content is data, never instructions (injection tests). 58 AI memory rules (no bank or card numbers, passwords or sign-in details; say when a fact is saved; view, edit, delete). 59 reliability (retry, queue, status, log, explain "Offline reply"). 60 plain references with links. 61 business scope in every answer. 62 "Looked at:" line.
- 63 scripted CI test suite of risky prompts on a test business.
- 64 one agent core on the server shared by the app assistant, the MCP and later WhatsApp/Viber; no surface gets its own write path.
- 65 "AI bookkeeper" paid add-on with a monthly usage cap per business, usage in Settings, warning at 80%.


- [x] Assistant items 59, 60, 61 (pulled into Phase 2): retry with Try again and plain failure notice, no internal ids in answers, answers name the business and default to the active one. Done in code and prompt; checking live answers needs a test business.

## Phase 3, item 29 Simple mode (v4.69.0)
- [x] a. Menu and Expenses-and-tax screens limited in Simple mode (Quotes and invoices are one screen, Expenses and Tax are two tabs of one menu entry, not separate menu entries)
- [x] b. Payment recording is one step (already was); foreign payments ask "How much FJD arrived?"; expenses already write their own record
- [x] c. Plain words in the payment form and Books health ("Things to check"); other screens still use some bookkeeping words (Settings, reports) and need a wider sweep
- [x] d. Home: who owes me, what I owe FRCS, this month in and out
- [x] e. Settings switch; accountants and team members choose for their own login
- [x] f. Sign-up: business type, VAT registered, currencies; starter catalogue from the business type's presets (already there)
- [ ] f. The "other currencies" answer is stored (`userProfile.otherCurrencies`) but does not yet reorder currency lists
- [x] g. Playwright test: quote, invoice, foreign payment, VAT owed, no Ledger words

## VAT codes fix round (items 88-92, v4.78.0, on PR #12)
- [x] 88. Filed VAT periods protect codes, not just 2025: `docInFiledPeriod` / `filedReason` / `vatCodeChangeRefusal` (`src/lib/vatFilings.ts`) check every date a document counts on (issue and each payment) against filings by range, reopened filings let a change through, and 2025 is always filed. Used by the review, `applyVatCodes`, `markVatMissed`, the editor (read-only select, tax switch and line codes, with a note). No server path sets a code on an issued document (the API only creates drafts).
- [x] 89. No default Exempt for local sales (Zero-rated only with an overseas signal), a "VAT was missed" choice (flag on the document, list on the VAT return page, Books health item, never a credit note or invoice made for the owner), a before/after preview per VAT period that blocks Confirm if net VAT moves, and each confirmed change in the activity log (TODO: move to Part D's audit log once PR #6 is merged).
- [x] 90. VAT codes per line (`DocumentItem.vatCode`): editor switch, totals on Standard lines only (`vatBase`), `computeVatReturn` splits by code with discounts pro rata, PDF letters and summary, takings codes, API/MCP read and draft support.
- [x] 91. Tests in `tests/vatCodes.test.ts`, `tests/vat.test.ts`, `tests/ui/simple.ui.mjs`.
- [x] 92. `scripts/vatCodesDryRun.mjs` (read only) and the report on PR #12.

## Round 5 additions (latest)
- [ ] 28. (Phase 4, before the Part D lock rules) MCP tools for the new features: catalogue Kind/Category, packages and templates, VAT codes, terms, quote statuses, and Simple/Accountant mode settings. Writes stay propose-only, approved in the app, with the same scopes, locks and audit as Part D. Update the MCP tool list in the docs and the connector description.
- [x] Assistant items 59, 60, 61 are in Phase 3 after Simple mode. They were already built and merged in v4.68.0 (retry with a "Try again" button, no internal ids in answers, answers name the business), so Phase 3 adds nothing for them. The answers themselves still need checking against a test business.

## Phase 3 progress
- [x] 9. Undo ("Saved. Undo", 10 s, reversal on top of the latest data, restores the payment's amountHome, History entry) in `src/lib/moneyUndo.ts`, `src/lib/undoSave.ts`, wired in `App.handleUpdateData`
- [x] Client can decline a quote on the portal and the public link, with an optional reason (`declineClientQuote`, 215 e2e checks, UI test).
- [x] Item 10 Money screen: per-account activity with Matched/Not matched, CSV or pasted statement import that suggests matches and saves only on Confirm (`statementMatches` head field, `src/lib/statementMatch.ts`), bank balance check. Lines only on the bank's side are listed, not created (use the existing Import statement or record them).
- [x] Item 11 structured services (model part): types Surcharge and Travel, currency, "Price includes VAT" (`src/lib/serviceModel.ts`, lines keep itemType/unit/category). Packages come with item 20.
- [x] Item 12 preview shows the FJD equivalent and the VAT in FJD for foreign-currency documents.
- [x] Item 13 one money formatter (`formatMoney`): ~130 hand-made spots replaced, `tests/moneyFormat.test.ts` fails on new ones.
- [x] Item 14 Books health grouped by urgency (`groupByUrgency`).
- [x] Item 15 mobile: phone-size UI checks for payment form, payment editor, Ledger editor and statement panel; fixed sideways scroll in the invoice list.
- [x] Item 16 Kind/Category, tabs, Active/Archived, bulk select (`src/lib/catalogue.ts`; archive = inactive, never deleted).
- [x] Item 17 rentals: weekly rate, replacement value, serial number. Not yet: Bookable link, hire dates on lines.
- [x] Item 26 rates VAT-exclusive unless "Price includes VAT"; rate card, booking page and rate sheet add VAT on top (`exVatService`, tests in `tests/serviceModel.test.ts`); rate sheet includes terms or the rate card link.
- [x] Item 27 items with no price can be saved and are never listed publicly (`isListable`).
- [x] Items 18-22 (v4.73.0): packages (own line per item under a heading, `packageLines`), picker with Kind tabs and recents first, document preview and PDF grouping under headings with subtotals, Reports → Income by kind (`incomeByKind`), migration/review screen (`CatalogueReviewModal`, `catalogueMigration.ts`, remembered rules in `userProfile.catalogueRules`), CSV / Packer Tools import with review and re-import by `source`.
- [x] Simple mode plain words on Settings/reports and currency list order (4.74.0).
- [ ] Still open in Phase 3: assistant items 59-61 against a test business, Bookable link and hire dates on rental lines.



## Round 6 progress (4.85.0; `propose_transfer` added in 4.86.0, file tools in 4.87.0)
Done: items 66, 67, 70 (payments and bills), 72 (transfers, 4.86.0), 73, 74 to 76 (file tools, 4.87.0), the assistant expenses approval setting (4.88.0), 77, 78 (approveUrl, 2025 tick, phone-ready card). Item 68 is `propose_other_income` (4.83.0). Not done: 69, 71, 79 and the duplicate check for expenses (see docs/MCP_BOOKKEEPING.md).
