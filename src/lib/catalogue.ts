// The catalogue's two ways of sorting: Kind (a fixed list: what sort of thing it is) and Category (free words the
// business chooses, with an optional Group inside it). Archiving never deletes: an archived item is just inactive,
// so it drops out of the picker, the rate card and bookings but stays on old documents and can be restored.
import type { DocumentItem, ProductService } from '../types';
import { exVatService, lineFromService } from './serviceModel';

export type Kind = NonNullable<ProductService['kind']>;
export const KINDS: { id: Kind; label: string; plural: string; help: string }[] = [
  { id: 'service', label: 'Service', plural: 'Services', help: 'Work you do for a client, by the hour, day or job.' },
  { id: 'rental', label: 'Rental', plural: 'Rentals', help: 'Kit you hire out, by the day or week.' },
  { id: 'product', label: 'Product', plural: 'Products', help: 'Things you sell, with or without stock.' },
  { id: 'package', label: 'Package', plural: 'Packages', help: 'Several items sold together.' },
  { id: 'passthrough', label: 'Pass-through', plural: 'Pass-through costs', help: 'Costs you pass on at cost, such as travel or fees.' }
];
export const kindLabel = (k: Kind) => KINDS.find(x => x.id === k)?.label || 'Service';
export const UNCATEGORISED = 'No category';

/** Kind of an item: the one chosen, or worked out from its older "type" (and gear synced from another app is a rental). */
export function kindOf(s: Pick<ProductService, 'kind' | 'itemType' | 'gear'>): Kind {
  if (s.kind) return s.kind;
  if (s.gear) return 'rental';
  switch (s.itemType) {
    case 'equipment_rental': return 'rental';
    case 'product': case 'parts': return 'product';
    case 'disbursement': case 'travel': return 'passthrough';
    default: return 'service';
  }
}

export const isArchived = (s: Pick<ProductService, 'isActive'>) => s.isActive === false;
export const categoryOf = (s: Pick<ProductService, 'category'>) => (s.category || '').trim() || UNCATEGORISED;

export interface CatalogueFilter { kind?: Kind | 'all'; category?: string | 'all'; search?: string; status?: 'active' | 'archived' }

export function filterCatalogue<T extends ProductService>(services: T[], f: CatalogueFilter): T[] {
  const q = (f.search || '').trim().toLowerCase();
  return services.filter(s => {
    if (f.status && (f.status === 'archived') !== isArchived(s)) return false;
    if (f.kind && f.kind !== 'all' && kindOf(s) !== f.kind) return false;
    if (f.category && f.category !== 'all' && categoryOf(s) !== f.category) return false;
    if (!q) return true;
    return [s.name, s.description, s.sku, s.unit, s.category, s.group, s.serialNumber, ...(s.tags || [])].some(v => (v || '').toLowerCase().includes(q));
  });
}

export const categoriesOf = (services: ProductService[]) => Array.from(new Set(services.map(categoryOf))).sort((a, b) => a === UNCATEGORISED ? 1 : b === UNCATEGORISED ? -1 : a.localeCompare(b));

export function countsByKind(services: ProductService[], status: 'active' | 'archived' = 'active'): Record<Kind | 'all', number> {
  const out: Record<string, number> = { all: 0 };
  for (const k of KINDS) out[k.id] = 0;
  for (const s of services) { if ((status === 'archived') !== isArchived(s)) continue; out.all++; out[kindOf(s)]++; }
  return out as Record<Kind | 'all', number>;
}

/** Archive or restore items. Nothing is deleted, so documents that used the item keep working. */
export function setArchived(services: ProductService[], ids: string[], archived: boolean): ProductService[] {
  const set = new Set(ids);
  return services.map(s => set.has(s.id) ? { ...s, isActive: archived ? false : true } : s);
}

export interface BulkPatch { kind?: Kind; category?: string; group?: string; showOnRateCard?: boolean }
/** Changes the same few fields on many items at once. */
export function bulkPatch(services: ProductService[], ids: string[], patch: BulkPatch): ProductService[] {
  const set = new Set(ids);
  const clean: Partial<ProductService> = {};
  if (patch.kind) clean.kind = patch.kind;
  if (patch.category !== undefined) clean.category = patch.category.trim() || undefined;
  if (patch.group !== undefined) clean.group = patch.group.trim() || undefined;
  if (patch.showOnRateCard !== undefined) clean.showOnRateCard = patch.showOnRateCard;
  return services.map(s => set.has(s.id) ? { ...s, ...clean } : s);
}

/** For the picker: recently used items first (most recent first), then the rest by name. */
export function recentFirst<T extends ProductService>(services: T[], recentIds: string[]): T[] {
  const rank = new Map(recentIds.map((id, i) => [id, i]));
  return [...services].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id)! : Infinity, rb = rank.has(b.id) ? rank.get(b.id)! : Infinity;
    return ra !== rb ? ra - rb : a.name.localeCompare(b.name);
  });
}

/** Item ids used on documents, most recent document first, without repeats. */
export function recentItemIds(documents: { items?: { itemId?: string }[]; issueDate?: string }[], limit = 12): string[] {
  const out: string[] = [];
  for (const d of [...documents].sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''))) {
    for (const it of d.items || []) if (it.itemId && !out.includes(it.itemId)) { out.push(it.itemId); if (out.length >= limit) return out; }
  }
  return out;
}

/**
 * Whether an item can appear on a public rate card or printed rate sheet: it is active, not hidden, and has a price.
 * An item with no price (or 0) can still be saved and used on quotes, but is never shown to the public.
 */
export function isListable(s: Pick<ProductService, 'isActive' | 'showOnRateCard' | 'rate' | 'conditionRates'>): boolean {
  if (s.isActive === false || s.showOnRateCard === false) return false;
  return (s.rate || 0) > 0 || (s.conditionRates || []).some(r => (r.rate || 0) > 0);
}

/**
 * A package's lines: each item in it is its own line under the package's name, priced at the item's price today (before VAT).
 * Editing an item's price changes the next package you add, never a document already made.
 */
export function packageLines(pkg: ProductService, services: ProductService[], vatRate: number, idPrefix: string): DocumentItem[] {
  const out: DocumentItem[] = [];
  (pkg.packageItems || []).forEach((p, i) => {
    const srv = services.find(s => s.id === p.serviceId);
    if (!srv || !(p.quantity > 0)) return;
    const ex = exVatService(srv, vatRate);
    const line = lineFromService(srv, p.quantity, ex.rate, `${idPrefix}-${i}`);
    out.push({ ...line, groupName: pkg.name });
  });
  return out;
}

/** What a package comes to before VAT: the sum of its items at their current prices. */
export function packageSubtotal(pkg: ProductService, services: ProductService[], vatRate: number): number {
  return Math.round(packageLines(pkg, services, vatRate, 'x').reduce((s, l) => s + l.total, 0) * 100) / 100;
}

/** Splits lines into runs that share a heading (consecutive lines with the same groupName), each with its subtotal. */
export function groupLines<T extends { groupName?: string; total: number }>(lines: T[]): { heading?: string; lines: T[]; subtotal?: number }[] {
  const out: { heading?: string; lines: T[]; subtotal?: number }[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (last && last.heading === l.groupName) last.lines.push(l);
    else out.push({ heading: l.groupName, lines: [l] });
  }
  for (const g of out) if (g.heading) g.subtotal = Math.round(g.lines.reduce((s, l) => s + (l.total || 0), 0) * 100) / 100;
  return out;
}

export interface KindRow { key: string; label: string; net: number; lines: number }
/**
 * Income by Kind (and by Category) from the lines of the invoices in a period, before VAT. The Kind is the one kept on the
 * line when it was made, else the catalogue item's Kind, else Service. Credit notes count as negative.
 */
export function incomeByKind(
  docs: { type: string; status?: string; issueDate?: string; currency?: string; exchangeRate?: number; businessId?: string; items?: DocumentItem[] }[],
  services: ProductService[], from: string, to: string, opts: { homeCurrency?: string; businessId?: string } = {}
) {
  const byKind = new Map<string, KindRow>(), byCat = new Map<string, KindRow>();
  const add = (m: Map<string, KindRow>, key: string, label: string, n: number) => {
    const r = m.get(key) || { key, label, net: 0, lines: 0 }; r.net = Math.round((r.net + n) * 100) / 100; r.lines++; m.set(key, r);
  };
  for (const d of docs) {
    if (d.type !== 'invoice' && d.type !== 'receipt' && d.type !== 'credit_note') continue;
    if (d.status === 'draft' || d.status === 'cancelled') continue;
    if (opts.businessId && d.businessId && d.businessId !== opts.businessId) continue;
    const date = d.issueDate || '';
    if (date < from || date > to) continue;
    // Foreign-currency documents count in the home currency at the rate they were made with.
    const fx = d.currency && opts.homeCurrency && d.currency !== opts.homeCurrency && d.exchangeRate ? d.exchangeRate : 1;
    const sign = (d.type === 'credit_note' ? -1 : 1) * fx;
    for (const it of d.items || []) {
      if (it.kind === 'reimbursement') continue;
      const srv = it.itemId ? services.find(s => s.id === it.itemId) : undefined;
      const kind = it.catalogueKind || (srv ? kindOf(srv) : 'service');
      add(byKind, kind, kindLabel(kind), sign * (it.total || 0));
      const cat = (it.category || srv?.category || '').trim() || UNCATEGORISED;
      add(byCat, cat, cat, sign * (it.total || 0));
    }
  }
  const sort = (m: Map<string, KindRow>) => [...m.values()].sort((a, b) => b.net - a.net);
  const kinds = sort(byKind), categories = sort(byCat);
  return { kinds, categories, net: Math.round(kinds.reduce((s, r) => s + r.net, 0) * 100) / 100 };
}
