// What a catalogue item is and how it becomes a line on a quote or invoice.
// Rates are VAT-exclusive unless the item is marked "price includes VAT"; VAT is then added on top of the
// ex-VAT rate by the document, exactly as for any other line.
import type { DocumentItem, ProductService } from '../types';
import { kindOf } from './catalogue';

export type ItemType = NonNullable<ProductService['itemType']>;

/** The charge types a person chooses between, with the words shown. Labour and kit are billed as separate lines. */
export const CHARGE_TYPES: { id: ItemType; label: string; group: 'labour' | 'kit' | 'extra' | 'other' }[] = [
  { id: 'labor', label: 'Labour', group: 'labour' },
  { id: 'service', label: 'Service', group: 'labour' },
  { id: 'consultation', label: 'Consultation', group: 'labour' },
  { id: 'retainer', label: 'Retainer or subscription', group: 'labour' },
  { id: 'equipment_rental', label: 'Kit hire', group: 'kit' },
  { id: 'parts', label: 'Parts and materials', group: 'kit' },
  { id: 'product', label: 'Product', group: 'kit' },
  { id: 'surcharge', label: 'Surcharge', group: 'extra' },
  { id: 'travel', label: 'Travel', group: 'extra' },
  { id: 'disbursement', label: 'Disbursement', group: 'other' }
];
export const chargeTypeLabel = (t?: ItemType) => CHARGE_TYPES.find(c => c.id === (t || 'service'))?.label || 'Service';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The rate before VAT. A price that includes VAT is divided by (1 + VAT rate); anything else is already ex-VAT. */
export function rateExVat(rate: number, includesVat: boolean | undefined, vatRate: number): number {
  if (!includesVat || !(vatRate > 0)) return r2(rate);
  return r2(rate / (1 + vatRate / 100));
}

/** What a client pays per unit with VAT, whichever way the price was entered. */
export function rateIncVat(srv: Pick<ProductService, 'rate' | 'priceIncludesVat' | 'isTaxable'>, vatRate: number): number {
  if (srv.priceIncludesVat) return r2(srv.rate);
  return srv.isTaxable === false ? r2(srv.rate) : r2(srv.rate * (1 + vatRate / 100));
}

/** A document line for a catalogue item. The line keeps the item's type, unit and category so labour and kit can be grouped. */
export function lineFromService(srv: ProductService, quantity: number, rate: number, id: string, nameOverride?: string): DocumentItem {
  return {
    id, itemId: srv.id, name: nameOverride || srv.name, description: srv.description || undefined, quantity, rate,
    total: r2(quantity * rate), unit: srv.unit || undefined, category: srv.category || undefined, itemType: srv.itemType, catalogueKind: kindOf(srv)
  };
}

/** Says when a rate is in another currency than the document, so it is not charged in the wrong money by accident. */
export function currencyNote(srv: Pick<ProductService, 'currency'>, docCurrency: string): string | null {
  if (!srv.currency || srv.currency === docCurrency) return null;
  return `This rate is in ${srv.currency}, but the document is in ${docCurrency}. Check the rate before adding it.`;
}

/**
 * The service with its prices before VAT. A rate card, booking page or calculator always works on ex-VAT rates and adds VAT on
 * top, so an item marked "price includes VAT" is divided down first (its rate, and every rate by condition and part).
 */
export function exVatService<T extends ProductService>(srv: T, vatRate: number): T {
  if (!srv.priceIncludesVat || !(vatRate > 0)) return srv;
  const down = (n: number) => rateExVat(n, true, vatRate);
  return {
    ...srv,
    rate: down(Number(srv.rate) || 0),
    conditionRates: srv.conditionRates?.map(c => ({ ...c, rate: down(c.rate), parts: c.parts?.map(p => ({ ...p, rate: down(p.rate) })) }))
  };
}
