import { auth } from './firebase';
import type { Business, Client, CRMDocument, DirectoryBooking, DirectoryListing, Project, ProductService, SupportMessage } from '../types';

/**
 * Patches window.fetch so every same-origin `/api/` call (except the client portal, which
 * carries its own session) is sent with the signed-in consultant's Firebase ID token.
 */
export function installAuthenticatedFetch() {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.startsWith(window.location.origin) ? url.slice(window.location.origin.length) : url;
    const needsAuth = path.startsWith('/api/') && !path.startsWith('/api/portal/') && !path.startsWith('/api/public/') && path !== '/api/health';
    const user = auth.currentUser;
    if (!needsAuth || !user) return originalFetch(input, init);

    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (!headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${await user.getIdToken()}`);
    }
    return originalFetch(input, { ...init, headers });
  };
}

async function readJson(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body;
}

// ---------- Consultant side: managing a client's portal access ----------

/** Creates (or rotates) a client's portal link. Returns the new raw token; the server stores only its hash. */
export async function createPortalLink(client: Pick<Client, 'id' | 'name' | 'email'>): Promise<string> {
  const res = await fetch('/api/portal/admin/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await requireIdToken()}` },
    body: JSON.stringify({ clientId: client.id, clientName: client.name, email: client.email })
  });
  return (await readJson(res)).token;
}

/** Revokes a client's portal link and PIN. */
export async function revokePortalAccess(clientEmail: string): Promise<void> {
  const res = await fetch('/api/portal/admin/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await requireIdToken()}` },
    body: JSON.stringify({ email: clientEmail })
  });
  await readJson(res);
}

/** Sets a client's portal PIN (stored hashed). */
export async function setPortalPin(client: Pick<Client, 'id' | 'name' | 'email'>, pin: string): Promise<void> {
  const res = await fetch('/api/portal/admin/pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await requireIdToken()}` },
    body: JSON.stringify({ clientId: client.id, clientName: client.name, email: client.email, pin })
  });
  await readJson(res);
}

/** Whether a client currently has a PIN and/or link set. */
export async function getPortalAccessStatus(clientEmail: string): Promise<{ hasPin: boolean; hasLink: boolean }> {
  const res = await fetch(`/api/portal/admin/status?email=${encodeURIComponent(clientEmail)}`, {
    headers: { Authorization: `Bearer ${await requireIdToken()}` }
  });
  return readJson(res);
}

async function requireIdToken() {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in again.');
  return user.getIdToken();
}

// ---------- Client side: the portal itself ----------

export interface PortalSession {
  sessionToken: string;
  email: string;
  clientName: string;
  expiresAt: number;
}

export interface PortalData {
  client: Partial<Client> | null;
  business: Partial<Business> | null;
  documents: (CRMDocument & Record<string, any>)[];
  projects: Project[];
  services: ProductService[];
  messages: SupportMessage[];
}

const PORTAL_SESSION_KEY = 'frilensa_portal_session';

export function loadPortalSession(): PortalSession | null {
  try {
    const raw = localStorage.getItem(PORTAL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PortalSession;
    if (!parsed.sessionToken || parsed.expiresAt < Date.now()) {
      localStorage.removeItem(PORTAL_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

export function clearPortalSession() {
  try { localStorage.removeItem(PORTAL_SESSION_KEY); } catch (_) {}
}

function storePortalSession(session: PortalSession) {
  try { localStorage.setItem(PORTAL_SESSION_KEY, JSON.stringify(session)); } catch (_) {}
}

export async function startPortalSessionWithToken(token: string): Promise<PortalSession> {
  const res = await fetch('/api/portal/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token })
  });
  const session = (await readJson(res)) as PortalSession;
  storePortalSession(session);
  return session;
}

export async function startPortalSessionWithPin(email: string, pin: string): Promise<PortalSession> {
  const res = await fetch('/api/portal/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, pin })
  });
  const session = (await readJson(res)) as PortalSession;
  storePortalSession(session);
  return session;
}

function portalHeaders(session: PortalSession) {
  return { 'Content-Type': 'application/json', Authorization: `Portal ${session.sessionToken}` };
}

export async function fetchPortalData(session: PortalSession): Promise<PortalData> {
  const res = await fetch('/api/portal/data', { headers: portalHeaders(session) });
  return readJson(res);
}

export async function acceptPortalQuote(session: PortalSession, documentId: string): Promise<void> {
  const res = await fetch(`/api/portal/documents/${encodeURIComponent(documentId)}/accept`, {
    method: 'POST',
    headers: portalHeaders(session)
  });
  await readJson(res);
}

export async function declinePortalQuote(session: PortalSession, documentId: string, reason: string): Promise<void> {
  const res = await fetch(`/api/portal/documents/${encodeURIComponent(documentId)}/decline`, {
    method: 'POST',
    headers: { ...portalHeaders(session), 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason })
  });
  await readJson(res);
}

export async function reportPortalPayment(
  session: PortalSession,
  documentId: string,
  payment: { method: string; reference: string }
): Promise<void> {
  const res = await fetch(`/api/portal/documents/${encodeURIComponent(documentId)}/report-payment`, {
    method: 'POST',
    headers: portalHeaders(session),
    body: JSON.stringify(payment)
  });
  await readJson(res);
}

export async function sendPortalMessage(
  session: PortalSession,
  message: Pick<SupportMessage, 'subject' | 'message' | 'category'> & { documentRefId?: string }
): Promise<SupportMessage> {
  const res = await fetch('/api/portal/messages', {
    method: 'POST',
    headers: portalHeaders(session),
    body: JSON.stringify(message)
  });
  return (await readJson(res)).message;
}

// ---------- Shared business directory ----------
// (The ID token is attached automatically by installAuthenticatedFetch.)

export async function fetchDirectoryListings(): Promise<DirectoryListing[]> {
  return (await readJson(await fetch('/api/directory'))).listings;
}

export async function publishDirectoryListing(listing: Partial<DirectoryListing>): Promise<DirectoryListing> {
  const res = await fetch('/api/directory/listing', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(listing)
  });
  return (await readJson(res)).listing;
}

export async function unpublishDirectoryListing(): Promise<void> {
  await readJson(await fetch('/api/directory/listing', { method: 'DELETE' }));
}

export async function fetchDirectoryBookings(): Promise<{ sent: DirectoryBooking[]; received: DirectoryBooking[] }> {
  return readJson(await fetch('/api/directory/bookings'));
}

export async function requestDirectoryBooking(booking: Partial<DirectoryBooking>): Promise<DirectoryBooking> {
  const res = await fetch('/api/directory/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(booking)
  });
  return (await readJson(res)).booking;
}

export async function updateDirectoryBookingStatus(id: string, status: DirectoryBooking['status']): Promise<void> {
  const res = await fetch(`/api/directory/bookings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  await readJson(res);
}

// ---------- Public document links (/?doc=<shareToken>) ----------

export interface PublicDocumentData {
  document: CRMDocument & Record<string, any>;
  client: { name: string };
  business: Partial<Business>;
}

export async function fetchPublicDocument(token: string): Promise<PublicDocumentData> {
  return readJson(await fetch(`/api/public/documents/${encodeURIComponent(token)}`));
}

export async function acceptPublicQuote(token: string): Promise<void> {
  await readJson(await fetch(`/api/public/documents/${encodeURIComponent(token)}/accept`, { method: 'POST' }));
}

export async function declinePublicQuote(token: string, reason: string): Promise<void> {
  await readJson(await fetch(`/api/public/documents/${encodeURIComponent(token)}/decline`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) }));
}

export async function reportPublicPayment(token: string, payment: { method: string; reference: string }): Promise<void> {
  await readJson(await fetch(`/api/public/documents/${encodeURIComponent(token)}/report-payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payment)
  }));
}

// ---------- Automatic billing and reminders ----------

export interface AutomationRun {
  ranAt: string;
  trigger: 'schedule' | 'manual';
  today: string;
  invoicesCreated: { id: string; documentNumber: string; total: number; currency: string; emailedTo?: string }[];
  remindersSent: { documentNumber: string; level: number; to: string }[];
  problems: string[];
}

export interface AutomationStatus {
  lastRun: AutomationRun | null;
  emailConfigured: boolean;
  scheduleConfigured: boolean;
}

export async function fetchAutomationStatus(): Promise<AutomationStatus> {
  return readJson(await fetch('/api/automation/status'));
}

export async function runAutomationNow(): Promise<AutomationRun> {
  return (await readJson(await fetch('/api/automation/run-now', { method: 'POST' }))).lastRun;
}

/** The owner's own "Send reminder" press: emails the client on one overdue invoice. */
export async function sendInvoiceReminder(documentId: string): Promise<{ ok: true; to: string; level: number; sentAt: string; subject: string }> {
  return readJson(await fetch('/api/automation/send-reminder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documentId }) }));
}

// ---------- API keys (public API and MCP server) ----------

export interface ApiKeyInfo {
  id: string;
  name: string;
  prefix: string;
  scopes: ('read' | 'draft' | 'payments')[];
  createdAt: string;
  lastUsedAt: string | null;
}

export async function listApiKeys(): Promise<ApiKeyInfo[]> {
  return (await readJson(await fetch('/api/keys'))).keys;
}

export async function createApiKey(name: string, access: 'read' | 'draft' | 'bookkeeping' | 'payments' | 'full'): Promise<ApiKeyInfo & { key: string }> {
  return readJson(await fetch('/api/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, access })
  }));
}

export async function revokeApiKey(id: string): Promise<void> {
  await readJson(await fetch(`/api/keys/${encodeURIComponent(id)}`, { method: 'DELETE' }));
}

// ---------- OAuth (connecting apps such as claude.ai) ----------

export interface OAuthConnection {
  id: string;
  name: string;
  scopes: ('read' | 'draft' | 'payments')[];
  createdAt: string;
  lastUsedAt: string | null;
}

export async function getOAuthClient(clientId: string, redirectUri: string): Promise<{ clientName: string; redirectHost: string }> {
  const qs = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri });
  return readJson(await fetch(`/api/oauth/client?${qs}`));
}

export async function approveOAuth(params: Record<string, string>): Promise<{ redirectTo: string }> {
  return readJson(await fetch('/api/oauth/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  }));
}

export async function listOAuthConnections(): Promise<OAuthConnection[]> {
  return (await readJson(await fetch('/api/oauth/connections'))).connections;
}

export async function removeOAuthConnection(id: string): Promise<void> {
  await readJson(await fetch(`/api/oauth/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }));
}

// ---------- Sign-up mode, invites and account approval (server/access.ts) ----------

const INVITE_KEY = 'frilensa_invite_code';
const CAMPAIGN_KEY = 'frilensa_campaign';

/**
 * Remembers the marketing campaign link someone arrived from (?utm_campaign=…&utm_source=…), for 30 days, so
 * their sign-up is credited to it (Admin → Marketing). First link wins. Only the campaign's name is kept.
 */
export function rememberCampaignFromUrl(search = window.location.search) {
  try {
    const p = new URLSearchParams(search);
    const tag = (v: string | null) => (v || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 80);
    const campaign = tag(p.get('utm_campaign'));
    if (!campaign) return;
    const existing = JSON.parse(localStorage.getItem(CAMPAIGN_KEY) || 'null');
    if (existing && Date.now() - existing.at < 30 * 86_400_000) return;
    localStorage.setItem(CAMPAIGN_KEY, JSON.stringify({ campaign, source: tag(p.get('utm_source')).slice(0, 30), at: Date.now() }));
  } catch (_) {}
}
function rememberedCampaign(): { campaign: string; source: string } | undefined {
  try {
    const c = JSON.parse(localStorage.getItem(CAMPAIGN_KEY) || 'null');
    return c && Date.now() - c.at < 30 * 86_400_000 ? { campaign: c.campaign, source: c.source } : undefined;
  } catch (_) { return undefined; }
}

export async function fetchRegistrationMode(): Promise<'open' | 'invite_only' | 'disabled'> {
  const r = await fetch('/api/public/registration');
  const b = await r.json().catch(() => ({}));
  return b?.mode === 'invite_only' || b?.mode === 'disabled' ? b.mode : 'open';
}

export async function checkInviteCode(code: string, email = ''): Promise<{ plan: string }> {
  const r = await fetch('/api/public/registration/check-invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, email }) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || 'That invite code isn\u2019t valid.');
  return { plan: b.plan || 'free' };
}

/** Keeps the invite code typed at sign-up until the account is approved (after email verification). */
export function rememberInviteCode(code: string) {
  try { localStorage.setItem(INVITE_KEY, code.trim().toUpperCase()); } catch (_) {}
}
export function rememberedInviteCode(): string {
  try { return localStorage.getItem(INVITE_KEY) || ''; } catch (_) { return ''; }
}

export class AccessDenied extends Error {
  constructor(message: string, public needsInvite: boolean, public mode: string) { super(message); }
}

/** Asks the server to approve this account (once); returns the plan an invite gives, if any. */
export async function registerAccount(inviteCode?: string): Promise<{ plan: string | null }> {
  const r = await fetch('/api/account/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inviteCode: inviteCode || rememberedInviteCode(), campaign: rememberedCampaign(), country: rememberedCountry() }) });
  const b = await r.json().catch(() => ({}));
  if (r.status === 403) throw new AccessDenied(b?.error || 'Sign-ups are closed.', !!b?.needsInvite, b?.mode || '');
  if (!r.ok) throw new Error(b?.error || `Could not set up your account (${r.status}).`);
  try { localStorage.removeItem(INVITE_KEY); } catch (_) {}
  return { plan: b.plan || null };
}

/** The beta request form: whether it is open (admins switch it on) and the signed token the form must send back. */
export async function fetchBetaForm(): Promise<{ open: boolean; token: string }> {
  try {
    const r = await fetch('/api/public/beta/form');
    const b = await r.json().catch(() => ({}));
    return { open: r.ok && b?.open === true && typeof b.token === 'string', token: String(b?.token || '') };
  } catch (_) { return { open: false, token: '' }; }
}

/** Asks for a beta place: the server emails a personal sign-up link to this address. */
export async function requestBetaAccess(input: { name: string; email: string; formToken: string; website?: string }): Promise<void> {
  const r = await fetch('/api/public/beta/request', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, campaign: rememberedCampaign() })
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || 'Couldn’t send your request. Please try again.');
}

/** Emails a one-time sign-in link to an existing account. The reply is the same whether or not the address has an account. */
export async function requestSignInLink(email: string): Promise<void> {
  const r = await fetch('/api/public/sign-in-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || 'Couldn\u2019t send the link. Please try again.');
}

/** Tells the server what the person chose in the first-login walkthrough (names only), for Admin → Analytics. Best effort. */
export async function reportFocus(focus: unknown): Promise<void> {
  try {
    await fetch('/api/account/focus', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await requireIdToken()}` }, body: JSON.stringify({ focus }) });
  } catch { /* the view is saved with the workspace either way */ }
}

// ---- Where the business is based, and the "Get updates" list ----

const COUNTRY_KEY = 'frilensa_country';
/** The country picked on the sign-up form, kept so it is sent when the account is registered (also after Google sign-in). */
export function rememberCountry(code: string) { try { localStorage.setItem(COUNTRY_KEY, code); } catch (_) {} }
export function rememberedCountry(): string { try { return localStorage.getItem(COUNTRY_KEY) || ''; } catch (_) { return ''; } }

/** Countries where sign-up is open. Fiji alone if the answer can't be read. */
export async function fetchOpenRegions(): Promise<string[]> {
  try {
    const r = await fetch('/api/public/regions');
    const b = await r.json().catch(() => ({}));
    return Array.isArray(b?.enabled) && b.enabled.length ? b.enabled.map(String) : ['FJ'];
  } catch (_) { return ['FJ']; }
}

export async function fetchUpdatesForm(): Promise<{ token: string; consent: string } | null> {
  try {
    const r = await fetch('/api/public/updates/form');
    const b = await r.json().catch(() => ({}));
    return r.ok && typeof b?.token === 'string' ? { token: b.token, consent: String(b.consent || '') } : null;
  } catch (_) { return null; }
}

export async function subscribeToUpdates(input: { name: string; email: string; country: string; role: string; consent: boolean; formToken: string; website: string }): Promise<void> {
  const r = await fetch('/api/public/updates/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, campaign: rememberedCampaign() }) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || 'Couldn’t sign you up. Please try again.');
}

// ---------- Pending changes (assistants ask, you approve) ----------
export interface PendingChangeView {
  id: string; kind: string; label: string; summary: string; reason: string; status: string;
  createdBy: { kind: string; name: string }; createdAt: string; expiresAt: string; failure: string | null;
  effects: { ledgerNet: { before: number; after: number }; invoices: { number: string; paidBefore: number; paidAfter: number; balanceBefore: number; balanceAfter: number }[]; recordsChanged: number; accounts?: { id: string; name: string; before: number; after: number }[] };
  changes: { list: string; id: string; label: string; before: any; after: any }[];
  /** Rate card proposals: the rows as asked for, so the approve table can show them for editing. */
  warnings?: string[]; duplicateOf?: string | null;
  /** The file an attach or payment proposal carries, so the card can show it. */
  file?: { id: string; name: string; type: string; size: number } | null;
  services?: { name: string; category: string; rate: number; unit: string; description?: string; serviceId?: string }[];
}
export async function listPendingChanges(status = 'pending'): Promise<PendingChangeView[]> {
  return (await readJson(await fetch(`/api/pending-changes?status=${encodeURIComponent(status)}`))).changes;
}
export async function decidePendingChange(id: string, decision: 'approve' | 'reject', selection?: { index: number; name?: string; category?: string; rate?: number; unit?: string; description?: string }[], acknowledge2025?: boolean): Promise<void> {
  const res = await fetch(`/api/pending-changes/${encodeURIComponent(id)}/${decision}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(selection ? { selection } : {}), ...(acknowledge2025 ? { acknowledge2025: true } : {}) }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error([body?.error, ...(body?.problems || []).slice(1, 3)].filter(Boolean).join(' '));
}
export interface AuditEntry { id: string; at: string; action: string; summary: string; actor: { kind: string; name: string }; via: { kind: string; name: string } | null }
export async function listAuditLog(limit = 50): Promise<AuditEntry[]> {
  return (await readJson(await fetch(`/api/pending-changes/audit?limit=${limit}`))).entries;
}
export async function noteLockChange(locks: Record<string, string>): Promise<void> {
  await fetch('/api/pending-changes/locks/note', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locks }) }).catch(() => {});
}
export async function prepareForLocks(): Promise<{ moved: string[]; enforcedByRules: string[]; appAndServerOnly: string[] }> {
  return readJson(await fetch('/api/pending-changes/locks/prepare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
}
