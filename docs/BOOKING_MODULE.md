# Booking module (design and plan)

A module for businesses that take bookings for things with dates and places: equipment, vehicles, accommodation,
venues, rides and tours, and time-based services. It is **off by default**. When someone first switches it on, a
short multi-step setup asks what they will use it for and creates the first resources with sensible defaults.

Packer Tools stays the inventory platform. This module books *things you already own or run*; Packer Tools gear can
feed it later (stage 4), the same way it feeds services today.

## What already exists (and is reused, not rebuilt)

| Piece | Where | Reuse |
| --- | --- | --- |
| Rental maths: units, minimum hire, deposit (bond or upfront), add-ons, dry/wet hire, pick-up and return places, delivery, opening hours, day availability from holds | `src/lib/marketplaceRental.ts` (`quoteRental`, `availableFor`, `usedByDay`) | The date and quote engine for every day-based resource |
| Booking requests inbox, questions, deposit rules, working days, blocked dates, max per day | `src/lib/bookings.ts`, `server/bookings.ts` | Stays as the *service* request inbox |
| Hosted booking page, widget, spam guards, slugs | `server/bookingPage.ts` | Extended in stage 2 to list resources |
| Module switches enforced on the server, hidden in the app | `src/lib/modules.ts`, `moduleGate`, `ModuleGuard` | New module `bookingEngine`, off by default |
| Plan limits | `PlanLimits` / `platform/config` | New limits, so Free gets a lite version |
| Multi-step first-run flow | `FocusWalkthrough` | Pattern for the activation setup |

## Concepts

- **Resource**: one bookable thing or kind of thing. It has a **kind** and a **mode**:
  - `daily` (day ranges, units per day): equipment, items, cars, bikes, boats.
  - `nightly` (check-in and check-out, nights): rooms, cottages, venues hired overnight.
  - `slot` (a start time, a length, seats per slot): rides, tours, classes, venue by the hour, services.
- **Kinds** are presets, not code paths: item, equipment, vehicle, ride, venue, stay, service. A kind chooses the
  mode, the unit, the words ("Pick-up" and "Drop-off" for vehicles, "Check-in" and "Check-out" for stays, "Start" for
  slots) and sensible defaults.
- **Places**: named pick-up and drop-off points with an address. A resource can allow drop-off at a different place.
  Delivery is an optional place with a fee.
- **Hours**: opening hours per weekday (a closed day is allowed), plus lead time, turnaround buffer and maximum notice.
- **Booking**: a resource, dates and times, quantity or seats, a customer, a status
  (`pending`, `confirmed`, `cancelled`, `completed`), the quote the server worked out, and an optional invoice link.
- **Block**: the owner's own closure (maintenance, personal use). It takes units off the calendar like a booking.
- **Calendar**: month and week views of bookings and blocks, per resource or all together, plus manual bookings
  and blocks (for phone and walk-in bookings).

## Rules that must hold

1. **Prices are worked out on the server** (`quoteBooking`), never taken from the browser.
2. **A request never holds dates; a confirmed booking does.** Confirming is checked against availability inside a
   transaction, so two people cannot take the last unit. (Owners can switch on "instant booking" for a resource:
   then a request confirms itself if still free.)
3. **Server-only data.** Resources and bookings live in server collections (`be_resources`, `be_bookings`, with
   the owner's uid), behind `requireUser` and a rate limit, like `quote_requests` and `marketplace_bookings`.
   No Firestore rules change, so no rules deploy. Account deletion removes them and the deletion test covers it.
4. **Public pages leak nothing**: no owner id, no other customers, no internal notes. Only free/busy per day.
5. **Off by default**, enforced by `moduleGate("bookingEngine")` on every route; the app hides the tab with
   `ModuleGuard`. A new setting needs registry, server and app, never a switch that does nothing.
6. **Plan limits come from the server's plan** (`subscriptions/{uid}`), never from the workspace copy.
7. Customer emails only go to the address that just submitted a booking, as the booking page does today.

## Free (lite) and Pro

Limits are plan limits, editable in Admin → Plans. Defaults:

| | Free (lite) | Pro | Premium |
| --- | --- | --- | --- |
| Resources | 3 | 25 | Unlimited |
| Bookings a month | 15 | 300 | Unlimited |
| Day-based resources, pick-up and drop-off places, opening hours, calendar | Yes | Yes | Yes |
| Deposits and add-ons | No | Yes | Yes |
| Delivery, drop-off at another place | No | Yes | Yes |
| Slot resources (rides, tours, services) with seats | 1 resource | Yes | Yes |
| Accommodation (nights) | No | Yes | Yes |
| Instant booking, calendar feed (iCal) | No | Yes | Yes |
| Public booking page for resources | Yes (Frilensa-branded) | Own branding | Own branding |

Limits apply only when `billing.enabled`, like every other plan limit.

## First-time setup (multi-step)

Shown the first time the module is opened. Nothing is created until the last step; "Skip" leaves the module empty.

1. **What will you book?** (choose any) Equipment or items · Vehicles · Rides or tours · Accommodation · Venues ·
   Services with a time.
2. **Where and when?** Business address, pick-up and drop-off points (add several), opening hours per weekday,
   and the days you are closed.
3. **How do people book?** Requests you approve, or instant booking where free; deposits (Pro); lead time.
4. **Your first things.** One quick-add per kind chosen (name, rate, how many), already filled from the kind preset.
5. **Done.** Calendar opens, the booking page link is shown, and what is switched on is listed.

## Stages

| Stage | Release | Contents |
| --- | --- | --- |
| 1 | 4.46.0 | Module (off by default), plan limits, resource and booking engine (pure library with tests), server routes, setup flow, resource manager, owner calendar with manual bookings and blocks, places and hours |
| 2 | 4.47.0 (done) | Public booking page and widget for resources: availability calendar, quote, request or instant booking, emails, deposit invoice from a confirmed booking |
| 3 | 4.49.0 (done) | Slot resources with seats, accommodation nights, iCal feed in and out, reports (utilisation, revenue by resource), journal and VAT through invoices |
| 4a | 4.50.0 (done) | Packer Tools gear as resources (away dates become blocks), waitlist released by the owner, read-only API and MCP tools |
| 4b | 4.51.0 (done) | Marketplace listing calendar link (two-way), team access (viewer and editor), customer booking link with cancel and change requests |

## Not in scope

Payment at booking (the deposit is invoiced after confirming, then paid with Pay now), maps and live GPS,
multi-day itineraries, staff rosters, third-party channel managers.

## Honest note on research

This design comes from the existing Frilensa code and from how rental, stay and tour booking tools generally model
things (resource, units, calendar, buffer, deposit). No competitor pricing or feature claim is made here; if any
goes on a public page it needs the verified, dated check agreed for the landing page comparison.
