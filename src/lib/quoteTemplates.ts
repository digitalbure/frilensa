import type { Business, DocumentItem, ProductService } from '../types';
import { documentDefaults, quoteValidDays } from './documentTerms';
import { packageDocLines } from './packages';
import { kindOf } from './catalogue';
import { exVatService, lineFromService } from './serviceModel';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** One line of a template: a catalogue item or package (with how many), or a typed line. */
export type TemplateLine =
  | { serviceId: string; quantity: number }
  | { name: string; description?: string; rate: number; quantity: number; unit?: string };

/** A saved starting point for a quote. Using it copies everything into a new draft; editing the template never changes quotes already made. */
export interface QuoteTemplate {
  id: string;
  name: string;
  lines: TemplateLine[];
  currency?: string;
  validDays?: number;
  /** A deposit to ask for, as a percentage of the total. Written into the quote's notes; the deposit invoice is still made by you. */
  depositPercent?: number;
  paymentTerms?: string;
  notes?: string;
  /** Kit list text printed in the quote's notes. */
  kitList?: string;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0);

/** Cleans templates read from a saved workspace. */
export function cleanTemplates(raw: unknown): QuoteTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: QuoteTemplate[] = [];
  for (const t of raw.slice(0, 50)) {
    const name = text((t as any)?.name, 80);
    const id = text((t as any)?.id, 60);
    if (!name || !id) continue;
    const lines: TemplateLine[] = [];
    for (const l of Array.isArray((t as any).lines) ? (t as any).lines.slice(0, 60) : []) {
      if (typeof l?.serviceId === 'string' && l.serviceId) lines.push({ serviceId: l.serviceId, quantity: num(l.quantity) > 0 ? num(l.quantity) : 1 });
      else if (text(l?.name, 120)) lines.push({ name: text(l.name, 120), description: text(l.description, 400) || undefined, rate: num(l.rate), quantity: num(l.quantity) > 0 ? num(l.quantity) : 1, unit: text(l.unit, 30) || undefined });
    }
    const dep = num((t as any).depositPercent);
    out.push({
      id, name, lines, currency: text((t as any).currency, 3).toUpperCase() || undefined,
      validDays: num((t as any).validDays) > 0 ? Math.min(365, Math.round(num((t as any).validDays))) : undefined,
      depositPercent: dep > 0 && dep <= 100 ? dep : undefined,
      paymentTerms: text((t as any).paymentTerms, 600) || undefined, notes: text((t as any).notes, 2000) || undefined, kitList: text((t as any).kitList, 2000) || undefined
    });
  }
  return out;
}

/**
 * A template made from the lines of a quote being written. Lines that came from a catalogue item keep the link; typed lines are kept as
 * typed. Lines under a package's name become one package line (units worked out from the first item), if that package still exists.
 */
export function templateFromQuote(name: string, id: string, items: DocumentItem[], opts: { currency?: string; validDays?: number; notes?: string }, services: ProductService[] = []): QuoteTemplate {
  const lines: TemplateLine[] = [];
  const doneGroups = new Set<string>();
  for (const it of items) {
    if (it.groupName) {
      if (doneGroups.has(it.groupName)) continue;
      doneGroups.add(it.groupName);
      const pkg = services.find(s => s.name === it.groupName && kindOf(s) === 'package');
      const first = pkg?.packageItems?.find(p => p.serviceId === it.itemId);
      if (pkg && first && first.quantity > 0) lines.push({ serviceId: pkg.id, quantity: Math.round((it.quantity / first.quantity) * 100) / 100 });
      continue;
    }
    if (it.itemId) lines.push({ serviceId: it.itemId, quantity: it.quantity });
    else lines.push({ name: it.name, description: it.description, rate: it.rate, quantity: it.quantity, unit: it.unit });
  }
  return { id, name: name.trim(), lines, currency: opts.currency, validDays: opts.validDays, notes: opts.notes?.trim() || undefined };
}

export interface QuoteDraft {
  items: DocumentItem[];
  notes: string;
  dueDate: string;
  currency?: string;
  depositPercent?: number;
  /** Things to tell the person: items that were removed from the catalogue, prices converted. */
  warnings: string[];
}

/**
 * The draft a template makes today: catalogue items at today's prices (a package expanded into its lines), the quote's valid-until
 * from the template's days, and the notes with the payment terms, deposit and kit list written in.
 */
export function templateToDraft(tpl: QuoteTemplate, services: ProductService[], business: Business | null | undefined, today: string, ctx: { vatRate: number; baseCurrency: string; idPrefix: string }): QuoteDraft {
  const currency = tpl.currency || business?.currency || ctx.baseCurrency;
  const warnings: string[] = [];
  const items: DocumentItem[] = [];
  tpl.lines.forEach((l, i) => {
    if ('serviceId' in l) {
      const srv = services.find(s => s.id === l.serviceId);
      if (!srv || srv.isActive === false) { warnings.push(`An item in this template is no longer in your catalogue, so it was left out.`); return; }
      if (kindOf(srv) === 'package') {
        const r = packageDocLines(srv, services, { vatRate: ctx.vatRate, currency, baseCurrency: ctx.baseCurrency, business, units: l.quantity, idPrefix: `${ctx.idPrefix}-${i}` });
        items.push(...r.lines);
        if (r.converted.length) warnings.push(`${r.converted.join(', ')} ${r.converted.length === 1 ? 'has' : 'have'} no price in ${currency}, so the price was converted. Check it.`);
        if (r.missingFixed) warnings.push(`${srv.name} has no fixed price in ${currency}, so its items' prices are charged.`);
      } else {
        const ex = exVatService(srv, ctx.vatRate);
        items.push(lineFromService(srv, l.quantity, ex.rate, `${ctx.idPrefix}-${i}`));
      }
    } else {
      items.push({ id: `${ctx.idPrefix}-${i}`, name: l.name, description: l.description, quantity: l.quantity, rate: l.rate, total: r2(l.quantity * l.rate), unit: l.unit });
    }
  });
  const days = tpl.validDays || quoteValidDays(business);
  const base = documentDefaults(business, 'quote', today).notes;
  const parts = [tpl.notes?.trim() || base];
  if (tpl.paymentTerms) parts.push(`Payment terms: ${tpl.paymentTerms}`);
  if (tpl.depositPercent) parts.push(`A deposit of ${tpl.depositPercent}% is due to confirm the booking.`);
  if (tpl.kitList) parts.push(`Kit list:\n${tpl.kitList}`);
  return { items, notes: parts.join('\n\n'), dueDate: addDays(today, days), currency, depositPercent: tpl.depositPercent, warnings };
}
