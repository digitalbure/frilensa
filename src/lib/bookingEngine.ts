import { addDays, availableFor, cleanRental, DEFAULT_RENTAL, daysBetween, eachDay, isDate, quoteRental, type Hold, type RentalOptions, type RentalQuote, type RentalRequest } from './marketplaceRental';

// The booking module: things a business lets people book (equipment, vehicles, rides, accommodation, venues,
// services), shared by the app and the server so the server's price and availability are the ones that count.
// See docs/BOOKING_MODULE.md. Day maths and pricing reuse the marketplace rental engine.

export type ResourceKind = 'item' | 'equipment' | 'vehicle' | 'ride' | 'venue' | 'stay' | 'service';
/** daily: day ranges with units per day. nightly: check-in and check-out. slot: a start time, a length and seats. */
export type ResourceMode = 'daily' | 'nightly' | 'slot';
export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed';

export interface KindInfo {
  id: ResourceKind; label: string; plural: string; hint: string; mode: ResourceMode;
  unit: 'hour' | 'day' | 'night' | 'person'; unitWord: string;
  /** The words for the start and end of a booking. */
  start: string; end: string;
  /** What the resource's quantity means. */
  quantityLabel: string;
  /** Used for the "self-drive or with a driver" wording. */
  category: string;
  /** Pick-up and drop-off points make sense for it. */
  places: boolean;
  defaults: { rate: number; quantity: number; open: string; close: string };
}

export const KINDS: KindInfo[] = [
  { id: 'item', label: 'Items to hire', plural: 'items', hint: 'Tools, party gear, anything you hire out by the day', mode: 'daily', unit: 'day', unitWord: 'per day', start: 'Pick-up', end: 'Return', quantityLabel: 'How many do you have?', category: 'equipment', places: true, defaults: { rate: 40, quantity: 1, open: '08:00', close: '17:00' } },
  { id: 'equipment', label: 'Equipment', plural: 'equipment', hint: 'Cameras, dive and sound gear, machinery', mode: 'daily', unit: 'day', unitWord: 'per day', start: 'Pick-up', end: 'Return', quantityLabel: 'How many do you have?', category: 'equipment', places: true, defaults: { rate: 60, quantity: 1, open: '08:00', close: '17:00' } },
  { id: 'vehicle', label: 'Cars, vans and boats', plural: 'vehicles', hint: 'Rental cars, vans, bikes and boats', mode: 'daily', unit: 'day', unitWord: 'per day', start: 'Pick-up', end: 'Drop-off', quantityLabel: 'How many of this model?', category: 'vehicles', places: true, defaults: { rate: 120, quantity: 1, open: '08:00', close: '17:00' } },
  { id: 'ride', label: 'Rides and tours', plural: 'rides and tours', hint: 'Transfers, tours and trips at set times with seats', mode: 'slot', unit: 'person', unitWord: 'per person', start: 'Departs', end: 'Ends', quantityLabel: 'Seats on each trip', category: 'tours', places: true, defaults: { rate: 50, quantity: 8, open: '08:00', close: '17:00' } },
  { id: 'stay', label: 'Accommodation', plural: 'rooms and stays', hint: 'Rooms, bures, cottages and apartments by the night', mode: 'nightly', unit: 'night', unitWord: 'per night', start: 'Check-in', end: 'Check-out', quantityLabel: 'How many of this room?', category: 'stays', places: false, defaults: { rate: 150, quantity: 1, open: '14:00', close: '21:00' } },
  { id: 'venue', label: 'Venues and spaces', plural: 'venues', hint: 'Halls, studios and meeting rooms by the hour or day', mode: 'daily', unit: 'hour', unitWord: 'per hour', start: 'Start', end: 'Finish', quantityLabel: 'How many of this space?', category: 'venues', places: false, defaults: { rate: 60, quantity: 1, open: '08:00', close: '22:00' } },
  { id: 'service', label: 'Services with a time', plural: 'services', hint: 'Lessons, treatments and appointments', mode: 'slot', unit: 'person', unitWord: 'per person', start: 'Starts', end: 'Ends', quantityLabel: 'People at once', category: 'services', places: false, defaults: { rate: 40, quantity: 1, open: '09:00', close: '17:00' } }
];
export const KIND_IDS = KINDS.map(k => k.id);
export const kindInfo = (k: unknown): KindInfo => KINDS.find(x => x.id === k) || KINDS[0];

/** Opening hours for each day of the week (0 = Sunday), or null when closed. */
export type Week = ({ open: string; close: string } | null)[];
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekOf = (open: string, close: string, closedDays: number[] = []): Week => DAY_NAMES.map((_, d) => closedDays.includes(d) ? null : { open, close });

export interface Resource {
  id: string;
  kind: ResourceKind;
  mode: ResourceMode;
  name: string;
  description: string;
  rate: { amount: number; unit: string };
  /** Units (or seats per slot), minimum hire, deposit, add-ons, places, delivery, included items and default hours. */
  rental: RentalOptions;
  week: Week;
  /** Book at least this many days ahead (0 = same day), and at most this far ahead. */
  leadDays: number;
  maxAdvanceDays: number;
  /** Slot resources: length of one slot in minutes, and how often one starts. */
  slot: { minutes: number; every: number };
  /** A request confirms itself when still free. */
  instant: boolean;
  active: boolean;
  /** Set when this was made from synced gear (Packer Tools): which item it follows for dates it is away. */
  gear?: { source: string; externalId: string };
  /** A marketplace rental listing whose calendar this shares (set only by the server). */
  listingId?: string;
  createdAt?: string;
}

export interface EngineBooking {
  id: string;
  resourceId: string;
  status: BookingStatus;
  /** A block is the owner's own closure (maintenance, personal use), not a customer. */
  block?: boolean;
  from: string; to: string;
  startTime?: string; endTime?: string;
  quantity: number;
  customer?: { name: string; email: string; phone: string };
  note?: string;
  quote?: RentalQuote;
  total?: number;
  source?: 'owner' | 'page' | 'import';
  invoiceId?: string;
  /** New dates the customer asked for from their booking link, waiting for the owner. */
  changeRequest?: { from: string; to: string; startTime?: string; endTime?: string; quantity: number; total: number; createdAt: string };
  createdAt?: string;
}

// ---------- Plans ----------

export type EnginePlan = 'free' | 'pro' | 'premium';
export interface EngineFeatures { deposits: boolean; addOns: boolean; delivery: boolean; dropoffElsewhere: boolean; stays: boolean; slotResources: number; instant: boolean; ical: boolean }

/** What each plan may use. Free is the lite version; the numbers of resources and bookings are Admin → Modules settings. */
export const ENGINE_FEATURES: Record<EnginePlan, EngineFeatures> = {
  free: { deposits: false, addOns: false, delivery: false, dropoffElsewhere: false, stays: false, slotResources: 1, instant: false, ical: false },
  pro: { deposits: true, addOns: true, delivery: true, dropoffElsewhere: true, stays: true, slotResources: -1, instant: true, ical: true },
  premium: { deposits: true, addOns: true, delivery: true, dropoffElsewhere: true, stays: true, slotResources: -1, instant: true, ical: true }
};

export interface EngineSettings { enabled: boolean; freeResources: number; freeBookingsPerMonth: number; proResources: number; proBookingsPerMonth: number }
export const DEFAULT_ENGINE: EngineSettings = { enabled: false, freeResources: 3, freeBookingsPerMonth: 15, proResources: 25, proBookingsPerMonth: 300 };

/** Resource and monthly booking limits for a plan (-1 is unlimited). */
export function engineLimits(plan: EnginePlan, s: EngineSettings = DEFAULT_ENGINE) {
  return plan === 'free' ? { resources: s.freeResources, bookingsPerMonth: s.freeBookingsPerMonth }
    : plan === 'pro' ? { resources: s.proResources, bookingsPerMonth: s.proBookingsPerMonth }
    : { resources: -1, bookingsPerMonth: -1 };
}

/** Why this resource can't be saved on this plan (a lite feature it uses), or null. */
export function planProblem(r: Resource, plan: EnginePlan, slotResources: number): string | null {
  const f = ENGINE_FEATURES[plan];
  const upgrade = (what: string) => `${what} is part of the Pro plan.`;
  if (r.mode === 'nightly' && !f.stays) return upgrade('Accommodation bookings by the night');
  if (r.mode === 'slot' && f.slotResources >= 0 && slotResources >= f.slotResources) return upgrade(`More than ${f.slotResources} ride, tour or service`);
  if (r.rental.deposit.kind !== 'none' && !f.deposits) return upgrade('Deposits and bonds');
  if (r.rental.addOns.length && !f.addOns) return upgrade('Add-ons');
  if (r.rental.delivery.offered && !f.delivery) return upgrade('Delivery');
  if (r.rental.returnElsewhere && !f.dropoffElsewhere) return upgrade('Drop-off at a different place');
  if (r.instant && !f.instant) return upgrade('Instant booking');
  return null;
}

// ---------- Resources ----------

const str = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
const int = (v: unknown, min: number, max: number, fallback: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
const time = (v: unknown) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '';
const money = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(Math.min(n, 1_000_000) * 100) / 100 : NaN; };

const UNITS: Record<ResourceMode, string[]> = { daily: ['hour', 'day', 'week', 'month'], nightly: ['night'], slot: ['person'] };

/** Checks and tidies a resource. Returns what's wrong in plain words instead of guessing. */
export function cleanResource(raw: any, existingId?: string): Resource | string {
  const r = raw && typeof raw === 'object' ? raw : {};
  const kind: ResourceKind = KIND_IDS.includes(r.kind) ? r.kind : 'item';
  const info = kindInfo(kind);
  const mode: ResourceMode = kind === 'venue' && ['daily', 'slot'].includes(r.mode) ? r.mode : info.mode;
  const name = str(r.name, 80);
  if (!name) return 'Give it a name.';
  const amount = money(r.rate?.amount ?? r.rate);
  if (!Number.isFinite(amount)) return 'Enter the price.';
  const unit = UNITS[mode].includes(r.rate?.unit) ? r.rate.unit : (mode === 'daily' && kind === 'venue' ? 'hour' : UNITS[mode][mode === 'daily' ? 1 : 0]);

  const rawRental = { ...(r.rental || {}) };
  if (!info.places) { rawRental.places = []; rawRental.delivery = { offered: false }; rawRental.returnElsewhere = false; }
  if (mode !== 'daily') { rawRental.hire = { dry: true, wet: false }; }
  const rental = cleanRental(rawRental);
  if (typeof rental === 'string') return rental;

  const week: Week = Array.isArray(r.week) && r.week.length === 7
    ? r.week.map((d: any) => {
        if (!d) return null;
        const open = time(d.open), close = time(d.close);
        return open && close && close > open ? { open, close } : null;
      })
    : weekOf(rental.hours.open, rental.hours.close);
  if (!week.some(Boolean)) return 'Open on at least one day of the week.';
  const minutes = int(r.slot?.minutes, 10, 1440, 60);
  return {
    id: existingId || str(r.id, 40).replace(/[^A-Za-z0-9_-]/g, '') || '',
    kind, mode, name,
    description: str(r.description, 500),
    rate: { amount, unit },
    rental, week,
    leadDays: int(r.leadDays, 0, 365, 0),
    maxAdvanceDays: int(r.maxAdvanceDays, 1, 730, 365),
    slot: { minutes, every: int(r.slot?.every, 10, 1440, minutes) },
    instant: r.instant === true,
    active: r.active !== false,
    ...(r.gear && typeof r.gear.source === 'string' && typeof r.gear.externalId === 'string' && r.gear.source && r.gear.externalId ? { gear: { source: str(r.gear.source, 40), externalId: str(r.gear.externalId, 120) } } : {}),
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {})
  };
}

// ---------- Opening hours ----------

export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const hoursOn = (r: Pick<Resource, 'week'>, date: string) => r.week[weekdayOf(date)] || null;

/** Why this date and time is outside the opening hours, or null. */
export function openProblem(r: Resource, date: string, t = ''): string | null {
  const h = hoursOn(r, date);
  if (!h) return `Closed on ${DAY_NAMES[weekdayOf(date)]}s.`;
  if (t && (t < h.open || t > h.close)) return `On ${DAY_NAMES[weekdayOf(date)]}s the hours are ${h.open} to ${h.close}.`;
  return null;
}

// ---------- Availability ----------

/** Dates a booking occupies: a stay's last day is the check-out morning, so it isn't taken. */
export function occupiedRange(mode: ResourceMode, from: string, to: string): { from: string; to: string } | null {
  if (mode === 'nightly') return to > from ? { from, to: addDays(to, -1) } : null;
  return { from, to };
}

/** Holds from bookings and blocks for one resource (cancelled and finished ones free the dates). */
export function holdsFor(r: Pick<Resource, 'id' | 'mode'>, bookings: EngineBooking[]): Hold[] {
  const holds: Hold[] = [];
  for (const b of bookings) {
    if (b.resourceId !== r.id || b.status === 'cancelled' || b.status === 'pending') continue;
    // An owner's block is inclusive of its last day, in every mode.
    const range = occupiedRange(b.block ? 'daily' : r.mode, b.from, b.to);
    if (range) holds.push({ ...range, quantity: b.quantity || 1 });
  }
  return holds;
}

/** Units free on every day of a booking. */
export function unitsFree(r: Resource, bookings: EngineBooking[], from: string, to: string) {
  const range = occupiedRange(r.mode, from, to);
  return range ? availableFor(r.rental.quantity, holdsFor(r, bookings), range.from, range.to) : 0;
}

export interface DayCell { date: string; open: boolean; free: number; total: number }

/** Free units for each day in a range, for the calendar and the public date picker. */
export function dayCells(r: Resource, bookings: EngineBooking[], from: string, to: string, today = ''): DayCell[] {
  const holds = holdsFor(r, bookings);
  const used: Record<string, number> = {};
  for (const h of holds) for (const d of eachDay(h.from < from ? from : h.from, h.to > to ? to : h.to)) used[d] = (used[d] || 0) + h.quantity;
  return eachDay(from, to).map(date => {
    const open = !!hoursOn(r, date) && (!today || date >= addDays(today, r.leadDays));
    return { date, open, free: open ? Math.max(0, r.rental.quantity - (used[date] || 0)) : 0, total: r.rental.quantity };
  });
}

/** Start times for a slot resource on a date, with seats left. Pending requests don't hold seats. */
export function slotsOn(r: Resource, date: string, bookings: EngineBooking[]): { start: string; end: string; free: number }[] {
  const h = hoursOn(r, date);
  if (r.mode !== 'slot' || !h) return [];
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const out: { start: string; end: string; free: number }[] = [];
  for (let m = toMin(h.open); m + r.slot.minutes <= toMin(h.close); m += r.slot.every) {
    const start = toTime(m), end = toTime(m + r.slot.minutes);
    const mine = bookings.filter(b => b.resourceId === r.id && b.status !== 'cancelled' && b.status !== 'pending');
    const blocked = mine.some(b => b.block && b.from <= date && b.to >= date && (!b.startTime || b.startTime === start));
    const taken = mine.filter(b => !b.block && b.from === date && b.startTime === start).reduce((s, b) => s + Math.max(1, b.quantity || 1), 0);
    out.push({ start, end, free: blocked ? 0 : Math.max(0, r.rental.quantity - taken) });
  }
  return out;
}

// ---------- Quote ----------

export interface BookingRequest extends RentalRequest { quantity?: number }

/** Works out the price of a booking, or says what's wrong with it. Used by the server for every booking. */
export function quoteBooking(r: Resource, req: BookingRequest, today?: string): RentalQuote | string {
  if (!r.active) return 'This is not available to book right now.';
  if (!isDate(req.from) || !isDate(req.to) || req.to < req.from) return 'Choose your dates.';
  const info = kindInfo(r.kind);
  if (today) {
    if (req.from < addDays(today, r.leadDays)) return r.leadDays ? `Book at least ${r.leadDays} day${r.leadDays === 1 ? '' : 's'} ahead.` : 'Choose dates from today on.';
    if (req.from > addDays(today, r.maxAdvanceDays)) return `Bookings open up to ${r.maxAdvanceDays} days ahead.`;
  }
  if (r.mode === 'nightly' && req.to <= req.from) return `${info.end} must be after ${info.start.toLowerCase()}.`;
  const closed = openProblem(r, req.from, req.pickupTime) || (r.mode === 'nightly' ? null : openProblem(r, req.to, req.returnTime));
  if (closed) return closed;
  const h1 = hoursOn(r, req.from)!, h2 = hoursOn(r, req.to) || h1;
  // The rental engine checks one set of hours; each day's own hours were checked above, so give it the widest.
  const widest = { open: h1.open < h2.open ? h1.open : h2.open, close: h1.close > h2.close ? h1.close : h2.close };
  const rental: RentalOptions = { ...r.rental, hours: widest };
  const asListing = { title: r.name, category: info.category, rent: { amount: r.rate.amount, unit: r.rate.unit }, rental };
  // A stay is charged by the night: the check-out day isn't a night.
  const request: RentalRequest = r.mode === 'nightly' ? { ...req, to: addDays(req.to, -1), pickupTime: '', returnTime: '' } : req;
  if (r.mode === 'slot') {
    request.to = req.from;
    if (!req.pickupTime) return 'Choose a start time.';
    const slot = slotsOn(r, req.from, []).find(s => s.start === req.pickupTime);
    if (!slot) return 'That start time is not offered.';
    request.returnTime = slot.end;
  }
  const quote = quoteRental(asListing, request, today);
  if (typeof quote === 'string') return quote;
  if (r.mode === 'nightly') {
    // Show the real check-in and check-out dates, with times from the resource's hours when none were given.
    quote.to = req.to;
    quote.pickupTime = req.pickupTime || '';
    quote.returnTime = req.returnTime || '';
  }
  return quote;
}

/** What the booking costs after its quote, and the nights, days or seats it covers: for lists. */
export function bookingSummary(b: EngineBooking, r?: Pick<Resource, 'mode' | 'name'>) {
  const nights = r?.mode === 'nightly' ? daysBetween(b.from, b.to) : 0;
  const when = b.from === b.to ? b.from : `${b.from} to ${b.to}`;
  return `${r?.name || 'Booking'} · ${when}${nights ? ` · ${nights} night${nights === 1 ? '' : 's'}` : ''}${b.startTime ? ` · ${b.startTime}` : ''}`;
}

export { DEFAULT_RENTAL };
