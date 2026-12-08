# Milestones

Where Frilensa is and what comes next. Versions refer to `CHANGELOG.md`. Update this file when a milestone moves.

## Done

| Milestone | Versions | What it delivered |
| --- | --- | --- |
| **M1 Core invoicing and CRM** | up to 3.x | Clients, projects, quotes, invoices, receipts, credit notes, PDF, client portal, receipt scanning |
| **M2 Secure platform** | 3.x to 4.2x | Server-side access control, hardened Firestore rules, per-record workspace storage, rate limits, email, plans and billing |
| **M3 Fiji bookkeeping** | 4.22 to 4.25 | Suppliers and bills, money accounts, double-entry journal, accountant reports, provisional tax, payroll, team and accountant access |
| **M4 Integrations** | 4.26 to 4.30 | Public API and MCP, OAuth, webhooks, gear sync with Packer Tools |
| **M5 Growth tools** | 4.31 to 4.45 | Setup walkthrough, first-week checklist, analytics, Marketing Brain, branding, invite-only beta and request form, Fiji-first sign-up with an updates list, new landing page |
| **M6 Bookings module** | 4.47 to 4.51 | Reserve page, calendar sync, reports, gear as resources, waitlist, marketplace link, customer self-service |
| **M7 Launch readiness** | 4.51.2 to 4.52.0 | Real-UI landing hero, phone layout fixes, load test and faster public pages, launch checklist, AI cost controls per person |

## Next

| Milestone | Scope | Notes |
| --- | --- | --- |
| **M8 Private beta** | Work through `docs/LAUNCH_CHECKLIST.md`; switch on the request form, Turnstile and the Bookings module; set Cloud Run to 1 GiB, min 1 instance, max about 5; invite the first testers | Mostly operator steps. Watch Firestore reads and AI spend for the first week |
| **M9 Your data** | Data export and backup (#26) shipped in 4.53.0 and transferring a business (#25) in 4.54.0 | Needed before wider sign-up |
| **M10 Marketing control** | Edit campaigns and concepts by hand, then AI enhance (#19): shipped in 4.56.0 | |
| **M11 Concierge Mode** | Done-for-you service layer on top of the app: shipped in 4.57.0 (people-run, quote then accept, time-limited access, manual payment) | Off until switched on in Admin → Modules |
| **M12 Native apps** | Plan Android and iOS (#20), then the iOS build (#21) | iOS built on a Mac and tested on iPhone 16 Pro and Pro Max |
| **M13 Wider launch** | Open sign-up beyond invites, publish plans and prices, reconsider the tool comparison text | Plans and prices stay off the landing page during the beta |

## Open items

- **Fiscal invoices (FRCS VMS).** Frilensa is not an accredited system. 4.58.0 adds a notice; whether to integrate an accredited service or seek accreditation waits on FRCS's answer (`docs/FRCS_EFD_ENQUIRY.md`).
- `server/payNow.ts` still reads a whole workspace when a customer pays an invoice (see `docs/LOAD_TEST.md`).
