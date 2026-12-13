// Sorting the catalogue by Kind: suggestions for items that have no Kind yet (migration), and the same suggestions for items
// brought in from a file (Packer Tools export, CSV). Suggestions are only ever proposals: nothing is saved until a person
// confirms, an item that already has a Kind is never touched, and a price is never changed.
import type { ProductService } from '../types';
import { kindOf, type Kind } from './catalogue';

export interface KindRule { word: string; kind: Kind; category?: string }
export interface Suggestion { kind: Kind; category?: string; reason: string }

const has = (name: string, words: string[]) => words.some(w => new RegExp(`\\b${w}s?\\b`, 'i').test(name));

const PASSTHROUGH = ['travel', 'taxi', 'flight', 'boat', 'ferry', 'fuel', 'accommodation', 'hotel', 'per diem', 'parking', 'freight', 'courier', 'disbursement', 'fee', 'permit', 'insurance'];
const AUDIO = ['mic', 'microphone', 'boom', 'recorder', 'mixer', 'lav', 'lavalier', 'wireless', 'headphone', 'headphones', 'shotgun', 'zoom', 'sound devices', 'sennheiser', 'rode', 'timecode'];
const VIDEO = ['camera', 'lens', 'tripod', 'gimbal', 'monitor', 'drone', 'slider', 'gopro'];
const LIGHT = ['light', 'lights', 'led', 'softbox', 'reflector', 'flag', 'stand'];
const PRODUCT = ['print', 'sticker', 'shirt', 'book', 'card', 'subscription', 'licence', 'license', 'template', 'download'];
const TIME = ['day', 'hour', 'half day', 'half-day', 'session', 'shoot', 'edit', 'editing', 'consult', 'consultation', 'mix', 'retainer', 'rate', 'labour', 'labor', 'crew', 'operator', 'engineer', 'assistant'];

/** What an item looks like, from its name (and what it was synced or imported as). A remembered rule always wins. */
export function suggestFor(item: { name: string; gear?: unknown; unit?: string; itemType?: string; category?: string; serialNumber?: string }, rules: KindRule[] = []): Suggestion {
  const name = (item.name || '').toLowerCase();
  for (const r of rules) if (r.word && name.includes(r.word.toLowerCase())) return { kind: r.kind, category: r.category, reason: `your rule for "${r.word}"` };
  if (item.gear) return { kind: 'rental', category: item.category || 'Gear hire', reason: 'synced from a gear list' };
  if (item.serialNumber) return { kind: 'rental', category: 'Gear hire', reason: 'it has a serial number' };
  if (has(name, ['package', 'bundle', 'combo'])) return { kind: 'package', reason: 'the name says package' };
  if (has(name, PASSTHROUGH)) return { kind: 'passthrough', category: 'Travel and costs', reason: 'it looks like a cost you pass on' };
  if (has(name, AUDIO)) return { kind: 'rental', category: 'Audio kit', reason: 'it looks like audio kit' };
  if (has(name, VIDEO)) return { kind: 'rental', category: 'Video kit', reason: 'it looks like camera kit' };
  if (has(name, LIGHT)) return { kind: 'rental', category: 'Lighting', reason: 'it looks like lighting' };
  if (item.itemType === 'equipment_rental') return { kind: 'rental', reason: 'its type is kit hire' };
  if (item.itemType === 'product' || item.itemType === 'parts' || has(name, PRODUCT)) return { kind: 'product', reason: 'it looks like something you sell' };
  if (item.itemType === 'disbursement' || item.itemType === 'travel') return { kind: 'passthrough', reason: 'its type is a passed-on cost' };
  if (has(name, TIME) || /^(hour|day|half day|shoot day|week)$/i.test(item.unit || '')) return { kind: 'service', reason: 'it is charged by time' };
  return { kind: 'service', reason: 'no clue in the name, so it stays a service' };
}

export interface Proposal { id: string; name: string; current: Kind; kind: Kind; category?: string; reason: string }

/** Active items with no Kind chosen yet, each with a suggestion. Items that already have a Kind are left alone. */
export function migrationProposals(services: ProductService[], rules: KindRule[] = []): Proposal[] {
  return services.filter(s => !s.kind && s.isActive !== false).map(s => {
    const sug = suggestFor(s, rules);
    return { id: s.id, name: s.name, current: kindOf(s), kind: sug.kind, category: s.category ? undefined : sug.category, reason: sug.reason };
  });
}

export interface Pick { id: string; kind: Kind; category?: string }
/** Sets the chosen Kind on the picked items and a category only where the item has none. Prices and names are never touched. */
export function applyMigration(services: ProductService[], picks: Pick[]): ProductService[] {
  const by = new Map(picks.map(p => [p.id, p]));
  return services.map(s => {
    const p = by.get(s.id);
    if (!p || s.kind) return s;
    return { ...s, kind: p.kind, ...(!s.category && p.category?.trim() ? { category: p.category.trim() } : {}) };
  });
}

/** A rule for the first real word of an item's name, so the same sort is made next time. */
export function ruleFor(name: string, kind: Kind, category?: string): KindRule | null {
  const word = (name.toLowerCase().match(/[a-z][a-z-]{2,}/g) || []).find(w => !['the', 'and', 'for', 'with', 'per'].includes(w));
  return word ? { word, kind, ...(category ? { category } : {}) } : null;
}
export function mergeRules(existing: KindRule[] = [], added: KindRule[]): KindRule[] {
  const m = new Map(existing.map(r => [r.word.toLowerCase(), r]));
  for (const r of added) m.set(r.word.toLowerCase(), r);
  return [...m.values()];
}

// ---------- Import from a file (Packer Tools export, any CSV) ----------

/** Splits CSV text into rows (quotes, commas and line breaks inside quotes handled). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); if (row.some(x => x.trim())) rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}

const HEAD: Record<string, string[]> = {
  name: ['name', 'item', 'item name', 'description', 'title', 'product'],
  rate: ['rate', 'price', 'day rate', 'daily rate', 'unit price', 'cost'],
  unit: ['unit', 'per'],
  category: ['category', 'type', 'group'],
  kind: ['kind'],
  sku: ['sku', 'code', 'id', 'item id', 'external id'],
  serial: ['serial', 'serial number', 'serial no', 'asset', 'asset number'],
  weekly: ['week rate', 'weekly rate'],
  notes: ['notes', 'details']
};
export interface ImportRow { key: string; name: string; rate: number; unit: string; category?: string; sku?: string; serialNumber?: string; weeklyRate?: number; description: string; kind: Kind; reason: string; action: 'add' | 'update'; existingId?: string; problem?: string }

/** Reads the file's rows into items, each classified, and says whether it adds a new item or updates the one imported before. */
export function planImport(text: string, existing: ProductService[], appName: string, rules: KindRule[] = []): { rows: ImportRow[]; problem?: string } {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], problem: 'The file has no rows. Use a CSV with a header row (name, rate, unit, category…).' };
  const header = table[0].map(h => h.trim().toLowerCase());
  const col = (k: string) => header.findIndex(h => HEAD[k].includes(h));
  const idx = Object.fromEntries(Object.keys(HEAD).map(k => [k, col(k)]));
  if (idx.name < 0) return { rows: [], problem: 'No "name" column found. The first row must name the columns, for example: name, rate, unit, category.' };
  const bySource = new Map(existing.filter(s => s.source?.app === appName).map(s => [s.source!.itemId, s]));
  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  for (const r of table.slice(1)) {
    const get = (k: string) => (idx[k] >= 0 ? (r[idx[k]] || '').trim() : '');
    const name = get('name');
    if (!name) continue;
    const key = (get('sku') || name).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const rateText = get('rate').replace(/[^0-9.\-]/g, '');
    const unreadable = get('rate') !== '' && !/\d/.test(rateText);
    const rate = rateText === '' || unreadable ? 0 : Number(rateText);
    const found = bySource.get(key);
    const asked = get('kind').toLowerCase();
    const askedKind = (['service', 'rental', 'product', 'package', 'passthrough'] as Kind[]).find(k => k === asked);
    const sug = suggestFor({ name, unit: get('unit'), category: get('category'), serialNumber: get('serial') }, rules);
    rows.push({
      key, name, rate: Number.isFinite(rate) ? rate : 0, unit: get('unit') || 'Day', category: get('category') || sug.category, sku: get('sku') || undefined,
      serialNumber: get('serial') || undefined, weeklyRate: get('weekly') ? Number(get('weekly').replace(/[^0-9.]/g, '')) || undefined : undefined,
      description: get('notes'), kind: found?.kind || askedKind || sug.kind, reason: found ? 'imported before: keeps its Kind' : askedKind ? 'the file says so' : sug.reason,
      action: found ? 'update' : 'add', existingId: found?.id,
      problem: !unreadable && Number.isFinite(rate) ? undefined : 'The price could not be read, so it will be saved with no price.'
    });
  }
  return { rows };
}

/** Adds the accepted rows as new items, and updates the ones imported before (price, unit, notes), never their Kind or category if you changed them. */
export function applyImport(services: ProductService[], rows: ImportRow[], appName: string, businessId: string | undefined, newId: (i: number) => string): { services: ProductService[]; added: number; updated: number } {
  let added = 0, updated = 0;
  const out = [...services];
  rows.forEach((r, i) => {
    const at = r.existingId ? out.findIndex(s => s.id === r.existingId) : -1;
    if (at >= 0) {
      const s = out[at];
      out[at] = { ...s, rate: r.rate, unit: r.unit || s.unit, ...(r.description ? { description: r.description } : {}), ...(r.weeklyRate ? { weeklyRate: r.weeklyRate } : {}), ...(r.serialNumber ? { serialNumber: r.serialNumber } : {}) };
      updated++;
    } else {
      out.push({
        id: newId(i), name: r.name, description: r.description, rate: r.rate, unit: r.unit, businessId, category: r.category, kind: r.kind, sku: r.sku,
        ...(r.kind === 'rental' ? { weeklyRate: r.weeklyRate, serialNumber: r.serialNumber, itemType: 'equipment_rental' as const } : {}),
        isActive: true, isTaxable: true, source: { app: appName, itemId: r.key }
      } as ProductService);
      added++;
    }
  });
  return { services: out, added, updated };
}
