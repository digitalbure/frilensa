import React, { useEffect, useState } from 'react';
import { engine, EngineApiError, type ListingOption } from '../../lib/bookingEngineClient';
import type { Resource } from '../../lib/bookingEngine';

// Shares a bookable thing's calendar with one of your marketplace rental listings, both ways, so it can't be booked
// twice. Shown on a thing's card only when you have rental listings.

export default function ListingLink({ resource, onChanged }: { resource: Resource; onChanged: () => void }) {
  const [listings, setListings] = useState<ListingOption[] | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { engine.listings().then(d => setListings(d.listings)).catch(() => setListings([])); }, [resource.id, resource.listingId]);
  if (!listings || (!listings.length && !resource.listingId)) return null;
  const change = async (id: string) => {
    setMsg('');
    try { await engine.linkListing(resource.id, id); onChanged(); } catch (e) { setMsg(e instanceof EngineApiError ? e.message : 'Something went wrong.'); }
  };
  return (
    <div className="pt-1">
      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Marketplace calendar</label>
      <select aria-label={`Marketplace listing for ${resource.name}`} value={resource.listingId || ''} onChange={e => change(e.target.value)} className="mt-0.5 w-full bg-white border border-slate-200 rounded-lg py-1 px-2 text-[11px] text-slate-700">
        <option value="">Not shared</option>
        {listings.map(l => <option key={l.id} value={l.id} disabled={!!l.resourceId && l.resourceId !== resource.id}>{l.title}{l.status !== 'live' ? ` (${l.status})` : ''}</option>)}
      </select>
      {msg && <p className="text-[11px] font-bold text-rose-600" role="alert">{msg}</p>}
    </div>
  );
}
