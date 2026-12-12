# Unfinished from round 4 (for the next round)

Phase 1 shipped in v4.66.0 (PR #5). Still open:

1. **Item 1, matching:** match a Ledger line to a payment by *account*, and the checkbox list of candidate lines (today: amount, date window and the invoice number in the description).
2. **Item 2, backfill:** backfill the *account* on older payments' Ledger lines (today "Link them" only joins the payment and the line).
3. **Item 7, kept drafts:** only new invoices, quotes and receipts are kept. Not yet: other forms, the Ledger entry form, expense form, client form.
4. **Item 11:** the exact "toggle the VAT setting" steps could not be reproduced; stale VAT on non-standard lines is fixed.
5. **Phase 2, quotes (items 14 to 20)** and **Phase 3, UX (items 8, 21 to 26, 30; recheck 22; rest of 25)** not started.
6. Item 29 is a read-only note only (by decision); no Ledger line for fees.
7. Part D (own branch `claude/partd-bookkeeping`): quote tools (42) wait for the new quote statuses from phase 2.
