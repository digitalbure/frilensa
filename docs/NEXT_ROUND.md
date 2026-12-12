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

23. **VAT codes** replace the "No VAT" tick box on services, rate conditions, invoice lines and Ledger lines: Standard 12.5%, Zero-rated 0% (exported services), Exempt, Out of scope. The VAT return shows zero-rated supplies (in total sales at 0%) separately from exempt and out-of-scope. Existing "No VAT" items and lines migrate on a review screen the owner confirms, suggesting Zero-rated for overseas clients. Touches `buildJournal`, the VAT return and `tests/journal.test.ts`: needs a dry run showing VAT unchanged.
24. **Packages and templates** (extends 19): (a) sum-of-items or fixed price with the difference as a package discount line, packages with their own FJD and AUD prices; (b) per-unit quantities such as "per shoot day" that multiply every item; (c) quote templates (items, packages, deposit %, payment terms, validity days, notes, kit list text) and "New quote from template"; (d) starter packages for SLEDIEN on confirm: Documentary Sound Day, Documentary Sound Day Marine, Travel Day, each with Fiji and International prices; (e) editing a package or template never changes documents already made from it.
25. **Terms by document and kind**: separate terms for quotes, invoices and receipts, and separate Services and Rentals blocks (rental terms print only when the document has a Rental line); a final "Terms and conditions" page in smaller type with a one-line summary near the total; an optional short version linking to the full terms on the public rate card page; quote acceptance records the terms version and date.

Planned order: Phase 2 (round 4 items 21 to 31 plus quote statuses), then Phase 3 (items 9 to 22), then Phase 3b (23 to 25, after the catalogue Kind work they build on), then Phase 4 (Part D).
