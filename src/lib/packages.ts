import type { Business, DocumentItem, ProductService } from '../types';
import { exVatService, lineFromService } from './serviceModel';
import { priceFor } from './rateConditions';
import { convertCurrency } from './currencies';
import { kindOf } from './catalogue';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface PackageOptions {
  vatRate: number;
  /** The document's currency. */
  currency: string;
  /** The business's own currency. */
  baseCurrency: string;
  /** The business's rate conditions, used to find an item's own price in another currency. */
  business?: Pick<Business, 'rateConditions'> | null;
  /** How many units of the package are sold (3 shoot days = 3). Every item's quantity is multiplied by it. */
  units?: number;
  idPrefix: string;
}

export interface PackageResult {
  lines: DocumentItem[];
  /** The items at their prices, before any package discount. */
  itemsTotal: number;
  /** The fixed price for the units sold, when the package has one in this currency. */
  fixedTotal?: number;
  /** Items priced by converting from another currency because they have no price of their own in it. */
  converted: string[];
  /** The package has fixed pricing but no price in this currency, so the items' prices are charged. */
  missingFixed?: boolean;
}

/** The price per unit a fixed-price package asks in a currency, or undefined if it has none there. */
export function fixedPriceIn(pkg: ProductService, currency: string, baseCurrency: string): number | undefined {
  const own = (pkg.packagePrices || []).find(p => p.currency === currency && p.price > 0);
  if (own) return own.price;
  if ((pkg.currency || baseCurrency) === currency && pkg.rate > 0 && pkg.packagePricing === 'fixed') return pkg.rate;
  return undefined;
}

/** An item's price per unit in the document's currency: its own, a rate condition's in that currency, or converted (and flagged). */
function itemRate(srv: ProductService, o: PackageOptions): { rate: number; converted: boolean } {
  const ex = exVatService(srv, o.vatRate);
  const from = ex.currency || o.baseCurrency;
  if (from === o.currency) return { rate: ex.rate, converted: false };
  for (const c of o.business?.rateConditions || []) {
    if (c.currency !== o.currency) continue;
    const priced = priceFor(ex, c, o.baseCurrency);
    if (priced && priced.specific && priced.rate > 0) return { rate: priced.rate, converted: false };
  }
  return { rate: r2(convertCurrency(ex.rate, from, o.currency).convertedAmount), converted: true };
}

/**
 * The lines a package adds to a document. Each item is its own line under the package's name, quantity × units, at the item's price
 * that day. With fixed pricing the difference between the fixed price and the items is one "Package discount" (or "Package
 * adjustment") line, so the document still shows what the items are worth. Editing a package later never changes a document
 * already made: these lines are copies.
 */
export function packageDocLines(pkg: ProductService, services: ProductService[], o: PackageOptions): PackageResult {
  const units = o.units && o.units > 0 ? o.units : 1;
  const lines: DocumentItem[] = [];
  const converted: string[] = [];
  (pkg.packageItems || []).forEach((p, i) => {
    const srv = services.find(s => s.id === p.serviceId);
    if (!srv || !(p.quantity > 0)) return;
    const { rate, converted: conv } = itemRate(srv, o);
    if (conv) converted.push(srv.name);
    lines.push({ ...lineFromService(srv, r2(p.quantity * units), rate, `${o.idPrefix}-${i}`), groupName: pkg.name });
  });
  const itemsTotal = r2(lines.reduce((s, l) => s + l.total, 0));
  const result: PackageResult = { lines, itemsTotal, converted };
  if (pkg.packagePricing === 'fixed' && lines.length) {
    let per = fixedPriceIn(pkg, o.currency, o.baseCurrency);
    // No fixed price in the document's currency: the package's own price (in its "Rate is in" currency) is converted, and flagged.
    if (per === undefined && pkg.rate > 0 && (pkg.currency || o.baseCurrency) !== o.currency) {
      per = r2(convertCurrency(pkg.rate, pkg.currency || o.baseCurrency, o.currency).convertedAmount);
      converted.push(pkg.name);
    }
    if (per === undefined) result.missingFixed = true;
    else {
      const fixedTotal = r2(per * units);
      result.fixedTotal = fixedTotal;
      const diff = r2(fixedTotal - itemsTotal);
      if (diff !== 0) {
        lines.push({
          id: `${o.idPrefix}-adj`, name: diff < 0 ? 'Package discount' : 'Package adjustment', quantity: 1, rate: diff, total: diff,
          groupName: pkg.name, catalogueKind: 'package', unit: undefined
        });
      }
    }
  }
  return result;
}

/** What a package comes to before VAT for the units sold, in a currency. */
export function packageTotalIn(pkg: ProductService, services: ProductService[], o: Omit<PackageOptions, 'idPrefix'>): number {
  const r = packageDocLines(pkg, services, { ...o, idPrefix: 'x' });
  return r2(r.lines.reduce((s, l) => s + l.total, 0));
}

/** Packages must not contain packages (no loops), so only these can be picked as items. */
export const packableItems = (services: ProductService[], exceptId?: string) => services.filter(s => kindOf(s) !== 'package' && s.id !== exceptId);

export interface StarterPackage {
  key: string;
  name: string;
  description: string;
  unit: string;
  items: { serviceName: string; quantity: number }[];
}

/**
 * Starter packages for a sound recordist: the documentary day, the same with marine and overwater work, and a travel day. Each is made
 * only from catalogue items the business already has (matched by exact name), priced by the items, so Fiji prices are the base rates
 * and International prices come from the "International production" rate condition. Nothing is invented: a package whose items are
 * missing is not offered.
 */
export const STARTER_PACKAGES: StarterPackage[] = [
  { key: 'doc-sound-day', name: 'Documentary Sound Day', description: 'Location sound recordist and the documentary sound kit, per shoot day.', unit: 'Shoot Day',
    items: [{ serviceName: 'Location Sound Recordist (Documentary and Factual)', quantity: 1 }, { serviceName: 'Documentary Sound Package (per shoot day)', quantity: 1 }] },
  { key: 'doc-sound-day-marine', name: 'Documentary Sound Day, Marine', description: 'The documentary sound day with the marine and overwater add-on.', unit: 'Shoot Day',
    items: [{ serviceName: 'Location Sound Recordist (Documentary and Factual)', quantity: 1 }, { serviceName: 'Documentary Sound Package (per shoot day)', quantity: 1 }, { serviceName: 'Sound Recordist & Field Mixing Marine & Overwater (Add On)', quantity: 1 }] },
  { key: 'travel-day', name: 'Travel Day', description: 'A day spent travelling to or from the shoot.', unit: 'Day', items: [{ serviceName: 'Travel Day', quantity: 1 }] }
];

export interface StarterProposal { key: string; name: string; missing: string[]; fiji?: number; international?: number; internationalCurrency?: string; pkg?: ProductService }

/** Which starter packages could be made from this catalogue, with their prices and what is missing. Packages already made are left out. */
export function starterProposals(services: ProductService[], business: Pick<Business, 'id' | 'rateConditions'> | null | undefined, baseCurrency: string, vatRate: number, newId: (i: number) => string): StarterProposal[] {
  const mine = services.filter(s => !business?.id || !s.businessId || s.businessId === business.id);
  const have = new Set(mine.filter(s => kindOf(s) === 'package').map(s => s.name.toLowerCase()));
  const intl = (business?.rateConditions || []).find(c => /international production/i.test(c.name));
  const out: StarterProposal[] = [];
  STARTER_PACKAGES.forEach((sp, i) => {
    if (have.has(sp.name.toLowerCase())) return;
    const found = sp.items.map(it => ({ it, srv: mine.find(s => s.name === it.serviceName && s.isActive !== false) }));
    const missing = found.filter(f => !f.srv).map(f => f.it.serviceName);
    if (missing.length) { out.push({ key: sp.key, name: sp.name, missing }); return; }
    const pkg: ProductService = {
      id: newId(i), name: sp.name, description: sp.description, unit: sp.unit, rate: 0, kind: 'package', category: found[0].srv!.category,
      businessId: business?.id, isActive: true, isTaxable: true, packagePricing: 'sum', packageUnit: sp.unit.toLowerCase(),
      packageItems: found.map(f => ({ serviceId: f.srv!.id, quantity: f.it.quantity }))
    } as ProductService;
    const o = { vatRate, baseCurrency, business: business as any };
    pkg.rate = packageTotalIn(pkg, mine, { ...o, currency: baseCurrency });
    const p: StarterProposal = { key: sp.key, name: sp.name, missing: [], fiji: pkg.rate, pkg };
    if (intl) {
      p.internationalCurrency = intl.currency;
      p.international = packageTotalIn(pkg, mine, { ...o, currency: intl.currency });
    }
    out.push(p);
  });
  return out;
}
