# Concierge Mode (done for you)

People ask the Frilensa team to do a job in their books. The team quotes it, the customer accepts, a team member works
in the customer's books for a limited time, delivers, and the customer checks it. Payment is arranged and recorded by hand.
Code: `server/concierge.ts`, `src/lib/concierge.ts`, `src/components/ConciergeCard.tsx` (Settings → Concierge),
`src/components/AdminConciergeView.tsx` (Admin → Concierge), module `concierge` (off by default; Admin → Modules).

## What it covers

Bookkeeping catch-up, invoicing and chasing, VAT and tax filing prep, payroll runs, products and services setup, bookings setup
(`CONCIERGE_KINDS`). The team does the work; nothing is automated or filed on the customer's behalf. Returns and pay runs are
prepared for the customer to approve and file.

## The flow

`requested → quoted → accepted → in_progress → delivered → completed`, with `declined` (customer, from a quote) and `cancelled`
(customer any time, or the team closing). `ACTIONS` in `src/lib/concierge.ts` says who may do what from which status; the server
enforces it with `canDo`.

1. **Request** (customer): kind, title, details, optional period, "soon". Limited by the module's `maxOpenPerUser`. Sending gives the team no access. Platform admins are emailed.
2. **Quote** (team): price in FJD, days, and what it includes and how to pay. Can be updated until accepted. The customer is emailed.
3. **Accept** (customer): ticking the consent box is the customer's permission for the team to work in their books (`consentAt`).
4. **Start** (team): grants the acting admin Team access: `workspace_members/{ownerUid}_{adminUid}`, role `editor`, `concierge: true`, `requestId`,
   `expiresAt` (module `accessDays`, default 30). Refused without acceptance, and without payment when `requirePaymentFirst` is on. The customer is emailed.
5. **Work**: the admin opens the customer's books from Settings → Team and accountant → Books shared with you (the same shared-books mode an accountant uses).
6. **Deliver** (team): needs a note; ends the access; the customer is emailed.
7. **Complete** (customer): after checking.

## Access, always ends

Team access ends when the work is delivered, the request is cancelled or closed, the customer presses "Stop access" (the job returns to
"accepted"), or `expiresAt` passes (`conciergeSweep`, run by the 5-minute `POST /api/jobs/marketing` job). The customer's Team card shows it as a
"Concierge job" and they can also remove it there. Customers never see the team's private note, the team member's email, or who recorded payment.

## Payment

Manual. The quote says how to pay; the team records it with "Mark paid" (method and reference). Nothing is charged by the app.
