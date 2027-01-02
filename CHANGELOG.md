# Changelog

All notable changes to Frilensa are recorded here. This file is the single source of release notes: the **Settings → App Version & Release Notes** panel renders it, so write entries for users as well as developers.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/):

| Bump | When | Examples |
| --- | --- | --- |
| **Major** (`X.0.0`) | Changes that need action from users or the operator, or that break existing data, links or integrations | New security model, a data migration, a required env var, removing a feature |
| **Minor** (`x.Y.0`) | New features or noticeable improvements that are backwards compatible | A new screen, a new report, a new payment method |
| **Patch** (`x.y.Z`) | Bug fixes, copy and styling fixes, dependency updates, no new behaviour | Fixing a calculation, a broken button, a typo |

**How to release**
1. Add changes under `## [Unreleased]` as you work, grouped as Added / Changed / Fixed / Removed / Security.

2. When deploying, rename `[Unreleased]` to the new version and today's date, and add a fresh empty `[Unreleased]` above it.
3. Set the same version in `package.json` (`npm version <major|minor|patch> --no-git-tag-version`).
4. Commit as `Release vX.Y.Z`, tag it `vX.Y.Z`, and deploy. `GET /api/health` reports the live version.

## [Unreleased]

## [4.112.0] - 2027-01-16

### Added
- ChatGPT can now make the pictures for marketing posts, alongside Gemini. Switch it on under Marketing → AI (it needs its key on the server); each post asks for the size that fits its channel, at medium quality, and the picture goes through the same approval as before. If one picture service fails, the next one that is switched on tries.
- The ChatGPT writing and picture models now come filled in (with an estimated cost per job and their prices), so switching it on is the only step. You can still change any of them on that screen.

## [4.111.0] - 2027-01-15

### Changed
- "+ Logo" on a marketing picture now saves the copy with your logo as a new picture of the same post, instead of only downloading it. Approve it like any picture, then download it or schedule it with a post, so the logo version can be the one that goes out. It costs nothing, and the original picture is not changed. A post still holds up to four pictures, copies included.

## [4.110.0] - 2027-01-14

### Added
- Put your logo on a marketing picture: under a campaign's Pictures, choose one of your PNG logos and a corner, then press "+ Logo" on any picture to download a copy with the logo on it. The logo is sized to about a sixth of the picture's width and kept clear of the edges. The picture you approved is not changed, so posts still go out with the picture as approved.

## [4.109.0] - 2027-01-13

### Added
- A second writing service for marketing posts. Under Marketing → AI you can switch on a ChatGPT-style writing service, type its model name (for example "Astra 6.3 light") and a cost per job, and it then writes campaign drafts and post ideas the same way Claude does. Nothing about the model is built in, so a new or renamed model is a setting, not an update.
- If the first writing service fails, the job moves on to the next one that is switched on and within your limits, and both attempts show in the job record.
- Each writing service can have its own model name and cost per job on that screen; only what you change is saved.

### Changed
- A writing service is only used once the server has its key and the model has a price in AI usage, so its spend is always counted toward your monthly limit. The screen says which of the two is missing.
- Post ideas from the news search still use Claude only, and say so if Claude is switched off.

## [4.108.0] - 2027-01-12

### Added
- Scheduled Facebook posts can now carry one of their own approved pictures: when scheduling a post, choose from its approved pictures instead of typing a picture address. The picture goes up as the photo itself, and the post is held, with the reason shown, if the picture was marked not used, approved again or deleted after scheduling.

## [4.107.0] - 2027-01-11

### Added
- Pictures for marketing posts: press "Make a picture" on any post of a campaign to get an image from that post's own picture brief, in your brand colours with a calm corner left for the logo. Look it over, then approve it, mark it not used, download it or delete it. Pictures never contain words, logos or faces, so you add those yourself. Each picture counts towards the per-job and monthly spending limits, and picture making stays off until you switch it on.

## [4.106.0] - 2027-01-10

### Added
- Spending limits for the marketing tools: choose which writing, image, voice and video services may be used, set a limit for one job and for each month, and see this month's estimated spend and a record of recent jobs. A job stops before it starts if the service is switched off or a limit would be passed.

## [4.105.0] - 2027-01-09

### Changed
- The Marketing Brain now has its routing and spending rules for AI providers written and tested (writing, images, voice and video, with a limit per job and per month, fallback to another switched-on provider, and a record of what was used that never keeps what was asked or made). Nothing changes on screen yet.

## [4.104.0] - 2027-01-08

### Added
- A look-only demo workspace for presentations and testing: a made-up design studio with clients, quotes, invoices, payments and expenses that anyone can explore without changing, sending or paying anything. It is never counted as a customer, and can be refreshed with today's dates.

## [4.103.0] - 2027-01-07

### Changed
- The Marketing Brain now has a written contract for the app it is plugged into (brand kit, results, storage, channels), with checks that the kit holds no stray email addresses. Frilensa is the first app to use it. Nothing changes on screen.

## [4.102.0] - 2027-01-06

### Added
- Marketing → Campaigns can now be organised: folders (with sub-folders), a working status (idea, planned, in progress, live, done), tags, search and filters by folder, status, channel and tag.
- Archiving campaigns. An archived campaign moves to the Archive, can be restored at any time, and can't be archived while a post is still scheduled.
- "Use as template" makes a new campaign from an earlier plan with a new start date.
- Bulk changes on up to 50 campaigns at once: move to a folder, set the status, add a tag, archive or restore.

## [4.101.0] - 2027-01-05

### Added
- Embed key for your website's booking button. On a paid plan, Settings → Booking page makes a key that belongs to your account alone. The code you paste on your website carries it, and the button works only while the key is yours, your plan includes it and the website is on your list. You can make a new key (the old one stops) or turn it off at any time, and downgrading a plan stops the button straight away.

### Changed
- Booking pages claimed before 10 January 2027 still work without a key, as before.

## [4.100.0] - 2027-01-04

### Added
- Showing your booking page on your own website (the "Book now" button) is now a paid plan feature. On a paid plan you list the websites that may show it and get the code with your own button label and colour; other websites can't show your page. Admins can switch it per plan in Admin → Plans.
- Booking pages you claimed before 10 January 2027 keep working on any website, whatever your plan, and you can choose your websites at any time by upgrading. The page's own link works for everyone.

### Changed
- The invoice, quote and receipt preview on a phone is simpler: the status and amount you're owed sit at the top, there is one main action that fits where the document is (Record payment for a sent invoice, Email for a draft or quote, PDF once paid), and everything else (email, PDF, client portal, reminder, share, print, delete) is under "More". The proof-of-payment buttons no longer get cut off.

## [4.99.1] - 2027-01-04

### Changed
- The Marketing Brain's planning and checking logic now lives in its own module inside the app, so it can be reused for other platforms. Nothing changes on screen: campaigns, ideas, drafts and checks behave exactly as before.

## [4.99.0] - 2027-01-03

### Added
- Marketing → Brand kit → Features: choose which features may be promoted. Every done feature in the feature list is shown with a default, you tick what to promote, write it in plain words customers would use, and set its audiences, tags, the smallest plan that includes it and which ones are "core" (they win ties). Internal, admin-only and security features (sign-in methods, auto-logout, sign-up control and invite codes, Admin screens, API keys, anything worded with file names or environment variables) are held back until you say otherwise, and features added since your last review are highlighted.
- New campaign and Edit campaign details: "Features to show" lets you choose the features a campaign draws on. Left empty, the planner picks the features that fit the campaign.
- Ideas keep the features they suggest, and "Plan campaign" carries them into the campaign. The audience is shown on every idea and the new campaign form asks you to confirm it.

### Changed
- Campaigns now show features that fit the campaign and its audience instead of the first items on the feature list. The planner ranks promoted features by the words in the campaign's name, notes, offer and idea, the audience, and tags that suit each kind of post (made for here, see it work, quick how-to, proof). It does not repeat a feature until the set that fits is used, and never gives one feature to two posts on the same day.
- The "ask" post is about a plan: it names a plan that includes its feature, and while paid plans are switched off it invites people to Free Starter and the brand kit, the prompts and the checks say not to mention paid plans or prices.
- Ideas are told to choose the audience whose problem the idea is about and to say why. If an idea is about a trade or group its audience doesn't speak to (for example kava farmers for "Freelancers and creatives"), it is flagged "Check the audience".
- Posts whose feature changed because of this keep any hand edit, and the "copy is older than its idea" notice now also shows on the post list, for any post whose written copy was made for a different feature.
- Release announcements use only customer-facing highlights.

### Fixed
- A 2-week sign-ups campaign no longer gets sign-in, auto-logout, sign-up control, invite codes or the workspace switcher as its features, and internal wording (file names, environment variables, rules files, Admin screens) can no longer reach a customer post: the draft and concept checks flag it, along with any feature that isn't promoted and any plan mismatch.

## [4.98.0] - 2027-01-02

### Added
- Marketing → Brand kit → Assets: keep the full logo pack in one place (horizontal and stacked logos, mark, wordmark, app icon, profile picture), with SVG, PNG, PDF and EPS for each version, plus logo reveal videos and any other brand files. Logos are checked and cleaned when you upload them, and Claude's prompts now name the right logo file for each post.
- Marketing → Brand kit → Playbook: write your marketing playbook (channels, compliance, growth and ROI, image prompts, your own sections) or import an existing skill zip after previewing it. Claude's drafts, ideas and concept improvements now follow it, and the brand kit still wins on features, plans and prices. Earlier versions can be restored.
- Download skill: one button builds an always-current marketing skill (a zip) from the live brand kit, your playbook and your logo files, ready to upload to Claude or ChatGPT.

### Changed
- "Copy approved posts" now lists the logo file to use with each post.

## [4.97.0] - 2027-01-02

### Added
- Connecting Claude or ChatGPT now always offers "Propose changes to your books" (off unless you tick it). With it, an assistant can ask to record a payment, an owner's account entry, a transfer or a correction, and nothing changes until you approve it in Frilensa. Reconnect an assistant from Settings to add it.
- Owner's account entries from an assistant can now be an advance to the owner (the account can go below zero, meaning the owner owes the business), a repayment, owner funding or drawings, with a bank reference. None of them counts as income or an expense.
- Two short assistant tools, "edit" and "void", for correcting a Ledger line or a payment. The original always stays in the history.

### Changed
- Assistants now see every bookkeeping tool. If the connection lacks the permission, the tool says exactly which one to turn on and where, instead of the tool being missing.
- Settings lists each connected app's access, including "propose changes to the books".

## [4.95.3] - 2026-12-30

### Changed
- The Frilensa front page now mentions the Remind button (send a reminder by email, WhatsApp or text yourself), budgets by expense category, and how AI assistants connect (they can read and draft, and changes to your books wait for your approval).

## [4.95.2] - 2026-12-30

### Fixed
- Behind-the-scenes safety updates; nothing changes in how you use Frilensa.

### Security
- Updated outside software to the latest compatible fixes (this clears four known weaknesses, including one in the web-socket library).
- The server now checks you are signed in before it reads large uploads on the assistant, bookkeeping, project and email routes, so an anonymous visitor can no longer make it read a 25 MB request.

## [4.95.0] - 2026-12-30

### Added
- Assistant (MCP) and API access now follows your plan once paid plans are on. Free plans can read their data through keys and assistants, with a small monthly allowance (100 calls to start), and paid plans can also create drafts, propose changes and record payments with no cap. Admins can change both in Admin → Plans (new "Assistant and API writes" switch and "Assistant and API calls per month" limit). A key you made earlier keeps reading on Free but its write actions ask you to upgrade. Syncing gear from your other apps is not affected. Nothing changes until paid plans are switched on.

## [4.94.1] - 2026-12-30

### Changed
- Frilensa is now licensed as proprietary software (all rights reserved) and is recorded as the property of Street Level Digital Engagement Pte Ltd, developed by its app development studio Digital Bure. Nothing changes in how the app works.

## [4.94.0] - 2026-12-30

### Added
- Send a reminder yourself, any time an invoice is overdue. On Home (Who owes you) and on an open invoice there is now a Remind button. It shows the message ready to go and lets you send it by email from Frilensa, open it in WhatsApp or SMS, share it through any app on your phone, or copy it. Nothing is sent unless you press a button; the email goes only to the client on that invoice, uses the same friendly, firm or final wording as the automatic reminders, and is recorded on the invoice so the automatic reminders don't repeat it. An invoice gets at most one emailed reminder a day, however it was sent.

## [4.93.2] - 2026-12-30

### Changed
- Behind the scenes, Fiji's rules for tax withheld from contractor payments (provisional tax and non-resident withholding tax, with the treaty rates and certificates of exemption) now sit in Fiji's country pack. Nothing changes for you: every amount withheld, summary and certificate is exactly what it was.

## [4.93.1] - 2026-12-30

### Changed
- Behind the scenes, Fiji's VAT return and its pay rules (PAYE income tax tables, the PAYE formula and FNPF rates) now sit in Fiji's country pack instead of being wired into the app directly. Nothing changes for you: every figure on the VAT return, payroll and exports is exactly what it was.

## [4.93.0] - 2026-12-16

### Changed
- Behind the scenes, everything that is true because a business is in Fiji (the home currency, the standard VAT rate, the time zone, the tax office and the tax and pension names, the usual payment methods and expense categories) now lives in one Fiji "country pack" instead of being repeated across the app. This prepares other Pacific versions later. Nothing changes for you: every figure, document and report is the same as before.

## [4.92.0] - 2026-12-16

### Added
- Budgets: on Home, set a monthly or yearly budget for an expense category (for example Internet & Utilities or Travel & Transport) and see how much of it has been used so far this month or year, with a bar and what is left. A warning shows when a category is close to its limit (80%) or over it. Budgets only compare; they never change an expense, a report or any total. They are part of "Download everything". The card is part of the "Money and tax" Home cards and hidden in the simple Home.

## [4.91.0] - 2026-12-16

### Changed
- An expense added by a connected assistant or script now follows the same rules as a payment it records. It can say which money account it was paid from, it is refused if its date is in a locked period or in 2025, and an expense that looks like one already added (same vendor and amount within three days) is refused and named unless you confirm it is not a duplicate. Sending the same request again no longer adds it twice, and every expense added this way is written to your audit log. The "Ask me before an assistant adds an expense" setting applies the same duplicate and account checks.

## [4.90.0] - 2026-12-15

### Changed
- Recording a payment from a connected assistant or script (a personal key you gave payment access) now follows the same rules as the app. You can say which money account it went into, give the home-currency amount that arrived for a foreign-currency invoice, or link a bank line already in the Ledger instead of adding a second one. A payment that looks like one already recorded is refused and named, a payment dated in a locked period or in 2025 is refused, and every payment recorded this way is added to your audit log. Existing calls without the new fields work as before, except foreign-currency invoices now need the amount received.

## [4.89.0] - 2026-12-15

### Added
- Anything an AI assistant adds and you approve now says so on the record itself: "Added by Claude, approved by you, with the date and time". It shows on Ledger lines, expenses and payments on an invoice, and is included in "Download everything". It covers payments, receipts, expenses, Ledger lines, transfers, attached files and anything else made through a waiting change. Records you add yourself, and old records, are unchanged, and no totals move.

## [4.88.0] - 2026-12-15

### Added
- New setting in Settings → API and AI assistants: "Ask me before an assistant adds an expense". When it is on, an expense added by an AI assistant or script waits under "Waiting for your approval" on Home and is added only when you press Approve (a declined one is never added). When it is off, as before, it is added straight away. It is off for everyone until you switch it on; expenses you confirm in the in-app assistant are unaffected.

## [4.87.0] - 2026-12-15

### Added
- Assistants can now send you a receipt or photo to keep: `upload_file` takes a JPG, PNG, WebP, HEIC or PDF up to 8 MB, the same rules as uploading in the app. It stays private to you, is not on any record yet, and is removed after 14 days if nobody attaches it (at most 50 can wait at once). Sending the same file again gives back the same one.
- `propose_attach_file` asks to put an uploaded file on an expense or supplier bill (as its receipt), on an invoice as proof of payment, or on a Ledger line. You see the file on the approval card (a thumbnail for photos) and nothing is attached until you press Approve. Replacing an expense's receipt keeps the old one in its history; nothing is deleted. `add_expense` and `propose_payment` can also take `receiptFileId`.
- `get_file` tells an assistant a file's name, type, size, whether it is attached and where, never its contents; `list_expenses` can show only expenses with no receipt (`missingReceipt`).
- Files attached this way open from the payment proof list with your sign-in. They never appear on a client's document, the client portal, the shared link or the PDF.

## [4.86.0] - 2026-12-15

### Added
- Assistants with bookkeeping access can propose moving money between your own business accounts (`propose_transfer`, for example BSP to HFC). Approving it adds two linked Ledger lines, one out and one in, on the same date. It is never income, a cost or VAT, so money in, expenses, the VAT return and the owner's account do not change; only the two account balances move, and the approval card shows both before and after.
- A transfer is refused if both accounts are the same, if either is the owner's own account (use a drawing, funding or repayment), archived, or belongs to another business. One that looks like a transfer already saved (same two accounts and amount, within 3 days) is refused unless you say it is not a duplicate. A 2025 date shows the red warning and needs the extra tick; locked periods refuse it.
- The two lines of a transfer can't be reversed or have their amount changed one by one (only their description can); to undo one, move the money back. Accounts and reports show them as movements between accounts, so the books stay balanced.

## [4.85.0] - 2026-12-15

### Added
- Assistants with bookkeeping access can propose money received and bill payments from chat: `propose_payment` (a payment on a sent invoice, into a named money account, with the home-currency amount for foreign invoices, an optional existing Ledger line to link, and a saved, never sent, receipt), `propose_deposit` (one deposit paying several invoices) and `propose_bill_payment`. Each waits in "Waiting for your approval" and shows the invoice or bill and the money account before and after.
- A payment or bill payment that looks like one already saved (same invoice or bill and amount, and the same reference or a date within 60 days) is refused and the assistant is told which one. Two identical requests waiting at once are refused too. The assistant can resend with `confirmDuplicate` only after you've said it isn't a duplicate; the approval card then flags it.
- A proposal dated in 2025, which you've filed with FRCS, shows a red warning on the approval card and Approve only works after you tick the box.
- Read tools for assistants: `list_accounts`, `list_ledger` (by date, account, amount, unlinked, no receipt) and `get_owner_account`, each naming the business it covers.
- Every proposal now comes back with an `approveUrl` that opens that change on Home, so it can be approved from a phone.

## [4.84.0] - 2026-12-15

### Added
- Assistants with bookkeeping access can propose edits to existing records in one batch of up to 200 (`propose_edits`): expenses (vendor, date, amount, category, description, who paid, payment method, VAT, business-use share, bill-to client, project, notes), clients (name, contact, address, TIN, currency) and draft quotes and invoices (notes, dates, client, project). It can also propose deleting an expense or a draft.
- For every field the assistant names the value it saw and the new value; if the record has changed since, the proposal is refused instead of overwriting your work. Records dated before 2026, filed VAT periods, locked periods, sent, paid or void documents, and expenses tied to a payment, bill, contractor payment or invoice are never touched.
- "Waiting for your approval" shows each record's fields before and after (the first 50 of a big batch, with the total count) and the owner's account, money in, expenses and VAT before and after for the whole batch. Approving applies the batch once. Each changed record keeps a history of when and which fields an assistant changed, after your approval.

## [4.83.0] - 2026-12-15

### Added
- Receipts can list money received that is not a sale: a reimbursement (a flight paid back) or other income (compensation). On a receipt, "Add reimbursement or other income" makes a Ledger entry with no VAT. The receipt shows the lines and the total received; its own total, VAT and the invoice do not change, and the VAT return's sales do not move. The PDF shows the lines too.
- `get_summary` reports `reimbursements` and `otherIncome` for the period, separate from `received`.
- Assistants with bookkeeping access can propose the same (`propose_other_income`). It waits for your approval, refuses a line already recorded (same client, date, amount and description) and anything dated before 2026.

## [4.82.0] - 2026-12-15

### Added
- Assistants with bookkeeping access can propose rate card items (`propose_services`, up to 50 at once): name, category, price before VAT, unit, description, currency and VAT code. Nothing is added until you approve. An item whose name is already in the same category is refused, and the assistant is told which item it clashes with so it can propose a change to that item instead (it must quote the current price).
- "Waiting for your approval" shows a proposed rate card as a table grouped by category: untick items you don't want, change a price, name or unit, then Approve adds the ticked ones. Reject adds none. Rate card changes never touch money in, VAT or your account.

### Fixed
- A proposed change could fail to save when a before/after record carried an empty field. Fixed for every kind of proposal.

## [4.81.0] - 2026-12-15

### Added
- Expired quotes: a quote still marked sent whose valid-until date has passed (Fiji time) shows as Expired in the list, with an Expired filter, a count on Home, and Extend valid-until, Mark declined and Cancel quote buttons on the quote. Nothing is emailed.
- The client portal and the public quote page show "This quote has expired, please contact us." and hide the Accept button for an expired quote.
- Assistants: `list_documents` can filter `status: "expired"` and shows `expired` and `validUntil` on quotes. With bookkeeping access they can propose declining, cancelling or sending a quote again (`propose_quote_status`); it waits for your approval, never touches invoices, accepted quotes or 2025, and never emails anyone.

### Fixed
- Opening a quote in Billing could fail with "depositFor is not a function" (a name clash with the deposit dialog's switch). Quotes open normally again.

## [4.80.0] - 2026-12-15

### Added
- "Paid with your own card, still marked as paid by the business" card on the Ledger screen: lists expenses (2026 onward) whose payment method names a personal card, and sets them all to "Paid by me" in one press. Card payments that are already in the Ledger as their own line (same date and amount, or linked) are left out and listed, so nothing is counted twice. Before you press it, it shows the owner's account before and after, and money in, expenses and VAT, which must not change; if they would, the button is blocked. Nothing dated 2025 is ever offered.
- Assistants with bookkeeping access can propose the same change (`propose_expense_paid_by`, up to 200 expenses). It waits in "Waiting for your approval" with the same before and after figures, and respects 2025 and locked periods.

## [4.79.2] - 2026-12-15

### Fixed
- The Services Add item and Edit item form tells browsers and password managers it isn't a sign-in form, so automated browsers and password tools no longer treat its fields as secrets. Only real secret fields (sign-in, portal PIN, PayPal secret, Facebook token, delete-account confirmation) are password fields, and a test now keeps it that way.

## [4.79.1] - 2026-12-15

### Fixed
- Services priced in another currency (for example a package at AUD 1,000) now show that currency on the catalogue card, in the Rate label and on the rate sheet, instead of the home currency.
- A fixed-price package priced in another currency is now converted at the document's rate when the document is in a different currency (and flagged "converted, check the rate"), instead of falling back to the items' prices.
- Adding an item whose rate is in another currency to a document now converts the rate at the document's rate and says so, instead of copying the number across unchanged.

## [4.79.0] - 2026-12-14

### Added
- Lock a finished period (Settings → Sync and backups): nothing dated on or before the day you choose can be added, changed or deleted, by you, your team or an assistant. The Ledger, invoices, receipts, payments and expenses are protected in the cloud itself.
- Assistants (API keys with bookkeeping access, and connected apps such as Claude) can now ask for changes to your books: change or reverse a Ledger line, link or change a payment, add owner's account entries, import bank statement lines. Nothing changes until you approve it on Home under "Waiting for your approval", with a before and after. Connected apps can ask but never approve.
- A history of who changed what, when and through which key, readable by assistants (read-only).
- Assistants can read your books health findings and match bank statement lines to your Ledger and invoices.

## [4.78.0] - 2026-12-13

### Added
- Different VAT per line: an invoice, quote or receipt can have a VAT code on each line (Standard, Zero-rated, Exempt or Out of scope) with a "Different VAT per line" switch in the editor. The document's code is the default for every line. VAT is charged on Standard lines only, a discount is shared across the lines, and the VAT return shows each code on its own line, so a crew day (Standard) and an overseas pass-through (Zero-rated) can sit on one invoice. Documents with no line codes give exactly the same figures as before.
- On a document with more than one code, the PDF shows a small letter beside each line (S, Z, E, O) and a VAT summary by code above the total.
- Cash takings can be zero-rated, exempt or out of scope as well as Standard.
- "VAT was missed": a fourth choice on the VAT code review (and a button in the document editor) for an issued sale where VAT should have been charged. It recodes nothing and changes no amount. The sale goes on a "VAT was missed" list on the VAT return page and into Books health, as a reminder that the fix is a credit note and a corrected invoice, which you make yourself. Frilensa never makes them, and never emails the client.
- The VAT code review shows, before you press Confirm, what your choices do to each VAT period: zero-rated, exempt, out-of-scope, not-yet-coded, total sales and net VAT, before and after. Net VAT must not move; if it would, Confirm is blocked.
- Every VAT code you change is written to the activity log: who, when, which document, the old and new code, and the screen. That includes changes made in the document editor on an issued invoice or receipt.
- The API and MCP tools: a draft's lines accept a `vatCode`; `get_document` shows each line's code; `get_vat_return` describes the zero-rated, exempt, out-of-scope and not-yet-coded figures.

### Changed
- VAT codes now respect the VAT periods you have marked as filed, not only 2025. A sale in a filed month or quarter (by its issue date or any payment date) is left off the review screen (with a note saying how many are hidden), can't be recoded in the editor, and its code is read-only with a note. To change one, reopen the period on the VAT return page ("Reopen this period"); 2025 stays locked either way.
- The review no longer pre-selects Exempt for local sales. Zero-rated is suggested only when something points overseas (another currency or an overseas client); otherwise the row says "Choose", with a reminder that most local sales by a VAT-registered business are Standard and Exempt is only for supplies the VAT law lists. Confirm waits until every row you included has a choice.
- The document editor no longer picks Exempt for you: a sale made with tax off and no code stays uncoded when you open and save it, and the code box says "Choose" with the same reminder. "VAT was missed" marked in the editor is kept when you save.
- Issued documents can't be made Standard on the review screen, because that would change a total your client already has.

## [4.77.0] - 2026-12-13

### Added
- Terms and conditions by document: separate terms for quotes, invoices and receipts, each with a Services block, a Rentals block and a one-line summary (Services → Rate card and terms). The Rentals block prints only on a document that has a rental line. The summary prints near the total and the full terms go on a final page in smaller type. You can instead print only the summary with a link to the full terms on your rate card page.
- A document keeps the terms it was saved with, so changing your terms never changes an invoice or quote you already issued. When a client accepts a quote, Frilensa records which version of the terms they saw.

## [4.76.0] - 2026-12-13

### Added
- Packages can have a fixed price (in each currency you use, such as FJD and AUD) instead of adding up their items. The quote or invoice still lists every item, with the difference as a "Package discount" line.
- A package can say what one unit is (for example "shoot day"). Selling 3 multiplies every item in it by 3.
- Quote templates: save the quote you are writing as a template (items, packages, valid-until days, notes) and start new quotes from it. A template can also carry a deposit percentage, payment terms and a kit list, which are written into the quote's notes.
- Starter packages for a sound recordist (Documentary Sound Day, Documentary Sound Day Marine, Travel Day), offered on a review screen only when the items they are made from are already in your catalogue. They are priced by those items (Fiji prices from your base rates, International prices from your International production rates). Nothing is added until you press Confirm.
- When a package is added to a quote in another currency, each item uses its own price from your rate conditions in that currency where there is one, and you are told if a price had to be converted.

### Changed
- Editing a package or a template never changes a quote or invoice already made from it.

## [4.75.0] - 2026-12-13

### Added
- VAT codes: Standard (12.5%), Zero-rated (0%), Exempt and Out of scope. They replace the "No VAT" tick box on items, rate conditions and quotes and invoices (a quote or invoice has one code for the whole document). The code only decides where a sale sits on the VAT return; it never changes a price or total.
- The VAT return now lists zero-rated sales and exempt sales on their own lines (also in the CSV). Sales that are out of scope are shown as a note and kept off the return. Invoices made with the tax switch off before codes existed are not guessed: they sit on a line "Zero-rated or exempt: choose a VAT code" until you review them, and the combined figure and the VAT owed are the same as before.
- Catalogue → "needs a VAT code": a review screen for items, rate conditions and 2026 invoices and receipts that were marked No VAT or made with tax off. It suggests Zero-rated for overseas work or clients and Exempt otherwise. You change any and press Confirm; nothing is saved before that, no amount changes, and 2025 documents are never touched.

## [4.74.0] - 2026-12-12

### Added
- Currency lists now put your own currency first, then the other currencies you said you invoice in, then the rest. Nothing is hidden. This applies to the document currency, the client filter, the report currency and contractors.

### Changed
- Simple mode now uses plain words on Settings and on the reports list (for example "Trial balance" shows as "Account totals" and "General ledger" as "Every money entry"). Accountant mode is unchanged.

## [4.73.0] - 2026-12-12

### Added
- Packages: a catalogue item of Kind Package is made of other items. Choosing it on a quote or invoice adds each item as its own line under the package's name, at the items' prices that day (before VAT). Changing an item's price later changes the next package you add, never a document already made. On screen and in the PDF, lines under a package heading are shown together with a subtotal.
- The item picker on a quote or invoice has the same Kind tabs as the catalogue, shows items you used lately first, and leaves out archived items.
- Reports → Income by kind: what you earned from services, rentals, products, packages and passed-on costs, and by category, before VAT, for any dates (credit notes taken off, foreign invoices at the rate they were made with).
- Sort your catalogue: items with no Kind get a suggestion from their name (a boom pole is a rental, a taxi is a pass-through cost). You see every suggestion, change any, and nothing is saved until you press Confirm; prices never change. "Do this for similar names" remembers your choice for next time.
- Import items from a file (Catalogue → Import from a file): a CSV (for example an export from Packer Tools) is read into the same review screen. Importing the same file again updates the items already imported instead of adding them twice, and keeps the Kind and category you chose.

## [4.72.0] - 2026-12-12

### Added
- Catalogue: every item now has a Kind (Service, Rental, Product, Package or Pass-through) and, separately, your own Category with an optional Group. Tabs by Kind with counts, an Active / Archived switch, a category filter and search (which also finds serial numbers). Tick items to archive, restore, change their Kind or set a category on many at once. Archiving never deletes: archived items drop out of the picker, rate card and booking page, and stay on old documents.
- Rentals can carry a weekly rate, a replacement value and a serial number.
- Items with no price (or a price of 0) can now be saved, for example kit you quote on request. They are never shown on the public rate card, the printable rate sheet or the booking page.
- The printable and copied rate sheet now ends with your terms (or, if you have none, a link to your rate card where they are shown).

### Changed
- Rates are always before VAT on the rate card, booking page, calculator and rate sheet. An item marked "Price includes VAT" is divided down first, so the VAT added on top comes to the price you entered.

## [4.71.0] - 2026-12-12

### Added
- Catalogue items can now be Surcharge or Travel as well as Labour, Kit hire, Parts, Service and the rest, can carry the currency their rate is in, and can be marked "Price includes VAT". Rates stay VAT-exclusive unless you tick that box; VAT is then worked out from the price and added on top like any other line. Adding an item to a quote or invoice keeps its type, unit and category on the line, so labour and kit can be told apart.
- Invoice and quote preview in a foreign currency now shows the amount in FJD (and the VAT in FJD) under the total.
- Books health is grouped by how urgent things are: "Money that looks wrong", then "Things not connected yet", then "Worth a look", each with a short explanation.

### Fixed
- Amounts no longer show a stray "$" after the currency code ("AUD $1,000.00" is now "AUD 1,000.00") or long decimals such as "FJD $12096.560000000001". Every screen now uses one money format. A test fails if hand-made money text comes back.
- On a phone, the invoice list no longer makes the whole page scroll sideways, which pushed the payment form partly off screen.

## [4.70.0] - 2026-12-12
### Added
- Check an account against your bank statement (Finance → Accounts → pick an account): load a CSV or paste the lines and Frilensa shows which statement lines are already in your books, suggests the match for each (same amount, nearest date), lists what is only on the bank's side, and compares the bank's closing balance with yours. Nothing is saved until you press Confirm, and confirming only notes the match; it never changes an amount. Each line of the account's activity now shows Matched or Not matched, and a match can be taken back.

## [4.69.1] - 2026-12-12

### Fixed
- The setup wizard can no longer set Simple or Accountant mode on a business that already exists; only a brand-new workspace starts in Simple mode, and any mode already chosen is kept.
- Fixes that change existing records in bulk (such as Home's "Link them" for payments) no longer disappear: every edit now marks the records it changed, so the next sync can't bring the older cloud copy back over them.
- When the cloud refuses saves (for example when the database has reached its daily limit) the app now says so in a banner within about half a minute and keeps trying every minute, instead of showing "Saving…" forever. Your changes stay on your device and are sent when saves work again.
- Fewer database writes: opening the app no longer re-saves every invoice and quote that is already up to date, switching tabs no longer saves when nothing changed, a save that changed nothing no longer rewrites your workspace, and saves can no longer pile up behind a slow one.
- Fewer database writes from usage counting: a batch of usage events is one write instead of three, and the landing page counts visits in groups instead of one write per visit.

### Added
- `docs/FIRESTORE_MIGRATION.md`: step by step how to move to a database that is not free-tier, and how to find what is writing.

## [4.69.0] - 2026-12-12

### Added
- Simple mode, now the starting point for new businesses. The menu shows only Home, Quotes and invoices, Clients, Catalogue, Expenses and tax, and Settings. Expenses and tax has just two screens, Expenses and Tax. Ledger, accounts, reconcile, payroll, rate conditions and the owner's account stay out of sight, and no screen uses words like "Ledger line", "home amount", "unlinked" or "journal".
- Home in Simple mode answers three questions: who owes me (per currency), what I owe FRCS (VAT for this quarter, from the same figures as the VAT return) and what came in and went out this month.
- Books health in Simple mode is "Things to check", in plain words, without the bank account set-up item.
- Recording a payment in Simple mode is one step: it saves the money, the receipt and your income together. A foreign payment asks only "How much FJD arrived?".
- Settings → My features has a Simple / Accountant switch. It changes only what is shown, never your records. An accountant or team member invited into your books starts in Accountant mode and chooses for their own login only, on their own device.
- Sign-up asks which other currencies clients pay you in (AUD, NZD, USD, EUR, GBP), next to your business type and VAT registration, and starts you in Simple mode.

- Undo after saving money: every save that changes a payment, receipt, Ledger line or expense shows "Saved." with an Undo button for 10 seconds. Undo reverses just what that save changed (including the payment's FJD amount), leaves anything you changed since alone and tells you, and records an "Undo" entry in History. Deleting still has its own Undo.
- Clients can decline a quote: a Decline button next to Accept on the quote link and in the client portal, with an optional reason (up to 500 characters) and a confirm step. The quote shows as Declined with the reason, and you get an email. A quote already accepted or declined can't be declined.

### Fixed
- Typing the FJD that reached your account on a foreign payment now keeps that exact amount (it could come out one cent short, for example 1,649.99 instead of 1,650.00).

### Changed
- Existing businesses stay in Accountant mode exactly as they are.

## [4.68.0] - 2026-12-12

### Added
- Edit a Ledger line (pencil on the line): change the date, amount, category, account, VAT and description. You see what will change first, VAT is worked out again from the new amount, the change goes into History (with Undo), and a line that records a payment brings that payment's home amount with it.
- Quote statuses: a quote can now be Declined (with a reason you type) or Expired. A sent quote expires on its own the day after its valid-until date, and a client can no longer accept it. Open quotes on Home count only quotes that are still open, not accepted, declined, expired or converted ones.
- Books health: "receipts don't match their payment" lists each receipt that differs from its payment and rewrites the ones you tick (receipt numbers stay).
- Record payment: when the payment method points to one account but you chose another, it says so, and "Money went into" follows the method until you pick an account yourself.

### Changed
- Assistant: if a question doesn't get through, it now retries up to three times on its own ("Connection dropped, trying again…"). If it still fails, you get a plain explanation and a "Try again" button instead of "didn't respond", and the grey "Offline reply" tag is now "Not answered" with a note that it isn't an answer.
- Assistant: answers no longer show internal ids (like exp-1796952367918); they name the invoice number, or the vendor and date. Every answer says which business it covers, and VAT and profit figures default to the business you have open unless you ask for another.
- Dates you type are kept when you click away, and common forms work: 12/11/2026, 12 Nov 2026, 12 November 2026, 12-Nov-26, Nov 12, 2026.
- Every Ledger line that has a VAT setting now shows its VAT amount beside it, even when it is nil.

## [4.67.0] - 2026-12-12

### Added
- Books health: "Add a Ledger line" now shows each line first (invoice, date, amount, and a note when it uses the app's estimated rate), with a tick per line, and saves only when you press the button.
- Books health: "Fix home amounts" lists payments whose amount in your home currency differs from their Ledger line (for example #1002 and #1003) and fixes the ones you confirm. The Ledger line is what reached the account, so the payment follows it.
- Record payment for a foreign-currency invoice has an "FJD received" box: type what the bank paid in and the difference goes to bank fees and exchange differences.
- Owner's account lists each account you marked as your own with what came in and went out, and offers to mark an account such as "Paid or received by Jone personally" as yours (you confirm first).
- After a time-out or an expired sign-in, signing in again returns you to the screen, invoice and payment window you were on.

### Changed
- Client totals and "Collected" count a paid foreign-currency invoice at what its Ledger lines hold, not at an estimated rate.
- The missing-Ledger check now agrees with the payment link check: a payment that points at its Ledger line counts as covered. Each flagged invoice shows what was paid and what the Ledger holds.
- A payment now remembers the account its money went into.

### Fixed
- Pressing Enter in a single field of a payment, Ledger, bill or account form no longer saves the form half filled in.
- Unlinking a payment from its Ledger line works on every linked line, including ones matched only by amount and date, and the payment keeps its account. Deleting a Ledger line also keeps the account on its payment.
- A sign-out that nobody asked for is now recorded on this device with its reason (idle minutes or an ended session) so it can be traced.

## [4.66.0] - 2026-12-12

### Added
- One bank deposit, several invoices (invoice → "One deposit, several invoices"): pick the invoices a single deposit paid and what reached your account. The money is shared over them by their amounts at the bank's actual rate (home-currency invoices count at face value), each invoice gets its own payment and its own Ledger line, and any rounding difference goes on the last one.
- A foreign payment now shows its bank fee and the amount that reached your account, as a note on the payment and on its Ledger line. It is for reference only: your reports and balances are unchanged.
- Books health: "Split the difference" for an invoice whose Ledger line is more than what was received (for example a client who also refunded an airfare). You say what the extra is, see the line before and after, and the extra becomes its own line with no VAT.
- Receipts now have the same Discount and Round the total controls as invoices, so a receipt can match its invoice to the cent.
- Saving a document whose total has changed (new client, tax or currency) now says "Total will change from X to Y" and asks first.

- Recording a payment for more than the invoice now asks "What is the extra?" (refund of expenses, tip, overpayment to return, exchange difference). The invoice is paid in full and the extra becomes its own Ledger line with no VAT. Home-currency invoices only.
- Books health: "Link them" joins payments to the Ledger lines already recorded for them, so the payment window no longer says "no Ledger line". Only the link is added; no amount, date or category changes.
- A new invoice, quote or receipt you are typing is kept on this device and comes back if you are signed out or close the tab.

### Fixed
- An invoice in your own currency that is marked paid but whose Ledger lines fall short is no longer written off as a bank fee. The missing amount shows as money not assigned to an account until you record where it went.
- Record payment no longer drops the Reference. What you type is kept on the payment and shows on its receipt.
- Opening a document that was saved without tax no longer turns tax back on, so changing its client no longer changes the total.
- A Ledger line set to Exempt, Zero-rated or Out of scope no longer counts old VAT in the VAT return, Home or the reports.
- "Correct VAT" never proposes more than the invoice's own VAT. A line that would go up, or that is bigger than its invoice, is shown unticked for you to check.
- Books health also finds a hand-entered Ledger line that names the invoice number, even if it was entered weeks after the payment.

## [4.65.0] - 2026-12-12
### Added
- Finance → Accounts: an account can be marked "my own money, not the business's" (for example "Paid or received by Jone personally"). Costs paid from it count in the Owner's account as money you put in, and money received into it counts as business money you hold, so the Owner's account balance now reflects them.
- Books health: when a payment may already be in the Ledger (a line you entered by hand with the same amount, a similar date and the same client) it shows the possible match with "Link to this line" or "Add a new line" instead of adding a second one.
- Invoice payments: each payment says which Ledger line records it, with "Unlink", or lets you link it to an existing Ledger line. The Ledger row shows the invoice and payment it is linked to.
- Books health: "Ledger doesn't add up" flags an invoice whose linked Ledger lines are more or less than what was received.
- Settings → Release notes shows the version and the build it came from.
- Deploys stop if the version in the app was not bumped for the changes being released.

### Changed
- You stay signed in much longer when idle: the default is now 1 hour (choose 15 minutes to 8 hours, or off, in Settings). Anyone who had 5 or 10 minutes saved now gets 1 hour. The warning comes a minute before sign-out, and anything you've typed is kept and comes back after you sign in.
- "Correct VAT" lists each payment line with its current and proposed VAT, and lets you untick lines before applying.
- Suggest category only suggests categories of the entry's own type (income or expense) and only fills an empty category.
- If your session ends without you signing out, the sign-in screen now says so and your books are saved.

### Fixed
- "Add all" in Books health no longer double counts a payment you already entered in the Ledger by hand.
- The payment window no longer says "no Ledger line" when the line exists.
- Links straight to a screen (Finance, Ledger, an invoice) and refreshing the page now open that screen instead of Home.
- The version label updates with each release.

## [4.64.0] - 2026-12-12

### Added
- Every headline number now says what it is: its basis (cash received, invoiced, ledger, VAT return, journal), its period and its currency. Tap a number on Home, Profit and loss, the Ledger, the VAT return or Reports to see the payments, invoices or entries behind it, adding up to the total.
- Financial year start in Edit business. Home, Profit and loss, the Ledger and Reports open on your financial year to date (the calendar year if none is set), with a period picker on each screen.
- **Needs review for exchange rates.** Home lists foreign payments whose rate was never saved. Enter what actually reached your account and the payment (with its ledger entry and receipt) is made final; until then totals use, and label, the estimate.
- Foreign amounts show both values and the rate used. Where no rate was saved on the payment it is labelled as an estimated rate.
- **Edit or remove a payment on an invoice.** Open an invoice, press "Payments", and change a payment's date, amount, method, reference or the account the money went into, or remove it. Removing a payment takes its entry out of your Ledger, voids its receipt (the receipt number stays in order) and works out the invoice's status, amount paid and balance due again from the payments left: part paid, sent, or overdue once the due date has passed, never back to draft. Every change is kept in a history on the invoice (who, when, what).
- **VAT choice on payment Ledger lines.** A Ledger line made from a payment now has the same VAT choice as a typed line (Standard rate, Zero-rated, Exempt, Out of scope), starting from the invoice's own treatment. Its VAT is that payment's share of the invoice's VAT. The VAT return follows the choice.
- **Owner entries in the Ledger form.** Add ledger entry now has an "Owner" type for drawings or a transfer to you, money you put in (a director loan) and money repaid to you. These only move balances: they are not income, not a cost and not on your VAT return.
- **Paid invoices missing from your Ledger are flagged.** Finance → Ledger lists any paid or part-paid invoice that has no (or too little) Ledger entry and adds it when you press "Add entry". Nothing is added by itself.
- **Books health on Home.** For the business you're working in, it lists what's missing in plain words (paid invoices not in the Ledger, payments showing too much VAT, incomplete business details, no money account, claimed VAT without a receipt, overdue invoices, an unfiled VAT period), each with one button. Fixes happen only after you confirm.
- **The VAT return opens on the right period.** It starts on your current business and its latest VAT period not yet marked filed. Press "I've filed this period" once you have filed with FRCS (Frilensa doesn't file for you); it's only a note, and Undo reopens it.
- **Quick add on your phone.** Home has three big buttons: Money in, Money out and Receipt photo. "Money in" and "Receipt photo" are also in the + New menu.
- **Long lists show 50 at a time** (Ledger, expenses, invoices) with "Show more", so screens stay quick with thousands of records. Filters still search everything. Books health and the Ledger-gap check now run in milliseconds on thousands of invoices.
- **A "Saving…" / "Changes not saved yet" note** appears while your changes are on their way to the cloud, so you can see when it's safe to close.
- **Forms that respect what you typed.**
  - Dates can be typed as dd/mm/yyyy (also d/m/yy, dd-mm-yyyy, ddmmyyyy) in every date field. The calendar is still there.
  - Scanning a receipt now fills only empty fields. Where you already typed something, the scan's reading appears as a chip ("Use amount: 45.00") you can tap, or press "Keep mine".
  - Category and payment-method lists are the same everywhere (expenses, bills, Profit and loss filters), and any value already on a record, from an import or an older version, can always be picked.
  - Two minutes before an inactivity sign-out you get a warning with a countdown. What you had typed in a new expense is kept on this device and comes back after you sign in.
  - Delete an invoice or expense and an Undo appears for a few seconds. The confirmation names the record and amount.
  - Questions and notices use the app's own windows. No browser pop-ups remain.
- **The app's own confirmation window** replaces the browser's pop-up when you delete or remove something. The safe choice is selected first, so Enter never deletes by accident.

### Changed
- **One Record payment dialog.** Part payments now use the same dialog as full payments (the amount starts at the balance due; type less for a part payment). Before you save it says "Paid 500.00 of 1,125.00, balance 625.00" and what saving will do: "Marks the invoice Part paid, creates receipt REC-2026-1004, adds a Ledger line. Nothing is emailed."
- Marking a quote as paid now offers "Convert to invoice" instead of just refusing. Quotes already marked paid are listed in Needs review on Home.
- A saved payment shows its VAT treatment and account, and an expense whose input VAT isn't claimed says "Not claimed" in the list.
- Home, Profit and loss, the Ledger, the VAT return and Reports now take their totals from one place, so the same figure matches everywhere it appears. Unpaid invoices no longer count drafts; Collected for part-paid foreign invoices uses the home amount saved on each payment; the Ledger's VAT is VAT charged less VAT claimable for the chosen period and business; Profit and loss totals no longer change with the category or search filter (those only filter the list). The Ledger shows its VAT next to the VAT return on both bases, and says why when they differ.
- A payment Ledger line no longer carries the whole invoice's VAT on every part payment. New lines carry their share, and a "Correct VAT" button on the Ledger tab fixes older ones (invoices and your VAT return were already right).
- Money entered as owner drawings, funding or repayments (including older lines typed with an "Owner Drawings" category) is left out of income and costs in profit and loss and the Finance totals.
- Finance now has the same look as the rest of the app: a plain page header, simple tabs, and cards for income, expenses, net profit and VAT. The expenses list is a table with amounts lined up on the right and a "Missing receipt" filter. The add-expense form puts the amount first and largest. The VAT return reads like a statement (Output VAT, Input VAT, Net VAT payable or refundable) with the same money and date format as every other screen. Nothing about how figures are worked out has changed.
- **A cleaner, more consistent look (first part).** Billing is now a table with Number, Client, Issue date, Due date, Status and Amount, with amounts lined up on the right, dates written as "11 Dec 2026" and "3 days overdue" under the due date. Above it are three clickable totals (Outstanding, Overdue, Paid in the last 30 days), plain filters and a "Clear filters" link. Every status (Draft, Sent, Partially paid, Paid, Overdue, Void) now looks the same wherever it appears. The Home page uses plain cards with the amount in FJD, a flat row of quick actions and no gradients. Nothing about how your figures are worked out has changed.
- **Record payment and the invoice editor now match.** Record payment shows the invoice total, what's already paid and the balance due at the top, puts the amount first and largest, and says in plain words when a payment is more than what's owed. The invoice form uses the same labels, fields, buttons and money format, with a clear totals box.

### Fixed
- **Ticking businesses to delete no longer moves the list.** The list keeps its order and the Delete button's place is reserved, so a tick can't land on a different business. The confirmation now names every business that will be deleted.
- **Edit business can delete the business.** The window opened from the business switcher (and from Home) now has "Delete business", with the same confirmation (names the business, what goes with it, type DELETE).
- **The Edit business window is no longer hidden behind the Home search bar.** Windows opened from the sidebar are drawn above everything else.
- **"1 businesses" and similar:** counts now read "1 business", "2 businesses", "1 entry" in the sidebar, Settings, the Ledger history, Clients, reports and messages.
- **Sample businesses from old versions can't come back.** Versions before 3.1.0 put eight sample businesses (dir-biz-1 to dir-biz-8) and two sample bookings in new workspaces. Nothing in the current app creates them, but an old copy on a phone or browser, or a restored file, could bring them back after you deleted them. They are now removed whenever a workspace loads or merges, and never if they would leave you with no business.
- **What a form shows is what it saves.** "Suggest" on a category could save "Hardware & Equipment" while the box still showed "Consulting Revenue", because the suggestion wasn't in the list. A suggested or existing value is now always in the dropdown, in both the Ledger and expense forms.
- **Deleted entries stay deleted.** Deleting a Ledger line, expense or invoice on its own could be undone by the next sync with the cloud copy, so it reappeared. Every deletion is now remembered (and forgotten again if you press Undo).
- **The "payment recorded" message states what was saved.** It could show the balance left (or half the total) instead of the amount that went on the invoice. It now reads the payment that was saved, and says what is still owed and which receipt was made.
- **Importing a statement never saves something different from what you ticked.** If the AI was slow or unavailable, the importer quietly added other rows (or guessed amounts such as 75.00 for lines it couldn't read). Now the AI only suggests categories and VAT: dates, descriptions and amounts are exactly the rows you ticked or edited. If it can't answer in 45 seconds, nothing is imported, you are told, and "Import" still adds the exact rows. A pasted statement that can't be read exactly is refused instead of guessed.
- **Home's welcome popup uses the same figures as the dashboard** (money received counted once per payment, AUD and other currencies converted), instead of its own sums.
- Foreign-currency invoices (for example AUD) were added up as if they were FJD in the welcome pop-up, the client totals and the overdue total. They are now converted to FJD, using the amount received once an invoice is settled.
- The home page no longer shows an error if the settings it reads can't be loaded; it falls back to the built-in text and the app still opens.

## [4.63.0] - 2026-12-11

### Added
- **Zero-rated, exempt and out-of-scope VAT on ledger lines.** Money-in lines you type in Bookkeeping → Ledger (and takings) can now be Standard rate, Zero-rated, Exempt or Out of scope, instead of always carrying 12.5% VAT. Change an existing line from the dropdown on it, for example to fix a zero-rated sale that was entered with VAT. Output VAT, the VAT return and the books follow the choice; out-of-scope takings stay off the VAT return.
- **Expenses paid by you personally, and an owner's account.** Mark an expense "Me, personally" and the business owes you for its business share. Accounts → Owner's account shows what the business owes you and lets you record money you put in, money repaid to you and drawings. These never count as income or as business costs, and the balance sheet shows the owner's account.
- **Business use % on expenses.** Keep the full charge on an expense and say how much is for the business (for example 50% of Starlink). Profit and loss, VAT claims and the books use the business share; the rest is treated as your own use. Tick "Use these for every … expense from now on" to remember it for that vendor.
- **API and AI assistants can record foreign-currency expenses** with their own originalCurrency, originalAmount and exchangeRate (checked against the amount), and can set paid by and business use %.
- **Record a payment from your AI assistant or scripts.** A new key choice, "Read, drafts and record payments", lets a tool record a payment you have already received against a sent invoice (amount, date, method, reference). Part payments work as in the app, each gets its own receipt, nothing is emailed to the client, and a retry with the same idempotency key never records it twice (a dry run shows the result without saving). Not available by default or through Claude sign-in. Invoices in the API now show `amountPaid`, `balanceDue` and their `payments`.

### Fixed
- A payment smaller than the invoice no longer marks the whole invoice paid. The invoice becomes **Partial** and shows what was paid and what is still owed; each payment keeps its own date and amount, so you can record the next one later. Every payment gets its own receipt for the amount received, with its share of the VAT.
- The VAT return and income reports now count each payment on the day it was received (a part payment in April and the rest in May land in April and May).
- Home "Collected" and "VAT collected" no longer count a paid invoice and its receipt twice. The dashboard and the profit and loss summary now use the same figures, counting only the money received on invoices (a receipt is proof of a payment, not extra income).
- A quote can no longer be marked paid or partly paid, in the list, the status buttons or the editor. Pay the invoice made from it instead. Quotes that were already marked paid are fixed when your books load: the payment moves to the invoice made from the quote, or the quote is flagged for you to check. Nothing is deleted.

### Changed
- Record payment now starts with the amount still owed, today's date and a blank reference. Type a smaller amount for a part payment.
- Turning a quote into an invoice now links the two both ways.

## [4.62.0] - 2026-12-08

### Added
- Search from anywhere. On a computer press Ctrl+K (or Cmd+K on a Mac), or use **Search** at the top of the sidebar. On a phone tap **More**, then **Search**. Type to find clients (by name, contact, email, phone or TIN), documents (by number, client, amount or what's on them), projects, services, screens, Finance screens and Settings sections, then press Enter or tap a result to go straight there. It searches what's already in your books on your device and sends nothing anywhere.

## [4.61.0] - 2026-12-08

### Added
- A **New** button on phones. On Home, Clients, Finance, Projects and Services it opens a short menu: **Invoice**, **Quote**, **Client** and **Expense**, each opening the form you'd normally reach through that screen. It isn't shown on Billing (which has its own New buttons), the Assistant or Settings, in read-only shared books, or for screens you've hidden in My features.

## [4.60.0] - 2026-12-08

### Changed
- Finance is easier to move around. The row of ten tabs is now three groups: **Reports** (P&L and expenses, VAT return, Reports), **Pay and bills** (Bills, Contractors, Payroll) and **Books** (Accounts, Ledger, Reconcile, Currencies). Pick a group, then a screen. Switching groups returns you to the screen you last used there, and Frilensa remembers your last Finance screen on this device.

## [4.59.0] - 2026-12-08

### Changed
- Easier navigation. On a phone the bottom bar now has four main screens (Home, Billing, Clients, Finance) and a **More** button that opens the rest (Projects, Bookings, Services, Marketplace, Directory, Assistant, Settings). Before, ten small icons were squeezed along the bottom.
- On a computer, the sidebar is grouped under Work, Money, Grow and Tools instead of one long list.
- Screens you hide in My features, switch off or can't use in shared books stay out of both, and nothing about access changed.

## [4.58.0] - 2026-12-08

### Added
- Finance → VAT return now shows a notice about FRCS fiscal invoices (the VAT Monitoring System). Some industries, such as accounting and law firms, architects and engineers, builders and real estate agents, must issue fiscal invoices through an FRCS-accredited system. Frilensa is not accredited yet, so its invoices are normal tax invoices. The notice is stronger when your business looks like one of those industries and you have charged VAT. It only reminds you; nothing is blocked.
- A Help article, "Fiscal invoices and the FRCS VAT Monitoring System", explains what Frilensa does and does not do and who to ask at FRCS.

## [4.57.3] - 2026-12-07

### Changed
- The README and handover documents now credit Vibrant, the trading name of the development unit of SLEDIEN, instead of Digital Bure.

## [4.57.2] - 2026-12-07

### Changed
- Added a due-diligence pack for a buyer or investor: how the app is built, every outside service and who owns it, dependency licences (none that restrict a sale), secrets and settings, an operations runbook, and a checklist of what the owner must provide.
- The README now credits the development team.

### Fixed
- Removed unused demo data that contained a personal email address.
- The deploy script now searches your other Google Cloud projects when it finds no Cloud Run service in the default one, and tells you which project to use.

## [4.57.1] - 2026-12-06

### Fixed
- Concierge no longer shows a team member's email address to customers; it shows "Frilensa team" unless the team member has set a display name.
- Starting a Concierge job can no longer change or remove access a team member already has to a customer's books as a normal team member.
- If you remove a Concierge team member from your Team list, the job now goes back to "waiting" instead of still showing access.
- The Concierge descriptions for invoicing and bookings now say what the team can really do: prepare invoices and reminders for you to send, and help you set up bookings (you switch the booking page on).

## [4.57.0] - 2026-12-06

### Added
- **Concierge: we do it for you** (Settings → Concierge, once switched on). Ask the Frilensa team to do a job in your books: bookkeeping catch-up, invoicing and chasing, VAT and tax filing prep, payroll runs, products and services setup, or bookings setup. You get a quote first and nothing starts until you accept.
- The team only works in your books after you accept and they start, for a limited time (30 days at most by default). It ends when they deliver, and you can stop it any time with one tap. It shows in Settings → Team and accountant as a "Concierge job".
- You are emailed when your quote is ready, work starts, and your job is delivered; you check it and mark it complete. Payment is arranged with the team and recorded by them.
- **For admins:** Admin → Concierge is the team's queue: send a quote, start work, deliver, record payment and keep a private note. Admin → Modules has the on/off switch, how many open requests a person can have, how long access lasts, and whether payment is needed before work starts.

## [4.56.0] - 2026-12-06

### Added
- **Edit a marketing campaign** (Admin → Marketing → open a campaign → Edit campaign details): change its name, audience, feature or version, offer and notes. The links and sign-up counts stay the same when you rename it.
- **Edit each post's idea** (Edit post ideas): change a post's date, idea, feature and the picture or video brief by hand. Edited ideas are checked against the brand rules, and a post can go back to the plan with one tap. Copy that is already written, approved or scheduled is never changed by this.
- **Improve with Claude**: ask Claude to sharpen one post's idea, with an optional note such as "make it about getting paid before Christmas". It only suggests; you choose "Use this" or discard, then save.

## [4.55.0] - 2026-12-06

### Added
- **Add listing pictures four ways** (Marketplace → My listings → edit): upload a file, paste a web link to a picture, paste a copied picture (or drop it on the box), or take a photo with your camera. Pictures from a link are fetched safely and shrunk like any other photo.
- **A YouTube video on a listing**: paste a YouTube link and it plays on the listing with YouTube's privacy-friendly player. Only the video's id is kept.

### Fixed
- The "Return by" and "Return time" boxes no longer push past the edge of the form on iPhones (date and time boxes now shrink to fit their column everywhere in the app).

## [4.54.0] - 2026-12-06

### Added
- **Transfer a business to someone else** (Settings → Businesses and branding → Transfer a business). Enter the new owner's email: they get an email, and when they sign in they see the offer and can accept or decline. Nothing moves until they accept. On accept, the business moves into their account with its invoices, quotes and receipts (the same share links keep working), services, expenses, payments, suppliers and staff, and the clients it works with. A client you also work with in another business is copied rather than moved. It is gone from your account, and an old copy open on a phone can't bring it back. You can cancel an offer until it is accepted. It works between any two accounts, so it also lets an admin hand a business over to its real owner.
- The new owner's own PayPal connection, booking page and keys stay theirs, and yours stay yours, so they set those up for the business themselves.

## [4.53.0] - 2026-12-06

### Added
- **Download everything** (Settings → Backups): one file with all your clients, documents, expenses, transactions, services and projects, plus your booking requests, bookings and marketplace records. Sign-in details, access links and keys are left out. Settings reminds you when it has been 30 days since your last download.
- Importing a backup now accepts that file as well as older backups. It adds what is missing to your current records and never wipes anything.
- A page for the operator on backups and restoring (`docs/BACKUPS.md`), including turning on daily Firestore backups.

### Changed
- Project documentation brought up to date: a rewritten README and a milestones page (`docs/MILESTONES.md`). Nothing changes in the app.

## [4.52.0] - 2026-12-05

### Added
- Limits on AI use for each person (Admin → AI usage → Limits per person). Everyone has a monthly AI allowance by plan, an estimate in US$ worked out from the price table: **US$2 on Free, US$8 on Pro and US$20 on Premium** to start with, all editable. When it is used up, their AI features pause until next month: the assistant says so, and receipt scanning, categorising and scope writing fall back to their basic readers. People see a plain message, never dollar amounts. The platform-wide monthly budget still applies on top.
- Caps on how often each AI feature can be used per person per month (receipt scanning 100, categorising 200, category suggestions 300, project scopes 60 to start with), set per feature.
- Cheaper model when someone is close to their allowance: from 80% (editable, or off) the assistant answers with the lighter Claude model, and receipt scanning and categorising try the lighter Gemini model first.

### Fixed
- When the assistant's monthly message limit was reached, it said "limit of questions for this hour". It now says it is the monthly limit.

## [4.51.4] - 2026-12-05

### Changed
- Public booking pages, the Bookings screen and booking links load much faster for businesses with lots of records. Before, each view loaded everything the business has just to find its name and currency. In a test with 200 people at once, a booking page went from about half a second to under 50 ms.

### Added
- A load test you can run before opening up to more people (`npm run test:load`, or a gentle read-only check of the live site), with results and recommended Cloud Run settings in `docs/LOAD_TEST.md`. Nothing changes in the app.

### Added
- A launch checklist for the operator (`docs/LAUNCH_CHECKLIST.md`): what to check before inviting testers, opening the request form and opening sign-up. Nothing changes in the app.

## [4.51.3] - 2026-12-05

### Fixed
- On a phone, Services → Rate tiers no longer makes the whole page slide sideways. Only the table scrolls.
- On a phone, the Day and Paid by boxes in Record takings no longer overlap.
- On a phone, Home's business card no longer lets Edit profile cover the brand name, and a long industry name wraps instead of being cut off.

## [4.51.2] - 2026-12-05

### Changed
- The example invoice on the home page is now a picture of the real invoice page your clients see, instead of a drawing of one. It is still an invented business and invented figures.

## [4.51.1] - 2026-12-05

### Fixed
- The Frilensa name at the top of the home page was dark on a dark background and hard to see. It now shows in white.
- "Retire the shoebox" in the home page headline no longer runs under the example invoice on smaller screens: it wraps onto the next line instead.

## [4.51.0] - 2026-12-05

### Added
- **Your team can use the Bookings calendar.** People you added under Settings → Team now see your Bookings calendar, waitlist and reports when they open your books. A viewer can only look. An editor can also add, confirm, cancel and block bookings, and answer waitlist and change requests. Setting up things to book, your booking page, calendar sync and the marketplace link stay with you, and team members never see your private calendar feed address.
- **Share a calendar with a marketplace listing.** On a thing's card, pick one of your marketplace rental listings. Bookings and blocks made in either place close the same dates in the other, so it can't be booked twice. Unlinking removes the copies.
- **Customers can manage their own booking.** The confirmation email now has a private link where a customer can cancel (until a day before the start) or ask for new dates. A change is only a request: you approve or decline it in your calendar, and the customer is emailed what you decided. Dates that are taken can't be requested.

### Changed
- The Bookings calendar and waitlist show who is allowed to change things: viewers see no action buttons.

## [4.50.0] - 2026-12-05

### Added
- **Your Packer Tools gear can be booked.** Under Bookings → Things to book, gear synced from Packer Tools (or another app) is listed with a "Make bookable" button. The booking keeps the price, number of units and kit, and the dates the item is away in the other app close here on their own. If the item is retired, lost or removed there, it switches off here. Your own changes to the price, hours and name are never overwritten.
- **Waitlist.** When the dates or time a customer wants are taken, your booking page now offers to take their name and email. Nothing is emailed automatically: under Bookings → Waitlist you see who is waiting and which requests would fit now (after a cancellation), and "Tell them" emails that one person once, with a link to book.
- **Bookings for AI assistants and scripts.** Read-only: `list_bookables`, `get_bookable_availability` and `list_calendar_bookings` in the MCP server, and `/api/v1/bookables`, `/api/v1/bookables/{id}/availability` and `/api/v1/engine-bookings` in the API. They can't make, change or confirm a booking or email anyone.

### Changed
- The list of things to book now shows prices in your own currency.

## [4.49.0] - 2026-12-05

### Added
- **Reports for Bookings.** A new Reports tab shows, for the last 30 or 90 days, this month or last month, how many bookings each thing had, how much of it was booked (days, nights or seats out of what was available), a usage bar, and what it earned. Download it as a CSV for your spreadsheet.
- **Your bookings in Google, Apple or Outlook Calendar (Pro).** Make a private calendar feed under Bookings → Places and hours and subscribe to it from any calendar app. It shows confirmed bookings and your blocked days. Make a new address any time and the old one stops working.
- **Stop double bookings from other sites (Pro).** Paste the calendar (.ics) address from Airbnb, Booking.com or Google for a thing, and its bookings close the same dates in Frilensa. It refreshes every day, or when you press Sync, and unlinking removes its blocked days.

### Fixed
- The online booking page now shows prices with your currency (for example FJD 180.00) instead of a plain dollar sign.

## [4.48.0] - 2026-12-05

### Added
- **"Your first week" checklist on Home.** New accounts see a short list of first steps: fill in your business details, add a client, add a service, choose how clients pay you, send your first invoice, get paid, and record an expense. Each step ticks itself off when it's really done in your books, and tapping a step takes you to the right screen. If you picked parts of the app in the welcome walkthrough, only the steps for those parts are listed.
- It goes away by itself when everything is done or after three weeks, you can hide it any time with the X, and it never appears for someone who already has the basics set up.

## [4.47.0] - 2026-12-05

### Added
- **Online booking page for the Bookings module.** Turn it on under Bookings → Places and hours and your customers get a page at `/reserve/your-name`: they pick something to book, see free and busy days on a calendar (never anyone else's details), choose dates or a start time, options, extras and pick-up and drop-off places, see the price, and send the booking.
- **Instant booking.** A thing set to instant (Pro) confirms itself when the dates are still free; otherwise the booking waits for you to confirm it. A request never holds dates until you confirm it, and two people can't take the last one.
- **Emails.** You are emailed about every new booking or request. Customers can be emailed what they booked (switch this off any time), sent only to the address they just entered.
- **Draft invoices from bookings.** On a confirmed booking, press "Draft invoice" (or "Deposit invoice" when a deposit is due up front). The customer is added as a client and a draft invoice is made once, ready to review and send.
- **Website widget.** The booking widget opens this page in a pop-up when you add `data-page="reserve"` to its snippet.

## [4.46.1] - 2026-12-05

### Changed
- **The landing page now looks like the app.** Same navy and sky-blue colours, the same Inter and Space Grotesk type, rounded white cards and the same buttons, so what visitors see on frilensa.com matches what they find after signing in. It follows the colours set in Admin → Branding. The words and the sign-up flow are unchanged.

## [4.46.0] - 2026-12-05

### Added
- **Bookings module (new, off by default).** For anything people book by date or time: hire equipment and items, cars, vans and boats, rides and tours, rooms and bures, venues and services. An admin switches it on in Admin → Modules ("Bookings (calendar and resources)"); until then nobody sees it.
- **First-time setup in five steps.** The first time someone opens Bookings they choose what they will book, add their address, pick-up and drop-off places and opening hours, decide how people book, and add their first things with prices already filled in. They can skip it and set things up later.
- **Calendar.** A month calendar of confirmed, waiting and blocked days, with a day view where you confirm, complete or cancel bookings. Add bookings you take by phone or in person (with a live price), and block days for maintenance or personal use.
- **Things to book.** Each thing has a price, how many you have, minimum hire, pick-up and drop-off places, opening hours per weekday, lead time and a gap between bookings.
- **Lite version on the Free plan, full on Pro and Premium.** Free: up to 3 things and 15 bookings a month, day-based hire with places and hours. Pro and Premium add deposits, add-ons, delivery, drop-off at another place, accommodation, more time-based services and instant booking. The numbers are editable in Admin → Modules and apply when billing is on.

## [4.45.0] - 2026-12-05

### Added
- **A proper front door for frilensa.com.** Visitors who aren't signed in now see a landing page instead of the sign-in form: what Frilensa does, who it's for (tour and hire operators, freelancers, consultants, trades, shops and cafés, bookkeepers), and how to ask for a beta place. Anyone signed in goes straight to the app, and every invite, sign-up, sign-in, shared-document and portal link works exactly as before.
- Campaign links keep working: the tracking tags on a link carry through to "Join the beta", and a link ending in `?for=tourism` (or `freelance`, `consulting`, `trades`, `shops`, `bookkeepers`) opens the page with that kind of business first.
- People outside Fiji can leave their email on the landing page to hear when Frilensa opens for them.
- The page counts visits and button presses by name only (no names, emails or other details) so you can see how campaigns land.

## [4.44.0] - 2026-12-05

### Added
- **Frilensa opens in Fiji first.** When sign-ups are open, the sign-up page asks where the business is based. If it is outside the countries switched on, the person sees "Frilensa isn't in your country yet" instead of a sign-up form. Invitations you send always work, and a Fiji-registered business whose owner lives overseas can choose Fiji.
- **A "Get updates" list.** People outside Fiji can leave their email and country to hear when Frilensa opens for them. They confirm by email first and can unsubscribe from any email.
- **Admin → Access → Regions.** Switch countries on as you roll out across the Pacific (no code change), see how many people are waiting in each, download their emails as a CSV, and press "Tell them" to email everyone waiting for a country once it opens.

### Security
- Deleting an account also removes that person's place on the updates list.

## [4.43.2] - 2026-12-05

### Changed
- **A clearer "Join the beta" page.** While sign-ups are by invitation, people without a code now see only a short form to request beta access (name and email), with "I already have an invite code" as a small link. The Google button and the name, email and password fields appear only once a valid invite code is entered, so nobody fills in a long form only to be turned away.

## [4.43.1] - 2026-12-05

### Fixed
- In Admin → Marketing, each post now shows its full tracking link with a "Copy link" button, instead of a shortened one you couldn't copy.

## [4.43.0] - 2026-12-05

### Added
- **Wordmark upload (Admin → Branding → Logo).** Upload the Frilensa name as a picture (the lowercase "frilensa" lettering) and it replaces the plain-text name in the sidebar, the sign-in page, the Privacy and Terms pages and the header of Frilensa's emails, next to the logo mark. Empty margins are trimmed automatically, and on dark screens it is shown in white. Remove it to go back to the plain-text name.

## [4.42.0] - 2026-12-05

### Added
- **A welcome walkthrough for new accounts.** Right after you set up your business, Frilensa asks a few quick questions: what you do, what you want to get done, and which parts of Frilensa you need (we tick the ones that fit your answers). Then you choose to see **only what you picked** or **everything your plan includes**. You can skip it and see everything.
- **Settings → My features.** Change your choices, or switch between "only my features" and full mode, at any time. This only changes what you see; your plan still decides what is available, and nothing is deleted.
- **Admin → Analytics → What people said they need.** The use case, goals and features people choose, how they heard about Frilensa, and how people on each view get started. A new "Setup choices" export is anonymous.

### Changed
- On the sign-in page, the invite tab is now called "Join the beta".

### Fixed
- The install-app banner no longer covers the Privacy and Terms links on the sign-in page.

## [4.41.1] - 2026-12-05

### Fixed
- Frilensa's emails now show your uploaded Frilensa logo with the name beside it, in a neat white tile on the header, instead of a plain square around the logo.

## [4.41.0] - 2026-12-05

### Added
- **Sign in with an emailed link**: on the sign-in page, enter your email and tap "No password? Email me a sign-in link". Frilensa emails a branded link; tapping it signs you in, with no password. The link works once and expires in about an hour, and it signs you in on whichever device opens it. Password sign-in and Google sign-in work as before.

### Security
- The sign-in link is only ever emailed to an address that already has an account, and the page answers the same either way, so it can't be used to send email to strangers or to find out who has an account. It is rate-limited, and new accounts still follow the sign-up rules (open, invite-only, closed).

## [4.40.0] - 2026-12-05

### Added
- **Invite a tester** (Admin → Access): type a person's name and email and Frilensa emails them a branded invitation with their name on it and a personal sign-up link. The link works once, for that email address only, and opens sign-up with the invite and email already filled in. You can resend it, and see when it was emailed.
- **Beta sign-up form** for your campaign posts: switch it on in Admin → Access and the sign-in page offers "Request beta access" (while sign-ups are Invite only). People give their name and email and are emailed a personal sign-up link. You set the total places, the most per day, how long the link works and the plan they get, and see who asked and who has joined. Link posts to `/?beta=1` with the campaign tags and sign-ups are credited to the campaign. It is off until you switch it on.
- **Facebook and Instagram links in every email Frilensa sends**: shown as buttons in the footer, set in Admin → Branding (they start as Frilensa's own pages and can be changed or cleared).

### Security
- The beta form is protected like the booking form (rate limits, a hidden trap field, a signed form that can't be sent instantly, a daily cap and a limit on total places). It emails only the address just entered, once a day at most, and nothing else. Deleting an account also removes its beta request and any invite made for that address.

## [4.39.0] - 2026-12-05

### Added
- **Chat on WhatsApp** in the client portal: clients get a WhatsApp button beside Messages that opens a chat with the business, using the business's WhatsApp contact (or its phone number). It only appears when the business has a usable number.

## [4.38.1] - 2026-12-04

### Fixed
- When Claude can't be reached in Admin → Marketing (ideas and post drafts), the message now says what Claude answered (for example a billing, model or network problem) instead of only "couldn't be reached", so the cause can be found and fixed.

## [4.38.0] - 2026-12-03

### Added
- **AI usage** in the Super Admin panel (Health → AI usage): what Frilensa's AI uses and costs. See spend this month and where it is heading, calls, tokens (in, out and cached), web searches, failed calls and average response time, with a cost-per-day chart and breakdowns by feature (assistant, receipt scanning, categorising, project scopes, marketing drafts and ideas) and by model. The heaviest users this month are listed too.
- **Budget**: set a monthly AI budget. Admins are emailed when spend reaches 80% and 100%, and you can choose to pause AI features once it is used up (receipt scanning then falls back to its basic reader) until you raise the budget or the month ends.
- **Editable prices**: costs are estimates from a price table you can adjust to match your Anthropic and Google bills. A model with no price is called out so its cost is never silently zero.

### Security
- Usage records hold names and counts only (feature, model, tokens, time), never what anyone typed or what the AI replied, and are removed with the account.

## [4.37.0] - 2026-12-03

### Added
- **Ideas from the Marketing Brain** (Admin → Marketing → Ideas). Press "Recommend ideas" and the Brain thinks about the calendar (Christmas, Easter, Fiji Day, cyclone season and more), what the app does today, your audiences, industry and service content, rules and compliance news, and trends such as El Niño and water supply. It suggests campaigns from safe to out of the box, each with a hook, three post ideas, a visual idea, why now and what to check. Steer a round with a note, and keep standing guidance for every round.
- **Check current news**: the Brain can search the web for news and rules. A source link is kept only if the search really found it; rules, tax and deadline claims with no source, and sensitive topics, are flagged for checking.
- **Auto-suggest**: switch it on and the Brain adds a fresh round of ideas to the list about once a week. It never posts or plans anything by itself.
- **Plan campaign** turns an idea into a new campaign with the angle, opening line and sources filled in. Ideas can be saved, dismissed, and show which campaign they became.
- **Mark as posted**: after you copy an approved post and post it yourself, mark it as posted so the campaign shows what has gone out.

### Changed
- Auto-posting to Facebook (from 4.36.0) is hidden by default. Tick "Show auto-posting to Facebook" at the bottom of Admin → Marketing to use it; posts are otherwise copied and posted by hand.

## [4.36.0] - 2026-12-03

### Added
- **Schedule and post to Facebook from Admin → Marketing.** Approve a post, pick a date and time (Fiji time) and an optional picture, and Frilensa sends it to your Facebook Page at that time. You can reschedule, pause, cancel or post it now, and each post shows whether it went out, with a link to it, or why it didn't.
- A **Posting** tab to connect your Facebook Page (the token is kept encrypted and never shown again), switch posting on or off (off until you turn it on), and set a daily limit.

### Security
- A scheduled post only goes out if it is still exactly as approved: editing it, unapproving it or deleting its campaign holds it. A post more than 12 hours late is held rather than sent late, each post is sent at most once, and a post that may have gone out when Facebook didn't answer is never retried automatically.

### Changed
- Deploying now also sets up a job that checks for due posts every 5 minutes.

## [4.35.0] - 2026-12-03

### Added
- **Sign-up funnel** in Admin → Analytics: of the people who signed up in the period, how many verified their email, opened the app, added a client, made a document, issued an invoice and moved to a paid plan, with the share at each step and how many days it typically takes.
- **Where sign-ups came from**: sign-ups, people who made a document and paying customers for each campaign link from Admin → Marketing (and "Direct" for the rest).
- **Retention by sign-up week** now looks at the app days each person used over the last 90 days, so the cohort table fills in properly for all eight weeks.
- A **Sign-up journeys** export for studies (anonymous ids: days from sign-up to each first step, by campaign).
- A **Rebuild** button in Admin → Analytics that fills in the daily totals and everyone's history from stored usage. Press it once after this update.

### Changed
- **Analytics stays fast as Frilensa grows.** Each day's usage is now added up once (a daily total), so the report reads a few hundred small records instead of every person's usage for the period. Weekly and monthly active people are counted by the database.

## [4.34.0] - 2026-12-03

### Added
- **Delete businesses you don't need.** Settings → Businesses and branding now opens with a list of all your businesses. Tick any you don't need, such as sample businesses from earlier versions, and delete them together. You confirm by typing DELETE, and you're told first how many documents and other records go with them, including any issued invoices you may need to keep. At least one business always stays, and each one has an Edit button.

### Fixed
- **Deleted businesses stay deleted.** Deleting a business now also removes its suppliers, staff, pay runs, money accounts, contractor and tax records, and any clients only that business worked with. Your phone or another browser can no longer bring back something you deleted elsewhere.

## [4.33.0] - 2026-12-03

### Added
- **Branded emails.** Every email now uses one clean, branded layout that reads well in Gmail, Outlook and Apple Mail, on phones too.
  - **Frilensa's own emails** (payment reported, new bookings, sign-up and plan emails) use the branding in Admin → Branding: the logo in the header, the primary colour for the header and buttons, the accent colour, and a footer with the support email and footer note. Change the branding once and every email follows.
  - **Emails a business sends its clients** (payment reminders and booking acknowledgements) use that business's own colour and logo, with a small "Sent with Frilensa". Invoices and quotes sent by email now show the business's logo too.
- **Preview and test** in Admin → Branding: see how both kinds of email look, and send yourself a test.

## [4.32.0] - 2026-12-03

### Added
- **The Marketing Brain now writes the posts.** Open a saved campaign and press **Draft all posts with Claude**: Claude writes every post from the brand kit in your voice, in batches, while you watch the progress.
  - **Checked before you see it.** Each draft is checked for posts that are too long for the channel, words on your avoid list, guarantee or approval claims, anything that looks like a customer quote, and numbers that aren't in the brand kit. Anything doubtful is flagged.
  - **You decide.** Edit any post, approve it, reject it, or ask for a rewrite with a note ("shorter", "more about M-PAiSA"). A flagged post can only be approved once you tick "I've checked it".
  - **Ready to publish.** **Copy approved posts** gives each one with its date, channel, campaign link, hashtags and image description. Frilensa still never posts anything itself.

## [4.31.1] - 2026-12-03

### Fixed
- The 4.31.0 update couldn't be installed on the server: the feature list the Marketing Brain reads was left out of what gets uploaded for the build.

## [4.31.0] - 2026-12-03

### Added
- **Marketing Brain** in the Admin panel (Admin → Marketing). It knows Frilensa inside out because it reads the app itself: branding and colours, every finished feature, recent releases, plans and prices, help topics, and platform totals. Plan a campaign by choosing a goal, an audience, the channels (Facebook, Instagram, TikTok, LinkedIn, X) and the dates. You get:
  - a posting plan;
  - a prompt that has Claude write every post, on brand;
  - a prompt for the visuals with Higgsfield, Adobe Express or Canva;
  - a link for each channel.

  Every prompt carries the rules: only real features and prices, no made-up reviews or numbers, and a person approves every post. Nothing is posted from Frilensa.
- Set the brand voice, audiences, words to use and avoid, hashtags and visual style in Admin → Marketing → Brand kit, and copy or download the whole kit.
- Sign-ups that arrive through a campaign's links are counted for that campaign, by channel. Only the campaign's name is kept with the account.

## [4.30.0] - 2026-12-03

### Changed
- **Settings is organised into sections.** On a computer, a menu on the left lists every setting, grouped under Account, Business, Getting paid, Connections, Data and Help, with a search box. On a phone you get a tidy list to tap into, with a back button (your phone's back gesture works too). Team and accountant access now lives in Settings with everything else. Each section has its own link, so a reload keeps you where you were.
- **The Admin panel is a full-screen console** with the same menu: Overview, Workspaces, Sign-up and invites, Billing and approvals, Plans and limits, Taxes and fees, Modules, Branding, Directory, Marketplace, Errors and Analytics. On phones it's the same tap-in list.
- **Admin → Workspaces handles any number of accounts.** It loads 50 at a time, most recently active first (or every account), with "Load more", and searches by email on the server. Before, it read every account at once and stopped at 500.
- **Admin → Overview totals are counted by the database**: workspaces, active this month, new this week, paid plans and documents, with shortcuts to finding an account, approving payments, reviewing listings and checking errors. Before, they were worked out from the first 500 accounts.

## [4.29.1] - 2026-12-03

### Security
- Other websites can no longer show Frilensa pages inside a frame, so nobody can disguise the sign-in page, the "Connect an app" page or your settings to trick you into clicking something. Only your booking page can still be embedded in your own website, as before.
- Browsers are now told always to use the secure (https) address for frilensa.com.
- Updated the server's building blocks to versions with known security problems fixed, including the web server and the way it reads addresses. The few remaining warnings are inside Google's and Firebase's own libraries, in features Frilensa doesn't use, and will clear as those libraries update.

## [4.29.0] - 2026-12-01

### Added
- Frilensa can now send email through **Resend**, the same email service Packer Tools uses. Once it's set up, invoices, quotes, receipts, reminders and notifications all go through it. SendGrid still works for anyone who hasn't switched.

### Changed
- Emails you send to clients (documents and reminders) now come from your business's name.

### Fixed
- **Send test email** showed an empty red box when sending failed. It now says why, in plain words: for example, that the sending domain isn't verified yet or the API key was refused. It also says which address the test came from. Sending a document by email gives the same kind of explanation when it fails.

## [4.28.0] - 2026-11-30

### Added
- **Frilensa as the billing side of Packer Tools.** Crews can press "Connect billing" in Packer Tools, sign in or sign up to Frilensa, name their business in one short step, and allow the connection. Their gear, quotes, invoices and payments then work across both apps.
- **Services kept from synced gear.** Each item from Packer Tools now gets its own service at its day rate, plus a weekly service when it has a week rate, kept up to date as the gear changes there. A service you edit yourself is left alone (the item shows as changed instead), and gear removed in Packer Tools makes its service inactive. Turn it off in Services → Synced gear. These services don't count toward your plan's service limit.
- **Quotes and invoices from other apps, once each.** An app can tie a draft to its own reference (such as a rental), so sending it twice never makes two drafts, and its lines can use your services or synced gear at your rates. Every document now has a link that opens it in Frilensa for you to review and send.
- **Rentals over several days in booking requests**, checked against the days the gear is booked or away in Packer Tools. Booking forms show those days for each piece of gear.
- **New webhooks:** a quote from an app is accepted, and its invoices are part paid or paid, so the app can hold or release gear.

### Changed
- When an app's request goes over your plan's limit, the message now says which limit, and what the next plan allows. (Plan limits still only apply once paid plans are switched on.)
- An email verification link sent while you're connecting an app brings you back to that connection.

### Security
- Connecting an app now follows the sign-up rules: when sign-ups are invite-only or closed, an account that isn't allowed is sent back to the app with a reason instead of being connected.

## [4.27.0] - 2026-11-15

### Added
- **Record takings** on Home: log a day's cash, card, M-PAiSA or MyCash sales without making an invoice. Pick the account the money went into and whether it includes VAT, and see today's, this week's and this month's takings at a glance. Takings count as sales in your VAT return, your reports and your account balances.
- **Customer statements**: a new Statement tab on each client shows everything invoiced, credited and paid between two dates, with the balance brought forward, a running balance, how late the amount owing is, and the invoices still to pay. Print it or save it as a PDF, or send a short summary with payment links by WhatsApp or SMS. It matches Who owes you and your reports.

### Fixed
- Credit notes now reduce the balance of the invoice they credit in the books, so a client's statement and aged receivables show the right invoice as owing.

## [4.26.0] - 2026-11-15

### Added
- **Home → Who owes you:** invoices sent and not yet paid, most overdue first, with how many days overdue. **WhatsApp** and **SMS** buttons open a friendly reminder in your own WhatsApp or messages app, ready to send: the client's name, the invoice number, what's outstanding, the due date and the link to view and pay online. Fiji numbers without +679 are filled in; if a client has no phone number, WhatsApp asks who to send it to.
- **Choose the account** when you record a payment from a client ("Paid into account") or an expense ("Paid from account"). Left as it is, the money goes where its payment method points, as before, and the form shows which account that is.

## [4.25.0] - 2026-11-14

### Added
- **Settings → Team and accountant: share your books.** Invite your accountant or a bookkeeper by email, as:
  - **Accountant (look only):** sees your invoices, expenses, bills, bank, payroll and reports, but can't change anything.
  - **Bookkeeper (can change):** can also add and change records.

  Up to 10 people. They sign in with their own free account; the invitation works once, only for the email you invited, for 14 days, and you get an email when they accept. Change what someone can do or remove them at any time.
- **Opening books shared with you:** they're listed under Settings → Team and accountant. While you're in someone else's books a banner says whose they are, and "My books" takes you back. An accountant with no books of their own goes straight to the books they were invited to, and can sign up even when sign-ups are by invitation.

### Security
- People you share your books with never see your AI assistant chats, can't change whose books they are or delete them, and nothing from shared books is kept on their device. Sending to clients, online payments, AI and the marketplace stay with the owner's own login. The database rules enforce all of this, not just the app.
- The privacy policy now explains sharing your books (updated 14 November 2026).

## [4.24.0] - 2026-11-14

### Added
- **Finance → Reports: the reports your accountant asks for**, each ready to download as CSV or print and save as PDF:
  - **Balance sheet:** what the business owns and owes on any date (bank and cash, money clients owe you, tax withheld by clients, bills you owe, VAT, PAYE, provisional tax and FNPF owing, cards and overdrafts), with equity and profit to date. Assets always equal liabilities plus equity.
  - **Cash flow:** money in and out of all your accounts between two dates, grouped into clients, other income, suppliers and expenses, wages and FNPF, tax paid to FRCS, owner, and transfers, from the opening to the closing figure.
  - **Who owes you:** money owed by each client on any date, by how late it is (not due yet, 1–30, 31–60, 61–90, over 90 days), with the invoices.
  - **What you owe:** unpaid supplier bills by how late they are.
  - **Sales by client:** invoiced (less credit notes) and received, for any period.
  - **Trial balance** and **general ledger** (every entry on every account, with balances brought forward and running balances).
- Quick date ranges: this month, last month, this year and last year.
- All the reports and the account balances come from one set of double-entry books that Frilensa works out from what you record, so the figures always agree with each other.

## [4.23.0] - 2026-11-14

### Added
- **Finance → Accounts: bank accounts, cash, credit cards and mobile money (M-PAiSA, MyCash) with their balances.**
  - Add each account with its balance on a date, from your statement. From then on Frilensa keeps it up to date from everything you record: payments from clients, expenses, bill payments, contractor payments, pay runs, and PAYE, FNPF and provisional tax paid.
  - Money goes to the right account by its payment method (an account's "payment methods", such as "BSP" or "M-PAiSA"), or to your main account. A credit card shows what you owe on it.
  - Open an account to see its activity with a running balance, and **move** anything that landed in the wrong account. Anything Frilensa can't place waits under "Not assigned".
  - See balances on any date, and the total money across your accounts. Close an account you no longer use; its history stays.
- When you pay a supplier's bill you can choose the account it was paid from.

## [4.22.0] - 2026-11-14

### Added
- **Finance → Bills: bills from suppliers that you pay later.**
  - **Add a bill** with the supplier, their invoice number, the bill date and due date (worked out from the supplier's payment terms), category, project, and the VAT in it.
  - **Pay a bill** in full or in parts, by bank, M-PAiSA, MyCash, cash, cheque or card. Each payment appears in your ledger on the day you pay; an unpaid bill doesn't touch your bank.
  - **Status:** each bill shows unpaid, part paid, overdue or paid. **"You owe" and "Overdue"** totals, plus a table of **what you owe each supplier by how late it is** (not due yet, 1–30, 31–60, 61–90 and over 90 days).
  - **Void a bill** entered by mistake, with a reason. It stays on record but counts for nothing. Paid bills can't be voided or deleted.
- **Suppliers:** a supplier list with TIN, VAT registration, payment terms, usual category, contact details and their bank or M-PAiSA details for paying them. Add one from the bill form by typing a new name.
- Bills can also use the **Rent** and **Materials** categories.
- The Finance tabs scroll sideways on phones, so every tab stays readable.

### Changed
- **VAT return:** a bill's VAT counts on the bill date on the invoice basis, and as it's paid on the payments basis. Void bills are left out.
- **Contractor payments** now show in your ledger as what you actually paid out (after the tax withheld), not the gross amount.

## [4.21.1] - 2026-11-13

### Fixed
- Synced gear marked missing in Packer Tools now shows as missing in Frilensa, instead of available.

## [4.21.0] - 2026-11-13

### Added
- **Services → Synced gear: gear from Packer Tools (and other inventory apps) in Frilensa.** Once your gear app is connected to Frilensa, your gear appears here and stays up to date: name, brand, model, serial number, quantity, day and week rates, kit contents, status and booked dates.
  - **Add as service:** one item or all at once. Each becomes a service with its day rate, kit contents and serial number, ready for quotes, invoices and your rate card.
  - **Change alerts:** when an item changes in your gear app, it's flagged so you can update its service. Your own name, unit and tax settings are kept.
  - **List on marketplace:** starts a listing filled in from the gear, with the kit as included items.
  - **Open in Packer Tools:** links straight to the item in your gear app. Gear removed there stays in Frilensa, marked as removed.
- **For developers:** gear sync routes in the API (`/api/v1/gear`: add or update one item, a batch of up to 100, list, and remove). They work with a draft-access API key or an OAuth connection, which can now be made for the REST API as well as the MCP server. See the API docs.

## [4.20.0] - 2026-11-13

### Added
- **Finance → Payroll: pay employees with PAYE and FNPF.**
  - **Employees:** name, TIN, FNPF number, tax code, tax residence, how often they're paid (weekly, fortnightly or monthly), and a salary or an hourly rate, with start and finish dates.
    - Tax codes: P for their main job, S for a second job, or no declaration yet.
    - If you paid someone with another payroll earlier this tax year, enter their totals so far so PAYE stays right for the year.
  - **Pay runs:** pick the period and pay date, and everyone due is added. Adjust hours, overtime and bonuses, untaxed reimbursements and other deductions, and see gross pay, PAYE, FNPF and net pay for each person, plus what to send, what goes to FRCS and FNPF, and what it costs you.
    - **PAYE** follows the FRCS method (Regulation 6). For tax code P it works on the year to date with the FRCS tax tables, so bonuses and pay changes are taxed correctly and the year adds up. Tax code S and no declaration pay 20%. Non-residents use the non-resident tables.
    - **FNPF:** 8% from the employee and the employer's share by pay date. That's 10%, or 8% from 1 August 2026 to 31 July 2027 under the 2026–2027 Budget. There's an optional extra employer top-up up to 10%.
  - **Mark a run as paid:** the wages and your FNPF go into your expenses (a new "Wages & Salaries" category) and you get payslips to print or save as PDF. Reopen a run to change it.
  - **Monthly PAYE and FNPF:** totals for each person, ready to download as CSV, with due dates. PAYE is due to FRCS by the end of the next month, and the FNPF contribution schedule by the 14th. Record what you've paid. A reminder shows anything still owing, and whether PAYE is overdue.
  - **Tax withholding certificates** for each employee for the year.
- **Admin:** FNPF rates (including the temporary employer rate and its dates) and the 20% secondary rate are in Admin → Taxes and fees.

## [4.19.0] - 2026-11-13

### Added
- **Finance → Contractors: non-resident withholding tax.** For paying people and companies who aren't resident in Fiji, such as an overseas colourist, a visiting crew member or a foreign post house:
  - Mark a contractor as not resident in Fiji, with the country they're resident in, whether they're a company or a person working on their own, and whether they have a permanent establishment (a branch or office) in Fiji.
  - **Pay** them in their own currency. Frilensa converts it to FJD and works out the tax: 15% of the invoice, or the rate in Fiji's tax treaty with their country. Treaty countries are Australia, New Zealand, the UK, Japan, South Korea, Singapore, India, Malaysia, Papua New Guinea, Qatar and the UAE. Under most of these treaties a fee for services isn't taxed in Fiji at all, and Frilensa tells you so. No tax applies when they have a permanent establishment here. You can change the result, with a reason.
  - Choose **take it off the invoice** (they get the invoice less the tax) or **gross up** (you pay the tax on top and they get the full invoice), and see exactly what to send them.
  - Optionally note the reverse-charge VAT on the imported service, for your VAT return.
  - The payment is saved as an expense for what it costs you, with a **non-resident withholding tax statement** for the payee.
  - A reminder shows tax still to pay FRCS. It's paid when you apply for tax clearance, before the bank sends the money overseas. Record the payment and clearance number when it's done.
- **Admin:** the non-resident withholding tax rate is in Admin → Taxes and fees.

### Changed
- Payments to non-residents are kept out of the monthly provisional tax summary and the provisional tax totals.

## [4.18.0] - 2026-11-13

### Added
- **Finance → Contractors: provisional tax on payments to contractors.** For businesses that pay crew, freelancers and other people for services in Fiji:
  - Keep a list of contractors with their TIN, whether they're VAT registered, whether there's a written agreement, what you expect to pay them this year, and any certificate of exemption (with its expiry).
  - **Pay** a contractor and Frilensa works out whether to withhold 5% provisional tax, following FRCS rules: a written agreement (invoices and purchase orders don't count), FJD 1,000 or more in the year, on the amount excluding VAT, and none for people with a valid certificate of exemption. It shows why, and what to pay them.
  - When a contractor passes FJD 1,000 part way through the year, you can also withhold on their earlier payments. You can change the result, with a reason, which is kept with the payment.
  - Each payment is saved as an expense (Subcontractors, with any VAT to claim) and gets a numbered **withholding certificate** to print or save as PDF. There's an **annual certificate** for each contractor too.
  - A **monthly provisional tax summary** lists everyone you paid that month (people with a certificate of exemption included) with their TIN, COE number, gross paid and tax withheld, ready to download as CSV. It shows the due date (the end of the next month), and you can record what you paid FRCS. A reminder shows any month still to pay, and whether it's overdue.
- **Tax a client withheld from you.** When you record a payment on an invoice, enter any provisional tax the client withheld (one tap works out 5% of the invoice excluding VAT). The invoice counts as paid in full, your books show the money banked and the tax credit separately, and Finance → Contractors totals the tax withheld from you for the year and which withholding certificates you still need to get.
- **Admin:** the provisional tax rate and yearly threshold are in Admin → Taxes and fees, so they can follow FRCS changes.

### Fixed
- The Record payment window could throw a React error when it opened, because parts of it only ran while it was open.

## [4.17.0] - 2026-11-08

### Added
- **Admin → Analytics:** how Frilensa is used, for any period (7 days to a year):
  - **People:** accounts, sign-ups, sign-in methods, verified emails, people active today, this week and this month, a daily chart of active people and sign-ups, and weekly retention (the share of each week's sign-ups who came back 1 to 4 weeks later).
  - **App use:** the most used screens and actions, and phone or desktop.
  - **Workspaces and plans:** how many, how full (clients, documents, projects), and who's on which plan.
  - **Money flowing through Frilensa:** invoices issued, paid and owing by currency, invoice status, and the share of quotes won.
  - **Bookings:** requests by day and by channel (booking page, widget, rate card, marketplace, API), and how many became quotes; directory listings and bookings.
  - **Marketplace:** listings by status, top categories and towns, requests and confirmed rentals.
  - **Plan revenue, AI scans, assistant use, API keys, webhooks and screen errors.**
  - **Exports for studies:** users, app use by day, documents, booking requests and marketplace listings as CSV files, with anonymous ids instead of people, and no names, emails, client details or anything typed.
- The app now records which screens and actions are used (names only, counted per person per day) to power these reports. These records are deleted with the account and after about 13 months.

### Changed
- The privacy policy explains the usage statistics and that research only uses anonymised exports.

## [4.16.0] - 2026-11-08

### Added
- **Admin → Modules:** super admins can switch each part of Frilensa on or off for everyone, and set its limits. Switched-off modules are refused by the server, hidden in the app (with a short note where their settings were), and nothing is deleted.
  - **Marketplace:** on/off, whether a user's first listing is reviewed, listings per user, photos per listing.
  - **Booking page and widget:** on/off, booking requests a day per business, whether acknowledgement emails may be sent.
  - **Rate cards, client portal, emailing documents, projects, finance and bookkeeping, AI tools:** on/off.
  - **Pay now:** on/off, and card and PayPal on/off.
  - **AI assistant:** on/off, and messages a month per user.
  - **Public API and MCP:** on/off, the MCP server on/off, and API keys per user.
  - **Webhooks:** on/off (nothing is sent while off) and webhooks per user.
  - **Daily automation:** on/off, retainer invoices on/off, overdue reminders on/off.
  - Areas with their own tab (sign-ups, plans, paid plans, taxes and fees, directory, marketplace content, branding) are linked from the same page.

## [4.15.0] - 2026-11-08

### Added
- **Plan features apply** once paid plans are on: recurring invoices and retainers, the client portal, quotes and invoices in other currencies, your own logo and brand colours, bank statement import, your own taxes and fees, AI receipt scanning and PDF downloads follow each plan's switches in Admin → Plans. Trying one that isn't in your plan opens the plan picker saying which plan has it. Nothing you've already made is removed: existing portal links, retainers and branding keep working, and the daily job just doesn't create new retainer invoices without the feature. The API refuses documents in another currency without it.
- **Receipts for plan payments:** every approved payment gets a numbered receipt (FRL-2026-0001…), or a tax invoice showing the VAT included when Frilensa is VAT-registered, with Frilensa's legal name, TIN and address from Admin → Billing. Open, print or save them from Settings → Plan (admins from Admin → Billing).

### Changed
- **Terms of use:** a new "Plans and paying Frilensa" section (prepaid plans, no automatic renewal, how to pay, limits, what happens when a plan ends, refunds, and plans we give), and the privacy policy now mentions plan payment details. Please have these reviewed.

## [4.14.0] - 2026-11-08

### Added
- **Paid plans, ready to switch on.** Nothing changes until an admin turns on paid plans in Admin → Billing; until then everyone keeps switching plans for free (early access).
  - Plans are **prepaid** for a month or a year: nothing renews or charges by itself. Paying again before the end adds to the paid time.
  - **Ways to pay:** bank transfer, M-PAiSA or MyCash (the customer enters their reference and an admin approves it once the money arrives), or card and PayPal with Frilensa's own PayPal account (confirmed straight away, charged in AUD, USD or NZD at the rate you set, since PayPal can't charge FJD).
  - **Limits apply** once paid plans are on: invoices a month, clients, services, businesses, projects and AI receipt scans. Reaching one opens the plan picker with the reason. The API also refuses new clients or invoices beyond the plan.
  - **Reminders:** emails 7 days and 1 day before a plan runs out; after the grace days you set, the account moves back to Free (nothing is deleted) and is emailed.
  - **Early access:** set the date early-access Pro and Premium plans keep working until, so people have time to pay.
  - **Settings → Plan** shows your plan, how long it's paid for, payments waiting to be confirmed, past payments, and what you've used against each limit.
  - **Admin → Billing** (replacing the empty Payments tab): switch paid plans on, set payment details, approve or reject transfers, and see who's on a paid plan and what's been received. Changing someone's plan in Admin → Workspaces gives them that plan.

### Changed
- Your plan is now kept on Frilensa's servers, so it can't be changed by editing data on a device. The directory's "paid plans only" check uses it.
- Invites that come with a plan give that plan on the server.

### Fixed
- Rental checks in the test suite no longer depend on fixed dates.

## [4.13.0] - 2026-11-08

### Added
- **Rate conditions on the booking page and website widget.** Customers choose the condition that fits their project (for example local production, international production in Fiji, or overseas work), and the prices, currency and VAT follow it, as on the rate card. The booking arrives in that currency, priced by the server, with the condition shown in the booking details, and the quote you create from it has no VAT for VAT-free conditions. A service with no rate in that currency shows "Price on request".
- **Booking API:** the booking form now includes the business's `conditions` and each service's `conditionRates`, and a booking request can send `conditionId` to be priced by it (see the API guide).

## [4.12.0] - 2026-11-08

### Added
- **Rate conditions:** charge different rates for the same service depending on the job. For example, location audio recording at FJD 600/day for a local production, FJD 900/day for an international production hiring you in Fiji, and AUD 1,000/day for overseas work (AUD 400 gear + AUD 600 labour).
  - Set up your conditions under Services → Rate conditions, or start from a ready-made set: film, video and audio production (local, international in Fiji, overseas), type of client, or where the work is. Each condition has its own currency, a short note for clients on when it applies, and can be marked **No VAT** (e.g. work done overseas).
  - When you edit a service, set its rate for each condition, and optionally **split it into parts** such as gear and labour. Leave one blank to use your standard rate.
  - **Rate cards:** clients choose the condition that fits their project; prices, currency and VAT follow it, the other conditions' rates are shown for comparison, and the request (and the quote you create from it) comes in that currency, without VAT for VAT-free conditions. A service with no rate in that currency shows "Price on request".
  - **Quotes and invoices:** when you add a catalogue item, pick the condition. An empty quote switches to that condition's currency; otherwise the rate is converted for you to check. VAT-free conditions turn tax off, and gear and labour can go on separate lines.
  - The rate sheet lists each service's rates by condition.
- **Marketplace service listings** can have rates for different jobs too (each with its own currency, optionally split into gear and labour). Requesters choose the one that fits, and the request arrives in that currency with each part as its own line.

## [4.11.1] - 2026-11-08

### Fixed
- Project scope: you can now change a deliverable after adding it (tap it in Edit section), move deliverables up and down, and see the whole list instead of only the first few.
- Project scope: editing a section that was created without an internal id (older projects and some templates) added a copy instead of changing it. It now edits the section, and deleting such a section works too.
- A deliverable typed into the box but not yet added with "+ Add" is no longer lost when you save the section.

### Changed
- Scope sections have a clear Edit button, an "Edit deliverables" link, and arrows to reorder sections.

## [4.11.0] - 2026-11-08

### Added
- Rental bookings in the marketplace, for equipment, vehicles, event and AV hire:
  - **Availability calendar.** Renters pick their pick-up and return days on a calendar that shows which days are booked out (or, for items you have several of, how many are free). Dates are held when the owner confirms a request or blocks them, and the server refuses requests for dates that are taken.
  - **Owner calendar** in Market → My listings (the calendar button on a rental): confirm requests (which holds the dates and emails the renter), block dates for servicing or other bookings, and free them again.
  - **Deposits:** ask for a refundable bond or a deposit up front, as a fixed amount or a percentage of the booking. Renters see it before they request.
  - **Included items and add-ons:** list what comes free with the hire (e.g. a kit lens), and optional add-ons renters can choose, free or charged once or per day (e.g. SD cards, a second lens, a child seat).
  - **Dry or wet hire:** offer equipment only, with an operator, or both, with the extra rate for the operator. For vehicles this reads as self-drive or with a driver.
  - **Pick-up and return:** your locations with addresses, return to a different location, delivery with a fee, and pick-up and return times within your hours. Hourly rentals are charged by the hour; daily rentals by 24-hour periods when times are given.
  - **How many you have,** so several renters can book the same item on the same days, and a **minimum hire**.
  - The renter sees the price build up as they choose, and the server works out the same price. The request arrives in your inbox with each charge as its own line, ready to quote.
- **Brands:** admins add brands with their logos in Admin → Marketplace. Listers pick the brand from a list (or type one under Other), the logo shows on the listing, and renters can filter by brand. Renaming a brand updates its listings; removing one keeps the name on them.
- New categories: rental cars, vans and minibuses, trucks and utes, motorbikes and scooters, drivers and chauffeurs, AV equipment, LED screens and projectors, event power and generators, and decor and tableware.

### Changed
- "Audio, music and events" is now "Audio, AV and event hire", and "Transport and marine" is now "Vehicles, transport and marine".
- For agent listings, admins confirm rental dates from the listing's calendar in Admin → Marketplace.

### Fixed
- Requests to rent no longer ask for the number of days separately from the dates; the price comes from the dates and times.

## [4.10.0] - 2026-11-07

### Changed
- The directory switches in Admin → Directory ("Public directory" and "Paid plan required to be listed") now apply to every account and are enforced. Before, they only changed the admin's own account and had no effect.
  - When the directory is off, nobody can browse, list or book through it; people see that it's closed, and their existing bookings stay under My bookings.
  - When a paid plan is required, free accounts can't list, and listings from accounts that have since moved to the free plan are hidden and can't be booked. Turn it off to let every plan list.
- Businesses that are no longer allowed to list can still remove their listing.

## [4.9.0] - 2026-11-07

### Changed
- Plans (names, descriptions, prices, limits and features), the Fiji taxes and fees every business can apply, and the standard VAT rate are now set once by Frilensa admins and reach every account. Before, changes in Admin → Plans and Admin → Taxes and fees only changed the admin's own account. Invoices and quotes already issued keep the rates they were issued with, and each business's own VAT rate in Settings still applies to its invoices.
- The plan picker shows the plans as admins set them, with an annual price of twelve months less 20%.
- New accounts start with the standard VAT rate admins set.
- Admins can now rename plans and edit their descriptions. Removing a tax or fee asks first.

### Fixed
- Taxes and fees an admin turns off no longer appear when creating invoices and quotes (documents that already use one keep it).

### Removed
- The unused "Default currency" and "Require TIN" switches in Admin → Taxes and fees. They had no effect.

## [4.8.0] - 2026-11-07

### Added
- **Marketplace (beta)**, in the menu and public at frilensa.com/marketplace.
  - **Gear** to **rent** or **buy** (switch at the top), and **Services**. Search, and filter by industry, category and town; sort by newest or price. Eleven industries, each with its own gear and service categories.
  - **Send a request** to rent (choose the dates), make an offer to buy, or ask for a service quote. Anyone can browse; requests and listings need an account.
  - **List your gear or services** under **Marketplace → My listings**, with up to 6 photos (resized on your phone before upload), rent and sale prices, condition, brand and model. You can edit, hide or delete them, and see the requests you sent.
  - **Requests for your listings arrive in your inbox** on Home ("From the marketplace"), with an email, so you can **Create quote** and invoice as usual.
  - A user's **first listing is reviewed** by the admins before it goes live; after one is approved, their listings go live straight away.
- **Admin → Marketplace**: approve or reject listings waiting for review (the seller sees the reason), hide or delete any listing, and **list for a provider** with Frilensa as their agent. Those listings show "Listed by Frilensa", and their requests come to the admins, who record progress and the commission earned. The commission terms are never shown publicly.
- On phones, **Market** replaces Directory in the bottom bar. The directory is still in the desktop menu and linked from **Marketplace → Services**.
- The privacy policy now covers the marketplace.

## [4.7.0] - 2026-11-07

### Added
- **Delete my account** in **Settings → Your account**. It permanently removes your workspace, documents, online invoice links, client portal access, booking pages, rate cards, listings, uploaded files, API keys, connected apps, webhooks, PayPal connection and sign-in. You type DELETE and confirm with your password (or Google) first, and you're reminded to download a backup.
- **Privacy policy** (frilensa.com/privacy) and **Terms of use** (frilensa.com/terms). They're linked from sign-up, the sign-in page, Settings and online invoices.
- **Admin → Sign-ups**: choose who can create an account (open, invite only or closed) and make invite codes. An invite can be for one email or anyone, give a plan, have a number of uses and an expiry date, and comes with a sign-up link to copy.

### Security
- **Sign-up settings are now enforced.** The old invite-only and closed settings were only checked in the visitor's browser, against settings nobody else could see, so they did nothing. Now the server and the database rules decide: a new account can't create a workspace until it's approved. People who already have an account are unaffected.
- Made-up invite codes no longer work. Before, any code starting with "BULA-", "SUVA-" or "VIP-" was accepted as a Pro invite.
- **For the operator:** this release changes `firestore.rules`. Answer **y** when the deploy asks to publish the rules.

### Removed
- The email and phone verification-code switches and the idle sign-out setting from the admin panel. They were stored in the admin's own account, so they had no effect on anyone else; phone codes were never connected. Each person still sets **Sign out when idle** in their own Settings.

## [4.6.1] - 2026-11-07

### Fixed
- VAT shows its rate once ("Fiji VAT (12.5%)") instead of twice ("Fiji VAT (12.5%) (12.5%)") on PDFs, the editor, the preview, the online copy, the client portal and emails. Other taxes still show their rate, for example "ECAL (5%)".

## [4.6.0] - 2026-11-07

### Added
- **Discounts on quotes and invoices.** Take a percentage or an amount off, with an optional label (for example "Returning client"), and choose when it applies:
  - **Before tax**: VAT and other taxes are charged on the discounted amount.
  - **After tax**: taken off the total after taxes, which stay as charged. Frilensa reminds you to check with your accountant when this is on a tax invoice.
- **Round the total.** Round to the nearest $1 or $10, down to $10 or $100, or type an exact figure (for example 5000) and press **Set total**. A small "Rounding" line takes the total there, and keeps it there if you change the lines. You're warned when the adjustment is large, since a discount is clearer for your client.
- Discounts and rounding appear on the PDF, the online copy, the client portal, emails, receipts and the in-app preview. They carry over when a quote becomes an invoice, and a final invoice less deposits keeps the quote's discount and rounding, so the deposit and final invoices add up to the quote.

### Fixed
- Emailed quotes and invoices now list fees (such as a surcharge) in the totals. Before, the total included them but the email didn't show them.

## [4.5.2] - 2026-11-07

### Changed
- **Totals update while you edit a line.** As you type a new quantity or rate, the subtotal, VAT, other taxes, fees and total update straight away. The line editor also shows the running total (for example "Quote total incl. taxes"), so you can tune a quote to a client's budget, say exactly FJD 5,000.00 including VAT. The same works for retainers.
- Saving a quote, invoice or retainer while a line is still open keeps your changes to that line.

### Fixed
- VAT, other taxes, fees and totals are rounded to the cent, with halves rounded up. For example, 12.5% VAT on 4,444.44 is 555.56, and the total is exactly 5,000.00. Before, a total could be saved with a fraction of a cent (such as 3,151.125) and show a cent different from the sum of its parts.

## [4.5.1] - 2026-11-07

### Fixed
- **Edit a line on a quote, invoice or retainer.** Press the pencil next to a line to change its name, details, quantity or rate in place, then **Save line** (or **Cancel**, or press Esc). The line total and the document totals update as you go. Before, you had to delete the line and add it again. For reimbursable expense lines you can change the wording, while the amount stays tied to the expense.
- Line details now show under each line in the editor, and rates show with cents (for example 1,250.50).

## [4.5.0] - 2026-10-13

### Added
- **App icons from your logo.** Uploading the Frilensa logo in **Admin → Branding** now also makes square 512×512 app icons:
  - a plain one for the browser tab and for installing on computers and Android;
  - a home-screen one with the logo on your primary colour, sized so the round and squircle shapes on Android phones don't cut it off. iPhones and iPads use this one too, so they don't show a black background.
  - Wide or small logos are centred and fitted. Change the primary colour and press Save, and the home-screen icon is remade in the new colour.
- Notifications show the app icon too.

### Fixed
- **Android home screens kept the old Frilensa icon** after a logo was uploaded, because the standard icon was still offered for Android's shaped icons. Once your icons exist, the install manifest lists only your logo's icons, including for app shortcuts.
- A logo uploaded in 4.4.0 gets its icons the next time you press **Save changes** in Branding.

## [4.4.0] - 2026-10-13

### Added
- **Upload the Frilensa logo** in **Admin → Branding**. Drag a file in or choose one (PNG, JPG, WebP or SVG). It's resized for you and checked on the server. You can replace or remove it at any time. Before, the logo could only be a web address.
- **Use logo colours** fills in the primary and accent colours from the uploaded logo.
- A **live preview** of the sidebar, sign-in page, browser tab and phone home screen. It warns you when white letters would be hard to read on your colour, and when a logo is too small or not square enough for an app icon.

### Changed
- **Branding now shows for everyone.** It used to be saved only in the admin's own account, so nobody else ever saw it. The app name, logo, tagline and colours now appear on:
  - the sign-in page, the sidebar, the setup wizard and the install prompt;
  - the browser tab title and icon;
  - the installed app's name, icon and colour.
- The support email and phone show on the sign-in page and in Help, and the footer text shows on the sign-in page.
- Branding changes are made in one go with **Save changes**, instead of being saved, with a pop-up, on every key press. **Defaults** restores the standard Frilensa look, and you then press Save to keep it.

## [4.3.0] - 2026-10-13

### Changed
- **Admin → Workspaces shows your real users** instead of sample accounts:
  - Each person's name, email and businesses.
  - How many clients, documents and projects they have.
  - When they joined, last signed in and last saved.
  - You can search and change a person's plan (Free, Pro or Premium).
- **Admin → Overview** counts real workspaces: total, active in the last 30 days, on a paid plan, and documents and clients across all of them. The made-up revenue figure is gone.

### Removed
- The sample payments in **Admin → Billing**. Nothing records subscription payments yet, so the list starts empty.
- The **Inspect** button on workspaces. It only showed your own data.

## [4.2.0] - 2026-10-13

### Added
- **App errors** in the admin panel. When a screen shows "This screen couldn't be shown", the details are now sent automatically, so the problem can be fixed without a screenshot. Each report shows the message, the screen, the app version, who hit it and how many times, and can be copied or cleared.

### Fixed
- **Fewer crashes from incomplete data.** Services, bank lines, expenses, rate rules, projects, retainers and clients with a missing or garbled amount, rate or name (from older versions, imports or connected apps) are repaired as they load. Before, one such item could stop a whole screen opening.

## [4.1.0] - 2026-10-13

### Changed
- **Services has its own place in the menu**, after Clients, instead of being the last tab in Finance. It has four tabs:
  - **Services**: your catalogue, starter packs, margins and price adjustments.
  - **Rate card & terms**: your shareable rate card and the default terms for quotes and invoices.
  - **Bookings**: what can be booked, booking questions, availability, deposits, and the booking page and website button.
  - **Rate rules**: weekend, rush and after-hours modifiers, with the rate calculator.
- **Finance** now covers P&L and expenses, VAT return, Reconcile, Ledger and **Currencies** (your working currencies and exchange rates).
- On phones, **Services** is in the bottom bar.
- The rate calculator only lists the active business's services, and says what to do when there are no services or rate rules yet.

## [4.0.1] - 2026-10-13

### Fixed
- **Finance → Services** showed "This screen couldn't be shown" for a business with no services yet. It now opens, ready for you to add your first service.

## [4.0.0] - 2026-10-13

### Changed
- **Room to grow.** Your workspace used to be saved as one database record, and Firestore limits a record to 1 MB, so a busy business with years of invoices, expenses and bank lines would eventually be unable to save. Each client, document, project, expense, bank line, business and service is now saved as its own record, so there's no practical limit.
  - Nothing to do: your workspace moves over by itself the first time you save after this update. Until then it opens as before.
  - Saving is quicker on big workspaces: only what changed is sent.
  - Safer when you use more than one device: a device only deletes items it knew about, so a booking or invoice that arrived from elsewhere is never removed by another device that hadn't seen it yet.
- **For the operator:** this release changes `firestore.rules`. `scripts/deploy.sh` publishes them as its last step, as usual. Until they're published, the app keeps saving the old way.

### Fixed
- Business details added to online invoices (registered owner and registration number) no longer leak back into documents in the app.

## [3.16.2] - 2026-10-12

### Removed
- The **Escrow** tab in the admin panel. Its on/off switch, fees and contract list were placeholders: no money is ever held in escrow, and the switch changed nothing. The unused wallet and escrow screen behind it is gone too. Escrow may come back later through PayPal. Card, PayPal and manual payments through **Pay now** are unchanged.

## [3.16.1] - 2026-10-12

### Fixed
- **Cents in amounts.** Several amount boxes only accepted whole numbers, so 12.50 was refused or rounded to 12 or 13. They now take cents. This covers:
  - line item and retainer rates on quotes and invoices;
  - project budgets, scope section costs and billing rates;
  - your hourly rate and service rates during setup;
  - escrow amounts and withdrawals, transfer fees in the exchange rate calculator, and flat changes in **Adjust rates**.
- Totals on **Home**, **Billing**, **Projects** and in project profitability now show cents (for example FJD 1,250.50) instead of being rounded to whole dollars.

## [3.16.0] - 2026-10-12

### Added
- **Delete a business** in **Settings → Businesses** when you have more than one. Its documents, projects, services, retainers, expenses and bookkeeping entries go with it, and its directory listing is removed. Your clients are kept. If the business has records, you type its name to confirm.
- **Directory management for admins.** The admin panel's **Directory** tab now shows the live directory. Admins can edit a listing's details, hide or show it, give or remove the **Verified** badge, and delete listings and bookings.
- **Remove demo copies.** Old sample businesses and bookings saved in your workspace from earlier versions can be cleared from the admin panel in one click.

### Fixed
- **Invoice PDF header.** Logos keep their shape instead of being stretched, and no longer overlap the business address. The business name sits beside the logo.
- Light brand colours (such as pale gold) are darkened on PDFs so headings stay readable on white.
- Document numbers that already start with "#" no longer show "##" on PDFs, in Billing and on the online invoice.
- A Verified badge given by Frilensa is kept when the business updates its listing.

## [3.15.0] - 2026-10-11

### Added
- **Duplicate a project** to set up a similar job quickly. Use **Duplicate** in an open project, or the copy icon on a project card in Grid view.
  - The copy keeps the client, scope, tasks and settings.
  - It starts today, with its end date and task due dates moved by the same amount.
  - Its tasks start again as to-do, with no tracked time.
- **Trading names.** When a business is a registered business name rather than a separate company (for example SLEDIEN Pte Ltd trading as Vibrant), fill in **Registered owner** in the business's details. Quotes, invoices, receipts, PDFs, emails, the online invoice and the client portal then show "SLEDIEN Pte Ltd trading as Vibrant", and the registration number shows on the online invoice too.

### Fixed
- **Edit project** did nothing inside an open project. The form only appeared after going back to the list. It now opens straight away.

## [3.14.0] - 2026-10-11

### Added
- **Webhooks** in **Settings**: tell your website or app the moment a booking arrives or moves on (quoted, quote accepted, invoiced, part paid, paid). Each delivery is signed, and failed ones are retried for 24 hours. You can send a test and see recent deliveries.
- **Availability** for bookings:
  - Choose the days you work, how far ahead people must book, dates you're away, and the most bookings you take a day.
  - Your booking page and connected apps grey out days that aren't available, and bookings on full days are refused.
- **Deposits:** ask for a percentage or a fixed amount, for the business or per service.
  - Open an accepted quote and press **Create deposit invoice**, then send it so the customer can pay it with Pay now.
  - The final invoice subtracts the deposit.
  - Apps see the deposit invoice and its payment link.

### Changed
- A booking with only its deposit paid shows as part paid, not paid.

## [3.13.0] - 2026-10-11

### Added
- **Booking page.** Turn on a booking page for each business at frilensa.com/book/your-address, with your colours and logo. Customers choose services and quantities, answer your booking questions, see an estimate and send a booking request. It arrives in your inbox like any other booking. Choose the address in **Finance → Services → Bookings**.
- **Book now button for your website.** Copy a two-line snippet into any website and it shows a **Book now** button that opens your booking page over the site. No developer or keys needed. You can preselect a service and change the button's words and colour. Bookings made this way show which website they came from.
- **Optional acknowledgement email:** tick a box to email customers who book on your page or website a copy of their request, with your after-booking message, in your business's name.
- Your rate card shows a **Book now** button when your booking page is on.

### Security
- The booking page is protected against spam: a hidden field that only bots fill in, a check that the form wasn't sent instantly, limits per visitor, and a daily limit per business (50). Cloudflare Turnstile can be switched on for the server.

## [3.12.0] - 2026-10-11

### Added
- **One inbox for every booking.** Booking requests from your rate card, the Frilensa directory, and apps or websites connected to Frilensa now arrive in the same place on **Home**. Each shows where it came from (for example "Booked via Soqo Stream"), the customer's answers, and the event date, time and location. The soonest events are listed first, with **Open in** to go to the booking in the app it came from.
- **Create quote** now adds a **Booking details** block to the quote's notes, so the customer sees what they're being quoted for.
- **Bookings settings** for each business, in **Finance → Services**:
  - **Bookable services:** choose which services can be booked, with a minimum and maximum quantity for each.
  - **Booking questions:** switch on the event date, start time and location. Add your own questions (text, number, date, time, choices, yes or no), each optionally required or asked only for certain services.
  - **Intro and after-booking messages**, and the **Business id** to give to app developers.
- **Bookings for apps and websites:** with a **Read and create drafts** API key, an app can:
  - show your booking form, with your services, prices and questions;
  - send you booking requests, with prices always taken from Frilensa and answers checked against your questions;
  - check how far each booking has got: quoted, quote accepted, invoiced, part paid or paid.
  Claude can read your booking requests too.

### Changed
- "Quote requests" are now called **booking requests**.
- **Read and create drafts** keys can now also create booking requests. They still can't send anything to your clients or record payments.
- New directory bookings also appear in the bookings inbox. You still accept or decline them in **Directory**.

### Fixed
- Text typed into some settings boxes (rate card, terms, Pay now) showed in faint grey.

## [3.11.1] - 2026-10-11

### Changed
- PayPal and card payments on FJD invoices are now charged in New Zealand dollars (NZD) by default, the currency closest in value to FJD. You can still choose AUD or USD in **Settings → Pay now on invoices**.
- Clients choosing card or PayPal now get a clear notice that PayPal doesn't accept Fijian dollars. It shows the currency they'll be charged in, the amount and the rate, and warns that their bank may add its own conversion fee. The card and PayPal options also say "charged in NZD" (or your chosen currency).

## [3.11.0] - 2026-10-11

### Added
- **Pay now on invoices.** Unpaid invoices show a Pay now box online and in the client portal, where clients choose how to pay:
  - **Bank transfer, M-PAiSA and MyCash:** clients see your details, the amount and the reference to use, then tell you they've paid. You confirm it as before.
  - **Credit or debit card and PayPal:** clients pay straight away through your own PayPal business account, with no PayPal account needed for cards. The invoice is marked paid automatically, the receipt is created, the payment goes into your ledger, and you're emailed.
- **Settings → Pay now on invoices:** choose the methods for each business, and connect PayPal with your PayPal app's client ID and secret. The secret is checked with PayPal and stored encrypted on the server.
- **Currency for PayPal:** PayPal doesn't take FJD, so FJD invoices are charged in the currency you choose (AUD, NZD or USD), converted at your exchange rate. Clients see the converted amount before paying. Invoices already in a PayPal currency are charged as they are.
- **Optional surcharge:** add up to 10% for card and PayPal payments, shown to the client before they pay, or leave it at 0 to absorb PayPal's fee. PayPal's fee is noted on the invoice's payment details.

### Changed
- The online invoice's "I've paid this invoice" button is now part of Pay now. A **Paid another way?** button stays for other methods.
- The client portal shows amounts in the document's currency instead of always FJD.

## [3.10.1] - 2026-10-11

### Fixed
- Converting a quote to an invoice gave the invoice the same online link as the quote, marked it as sent and ignored your payment terms. It now creates a draft invoice with its own link, number and your business's terms, and the quote stops offering to convert again.
- Recording a payment yourself (**Record payment**, or choosing **Paid**) now creates the receipt, as confirming a client's reported payment already did.
- Part payments are now added to your ledger as they're received. When the rest is paid, only the remaining balance is added, so the ledger matches the invoice.
- Lines you add from a bank statement now wait in **Reconcile** to be matched to invoices and expenses. Before, they were marked as matched straight away, so Reconcile was nearly always empty.
- Adding a business from the side menu filled blank fields with made-up details (a placeholder TIN, address, phone and email). They're now left blank for you to fill in.
- Billing tracked hours from a project:
  - Choosing "+ New draft invoice" again did nothing.
  - New invoices ignored your invoice numbering, payment terms and VAT setting.
  - Adding hours to an existing draft dropped its other taxes and fees from the total.
- Quotes and invoices made from a project's scope added VAT even with VAT turned off, used the wrong numbering and had no online link. The scope sections now show VAT as added on top, matching the document.
- The P&L period button said "2026 YTD" in every year. The VAT switch in Settings always said 12.5%. "Invoices / month" counted every invoice ever.
- The invoice and retainer item pickers listed catalogue items marked inactive, and the retainer picker listed other businesses' items.

## [3.10.0] - 2026-10-11

### Added
- **The assistant now runs on Claude** and works with your real records. Ask "who owes me money?", "what did I spend on fuel last quarter?" or "what tasks are due this week?" and it looks up your invoices, clients, expenses, projects and figures.
- **It can set things up for you.** Ask it to add a task, a client, a draft quote or invoice, or an expense. It shows a card with the details, and nothing is saved until you press **Confirm**. It never sends anything to clients, records payments or deletes anything.
- **Help** in Settings: searchable articles on how each part of Frilensa works. The assistant answers how-to questions from them.
- **Tasks for Claude and the API:** Claude (via the connector) and the API can list your project tasks and add new ones (`list_tasks`, `create_task`, `GET`/`POST /api/v1/tasks`).
- The deploy script asks once for an Anthropic API key and keeps it in Google Secret Manager.

### Changed
- If the assistant isn't set up or can't be reached, it says so plainly instead of giving canned answers.
- Assistant replies show tables, and numbered steps are numbered properly. Before, every step showed as "1.".
- Each user can ask the assistant up to 60 questions an hour.

## [3.9.0] - 2026-10-11

### Added
- **Services and rates** in Bookkeeping (the tab was called Rates). It's one catalogue for each business: rates, rush, weekend and retainer rates, cost prices and margins, starter packs for common trades, price adjustments and a rate sheet. Rate rules and currencies are still on this tab.
- **Shareable rate card.** Create a link to a page that lists your services, rates and terms. Clients can print it or save it as a PDF, pick quantities to see an estimate, and send you a quote request. Choose which items appear with "Show on rate card". "New link" replaces the old link, and "Turn off" stops it working.
- **Quote requests** show up on your dashboard, and you're emailed about each one. "Create quote" turns a request into a draft quote. If the person isn't already a client, they're added as one.
- **Default terms for each business.** Set when invoices are due, how long quotes are valid, and your standard invoice and quote terms. New quotes and invoices fill them in, including drafts made through Claude or the API, and retainers when they have no terms of their own.

### Changed
- The catalogue shows only the selected business's items. Adjusting prices no longer changes other businesses' items.
- New items and starter packs no longer come with made-up cost prices and rush or weekend rates, so the margins shown are real.

### Fixed
- Saving an inactive item turned it active again.
- An item's unit sometimes showed as "Hour" when you edited it.

## [3.8.0] - 2026-10-11

### Added
- **Reimbursable expenses.** When you log an expense you paid for a client, choose "Bill to a client". When you next write an invoice for that client, Frilensa offers those expenses. Add them with one click, at cost or with a markup.
- Each reimbursed line shows the date, vendor and what it was for, marked "Reimbursable". The client can open the receipt from the online invoice or the client portal. Receipts aren't shown on drafts.
- Reimbursed costs carry no VAT by default, and percentage taxes and fees aren't charged on them. Tick VAT on a line if you need to charge it.
- Receipts are now saved to secure file storage instead of on your device. You can view or remove them from the expense, and attach one without scanning it.
- An expense shows which invoice it was billed on, so it can't be billed twice. Deleting or cancelling the invoice frees its expenses again.
- Claude and the API can list unbilled expenses for a client, add them to a draft invoice (`expenseIds`), and log an expense as reimbursable (`billToClientId`).

### Changed
- The VAT return lists costs reimbursed by clients separately, not as sales. It warns you when you claimed input VAT on an expense you billed on without VAT.
- Profit and loss leaves out costs clients have repaid, from both income and expenses.

### Fixed
- In profit and loss, income now follows the period you pick. Before, it always showed all-time income next to the period's expenses. The "year to date" label now shows the current year.

## [3.7.0] - 2026-10-11

### Added
- **VAT return** in Bookkeeping: pick a period (month, quarter, half-year, year or custom dates), invoice or payments basis, and a business. It shows standard-rated and zero-rated sales, output VAT, credit notes, purchases with claimable VAT, input VAT, and net VAT payable or refundable, plus the invoices and expenses behind each figure.
- It warns you about things to check before filing: a business with no TIN, claimable expenses with no VAT amount, drafts left out, foreign-currency sales and part payments. Download it as CSV, or print or save it as a PDF. Frilensa doesn't file the return for you.
- **Exports for your accountant**: CSV files of invoices, quotes and receipts, invoice line items, expenses, bank transactions and clients (with amounts owed), for the period and business you choose.
- Claude and the API can get the same VAT return figures (`get_vat_return`, `GET /api/v1/vat-return`).

### Changed
- Only expenses and bank transactions marked "VAT claimable" count towards input VAT in the VAT return. A credit note reduces the period it's issued in only when it cancels an invoice from an earlier period.

## [3.6.1] - 2026-10-11

### Fixed
- Adding Frilensa as a connector in Claude failed with "Couldn't register with Frilensa's sign-in service". The sign-in addresses Frilensa gave Claude came from a server setting that, on services first created in AI Studio, pointed to AI Studio's private address. They now use the address Claude connected to.
- The deploy script now always sets the site address used in emails and links to `https://frilensa.com` (or `APP_URL=…` if given). Before, it kept an older value left by AI Studio.

## [3.6.0] - 2026-10-11

### Added
- **Add Frilensa to Claude on the web, desktop and phone.** In Claude, go to Settings → Connectors → Add custom connector and paste `https://frilensa.com/mcp`. Claude sends you to Frilensa to sign in and choose what it can do (read and create drafts, or read only). No key needed.
- **Connected apps** in Settings → API keys and AI assistants: see which apps are connected and when they were last used, and disconnect any of them.

### Security
- Sign-in follows the OAuth standard used by MCP clients, with PKCE. Access lasts an hour and renews automatically. A renewal code used twice ends the connection, in case it was stolen. Nothing is stored except hashes.

## [3.5.0] - 2026-10-11

### Added
- **Connect AI assistants and your own tools.** New Settings → API keys and AI assistants: create a personal key, then connect Claude or another AI assistant through the Frilensa MCP server (`https://frilensa.com/mcp`), or scripts and automation tools through the REST API (`https://frilensa.com/api/v1`). See `docs/API.md`.
- Keys can read your clients, quotes, invoices, receipts, expenses, projects and a profit and VAT summary. Keys with draft access can also add clients, create draft quotes and invoices, and add expenses. Nothing reached through a key can send anything to your clients or mark anything paid, and every change it makes shows in your activity log with the key's name.
- Keys are shown once and stored only as a hash; revoke one at any time and it stops working immediately. Up to 10 keys per account, 120 requests a minute per key.

## [3.4.2] - 2026-10-11

### Fixed
- **Dashboard figures are real.** The industry cards (SaaS, retainers, creators, coaching, trades, tourism, digital products) now show figures worked out from your own invoices, retainers, subscriptions, projects and clients. Invented numbers are gone: a fixed 2.4% churn, 82% capacity, minimum counts (at least 3 retainers, 24 guests…), sample averages and made-up revenue splits. Where there's no data yet, the card shows "—".
- "Zero-rated exports" no longer appears just because no VAT was charged; it now says "No VAT on paid invoices".
- Projects that haven't started (or are leads or in review) are no longer labelled "On hold" on the dashboard.
- **The AI advisor in Bookkeeping now really asks the AI**, using your profit and VAT figures. It used to show a fixed template whatever you asked. If the AI isn't set up on the server, the answer is labelled as a general answer.
- Badges show the real state: "Email verified" only when your sign-in email is verified, plan badge only on a paid plan, "Online"/"Offline" from your actual connection, and email "Active"/"Not set up" from the server's email settings. The email screen says when email can't be sent.

### Removed
- The phone "verification" step in business onboarding. No text message was ever sent; any visitor could pass it with a fixed code. Your phone number is still saved from the details step.

## [3.4.1] - 2026-10-11

### Changed
- Plain, accurate wording across the whole app, emails and PDFs: shorter labels and buttons in sentence case, no decorative emoji, fewer exclamation marks, and no "Gemini" or other technical names on screen.
- PDFs and emails no longer call documents "FRCS tax compliant" or show a "verification hash"; the reference code is labelled "Ref". Nothing in Frilensa is certified by FRCS, and the app no longer says so.
- Removed claims the app can't back up: "TIN verification", "100% free forever", "bank-grade", invented response times, offline receipt caching, and Premium features that don't exist (custom subdomain, bank feeds, 24/7 support, white-label, escrow wallet).
- Documents for a business with no address no longer show a made-up "Suva, Fiji Islands" address.
- New businesses no longer get a ready-made slogan and bio saved on their invoices.

### Fixed
- **Cancelling an invoice works again.** The Cancel button opens a dialog to pick a reason and optionally issue a credit note; credit notes are numbered in sequence (CN-2026-1000, 1001, …) instead of at random.
- Billing confirmations (link copied, status changed, payment recorded, invoice cancelled) are shown again.

## [3.4.0] - 2026-10-10

### Added
- **Automatic retainer billing.** Retainers set to "auto-generate" now get their invoice every morning on the due date (8:00 am Fiji time), even when nobody has Frilensa open. A retainer can never be invoiced twice for the same period, whether the invoice comes from the morning run, the app or "Run now".
- **Overdue reminders.** Optionally email clients about unpaid invoices 3, 10 and 21 days after the due date: friendly, then firm, then final, each with a link to view the invoice and payment details. An invoice gets at most one reminder per stage, invoices the client has reported paying are skipped, and invoices more than 120 days late are left for you to follow up personally. The invoice screen shows which reminders were sent.
- **Settings → Automatic billing & reminders**: switch on emailing retainer invoices to clients, overdue reminders, and a copy of each reminder to you (all off until you turn them on); see what the last run did, and run it now. Emails need SendGrid configured on the server.

### Changed
- Retainer invoices use your VAT setting (no VAT when tax is turned off, 12.5% by default) instead of falling back to 15%, and each gets its own online link. The retainers screen's monthly totals use the same rate.

### Operator notes
- `scripts/deploy.sh` now sets a `JOBS_SECRET` on the service (kept across deploys) and creates or updates a Cloud Scheduler job, `frilensa-daily`, that calls `POST /api/jobs/daily` at 8:00 am Fiji time. If Cloud Scheduler isn't available in the service's region, rerun with `SCHEDULER_REGION=<location>`.

## [3.3.1] - 2026-10-10

### Fixed
- Opening an invoice or quote from a project, or from the dashboard's recent invoices and quotes, no longer shows a blank page. Documents with missing amounts or fields (for example a scope of work exported with an empty cost) are repaired when your workspace loads: missing line totals, subtotals and totals are rebuilt from what the document has.
- If a screen does hit an error, it now shows a message with "Try again" and "Go to dashboard" instead of a blank page.
- Exporting a project's scope of work treats an empty section cost as 0 instead of saving a broken document.
- "New invoice" for a project now picks up the project and its client.

## [3.3.0] - 2026-10-10

### Added
- **Automatic receipts.** Confirming a client's payment in the "Needs your attention" inbox now issues a receipt (next number in your receipt series, linked to the invoice) and emails the client the receipt instead of the invoice. Confirming twice never creates a second receipt.
- **AI Copilot on phones.** New "AI" tab in the bottom bar; the chat screen now fits the visible screen on phones, so the message box isn't hidden behind the bar or browser toolbars.
- Automatic checks on GitHub for every push and pull request: typecheck, build, unit tests, Firestore rule tests and server end-to-end tests.

### Fixed
- "Convert to receipt" in Billing no longer copies the invoice's private online link (the receipt and invoice could open each other), its email history or a hard-coded "Bank Transfer" payment method.

## [3.2.5] - 2026-10-10

### Changed
- Deploy script refuses to deploy unless the folder matches GitHub exactly: no uncommitted or untracked changes, not behind `origin/main`, no unpushed commits (override with `ALLOW_LOCAL_CHANGES=1`). It prints the commit being deployed and adds it to the image tag.

### Fixed
- A build-settings file left behind by an interrupted deploy can no longer be picked up by a later build.

## [3.2.4] - 2026-10-10

### Fixed
- Deploy script also removes the automatic base-image runtime that AI Studio enables, which Cloud Run rejects once the service runs a prebuilt image.
- `IMAGE=…` reuses an image built by an earlier run instead of building again.

## [3.2.3] - 2026-10-10

### Fixed
- Deploy script works with services created by AI Studio: it builds the image with Cloud Build and updates the service from its existing configuration (keeping env vars, secrets, scaling and domains), instead of `gcloud run deploy --source`, which AI Studio's source annotations made fail. Prints the current revision for one-command rollback.

## [3.2.2] - 2026-10-10

### Fixed
- Deploy script finds the project hosting the Cloud Run service on its own (given `SERVICE=…`) and rejects a `RUN_PROJECT` that isn't a single project ID.

## [3.2.1] - 2026-10-10

### Fixed
- Deploy script switches on Cloud Build and Artifact Registry in the Cloud Run project before building, so a first deploy from Cloud Shell doesn't stop on an "enable API?" prompt.

## [3.2.0] - 2026-10-09

### Added
- **Payments inbox.** A "Needs your attention" panel at the top of the dashboard lists payments clients have reported. **Confirm** opens the usual Record Payment form (pre-filled with the client's method) and marks the invoice paid; **Reject** lets the client know it couldn't be matched so they can report it again. Optionally emails the client either way.
- The same panel shows quotes clients accepted, unread client messages and pending directory booking requests, with a count badge on the Dashboard tab (desktop and phone).
- **Email notifications** to you when a client reports a payment, accepts a quote or sends a portal message, and when someone books you through the directory. People who book you are emailed when you accept, decline or complete the booking. Turn it off in Settings → Email notifications. Needs SendGrid configured; limited to 20 emails per hour per recipient.

### Changed
- Client-reported payments now have a status (pending, confirmed, rejected). The client portal and online document page show a rejected report and let the client report the payment again.

## [3.1.1] - 2026-10-09

### Fixed
- Deploy script: supports a Cloud Run service in a different project from the Firebase database (`RUN_PROJECT=…`), grants the service access to Firestore (needed by the new server), and stops cleanly when no service is found.

## [3.1.0] - 2026-10-09

### Added
- **Shared business directory.** Listings and booking requests now go through the server, so other Frilensa users see your listing and your bookings reach the business you booked. Providers accept, decline or complete requests; requesters can cancel. An "Update listing" button republishes your business details.
- **"View online" links that work.** Every document gets a private link (`/?doc=…`) used in emails, the share button and the QR code on PDFs. Clients see the document, can download the PDF, accept a quote or report a payment, with no sign-in.
- Links from older invoices (`?viewDoc=…`, `/docs/…`) show an explanation and a client portal sign-in instead of the login page.
- End-to-end server tests against the Firebase emulators (`npm run test:e2e`), and a deploy script for Cloud Shell (`scripts/deploy.sh`).

### Changed
- Converting a booking to an invoice creates a **draft** using your invoice numbering series, ready to review before sending.
- Document copies used by the portal and links are cleaned up more conservatively: only copies of documents you deleted, or older copies already rewritten, are removed.

### Removed
- Made-up directory businesses with "FRCS Verified" badges, sample bookings, invented ratings and review counts, and the "FRCS Verified" filter.
- The "escrow" payment option on bookings (there is no escrow service behind it).
- "FRCS VERIFIED" badge on documents, now shown as "Issued"; Frilensa doesn't verify documents with FRCS.

### Fixed
- Booking-to-invoice no longer uses a random invoice number, a placeholder TIN or a placeholder phone number.
- On phones, the online document page no longer wraps amounts or runs quantities into item names.

## [3.0.0] - 2026-10-09

Security and reliability overhaul after a full audit (see `AUDIT.md`). **Major** because deploying it requires operator action and changes how sign-in, the client portal and data access work.

### Before deploying
- Deploy the app first, then the new Firestore rules: the new app works under the old rules, but the old app breaks under the new ones. `scripts/deploy.sh` does both, in order, after backing up Firestore.
- Set `PORTAL_SESSION_SECRET` on the server (the deploy script does this if missing). Set `SENDGRID_API_KEY` and `SENDGRID_FROM_EMAIL` to send email, and `VITE_ADMIN_EMAILS` for admin access.

### Security
- Firestore rules now limit each workspace to its owner. Client PINs, portal tokens and mail queues are server-only.
- The app no longer loads any workspace before sign-in, and sign-in state comes from Firebase Auth instead of browser storage.
- The client portal runs through the server: clients see only their own sent documents. Links use strong random tokens stored hashed, PINs are hashed, and revoking access ends open sessions.
- AI and email endpoints require a signed-in user and are rate limited. Email content is HTML-escaped.
- Removed the "Instant Verify (Demo)" email-verification bypass.
- The admin panel is restricted to the emails listed in `VITE_ADMIN_EMAILS`.

### Added
- "I'm a Client" sign-in tab (email + PIN) on the login screen.
- Clients can report a payment ("I've Paid This Invoice") for the consultant to confirm.
- Sync status banner with Retry when changes can't be saved to the cloud.
- Release notes in Settings are now generated from this changelog, and `/api/health` reports the running version.

### Changed
- Plan changes are free ("early access") until online billing is connected.
- Email sending reports real failures, including when SendGrid isn't configured, instead of pretending to send.
- Gemini models are configurable (`GEMINI_TEXT_MODELS`, `GEMINI_VISION_MODELS`), and the server port comes from `PORT`.
- Workspaces created by older versions under an email key are imported once on first sign-in.

### Fixed
- New users no longer inherit the owner's name and email as their profile.
- Signing out clears the workspace from the device, and another account on the same device no longer sees or merges it.
- Deleted invoices no longer come back after a reload, and the last client or document can be deleted.
- An empty device can no longer overwrite the cloud copy before it has loaded.
- Clients can't mark invoices as paid or see drafts. Quote acceptance is no longer overwritten by the consultant's next save.
- The receipt reader no longer invents a $50 amount when it can't find one.
- Activity logs are now synced to the cloud.
- Document copies are namespaced per owner, so two users can't collide on the same ID.
- Pinch-zoom and text selection work again.

### Removed
- Fake card checkout and placeholder bank and M-PAiSA account numbers from the subscription screen.
- Hard-coded personal emails and placeholder TIN and phone numbers.

## [2.8.1] - 2026-09-07
### Added
- Edit the active venture's profile (TIN, registration number, address, bank details, M-PAiSA/MyCash IDs, brand colour) from the workspace switcher and dashboard.

## [2.8.0] - 2026-09-07
### Changed
- Rebranded the platform to Frilensa (frilensa.com) across the PWA, navigation, PDFs and the AI advisor.

## [2.7.1] - 2026-09-07
### Added
- Notes / FRCS audit remarks on reconciled transactions.
### Removed
- Simulated bank feed and remaining demo datasets.

## [2.7.0] - 2026-09-07
### Added
- BSP Fiji statement import (CSV and pasted text).
### Removed
- Synthetic transaction generators and demo reset actions.

## [2.6.0] - 2026-09-02
### Added
- Multiple working currencies per venture with custom exchange rates.
- Currency selector and FX calculators in the invoice builder and expense logging.

## [2.5.1] - 2026-08-30
### Added
- Six-month revenue vs expenses chart on the dashboard.
- Invoice currency override, inheriting the project currency.
### Fixed
- Cross-browser date parsing; workspace switcher dismissal; theme inconsistencies.

## [2.5.0] - 2026-08-30
### Added
- Drag-and-drop project Kanban board.
- Project profitability charts (estimated vs actual cost, hours vs revenue).
- Printable Fiji VAT PDF invoices.

## [2.4.0] - 2026-08-29
### Added
- AI expense categorisation with Fiji VAT and deductibility reasoning, batch ledger audit and suggestions while typing.

## [2.3.0] - 2026-08-30
### Added
- Industry workflows (Film/AV, Web, Professional, Automotive, Construction, Creative) with presets, scope-of-work templates and onboarding seeding.
- Services and rates catalogue, company registration number, social links and shareable client portal links.

## [2.2.0] - 2026-08-28
### Added
- Client and project currencies with automatic inheritance on documents and retainers.
- FX and bank-fee deductions when logging foreign payments.

## [2.1.0] - 2026-08-28
### Added
- Landing page, first-time onboarding, returning-user dashboard pulse, offline handling.

## [2.0.0] - 2026-08-27
### Added
- Fiji service directory with bookings, paid listing visibility, and booking-to-invoice conversion.

## [1.3.0] - 2026-08-25
### Added
- Expense logging with receipt capture and OCR, profit & loss, AI financial advisor.

## [1.2.0] - 2026-08-25
### Added
- Document editing, cancellation with credit notes, VAT-exempt toggle, QR codes on documents.

## [1.1.0] - 2026-08-20
### Added
- Multi-venture branding, auto-incrementing document numbering, M-PAiSA/MyCash/bank payment details.

## [1.0.0] - 2026-08-01
### Added
- Initial release of Frilensa invoicing and business suite.

_Entries before 3.0.0 are carried over from the in-app release notes and weren't re-verified against the code; for example, the rates catalogue screen from 2.3.0 isn't reachable in 3.0.0 (see `docs/FEATURES.md`)._
