# Handoff: country pack, steps 15 and 16 (v4.93.1 merged, v4.93.2 this PR)

Written from the code on branch `claude/step15-pack-tax-rules` (base `main` at 4.93.0). Anything I could not confirm is marked "unverified".

## Step 16 (this PR, v4.93.2): withholding tax
Fiji's provisional tax, non-resident tax, treaty table, certificate-of-exemption check, due date and the platform settings moved to `src/lib/packs/fiji/withholding.ts`, behind `withholding` in `countryPack.ts`. `src/lib/withholding.ts` keeps records, yearly totals and summaries and re-exports the rules. Every non-comment line of the moved code exists in the old file (checked by script, after renaming). Unit tests and build pass. The 13 Dec export has no contractors, contractor payments or client-withheld tax, so the figures snapshot does NOT exercise this step: only `tests/withholding.test.ts` and new pack assertions do (unverified on real contractor data).

## Step 17 (separate branch, v4.94.0): manual reminders
New `POST /api/automation/send-reminder` (signed in, rate limited, `documentEmails` module switch), `planManualReminder` in `src/lib/reminders.ts`, `ReminderModal.tsx` (email, WhatsApp, SMS, share, copy) opened from Home → Who owes you and the invoice preview. Server works from the stored workspace, records `remindersSent` with `by: 'owner'`, 24 h cooldown. Tested: unit, e2e (tenant isolation, cooldown, one email), UI. Unverified: a real email delivery through Resend, `navigator.share` on a phone, WhatsApp opening on a device.

## Goal
Make Frilensa able to run for another country later without forking the app. Step 14 (4.93.0) moved currency, VAT rate, time zone, categories and payment-method words into `src/lib/countryPack.ts`. Step 15 (this PR) moves Fiji's VAT return and pay rules (PAYE, FNPF) behind the same pack. The aim for this step is zero change to any figure.

## Decisions and why
- Fiji's code was moved, not rewritten: `src/lib/packs/fiji/vatReturn.ts` (the whole old `vatReturn.ts`) and `src/lib/packs/fiji/payroll.ts` (PAYE tables, formula, FNPF rates). A moved file can be diffed against the original, a rewrite cannot.
- `src/lib/vatReturn.ts` and `src/lib/payroll.ts` keep every old export as a thin wrapper that asks `activePack()`. So no screen, export, API or MCP caller changed.
- `periodNumber`, `PayFrequency`, `PERIODS_PER_YEAR` and `FREQUENCY_NAMES` went to `src/lib/payPeriods.ts`: calendar maths, same in every country, and it avoids a cycle between the pack and `payroll.ts`.
- The pack calls the Fiji VAT functions through small arrow wrappers (comment in `countryPack.ts`) so module load order cannot bite.
- Patch bump (4.93.1), "Changed" entry: nothing changes for users.

## Verified (this session)
- `npm run lint`, `npm run test:unit`, `npm run build` pass locally.
- `scripts/figures-snapshot.ts` on the 13 Dec 2026 export: output identical on `main` and this branch (money in, VAT claimed, owner's account, expenses).
- A line-by-line diff of old vs new `vatReturn.ts`: only import paths, the header comment and `PACK_CURRENCY` became the literal `'FJD'` (same value). Old vs new `payroll.ts` below the employees section: only `periodNumber` removed (now in `payPeriods.ts`) and the body of `payeFor` now calls the pack; the pack's `fijiPaye` is the old body with renamed helpers.
- `tests/countryPack.test.ts` pins: tax on 60,000 (resident 5,600, non-resident 12,000), code S flat 20%, FNPF employer 10% before and 8% from 2026-08-01, quarter and year periods, an empty VAT return.
- `firestore.rules` unchanged, so no rules deploy.

## Not verified
- CI on the PR was still running when this was written (unverified until it finishes green).
- No payroll or VAT run against real pay runs: the snapshot has no pay-run PAYE comparison beyond `tests/payroll.test.ts`. Unverified for a real multi-month, bonus or non-resident case.
- Import cycle: `vatCodes.ts` imports `vatReturn.ts` (facade) which imports `countryPack.ts` which imports `packs/fiji/vatReturn.ts` which imports `vatCodes.ts`. It builds and tests pass, but I did not check the production bundle's load order beyond `npm run build`. Unverified at runtime.

## Behaviour notes (read before merging)
- `DEFAULT_PAYROLL`, `RESIDENT_BANDS` and `NON_RESIDENT_BANDS` are read once at import, from the pack in use then. With only Fiji that is identical; a second pack chosen at runtime would not change them. Fine today, a limit for step 17.
- `tests/countryPack.test.ts` no longer scans `src/lib/packs/**` for hard-coded Fiji values (they belong there). The guard is slightly weaker: Fiji values hidden in that folder are allowed on purpose.
- Fiji's `'FJD'` default still appears inside the pack's VAT return (`data.userProfile?.defaultCurrency || 'FJD'`), as before.

## What is left, in order
1. Wait for CI on PR #30, then the owner reviews and merges (I was told not to merge).
2. (Done in step 16.)
3. Move Fiji wording in screens, emails and PDFs (FRCS, TIN, "Tax Invoice", PAYE, FNPF text) into the pack.
4. Add a second, fake pack in tests to prove nothing else still assumes Fiji (including the import-time snapshots above).
5. Only then: any real second country, which needs its own tax law research and review, not code changes alone.
6. Separate track, not started: FR-OF-001 review (Personal and Connect), delivered as a document only, awaiting founder approval.

Deploy and tags stay with the owner. Do not write data from scripts: SLEDIEN is live, 2025 is filed, use fixtures or read-only dry runs.
