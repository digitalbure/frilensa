import type { EngineBooking, EngineFeatures, Resource } from './bookingEngine';
import type { Week } from './bookingEngine';
import type { EngineReport } from './bookingReport';
import { sharedWorkspace } from './db';
import { PACK_TIME_ZONE } from './countryPack';

// The Bookings module as the app sees it: calls to /api/engine (which checks everything again on the server).

export interface EnginePage { enabled: boolean; slug: string; name: string; intro: string; ackEmail: boolean }
export interface CalendarImport { id: string; resourceId: string; name: string; url: string; lastSyncedAt?: string; lastError?: string; count?: number }
export interface EngineProfile { icalToken?: string; imports?: CalendarImport[]; page?: EnginePage; setupDone: boolean; kinds: string[]; instant: boolean; address: string; places: { id: string; name: string; address: string }[]; week: Week }
export interface EngineState {
  profile: EngineProfile | null; resources: Resource[]; bookings: EngineBooking[]; from: string; to: string; today: string;
  memberRole?: 'viewer' | 'editor';
  currency?: string; plan: 'free' | 'pro' | 'premium'; features: EngineFeatures; limits: { resources: number; bookingsPerMonth: number };
  used: { resources: number; bookingsThisMonth: number };
}

export interface GearOption { id: string; source: string; sourceName: string; externalId: string; name: string; brand: string; category: string; quantity: number; dayRate: number; currency: string; status: string; resourceId: string }
export interface WaitingPerson { id: string; resourceId: string; resourceName: string; from: string; to: string; startTime?: string; quantity: number; name: string; email: string; phone: string; status: 'waiting' | 'told'; createdAt: string; fits: boolean }

export interface ListingOption { id: string; title: string; status: string; units: number; resourceId: string }

/** Headers that make a team member's request work on the owner's books. */
export const sharedHeaders = (): Record<string, string> => { const o = sharedWorkspace()?.ownerUid; return o ? { 'X-Books-Owner': o } : {}; };

export class EngineApiError extends Error { constructor(message: string, public status: number, public limit?: string) { super(message); } }

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  // In someone else's shared books, the server checks the membership and works as the owner for what the role allows.
  const owner = sharedWorkspace()?.ownerUid;
  const headers: Record<string, string> = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(owner ? { 'X-Books-Owner': owner } : {}) };
  const r = await fetch(`/api/engine${path}`, { method, headers: Object.keys(headers).length ? headers : undefined, body: body === undefined ? undefined : JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new EngineApiError(d.error || 'Something went wrong.', r.status, d.limit);
  return d as T;
}

export const engine = {
  state: (from?: string, to?: string) => call<EngineState>(`/state${from && to ? `?from=${from}&to=${to}` : ''}`),
  setup: (body: unknown) => call<{ ok: true; created: number }>('/setup', 'POST', body),
  saveProfile: (body: unknown) => call<{ ok: true }>('/profile', 'PUT', body),
  createResource: (r: unknown) => call<{ resource: Resource }>('/resources', 'POST', r),
  updateResource: (id: string, r: unknown) => call<{ resource: Resource }>(`/resources/${encodeURIComponent(id)}`, 'PUT', r),
  deleteResource: (id: string) => call<{ ok: true }>(`/resources/${encodeURIComponent(id)}`, 'DELETE'),
  book: (b: unknown) => call<{ booking: EngineBooking }>('/bookings', 'POST', b),
  block: (b: unknown) => call<{ booking: EngineBooking }>('/blocks', 'POST', b),
  setStatus: (id: string, status: string) => call<{ booking: EngineBooking }>(`/bookings/${encodeURIComponent(id)}`, 'PATCH', { status }),
  savePage: (p: EnginePage) => call<{ page: EnginePage }>('/page', 'PUT', p),
  invoice: (id: string, kind: 'full' | 'deposit') => call<{ document: { id: string; documentNumber?: string }; created: boolean }>(`/bookings/${encodeURIComponent(id)}/invoice`, 'POST', { kind }),
  newFeed: () => call<{ token: string }>('/ical', 'POST'),
  stopFeed: () => call<{ ok: true }>('/ical', 'DELETE'),
  addImport: (b: { resourceId: string; name: string; url: string }) => call<{ import: CalendarImport }>('/imports', 'POST', b),
  syncImport: (id: string) => call<{ import: CalendarImport }>(`/imports/${encodeURIComponent(id)}/sync`, 'POST'),
  unlinkImport: (id: string) => call<{ ok: true }>(`/imports/${encodeURIComponent(id)}`, 'DELETE'),
  report: (from: string, to: string) => call<{ report: EngineReport }>(`/report?from=${from}&to=${to}`),
  listings: () => call<{ listings: ListingOption[] }>('/listings'),
  linkListing: (resourceId: string, listingId: string) => call<{ resource: Resource }>(`/resources/${encodeURIComponent(resourceId)}/listing`, 'PUT', { listingId }),
  answerChange: (id: string, action: 'approve' | 'decline') => call<{ booking: EngineBooking }>(`/bookings/${encodeURIComponent(id)}/change`, 'PATCH', { action }),
  gear: () => call<{ gear: GearOption[] }>('/gear'),
  gearToResource: (id: string) => call<{ resource: Resource; created: boolean }>(`/gear/${encodeURIComponent(id)}/resource`, 'POST'),
  waitlist: () => call<{ waitlist: WaitingPerson[] }>('/waitlist'),
  tellWaiting: (id: string) => call<{ ok: true }>(`/waitlist/${encodeURIComponent(id)}/notify`, 'POST'),
  removeWaiting: (id: string) => call<{ ok: true }>(`/waitlist/${encodeURIComponent(id)}`, 'DELETE'),
  removeBlock: (id: string) => call<{ ok: true }>(`/bookings/${encodeURIComponent(id)}`, 'DELETE')
};

export const fijiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: PACK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const newPlaceId = () => `p${Math.random().toString(36).slice(2, 8)}`;
