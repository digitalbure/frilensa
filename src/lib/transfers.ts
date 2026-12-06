// Transferring a business to another account (server/transfer.ts).
export interface TransferCounts { clients: number; documents: number; other: number; issued?: number }
export interface Transfer { id: string; businessName: string; fromName: string; fromEmail: string; toEmail: string; counts: TransferCounts; createdAt: string; expiresAt: string; status: string }
export interface TransferList { outgoing: Transfer[]; incoming: Transfer[] }

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status}).`);
  return body as T;
}
const send = (method: string, body?: unknown) => ({ method, headers: { 'Content-Type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });

export const loadTransfers = () => fetch('/api/transfers').then(r => json<TransferList>(r));
export const startTransfer = (businessId: string, email: string) => fetch('/api/transfers', send('POST', { businessId, email })).then(r => json<{ transfer: Transfer }>(r));
export const cancelTransfer = (id: string) => fetch(`/api/transfers/${encodeURIComponent(id)}`, send('DELETE')).then(r => json(r));
export const acceptTransfer = (id: string) => fetch('/api/transfers/accept', send('POST', { id })).then(r => json<{ ok: true; finished: boolean; businessName: string }>(r));
export const declineTransfer = (id: string) => fetch('/api/transfers/decline', send('POST', { id })).then(r => json(r));

export const describeCounts = (c: TransferCounts) => {
  const p = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  return [p(c.documents, 'quote, invoice or receipt', 'quotes, invoices and receipts'), p(c.other, 'other record'), p(c.clients, 'client')].join(', ');
};
