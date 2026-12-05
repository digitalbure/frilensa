import type { SyncedGear } from './gearSync';
import { gearTitle } from './gearSync';
import { occupiedRange, type EngineBooking } from './bookingEngine';
import { addDays } from './marketplaceRental';

// Synced gear (Packer Tools) as something people can book. The other app keeps what exists, how many, and when it
// is away; Frilensa keeps the price and the bookings. The resource is a normal one: the user can change anything.

/** The form values for a new resource from a gear item (checked again by cleanResource on the server). */
export function resourceFromGear(g: SyncedGear) {
  const kit = g.kit.length ? `Kit: ${g.kit.map(k => k.quantity > 1 ? `${k.quantity} × ${k.name}` : k.name).join(', ')}.` : '';
  return {
    kind: 'equipment',
    name: gearTitle(g).slice(0, 80) || g.name,
    description: [g.description, kit].filter(Boolean).join(' ').slice(0, 500),
    rate: { amount: g.dayRate || (g.weekRate ? Math.round((g.weekRate / 7) * 100) / 100 : 0), unit: 'day' },
    rental: { quantity: Math.max(1, g.quantity || 1), included: g.kit.map(k => k.quantity > 1 ? `${k.quantity} × ${k.name}` : k.name).slice(0, 20) },
    gear: { source: g.source, externalId: g.externalId },
    // Not for hire while the other app says it is missing or retired.
    active: !g.removed && g.status !== 'retired' && g.status !== 'missing'
  };
}

/** Whether a linked resource should be offered: false once the other app has retired, lost or removed the item. */
export const gearBookable = (g: Pick<SyncedGear, 'removed' | 'status'>) => !g.removed && g.status !== 'retired' && g.status !== 'missing';

/** The dates the other app says an item is away, as blocks on its resource (one unit each). */
export function blocksFromGear(g: Pick<SyncedGear, 'unavailable'>, resourceId: string, today: string, horizonDays = 400): Pick<EngineBooking, 'id' | 'resourceId' | 'status' | 'block' | 'from' | 'to' | 'quantity' | 'note' | 'source'>[] {
  const horizon = addDays(today, horizonDays);
  return g.unavailable
    .filter(u => u.to >= today && u.from <= horizon && u.to >= u.from)
    .map((u, i) => ({
      id: `gear_${i}_${u.from}`, resourceId, status: 'confirmed' as const, block: true, from: u.from, to: u.to,
      // The other app tracks one item at a time, so each away period takes one unit.
      quantity: 1,
      note: `Away in Packer Tools${u.reason ? `: ${u.reason}` : ''}`.slice(0, 200), source: 'import' as const
    }))
    .filter(b => !!occupiedRange('daily', b.from, b.to));
}
