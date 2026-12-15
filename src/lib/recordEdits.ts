import type { CRMData } from '../types';
import { dateInFiledPeriod } from './vatFilings';

// Edits to existing records proposed by an assistant (items 103 to 106): expenses, clients and DRAFT quotes and invoices, up to 200 in a batch.
// Every change names the record and, per field, the value the assistant saw (`expected`) and the new value, so a record that moved since is
// refused instead of overwritten. 2025 and filed VAT periods are never touched. Pure: used by the pending change `records_edit`.

export type EditRecord = 'expense' | 'client' | 'document';
export interface FieldChange { field: string; expected: unknown; value: unknown }
export interface RecordEdit { record: EditRecord; id: string; changes?: FieldChange[]; delete?: boolean; /** For a delete: what the assistant saw, as field: value. */ expect?: Record<string, unknown> }
export const MAX_RECORD_EDITS = 200;

const r2 = (n: number) => Math.round(n * 100) / 100;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (max: number) => (v: unknown) => typeof v === 'string' && v.length <= max ? v.trim() : undefined;
const money = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 100_000_000 ? r2(v) : undefined;
const date = (v: unknown) => typeof v === 'string' && DATE.test(v) && v >= '2026-01-01' ? v : undefined;

type Cleaner = (v: unknown, ctx: { data: CRMData }) => unknown;
const EXPENSE_FIELDS: Record<string, Cleaner> = {
  vendor: v => { const t = text(120)(v); return t || undefined; }, date, amount: money, category: v => text(80)(v) || undefined, description: text(500),
  paidBy: v => v === 'business' || v === 'owner' ? v : undefined, paymentMethod: v => text(80)(v) || undefined,
  vatAmount: v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? r2(v) : undefined, isVatClaimable: v => typeof v === 'boolean' ? v : undefined,
  businessUsePercent: v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : undefined, notes: text(2000),
  billToClientId: (v, { data }) => v === '' ? '' : typeof v === 'string' && (data.clients || []).some(c => c.id === v) ? v : undefined,
  projectId: (v, { data }) => v === '' ? '' : typeof v === 'string' && (data.projects || []).some(p => p.id === v) ? v : undefined
};
const CLIENT_FIELDS: Record<string, Cleaner> = {
  name: v => text(160)(v) || undefined, contactPerson: text(160), email: text(200), phone: text(60), address: text(400), tin: text(40),
  currency: v => typeof v === 'string' && /^[A-Za-z]{3}$/.test(v) ? v.toUpperCase() : undefined
};
const DOCUMENT_FIELDS: Record<string, Cleaner> = {
  notes: text(4000), dueDate: v => typeof v === 'string' && DATE.test(v) ? v : undefined, issueDate: date, paymentMethod: text(80),
  clientId: (v, { data }) => typeof v === 'string' && (data.clients || []).some(c => c.id === v) ? v : undefined,
  projectId: (v, { data }) => v === '' ? '' : typeof v === 'string' && (data.projects || []).some(p => p.id === v) ? v : undefined
};
const LISTS: Record<EditRecord, { list: 'expenses' | 'clients' | 'documents'; fields: Record<string, Cleaner>; label: string }> = {
  expense: { list: 'expenses', fields: EXPENSE_FIELDS, label: 'Expense' }, client: { list: 'clients', fields: CLIENT_FIELDS, label: 'Client' }, document: { list: 'documents', fields: DOCUMENT_FIELDS, label: 'Document' }
};
export const EDITABLE_FIELDS = { expense: Object.keys(EXPENSE_FIELDS), client: Object.keys(CLIENT_FIELDS), document: Object.keys(DOCUMENT_FIELDS) };

const same = (a: unknown, b: unknown) => (a ?? '') === (b ?? '') || (typeof a === 'number' && typeof b === 'number' && r2(a) === r2(b));

/** Why this expense can't be edited or deleted at all (2025, filed VAT period), or null. Both its old and new dates count. */
function expenseLocked(data: CRMData, e: { date: string; businessId?: string }, newDate?: string): string | null {
  for (const d of [e.date, newDate].filter(Boolean) as string[]) {
    if (d < '2026-01-01') return 'Records dated before 2026 are filed with FRCS and are never changed.';
    if (dateInFiledPeriod(data, e.businessId, d)) return 'That date is in a VAT period marked as filed.';
  }
  return null;
}

export function applyRecordEdits(data: CRMData, edits: RecordEdit[], by = 'assistant', now = new Date().toISOString()): { data: CRMData; error?: string; changed: number; deleted: number } {
  const fail = (error: string) => ({ data, error, changed: 0, deleted: 0 });
  if (!Array.isArray(edits) || !edits.length || edits.length > MAX_RECORD_EDITS) return fail(`Give between 1 and ${MAX_RECORD_EDITS} edits.`);
  const seen = new Set<string>();
  const next: Record<'expenses' | 'clients' | 'documents', any[]> = { expenses: [...(data.expenses || [])], clients: [...(data.clients || [])], documents: [...(data.documents || [])] };
  let changed = 0, deleted = 0;
  for (const [i, e] of edits.entries()) {
    const n = i + 1, spec = LISTS[e?.record as EditRecord];
    if (!spec) return fail(`Edit ${n}: record must be expense, client or document.`);
    const id = String(e.id ?? '').slice(0, 120);
    if (!id) return fail(`Edit ${n}: needs the record id.`);
    if (seen.has(`${e.record}:${id}`)) return fail(`Edit ${n}: ${spec.label.toLowerCase()} ${id} appears twice in this batch.`);
    seen.add(`${e.record}:${id}`);
    const cur = next[spec.list].find(r => r.id === id);
    if (!cur) return fail(`Edit ${n}: ${spec.label.toLowerCase()} ${id} was not found.`);
    const name = cur.vendor || cur.name || cur.documentNumber || id;
    if (e.record === 'document' && (cur.status !== 'draft' || (cur.type !== 'quote' && cur.type !== 'invoice'))) return fail(`Edit ${n}: ${name} is not a draft quote or invoice, so it can't be changed or deleted this way.`);
    if (e.delete) {
      if (e.record === 'client') return fail(`Edit ${n}: clients can't be deleted this way.`);
      if (e.changes?.length) return fail(`Edit ${n}: a delete can't also change fields.`);
      for (const [k, v] of Object.entries(e.expect || {})) if (!same(cur[k], v)) return fail(`Edit ${n} (${name}): ${k} is now ${JSON.stringify(cur[k] ?? null)}, not ${JSON.stringify(v)}. Ask again.`);
      if (!Object.keys(e.expect || {}).length) return fail(`Edit ${n}: a delete must say what the assistant saw (expect: field values such as vendor, date, amount).`);
      if (e.record === 'expense') {
        const lock = expenseLocked(data, cur); if (lock) return fail(`Edit ${n} (${name}): ${lock}`);
        if ((data.transactions || []).some(t => t.expenseId === id) || cur.billedDocumentId || cur.contractorPayment || cur.bill) return fail(`Edit ${n} (${name}): it is linked to a payment, a bill, a contractor payment or an invoice, so it can't be deleted this way.`);
      }
      next[spec.list] = next[spec.list].filter(r => r.id !== id); deleted++; continue;
    }
    const ch = Array.isArray(e.changes) ? e.changes : [];
    if (!ch.length || ch.length > 20) return fail(`Edit ${n} (${name}): give between 1 and 20 field changes.`);
    const patch: Record<string, unknown> = {}, fields = new Set<string>();
    for (const c of ch) {
      const clean = spec.fields[c?.field];
      if (!clean) return fail(`Edit ${n} (${name}): "${c?.field}" can't be changed this way. Allowed: ${Object.keys(spec.fields).join(', ')}.`);
      if (fields.has(c.field)) return fail(`Edit ${n} (${name}): ${c.field} is given twice.`);
      fields.add(c.field);
      if (!same(cur[c.field], c.expected)) return fail(`Edit ${n} (${name}): ${c.field} is now ${JSON.stringify(cur[c.field] ?? null)}, not ${JSON.stringify(c.expected ?? null)}. Ask again.`);
      const v = clean(c.value, { data });
      if (v === undefined) return fail(`Edit ${n} (${name}): that value for ${c.field} is not allowed${c.field === 'date' || c.field === 'issueDate' ? ' (dates before 2026 are never used)' : ''}.`);
      patch[c.field] = v;
    }
    if (e.record === 'expense') {
      const lock = expenseLocked(data, cur, patch.date as string | undefined); if (lock) return fail(`Edit ${n} (${name}): ${lock}`);
      const money = 'amount' in patch || 'date' in patch;
      if (money && ((data.transactions || []).some(t => t.expenseId === id) || cur.billedDocumentId || cur.contractorPayment || cur.bill)) return fail(`Edit ${n} (${name}): its amount and date are tied to a payment, bill, contractor payment or invoice and can't change this way.`);
      const amount = (patch.amount as number) ?? cur.amount, vat = (patch.vatAmount as number) ?? cur.vatAmount ?? 0;
      if (vat > amount) return fail(`Edit ${n} (${name}): VAT can't be more than the amount.`);
    }
    if (e.record === 'document') {
      const d = cur as any;
      if (d.issueDate < '2026-01-01') return fail(`Edit ${n} (${name}): documents dated before 2026 are never changed.`);
      if ((patch.issueDate || d.issueDate) && dateInFiledPeriod(data, d.businessId, String(patch.issueDate || d.issueDate))) return fail(`Edit ${n} (${name}): that date is in a VAT period marked as filed.`);
    }
    if (Object.entries(patch).every(([k, v]) => same(cur[k], v))) return fail(`Edit ${n} (${name}): nothing would change.`);
    const history = [...(cur.editHistory || []), { at: now, by, fields: Object.keys(patch) }].slice(-20);
    next[spec.list] = next[spec.list].map(r => r.id === id ? { ...r, ...patch, editHistory: history, ...(spec.list === 'expenses' && ('businessUsePercent' in patch || 'amount' in patch) ? { claimableAmount: r2(((patch.amount as number) ?? r.amount) * (((patch.businessUsePercent as number) ?? r.businessUsePercent ?? 100) / 100)) } : {}), ...(spec.list === 'documents' ? { updatedAt: now } : {}) } : r);
    changed++;
  }
  return { data: { ...data, expenses: next.expenses, clients: next.clients, documents: next.documents }, changed, deleted };
}
