import { isBill } from './bills';
import type { CRMData, ExpenseRecord, Transaction, UserProfile } from '../types';
import { resolveAccount, type MoneyAccount } from './accounts';

// Who paid for an expense, how much of it is for the business, and the owner's account (what the business
// owes the owner, or the owner owes it). The expense always keeps the full charge; reports use the
// business share (`claimableOf`), and the rest is the owner's own use.

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type PaidBy = 'business' | 'owner';

export const paidByOf = (e: Pick<ExpenseRecord, 'paidBy'>): PaidBy => (e.paidBy === 'owner' ? 'owner' : 'business');

/** Business use as a percentage, 0 to 100; 100 when nothing is set. */
export function businessUseOf(e: Pick<ExpenseRecord, 'businessUsePercent'>): number {
  const p = e.businessUsePercent;
  if (p === undefined || p === null || !Number.isFinite(Number(p))) return 100;
  return Math.min(100, Math.max(0, Number(p)));
}

/** The business share of the full charge: what reports count as a cost. */
export const claimableOf = (e: Pick<ExpenseRecord, 'amount' | 'businessUsePercent'>): number => r2((e.amount || 0) * businessUseOf(e) / 100);

/** The business share of the input VAT. */
export const claimableVatOf = (e: Pick<ExpenseRecord, 'vatAmount' | 'businessUsePercent'>): number => r2((e.vatAmount || 0) * businessUseOf(e) / 100);

/** The part for the owner's own use. */
export const privateShareOf = (e: Pick<ExpenseRecord, 'amount' | 'businessUsePercent'>): number => r2((e.amount || 0) - claimableOf(e));

/** What the business owes the owner for an expense the owner paid personally (the business share only). */
export const ownerOwedFor = (e: ExpenseRecord): number => (paidByOf(e) === 'owner' ? claimableOf(e) : 0);

// ---------- Per-vendor defaults ----------

export interface VendorDefault { businessUsePercent?: number; paidBy?: PaidBy }

export const vendorKey = (vendor: string) => (vendor || '').trim().toLowerCase().replace(/\s+/g, ' ');

export function vendorDefaultFor(profile: Pick<UserProfile, 'vendorDefaults'> | undefined, vendor: string): VendorDefault | undefined {
  const k = vendorKey(vendor);
  return k ? profile?.vendorDefaults?.[k] : undefined;
}

/** Saves (or clears, with an empty object) the default for a vendor, e.g. Starlink at 50% business use. */
export function withVendorDefault(profile: UserProfile, vendor: string, def: VendorDefault | null): UserProfile {
  const k = vendorKey(vendor);
  if (!k) return profile;
  const next = { ...(profile.vendorDefaults || {}) };
  const clean: VendorDefault = {};
  if (def?.businessUsePercent !== undefined && def.businessUsePercent < 100) clean.businessUsePercent = Math.min(100, Math.max(0, def.businessUsePercent));
  if (def?.paidBy === 'owner') clean.paidBy = 'owner';
  if (Object.keys(clean).length) next[k] = clean; else delete next[k];
  return { ...profile, vendorDefaults: next };
}

/** An expense with the vendor's default business use and payer filled in where it has none of its own. */
export function applyVendorDefault<T extends Partial<ExpenseRecord>>(profile: Pick<UserProfile, 'vendorDefaults'> | undefined, e: T): T {
  const def = vendorDefaultFor(profile, e.vendor || '');
  if (!def) return e;
  const out = { ...e };
  if (out.businessUsePercent === undefined && def.businessUsePercent !== undefined) out.businessUsePercent = def.businessUsePercent;
  if (out.paidBy === undefined && def.paidBy) out.paidBy = def.paidBy;
  return out;
}

/** Keeps the stored share in step with the percentage; 100% stores nothing. */
export function withBusinessUse<T extends ExpenseRecord>(e: T, percent: number | undefined): T {
  const out: T = { ...e };
  const p = percent === undefined ? 100 : Math.min(100, Math.max(0, percent));
  if (p >= 100) { delete out.businessUsePercent; delete out.claimableAmount; return out; }
  out.businessUsePercent = p;
  out.claimableAmount = claimableOf({ amount: e.amount, businessUsePercent: p });
  return out;
}

// ---------- Owner's account ----------

export type OwnerEntryKind = 'funding' | 'repayment' | 'drawing';

export const OWNER_ENTRY_LABEL: Record<OwnerEntryKind, string> = {
  funding: 'Owner put money in (director loan)',
  repayment: 'Business repaid the owner',
  drawing: 'Owner drawing or transfer to the owner'
};

export const isOwnerEntry = (t: Pick<Transaction, 'ownerEntry'>) => Boolean(t.ownerEntry);

/**
 * A ledger line that only moves money between the business and its owner (drawings, money put in, repayments, director
 * loans): never income, never a cost, never on the VAT return. Lines made on the owner's account are marked `ownerEntry`;
 * older hand-typed lines are recognised by their category.
 */
export const isOwnerLine = (t: Pick<Transaction, 'ownerEntry' | 'category'> & { transferId?: string }) =>
  Boolean(t.ownerEntry) || Boolean(t.transferId) || /^\s*(owner|director)['’s]*\s*(drawings?|funding|repayment|loan|capital|contribution)|^\s*drawings?\s*$/i.test(t.category || '');

/** A ledger line for the owner's account: money in, money repaid, or a drawing. The amount is always positive here. */
export function makeOwnerEntry(kind: OwnerEntryKind, input: { amount: number; date: string; note?: string; accountId?: string; bankName?: string; businessId?: string }): Transaction {
  const amount = r2(Math.abs(input.amount));
  return {
    id: `tx-own-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: input.date,
    description: input.note?.trim() || OWNER_ENTRY_LABEL[kind],
    amount: kind === 'funding' ? amount : -amount,
    category: kind === 'drawing' ? 'Owner Drawings' : kind === 'funding' ? 'Owner Funding' : 'Owner Repayment',
    status: 'reconciled', confidence: 100,
    bankName: input.bankName || 'Cash',
    ownerEntry: kind,
    ...(input.accountId ? { accountId: input.accountId } : {}),
    ...(input.businessId ? { businessId: input.businessId } : {})
  };
}

export interface OwnerAccount {
  /** Positive: the business owes the owner. Negative: the owner has taken out more than they put in. */
  balance: number;
  paidPersonally: number; // business share of expenses the owner paid personally (including from the owner's own account)
  receivedPersonally: number; // business money received into the owner's own account: the owner holds it for the business
  funded: number;
  repaid: number;
  drawings: number;
  lines: { date: string; kind: OwnerEntryKind | 'expense' | 'received'; description: string; amount: number }[];
}

/**
 * The owner's account for one business (or all): expenses the owner paid and money they put in, less repayments and
 * less business money received into the owner's own account. Drawings are shown but don't change what is owed.
 * An account marked "personal" (Finance → Accounts) makes everything paid from or received into it count here.
 */
export function ownerAccountOf(data: Pick<CRMData, 'expenses' | 'transactions'> & { bankAccounts?: MoneyAccount[] }, businessId?: string | null): OwnerAccount {
  const inBiz = (b?: string) => !businessId || !b || b === businessId;
  const accounts = data.bankAccounts || [];
  const personalRef = (ref: { accountId?: string; method?: string; businessId?: string }) => !!resolveAccount(accounts, ref)?.personal;
  const lines: OwnerAccount['lines'] = [];
  let paidPersonally = 0, receivedPersonally = 0, funded = 0, repaid = 0, drawings = 0;
  const expenseIds = new Set<string>();
  for (const e of data.expenses || []) {
    expenseIds.add(e.id);
    if (!inBiz(e.businessId) || e.bill?.voided) continue;
    if (isBill(e)) {
      // A bill is owed to the supplier; what the owner paid personally is each payment made from their own account.
      for (const p of e.bill.payments || []) {
        const t = (data.transactions || []).find(x => x.id === `${e.id}-pay-${p.id}`);
        if (!personalRef({ accountId: t?.accountId || p.accountId, method: p.method, businessId: e.businessId }) || !(p.amount > 0)) continue;
        paidPersonally += p.amount;
        lines.push({ date: p.date, kind: 'expense', description: `Paid ${e.vendor || 'supplier'}${e.bill.number ? ` bill ${e.bill.number}` : ''}`, amount: p.amount });
      }
      continue;
    }
    const ownTx = (data.transactions || []).find(t => t.id === e.id);
    const owner = paidByOf(e) === 'owner' || personalRef({ accountId: ownTx?.accountId || e.accountId, method: ownTx?.bankName || e.paymentMethod, businessId: e.businessId });
    if (!owner) continue;
    const owed = claimableOf(e);
    if (!owed) continue;
    paidPersonally += owed;
    lines.push({ date: e.date, kind: 'expense', description: `${e.vendor || 'Expense'}${e.description ? `: ${e.description}` : ''}`, amount: owed });
  }
  for (const t of data.transactions || []) {
    if (!inBiz(t.businessId)) continue;
    const a = Math.abs(t.amount);
    if (t.ownerEntry === 'funding') { funded += a; lines.push({ date: t.date, kind: 'funding', description: t.description, amount: a }); }
    else if (t.ownerEntry === 'repayment') { repaid += a; lines.push({ date: t.date, kind: 'repayment', description: t.description, amount: -a }); }
    else if (t.ownerEntry) { drawings += a; lines.push({ date: t.date, kind: 'drawing', description: t.description, amount: 0 }); }
    else if (!expenseIds.has(t.id) && !(t.expenseId && expenseIds.has(t.expenseId)) && personalRef({ accountId: t.accountId, method: t.bankName || t.paymentMethod, businessId: t.businessId })) {
      // A Ledger line on the owner's own account: a cost the owner paid, or business money the owner received.
      if (t.amount < 0) { paidPersonally += a; lines.push({ date: t.date, kind: 'expense', description: t.description, amount: a }); }
      else { receivedPersonally += a; lines.push({ date: t.date, kind: 'received', description: t.description, amount: -a }); }
    }
  }
  lines.sort((x, y) => x.date.localeCompare(y.date));
  return { balance: r2(paidPersonally + funded - repaid - receivedPersonally), paidPersonally: r2(paidPersonally), receivedPersonally: r2(receivedPersonally), funded: r2(funded), repaid: r2(repaid), drawings: r2(drawings), lines };
}
