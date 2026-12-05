# Launch checklist

Work through this before each step of opening Frilensa up: **private beta** (invite-only, a few people at a time), then **wider beta** (the public "Request beta access" form on), then **public launch** (sign-up open in Fiji). Each item says how to check it. Tick it only when you have seen it work, not when you believe it is set.

Legend: **[Beta]** needed before the first invited testers, **[Wider]** needed before the request form is on for strangers, **[Public]** needed before sign-up is open.

Commands run in Cloud Shell, in the repo folder (`cd ~/frilensa`). Admin pages are under **Admin** in the app (Sign-up and invites, Plans and limits, Taxes and fees, Modules, Branding, AI usage, Analytics, Errors).

---

## 1. Release gate (every deploy)

- [ ] **[Beta]** `npm run lint`, `npm run build` and `npm run test:unit` pass on the commit you deploy.
- [ ] **[Beta]** If `firestore.rules` changed: `npm run test:rules` passes (needs Java). The rules deploy is step 5 of `scripts/deploy.sh`; answer `y` only after reading the printed rollback name.
- [ ] **[Wider]** `npm run test:e2e` passes (about 3 minutes, uses emulators). Run it before opening the request form and before any release that touches sign-up, billing, bookings or account deletion.
- [ ] **[Beta]** Deploy from a clean GitHub copy: `git pull && SERVICE=fiji-freelancer-crm REGION=asia-east1 ADMIN_EMAILS=<you> bash scripts/deploy.sh`.
- [ ] **[Beta]** The script ends with `Done: vX.Y.Z is live`, and `https://frilensa.com/api/health` shows the same version.
- [ ] **[Beta]** `CHANGELOG.md` has the release, `package.json` has the same version, and the `vX.Y.Z` tag is pushed.
- [ ] **[Beta]** Note the backup path and the rules rollback name that the script prints. Keep them until the next release.

## 2. Secrets and settings the server needs

Check each is present on the Cloud Run service (Console → Cloud Run → your service → Revisions → Variables and secrets). Never paste a secret into chat, a commit or a screenshot.

- [ ] **[Beta]** `ADMIN_EMAILS` lists only the people who should see Admin.
- [ ] **[Beta]** `JOBS_SECRET` is set (the deploy script keeps the existing one). The scheduler jobs send it as `X-Job-Secret`.
- [ ] **[Beta]** `PAYMENT_SECRETS_KEY` is set and **never changed**. A new key disconnects every saved PayPal account. Keep a copy in a password manager.
- [ ] **[Beta]** `APP_URL` is `https://frilensa.com` (used in emails and links).
- [ ] **[Beta]** `ANTHROPIC_API_KEY` comes from the secret `anthropic-api-key`. If you use Gemini features, `GEMINI_API_KEY` is set too.
- [ ] **[Wider]** `TURNSTILE_SECRET` and `TURNSTILE_SITE_KEY` are set, so the beta form, booking pages and updates list have a bot check. Without them those forms rely on the IP limits, honeypot and minimum fill time only.
- [ ] **[Beta]** `PORTAL_SESSION_SECRET` is set. The deploy script only adds it when missing, so client portal sessions survive deploys. (If it is ever missing the server makes a random one at start, and portal sessions end at every restart.)
- [ ] **[Wider]** `ANALYTICS_SALT` is set. If it is not, the server falls back to `PORTAL_SESSION_SECRET` for the anonymous ids in analytics exports, which is acceptable but couples the two.

## 3. Email

- [ ] **[Beta]** `RESEND_API_KEY` is present (secret `frilensa-resend-api-key`, added with `SETUP_EMAIL=1` on deploy), and `EMAIL_FROM` is an address on a domain verified with Resend.
- [ ] **[Beta]** SPF, DKIM and DMARC for frilensa.com pass. Send a test to a Gmail address and use "Show original" to see all three say PASS.
- [ ] **[Beta]** Send yourself each email and read it on a phone: a beta invite (Admin → Sign-up and invites → Invite a tester), a sign-in link (sign-in page), an invoice to a client, a booking acknowledgement, and a Bookings "Tell them" waitlist message.
- [ ] **[Beta]** Every email shows Frilensa's logo (an https image, not a broken box) and the correct support contact and social links from Admin → Branding.
- [ ] **[Wider]** A message to a Gmail and an Outlook address does not land in spam. Check both.
- [ ] **[Wider]** A failed send gives an understandable reason (`explainEmailError`), and someone checks Admin → Errors and the Cloud Run logs for failures at least weekly.

## 4. Sign-up control, beta and regions

- [ ] **[Beta]** Admin → Sign-up and invites: sign-up mode is **invite-only**. Try the sign-up page in a private window without an invite and confirm it does not create a workspace.
- [ ] **[Beta]** An invite made for one email address works once and only for that address. Try it twice and with a different address.
- [ ] **[Wider]** Admin → Sign-up and invites → Beta: the request form is on, the number of places and the daily cap are set to numbers you can handle, and a test request from your own second address arrives as an invite email.
- [ ] **[Wider]** Admin → Sign-up and invites → Regions: only the countries you serve are switched on (default Fiji). Test with a non-Fiji country: the person is offered the updates list, not a sign-up.
- [ ] **[Wider]** The updates list double opt-in works: the confirmation email arrives, the link confirms, and the unsubscribe link in the next message works.
- [ ] **[Public]** Switch sign-up to open only after every item in sections 1 to 8 is ticked.

## 5. Security

- [ ] **[Beta]** Firestore rules published match `firestore.rules` on main (the deploy script prints the new ruleset name). The live database must never be in test mode.
- [ ] **[Beta]** Sign in as an ordinary (non-admin) test account and confirm that Admin does not open and `/api/admin/*` returns 403.
- [ ] **[Beta]** With two test accounts, confirm one cannot see the other's clients, documents or bookings (including by guessing ids in the address bar).
- [ ] **[Beta]** A client portal login only shows that client's documents.
- [ ] **[Beta]** No secret appears in the app bundle: search `dist` for `sk-`, `AIza` and any key you know (`grep -r` on the built files) and expect only the public Firebase web config.
- [ ] **[Wider]** Run the e2e account-deletion test and also delete a real test account by hand. Confirm its workspace, documents, bookings, requests and analytics rows are gone.
- [ ] **[Wider]** Public forms (beta, booking pages, updates, sign-in link) refuse a fast second submission, an empty form and a filled honeypot field.
- [ ] **[Public]** Someone other than the author has reviewed the Terms and Privacy pages (`/terms`, `/privacy`) for what Frilensa actually stores, who processes it (Google Cloud, Resend, Anthropic, PayPal) and how a person asks for their data to be removed.

## 6. Money

- [ ] **[Beta]** The landing page and in-app copy show no plans or prices while in beta, and billing limits stay off (`billing.enabled` off, under Admin → Plans and limits) unless you decided otherwise.
- [ ] **[Beta]** Create an invoice with VAT, a bill, a pay run and a takings entry on a test business. Confirm the VAT return, the journal balances and the accountant reports agree with each other.
- [ ] **[Beta]** Re-check the rates in Admin → Taxes and fees against the current FRCS figures: VAT, ECAL, STT, PAYE tables, FNPF, withholding tax.
- [ ] **[Wider]** PayPal: test an invoice payment end to end in sandbox (`SETUP_PAYPAL=1`, `FRILENSA_PAYPAL_ENV=sandbox`), then with a small real amount. The invoice is marked paid only after the capture is confirmed, and a repeated capture does not count twice.
- [ ] **[Wider]** Manual payments (bank, M-PAiSA, MyCash) are only reported to the business to confirm.
- [ ] **[Public]** If paid plans open: the plan is activated only by an approved manual payment, a verified PayPal capture or an admin grant, and limits behave correctly for a free account hitting each limit.

## 7. AI and cost controls

- [ ] **[Beta]** Admin → AI usage: the monthly budget is set, and the 80% and 100% emails reach an admin inbox (send a test by lowering the budget briefly).
- [ ] **[Beta]** Confirm the AI assistant answers and that its usage appears in Admin → AI usage by feature and model, with counts only.
- [ ] **[Beta]** Admin → AI usage → Limits per person: check the monthly allowance for each plan (starts at US$2 free, US$8 Pro, US$20 Premium), the feature caps and the point where the assistant moves to the cheaper model (80%). They are estimates from the price table, so keep that in line with your Anthropic and Google bills.
- [ ] **[Wider]** Marketing posting is **off** until an admin switches it on. Switch it on only after you have approved at least one post by hand and seen it go out once.
- [ ] **[Public]** Google Cloud budget alerts are set on the project (Billing → Budgets) at amounts you would be unhappy to see unexpectedly.

## 8. Reliability and data safety

- [ ] **[Beta]** Cloud Scheduler has `frilensa-daily` and `frilensa-marketing`. Run each once (`gcloud scheduler jobs run frilensa-daily --project <proj> --location <region>`) and see success in the logs. The daily job sends retainer invoices and overdue reminders and refreshes analytics.
- [ ] **[Beta]** A Firestore export exists in `gs://frilensa-f530d-backups/` from the last deploy.
- [ ] **[Wider]** **Practise a restore** into a separate test project at least once, so you know it works before you need it.
- [ ] **[Wider]** Backups also run on a schedule, not only at deploys (a weekly export is enough for the beta).
- [ ] **[Wider]** An uptime check on `https://frilensa.com/api/health` alerts you by email when it fails for 5 minutes.
- [ ] **[Wider]** A log-based alert for server errors (Cloud Run 5xx rate) reaches you.
- [ ] **[Wider]** Run `npm run test:load` (passes with no server errors) and the live read-only test (`node scripts/loadtest.mjs --base https://frilensa.com --stages 2x15,5x15,10x15`), then set Cloud Run memory, minimum and maximum instances as in `docs/LOAD_TEST.md`. One instance at cold start should not be the first thing a new tester sees.
- [ ] **[Wider]** Know how to roll back: the previous Cloud Run revision (Console → Revisions → send 100% traffic to it) and the printed Firestore rules rollback name.
- [ ] **[Public]** A written data export for users exists (backlog #26): a person can download everything they own.

## 9. The product on real devices

- [ ] **[Beta]** On an iPhone and an Android phone: sign in, create a client and an invoice, record takings, open Services, Finance and Settings. No page slides sideways and nothing overlaps (the 4.51.3 sweep found and fixed the known ones).
- [ ] **[Beta]** Install the app to the home screen. It opens full screen and shows the right name and icon.
- [ ] **[Beta]** Open an emailed invoice link on a phone and pay or report a payment.
- [ ] **[Beta]** The home page at frilensa.com is clean on a phone and a desktop: wordmark visible, headline not overlapping the invoice picture, the "Ask for a place" button works, and the footer links open Terms, Privacy, Facebook and Instagram.
- [ ] **[Wider]** Switch on the modules you want testers to see (Admin → Modules). Bookings (`bookingEngine`) is off by default. For each module that is on, click through its main screen once as a new user.
- [ ] **[Wider]** Walk through the setup questions as a brand new user, then check Home shows a sensible first-week checklist for the features they chose.

## 10. People and support

- [ ] **[Beta]** Support contacts in Admin → Branding are real, and someone reads that inbox daily during the beta. Send a test message from the app's support form and see it arrive.
- [ ] **[Beta]** You have a short note to send new testers: what is in the beta, what is not finished, how to report a problem, and how long you take to answer.
- [ ] **[Wider]** There is one place where feedback and bugs are collected and triaged each week.
- [ ] **[Wider]** Admin → Analytics shows sign-ups, the setup choices and where people stop. Look at it after the first 5 testers before inviting the next 20.
- [ ] **[Public]** Decide who covers support and incidents when you are away.

## 11. Decisions to record before opening up

Write the answer next to each, with a date.

- [ ] Who may sign up, from which countries, and when does it change?
- [ ] Are plans and prices shown yet, and is `billing.enabled` on? (The home page shows none during the beta.)
- [ ] Is the comparison with other tools shown? (Kept out until the wording is approved.)
- [ ] How many beta places, and the rule for adding more.
- [ ] What happens to a tester's data if the beta ends or they ask to leave.
- [ ] Backlog items you accept leaving open at launch (for example #25 transfer a business and #26 data export), written down so they are a choice and not an oversight.

---

## Known gaps today

These are open items from the backlog, not yet built: moving a business to another user (#25), a full data export and backup for users (#26), editing marketing campaigns by hand (#19), and the native iOS and Android apps (#20, #21). Each one is listed above where it blocks a step. The load test (#23) is built and its results and Cloud Run settings are in `docs/LOAD_TEST.md`; what is left is running it against the live site and setting the Cloud Run values.
