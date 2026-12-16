import { z } from "zod";
import { moduleSettings } from "./platformConfig";
import { readWorkspaceLists } from "./workspace";
import { ApiError, parse } from "./apiService";
import { loadResources, loadBookings } from "./bookingEngine";
import { dayCells, slotsOn } from "../src/lib/bookingEngine";
import { addDays } from "../src/lib/marketplaceRental";
import { fijiDay } from "../src/lib/marketingSchedule";
import { PACK_CURRENCY } from "../src/lib/countryPack";

// Read-only access to the Bookings module for API keys and the MCP server: what can be booked, what is free, and
// the bookings made. Nothing here makes, changes or confirms a booking or emails anyone (docs/API.md).

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-05.");

export const listBookablesInput = {};
export const bookableAvailabilityInput = {
  resourceId: z.string().min(1).max(60),
  from: date.optional().describe("First day (default today)"),
  to: date.optional().describe("Last day (default 6 weeks on; at most 62 days)"),
  date: date.optional().describe("For a time-slot thing: the day to list start times for")
};
export const listEngineBookingsInput = {
  from: date.optional().describe("Bookings ending on or after this day (default today)"),
  to: date.optional().describe("Bookings starting on or before this day (default 90 days on)"),
  resourceId: z.string().max(60).optional(),
  status: z.enum(["pending", "confirmed", "cancelled", "completed"]).optional(),
  limit: z.number().int().min(1).max(500).default(100)
};

async function ensureOn() {
  if (!(await moduleSettings()).bookingEngine.enabled) throw new ApiError(503, "Bookings are not switched on yet.", { moduleOff: "bookingEngine" });
}

export async function listBookables(uid: string) {
  await ensureOn();
  const [resources, ws] = await Promise.all([loadResources(uid), readWorkspaceLists(uid, ["businesses"])]);
  const business = ws?.data.businesses.find(b => b.id === ws.data.activeBusinessId) || ws?.data.businesses[0];
  return {
    currency: business?.currency || PACK_CURRENCY,
    bookables: resources.map(r => ({
      id: r.id, name: r.name, kind: r.kind, mode: r.mode, description: r.description, active: r.active,
      rate: r.rate, units: r.rental.quantity, instant: r.instant, ...(r.gear ? { syncedFrom: r.gear.source } : {})
    }))
  };
}

export async function bookableAvailability(uid: string, input: unknown) {
  await ensureOn();
  const q = parse(bookableAvailabilityInput, input);
  const r = (await loadResources(uid)).find(x => x.id === q.resourceId);
  if (!r) throw new ApiError(404, "No bookable thing with that id.");
  const today = fijiDay();
  const from = q.from || today;
  const to = q.to && q.to >= from && q.to <= addDays(from, 62) ? q.to : addDays(from, 41);
  const held = (await loadBookings(uid, from, to)).filter(b => b.resourceId === r.id);
  if (r.mode === "slot" && q.date) return { resourceId: r.id, date: q.date, slots: slotsOn(r, q.date, held) };
  return { resourceId: r.id, units: r.rental.quantity, days: dayCells(r, held, from, to, today) };
}

export async function listEngineBookings(uid: string, input: unknown) {
  await ensureOn();
  const q = parse(listEngineBookingsInput, input);
  const today = fijiDay();
  const from = q.from || today, to = q.to || addDays(from, 90);
  const resources = await loadResources(uid);
  const rows = (await loadBookings(uid, from, to))
    .filter(b => !b.block && (!q.resourceId || b.resourceId === q.resourceId) && (!q.status || b.status === q.status))
    .sort((a, b) => a.from.localeCompare(b.from))
    .slice(0, q.limit)
    .map(b => ({
      id: b.id, resourceId: b.resourceId, resourceName: resources.find(r => r.id === b.resourceId)?.name || "", status: b.status,
      from: b.from, to: b.to, ...(b.startTime ? { startTime: b.startTime, endTime: b.endTime } : {}), quantity: b.quantity,
      customer: b.customer ? { name: b.customer.name, email: b.customer.email, phone: b.customer.phone } : undefined,
      total: b.total ?? null, source: b.source || "owner", invoiced: !!b.invoiceId, createdAt: b.createdAt
    }));
  return { bookings: rows };
}
