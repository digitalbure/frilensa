# Load test and capacity

How much traffic Frilensa handles, what to set on Cloud Run, and how to rerun the test. Numbers here are from a local run (see "What the numbers mean"), so use them to find where the app bends, not as a promise about production.

## Two ways to run it

**1. Local, full mix (safe, nothing real is touched).** Needs Java, like the e2e tests.

```
npm run test:load
```

It builds the server, starts the Firebase emulators, creates an owner with a booking page and a workspace of 150 invoices and 60 clients, then sends a realistic mix of people in growing stages (5, 20, 50, 100 and 200 people at once, each pausing 0.2 to 0.8 s between actions). The mix:

| Share | What | 
| --- | --- |
| 22% | The home page (`GET /`) |
| 20% | Branding and platform config (every visit to the app loads both) |
| 18% | A client opening an invoice link |
| 27% | A customer on a public booking page: the page, its calendar, a price quote |
| 11% | Signed-in people opening Bookings |
| 2% | Health check |

It fails only on server errors (5xx) or failed connections. Slow answers are reported, not failed. Change the stages with `LOAD_STAGES=10x10,50x10 npm run test:load`; save the numbers with `LOAD_REPORT=out.json`.

**2. Against the live site, read-only and gentle.** From any terminal with Node 18+:

```
node scripts/loadtest.mjs --base https://frilensa.com --stages 2x15,5x15,10x15
```

It only fetches public pages (home page, health, branding, platform config) and never sends a write. Above 20 people it refuses unless you add `--allow-heavy`. Tell anyone watching the site first, and run it when it is quiet. It comes from one address, so the server's per-address limits (429 answers) may show up; they are listed apart from errors.

## Results (local, built server, one process, emulators)

Before and after the fix described below, at 200 people at once:

| | Before | After |
| --- | --- | --- |
| Requests per second | 314 | 371 |
| Median response, all requests | 34 ms | 9 ms |
| 95th percentile | 576 ms | 64 ms |
| Public booking page, median | 484 ms | about 49 ms |
| Owner's Bookings screen, median | 443 ms | about 49 ms |
| Server errors | 0 | 0 |

Final run, every stage: no server errors, no failed connections.

| People at once | Requests/s | Median | 95th | 99th |
| --- | --- | --- | --- | --- |
| 5 | 9 | 9 ms | 31 ms | 54 ms |
| 20 | 37 | 7 ms | 26 ms | 106 ms |
| 50 | 97 | 5 ms | 32 ms | 103 ms |
| 100 | 186 | 5 ms | 51 ms | 347 ms |
| 200 | 371 | 9 ms | 64 ms | 287 ms |

The server was ready 0.5 s after start and used 167 MB idle and about 370 MB after the 200-person stage.

## What the test found

**Public booking pages read the owner's whole workspace.** Every view of `/reserve/<slug>`, the owner's Bookings screen, the booking page and rate card pages, and the read-only API loaded every document the owner has (invoices, transactions, clients, activity) only to look up one business. For a small workspace that is slow; for an active business with thousands of records it is thousands of Firestore reads per visitor, billed per read, on a public address anyone can request. That is both a speed problem and a cost-amplification problem.

Fixed in 4.51.4: those paths now read only the lists they need (`readWorkspaceLists` in `server/workspace.ts`, which reads the head plus the named lists). A public booking page now costs a handful of reads whatever the size of the owner's books.

**Still read in full, for later:** a customer paying an invoice (`server/payNow.ts`), a few server tasks that really do need all records (the daily job, the assistant, webhooks, the VAT-style summaries), and booking requests that match a client by email. They are lower volume, but if a new public path appears, use `readWorkspaceLists` and read only what it shows.

**The 429 answers at 200 people** came from one signed-in owner polling the Bookings screen far more often than a person would. That limit is working as intended.

## What the numbers mean

The server and the load generator shared one 4-core laptop, with Firestore and Auth emulated in memory, so the absolute numbers are not Cloud Run numbers. Real Firestore adds network time to every read (a few milliseconds each, tens when cold), so real response times will be longer, and the work per request is mostly waiting on Firestore, which is why many requests can overlap in one process. What this test is good at: finding code that does too much per request (the whole-workspace read), proving there are no errors or leaks under a crowd, and giving a before and after when something changes.

The 200-person stage, with people acting about twice a second each, is roughly 370 requests per second. A private beta of a few hundred people will not come close to that; expect single digits of requests per second at the same time.

## Cloud Run settings to check

I could not see the live service's settings from here, so these are what to compare yours against (Console → Cloud Run → your service → Edit and deploy new revision):

| Setting | Suggested | Why |
| --- | --- | --- |
| Memory | 1 GiB (512 MiB is the floor) | The server grew from 167 to about 370 MB under load, and the PDF and AI code add more |
| CPU | 1 vCPU | The work is mostly waiting on Firestore; one process uses one core |
| Concurrency | 80 (the default) | Many requests overlap while waiting; lower it only if memory climbs |
| Minimum instances | 1 | Removes the cold start the first visitor of the day would see. A cold start is about half a second here plus the platform's own start time. It costs a small fixed amount per month |
| Maximum instances | 5 for the beta | Caps spend and the number of Firestore reads if something goes wrong (a loop, a flood). Raise it when the load test says you need to |
| Request timeout | 60 s | The AI and PDF routes can be slow; nothing else should be |
| CPU allocation | Only during requests | The scheduled jobs are separate Cloud Scheduler calls, so the service does not need background CPU |

**Rate limits are per instance.** The server keeps its rate-limit counters in memory (`rateLimit` in `server/security.ts`), so with several instances the effective limit per person is the stated limit times the number of instances. The maximum-instances cap above keeps that bounded. If limits ever need to be exact, they would move to a shared store.

**Firestore.** Firestore scales without settings, but a single document is limited to about one write per second, and a query without an index is refused. Nothing in the tested paths needed an index. Public pages are read-heavy, so watch the reads graph (Console → Firestore → Usage) during the first week, and set a budget alert for the project.

## Before opening the request form

1. Run `npm run test:load` on the commit you are releasing. It must pass with no server errors.
2. Run the live read-only test (`scripts/loadtest.mjs`) at `2x15,5x15,10x15` and read the 99th percentile.
3. Check the Cloud Run settings above against the live service and write down what you chose.
4. Watch Firestore reads for a day after the first invites go out. Reads per page view should stay in the single digits; if a graph climbs with every visitor, find the route and read less on it.

## Adding to the test

New public route or a route people hit often? Add a scenario to the list in `tests/load.local.mjs` (name, weight, a function returning the request). The workspace there is deliberately large, so a route that reads too much shows up as slow at once.
