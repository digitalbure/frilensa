// What a plan allows through the API and assistants (MCP). Pure helpers; the server applies them in
// server/apiKeys.ts once paid plans are on (billing.enabled).

/** Gear sync from the user's other apps (Packer Tools) is an integration, not assistant use: open on every plan. */
export const isGearSync = (url: unknown) => /^\/api\/v1\/gear(\/|\?|$)/.test(String(url || ''));

/** Whether this request is a billable call: every API request, but for MCP only a tool call (not the handshake or the tool list). */
export function countsAsApiCall(req: { originalUrl?: string; body?: unknown }): boolean {
  if (!String(req.originalUrl || '').split('?')[0].startsWith('/mcp')) return true;
  const msgs = Array.isArray(req.body) ? req.body : req.body && typeof req.body === 'object' ? [req.body] : [];
  return msgs.some((m: any) => m?.method === 'tools/call');
}
