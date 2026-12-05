import { addDays, eachDay } from './marketplaceRental';
import { hoursOn, holdsFor, slotsOn, type EngineBooking, type Resource } from './bookingEngine';

// Reports for the Bookings module: how much of each thing was booked and what it earned, for a range of days.
// Only confirmed and finished bookings count as booked or earned; the owner's own blocks are not bookings.

export interface ResourceReport {
  id: string; name: string; kind: string;
  /** Bookings that start in the range, by status. */
  bookings: number; pending: number; cancelled: number;
  /** Days, nights or seats booked in the range, out of what could have been booked. */
  booked: number; capacity: number; utilisation: number; unit: 'days' | 'nights' | 'seats';
  revenue: number;
}
export interface EngineReport { from: string; to: string; resources: ResourceReport[]; totals: { bookings: number; pending: number; cancelled: number; revenue: number } }

const cents = (n: number) => Math.round(n * 100) / 100;

export function engineReport(resources: Resource[], bookings: EngineBooking[], from: string, to: string): EngineReport {
  const days = eachDay(from, to, 800);
  const rows = resources.map<ResourceReport>(r => {
    const mine = bookings.filter(b => b.resourceId === r.id && !b.block);
    const starting = mine.filter(b => b.from >= from && b.from <= to);
    const kept = starting.filter(b => b.status === 'confirmed' || b.status === 'completed');
    let booked = 0, capacity = 0;
    if (r.mode === 'slot') {
      booked = kept.reduce((s, b) => s + Math.max(1, b.quantity || 1), 0);
      capacity = days.reduce((s, d) => s + slotsOn(r, d, []).length, 0) * r.rental.quantity;
    } else {
      const used: Record<string, number> = {};
      for (const h of holdsFor(r, mine.filter(b => b.status === 'confirmed' || b.status === 'completed'))) {
        for (const d of eachDay(h.from < from ? from : h.from, h.to > to ? to : h.to)) if (d >= from && d <= to) used[d] = (used[d] || 0) + h.quantity;
      }
      booked = Object.values(used).reduce((a, b) => a + b, 0);
      capacity = days.filter(d => hoursOn(r, d)).length * r.rental.quantity;
    }
    return {
      id: r.id, name: r.name, kind: r.kind, bookings: kept.length, pending: starting.filter(b => b.status === 'pending').length, cancelled: starting.filter(b => b.status === 'cancelled').length,
      booked, capacity, utilisation: capacity > 0 ? Math.min(1, booked / capacity) : 0,
      unit: r.mode === 'slot' ? 'seats' : r.mode === 'nightly' ? 'nights' : 'days', revenue: cents(kept.reduce((s, b) => s + (b.total || 0), 0))
    };
  });
  return {
    from, to, resources: rows,
    totals: { bookings: rows.reduce((s, r) => s + r.bookings, 0), pending: rows.reduce((s, r) => s + r.pending, 0), cancelled: rows.reduce((s, r) => s + r.cancelled, 0), revenue: cents(rows.reduce((s, r) => s + r.revenue, 0)) }
  };
}

const csvCell = (v: string | number) => { const s = String(v); return /^[=+\-@]/.test(s) ? `'${s}` : /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** The report as a CSV a spreadsheet can open (cells starting with = + - @ are made safe against formula injection). */
export function reportCsv(rep: EngineReport): string {
  const head = ['Thing', 'Bookings', 'Waiting', 'Cancelled', 'Booked', 'Available', 'Used %', 'Revenue'];
  const rows = rep.resources.map(r => [r.name, r.bookings, r.pending, r.cancelled, `${r.booked} ${r.unit}`, `${r.capacity} ${r.unit}`, Math.round(r.utilisation * 100), r.revenue.toFixed(2)]);
  rows.push(['Total', rep.totals.bookings, rep.totals.pending, rep.totals.cancelled, '', '', '', rep.totals.revenue.toFixed(2)]);
  return [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
// addDays re-exported for callers building ranges
export { addDays };
