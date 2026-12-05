import { addDays, isDate } from './marketplaceRental';

// Calendar feeds (iCalendar, RFC 5545): the feed Frilensa gives out, and reading other calendars (Airbnb, Booking.com,
// Google) so their bookings close the same dates here. Dates only matter for availability, so events are read as days.

export interface IcalEvent { uid: string; summary: string; /** First day. */ from: string; /** Last day, inclusive. */ to: string }

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** Lines longer than 75 octets are folded onto continuation lines that start with a space. */
const fold = (line: string) => {
  const out: string[] = []; let cur = '';
  for (const ch of line) { if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ch; } else cur += ch; }
  out.push(cur);
  return out.join('\r\n ');
};
const compact = (d: string) => d.replace(/-/g, '');

/** A feed of all-day events. `to` is the last day (inclusive); the feed writes the exclusive end the format wants. */
export function buildIcal(name: string, events: (IcalEvent & { description?: string })[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Frilensa//Bookings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${esc(e.uid)}`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(e.from)}`, `DTEND;VALUE=DATE:${compact(addDays(e.to, 1))}`, `SUMMARY:${esc(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    lines.push('TRANSP:OPAQUE', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

const unfold = (text: string) => text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
const unesc = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
const toDate = (v: string) => { const m = /^(\d{4})(\d{2})(\d{2})/.exec(v.trim()); return m && isDate(`${m[1]}-${m[2]}-${m[3]}`) ? `${m[1]}-${m[2]}-${m[3]}` : ''; };

/**
 * Reads the events of a calendar as days. All-day events end the day before their DTEND; timed events cover the days
 * they touch. Cancelled events, recurring events (not supported) and anything unreadable are skipped.
 */
export function parseIcal(text: string, max = 500): IcalEvent[] {
  const out: IcalEvent[] = [];
  let cur: Record<string, { value: string; params: string }> | null = null;
  for (const line of unfold(String(text || ''))) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && out.length < max) {
        const start = cur.DTSTART, end = cur.DTEND;
        const from = start ? toDate(start.value) : '';
        if (from && !(cur.STATUS?.value || '').toUpperCase().startsWith('CANCEL') && !cur.RRULE) {
          const allDay = /VALUE=DATE(?!-)/i.test(start.params) || /^\d{8}$/.test(start.value.trim());
          let to = end ? toDate(end.value) : from;
          if (!to || to < from) to = from;
          if (end && to > from && (allDay || /^\d{8}T000000/.test(end.value.trim()))) to = addDays(to, -1); // exclusive end
          out.push({ uid: (cur.UID?.value || `${from}-${out.length}`).slice(0, 200), summary: unesc(cur.SUMMARY?.value || 'Booked').slice(0, 120), from, to });
        }
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 1) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    cur[name.toUpperCase()] = { value: line.slice(i + 1), params: params.join(';') };
  }
  return out;
}
