# Frilensa launch plan

Written Thu 10 Dec 2026 with `founder-launch`. Frilensa is already built and deployed (v4.62.0). The launch is a staged opening: private beta, wider beta, public. Dates are proposals; change them and the rest moves.

**Inputs the skill expects but this repo doesn't have:** `founder/numbers.json` (CFO), the buyer panel, `ops.md`, `marketing.md`, `brand.md`. So the success lines below are proposed and not taken from a panel. Run `/founder-cfo` and `/founder-consumer` first if you want them tied to modelled numbers. Items marked **(you)** need your accounts or a decision.

## 1. The real-world test (before spending on marketing)

The private beta is the test. Software has no fit-out cost, so the cost being protected is the owner's time and the first impression with Fiji freelancers and small businesses. Billing is off, so it tests whether people use it, and not whether they pay.

**Who:** 10 invited testers (admin "Invite a tester", single-use, bound to email). Mix: 4 freelancers, 3 small businesses with staff, 2 who send VAT invoices, 1 accountant.
**Run:** 14 days, 14 Dec to 28 Dec.

**Success line (write it down now, judge it on 28 Dec):**
- At least 7 of 10 sign up and finish setup (walkthrough done).
- At least 5 of 10 send a real invoice or quote to a real client in their first 7 days.
- At least 4 of 10 are still active in week 2.
- At least 3 say, unprompted, they would pay. Ask: "If this cost money after beta, would you stay?" Also ask what monthly amount feels fair. This feeds `/founder-pricing`.
- No data-isolation, wrong-tax or lost-data bug.

**If it falls short:** trust the testers over the plan. Look at where they stop (Admin → Analytics funnel), fix that step, and run a second 5-person round before opening wider. Do not turn on the request form.

## 2. Countdown

Today is Thu 10 Dec. Fiji slows down around Christmas and New Year, so the beta runs through it deliberately (testers can try it on quiet days) and the wider opening waits until mid-January.

**Critical path (slips move the date):** items 1.1 to 1.5. Everything else can slip a day without moving it.

### Week 1: Thu 10 to Sun 13 Dec, the gate
| # | Task | Owner | Deadline |
|---|---|---|---|
| 1.1 | v4.62.0 deploy finishes; `/api/health` shows 4.62.0 | you | Thu 10 Dec |
| 1.2 | Admin gate: non-admin gets 403; two-account isolation; portal isolation | you | Fri 11 Dec |
| 1.3 | Email deliverability: test email to Gmail, SPF, DKIM, DMARC all PASS, logo and links work | you | Fri 11 Dec |
| 1.4 | Invite-only sign-up test: no code refused, invite works once, wrong email refused | you | Fri 11 Dec |
| 1.5 | Money flow: invoice with VAT, bill, pay run, takings; VAT return and journal agree | you | Sat 12 Dec |
| 1.6 | Check Admin → Taxes and fees against current FRCS (VAT 12.5, ECAL 5, STT 6, PAYE, FNPF, withholding) | you | Sat 12 Dec |
| 1.7 | Scheduler jobs each run once; backup export exists in `gs://frilensa-f530d-backups/` | you | Sun 13 Dec |
| 1.8 | iPhone: install to Home Screen, open an emailed invoice link, try More, Finance, + New, search | you | Sun 13 Dec |
| 1.9 | Support contacts in Admin → Branding are real and monitored; landing page clean | you | Sun 13 Dec |
| 1.10 | Write the tester note (what to try, how to report, that it's free, that data may be reset only with notice) | Claude drafts, you edit | Sun 13 Dec |
| 1.11 | Choose the 10 testers and get their emails | you | Sun 13 Dec |

### Week 2: Mon 14 to Sun 20 Dec, private beta opens
| # | Task | Owner | Deadline |
|---|---|---|---|
| 2.1 | Soft open: invite 3 friendly testers first (family and friends day) | you | Mon 14 Dec |
| 2.2 | Fix anything they hit; no new features this week | Claude | Wed 16 Dec |
| 2.3 | Invite the other 7 | you | Thu 17 Dec |
| 2.4 | Day-3 check-in message to each tester (personal, one question) | you | Thu 17 Dec |
| 2.5 | Send the FRCS email (`docs/FRCS_EFD_ENQUIRY.md`) after filling the placeholders | you | Fri 18 Dec |

### Week 3: Mon 21 to Mon 28 Dec, learn
| # | Task | Owner | Deadline |
|---|---|---|---|
| 3.1 | Daily look at Admin → Analytics and support inbox (15 min) | you | daily |
| 3.2 | Bug fixes only; release patch versions with changelog entries | Claude | as needed |
| 3.3 | Day-14 review against the success line | you + Claude | Mon 28 Dec |

### Weeks 4 to 6: Tue 29 Dec to Sun 17 Jan, decide and prepare the wider beta
| # | Task | Owner | Deadline |
|---|---|---|---|
| 4.1 | Decide: go, fix and rerun, or stop (from the day-14 review) | you | Tue 29 Dec |
| 4.2 | Complete the `[Wider]` items in `docs/LAUNCH_CHECKLIST.md`, including `npm run test:e2e` | Claude + you | Fri 8 Jan |
| 4.3 | Pricing and plans for after beta: run `/founder-pricing` and `/founder-cfo` with tester answers (landing keeps no prices until decided) | Claude | Fri 8 Jan |
| 4.4 | Marketing for the wider beta: Facebook and Instagram posts via Admin → Marketing; `/founder-marketing` can plan the 30 days | Claude drafts, you approve | Wed 13 Jan |
| 4.5 | Set the places and daily cap for the request form (Admin → Access); start low, e.g. 50 places, 5 a day | you | Fri 15 Jan |
| 4.6 | Fill SLEDIEN registered name and number in `docs/DUE_DILIGENCE/OWNER_CHECKLIST.md`; push release tags | you | Fri 15 Jan |

**Wider beta opens: Mon 18 Jan 2027** (request form on, sign-ups still invite-only, Fiji only). Public launch is a separate decision after at least 4 weeks of wider beta; the `[Public]` checklist items and billing go live together.

## 3. Opening day run sheet (private beta, Mon 14 Dec)

Same shape applies to the wider-beta day on 18 Jan.

| Time (Fiji) | What | Who |
|---|---|---|
| 08:30 | `/api/health` and Release Notes show the expected version; check Cloud Run logs for errors | you |
| 09:00 | Send the 3 friendly invites with the tester note | you |
| 09:30 | Watch Admin → Access and Analytics: did each one register? | you |
| 11:00 | Phone each tester who hasn't signed up; sign-up trouble is the likeliest first failure | you |
| 14:00 | Check support inbox; reply to every message within the day | you |
| 17:00 | Look at Analytics funnel: registered, setup finished, first client, first invoice | you |
| 17:30 | Write down every confusion in one list (not fixes yet) | you |

**If something breaks (from the checklist's risks):**
- *Invite emails don't arrive:* check the Resend dashboard and SPF/DKIM; send the sign-up link by WhatsApp as a stopgap (invite stays bound to their email).
- *Wrong tax shown:* switch the affected feature's guidance off, fix the rate in Admin → Taxes and fees, tell testers in writing.
- *Data bug or isolation concern:* revoke invites, pause sign-up (Admin → Access → closed), restore from the latest backup, tell testers plainly.
- *Site down:* Cloud Run rollback to the previous revision (the deploy script prints the name); then `RUNBOOK.md` in `docs/DUE_DILIGENCE/`.
- *AI costs spike:* Admin → AI usage → pause AI features.

## 4. First 30 days: what to track and when to change

Source: Admin → Analytics (funnel, cohorts), support inbox, testers' words.

| Weekly number | Healthy | Change something if |
|---|---|---|
| Invited who register | 80%+ | under 60%: fix the invite email or sign-up page |
| Registered who finish setup | 80%+ | under 60%: shorten the walkthrough |
| Set up who send a first invoice or quote in 7 days | 50%+ | under 30%: the first-week checklist or Home isn't guiding |
| Active in week 2 | 40%+ | under 25%: find what they were trying to do and couldn't |
| Support messages per tester | falling week on week | rising: a recurring bug or wording problem |
| AI cost per active tester | within the allowance | near the limit: tighten per-person limits |

**Reviews**
- **Day 7 (Mon 21 Dec):** Did people get in? Where did they stop? Fix blockers only.
- **Day 14 (Mon 28 Dec):** Judge against the section 1 success line. Ask each tester three questions: what nearly made you quit, what would you miss, what would you pay.
- **Day 30 (Wed 13 Jan, just before the wider beta):** Is retention holding? Are the same three complaints still open? Is the price answer clear enough to set plans? Go or wait for 18 Jan.

## Open decisions for you
1. Do the dates work, including Christmas and New Year? Move 18 Jan if testers go quiet.
2. Number of testers (10 proposed) and who they are.
3. FRCS reply may change the plan: if invoices for some industries must be fiscal, those testers need a warning in the tester note.
4. In-app "Developed by Vibrant" credit and wording.

Next: `/founder-plan` compiles everything into the business plan, but it needs the CFO numbers and panel first.
