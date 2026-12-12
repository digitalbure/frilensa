import type { CRMData } from '../types';

/**
 * Demo records that older versions (before 3.1.0) put into every new workspace: eight sample directory
 * businesses (`dir-biz-1` to `dir-biz-8`) and two sample bookings. Nothing in the current app creates them,
 * but an old copy on a phone, a browser backup, or a restored file can still carry them back in after a
 * person deleted them. Whatever the route, they are dropped on load. Real ids are never like these.
 */
const RETIRED_BUSINESS_ID = /^dir-biz-\d+$/;
const RETIRED_BOOKING_ID = /^bk-10[12]$/;

/** Lists whose records carry a businessId and would come back with a sample business. */
const BY_BUSINESS = ['documents', 'services', 'projects', 'transactions', 'expenses', 'recurringInvoices', 'suppliers', 'bankAccounts', 'contractors', 'employees'] as const;

export const isRetiredDemoBusiness = (id: unknown) => typeof id === 'string' && RETIRED_BUSINESS_ID.test(id);

/** The workspace without the retired sample records. The same object comes back when there are none. */
export function dropRetiredDemo(data: CRMData): CRMData {
  const d: any = data;
  const hasBiz = Array.isArray(d.businesses) && d.businesses.some((b: any) => isRetiredDemoBusiness(b?.id));
  const hasDir = Array.isArray(d.directoryBusinesses) && d.directoryBusinesses.some((b: any) => isRetiredDemoBusiness(b?.id));
  const hasBookings = Array.isArray(d.directoryBookings) && d.directoryBookings.some((b: any) => RETIRED_BOOKING_ID.test(b?.id) || isRetiredDemoBusiness(b?.businessId));
  const hasRecords = BY_BUSINESS.some(l => Array.isArray(d[l]) && d[l].some((r: any) => isRetiredDemoBusiness(r?.businessId)));
  if (!hasBiz && !hasDir && !hasBookings && !hasRecords) return data;

  const out: any = { ...d };
  // A person's own business is never removed to leave them with none.
  const real = (d.businesses || []).filter((b: any) => !isRetiredDemoBusiness(b?.id));
  if (hasBiz && real.length) out.businesses = real;
  if (hasDir) out.directoryBusinesses = d.directoryBusinesses.filter((b: any) => !isRetiredDemoBusiness(b?.id));
  if (hasBookings) out.directoryBookings = d.directoryBookings.filter((b: any) => !RETIRED_BOOKING_ID.test(b?.id) && !isRetiredDemoBusiness(b?.businessId));
  if (hasRecords) for (const l of BY_BUSINESS) if (Array.isArray(d[l])) out[l] = d[l].filter((r: any) => !isRetiredDemoBusiness(r?.businessId));
  if (out.businesses && !out.businesses.some((b: any) => b.id === out.activeBusinessId)) out.activeBusinessId = out.businesses[0]?.id || '';
  return out as CRMData;
}
