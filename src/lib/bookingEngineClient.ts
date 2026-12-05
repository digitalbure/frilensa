import type { EngineBooking, EngineFeatures, Resource } from './bookingEngine';
import type { Week } from './bookingEngine';
import type { EngineReport } from './bookingReport';

// The Bookings module as the app sees it: calls to /api/engine (which checks everything again on the server).

export interface EnginePage { enabled: boolean; slug: string; name: string; intro: string; ackEmail: boolean }
export interface CalendarImport { id: string; resourceId: string; name: string; url: string; lastSyncedAt?: string; lastError?: string; count?: number }
export interface EngineProfile { icalToken?: string; imports?: CalendarImport[]; page?: EnginePage; setupDone: boolean; kinds: string[]; instant: boolean; address: string; places: { id: string; name: string; address: string }[]; week: Week }
export interface EngineState {
  profile: EngineProfile | null; resources: Resource[]; bookings: EngineBooking[]; from: string; to: string; today: string;
  currency?: string; plan: 'free' | 'pro' | 'premium'; features: EngineFeatures; limits: { resources: number; bookingsPerMonth: number };
  used: { resources: number; bookingsThisMonth: number };
}

export interface GearOption { id: string; source: string; sourceName: string; externalId: string; name: string; brand: string; category: string; quantity: number; dayRate: number; currency: string; status: string; resourceId: string }
export interface WaitingPerson { id: string; resourceId: string; resourceName: string; from: string; to: string; startTime?: string; quantity: number; name: string; email: string; phone: string; status: 'waiting' | 'told'; createdAt: string; fits: boolean }

export class EngineApiError extends Error { constructor(message: string, public status: number, public limit?: string) { super(message); } }

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(`/api/engine${path}`, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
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
  gear: () => call<{ gear: GearOption[] }>('/gear'),
  gearToResource: (id: string) => call<{ resource: Resource; created: boolean }>(`/gear/${encodeURIComponent(id)}/resource`, 'POST'),
  waitlist: () => call<{ waitlist: WaitingPerson[] }>('/waitlist'),
  tellWaiting: (id: string) => call<{ ok: true }>(`/waitlist/${encodeURIComponent(id)}/notify`, 'POST'),
  removeWaiting: (id: string) => call<{ ok: true }>(`/waitlist/${encodeURIComponent(id)}`, 'DELETE'),
  removeBlock: (id: string) => call<{ ok: true }>(`/bookings/${encodeURIComponent(id)}`, 'DELETE')
};

export const fijiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Fiji', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const newPlaceId = () => `p${Math.random().toString(36).slice(2, 8)}`;
