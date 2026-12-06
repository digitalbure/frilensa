import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, Loader2, X } from 'lucide-react';
import type { CRMData } from '../types';
import { businessFootprint } from '../lib/removeBusiness';
import { cancelTransfer, describeCounts, loadTransfers, startTransfer, type Transfer } from '../lib/transfers';

/** Settings → Businesses: hand one of your businesses to someone else's Frilensa account (server/transfer.ts). */
export default function TransferBusinessCard({ data, onDone }: { data: CRMData; onDone: (message: string, type: 'success' | 'error') => void }) {
  const [pending, setPending] = useState<Transfer[]>([]);
  const [picking, setPicking] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = () => loadTransfers().then(t => setPending(t.outgoing)).catch(() => {});
  useEffect(() => { refresh(); }, []);

  if (data.businesses.length < 2 && !pending.length) return null; // the only business can't be transferred

  const send = async () => {
    if (!picking) return;
    setBusy(true);
    try {
      const r = await startTransfer(picking, email.trim());
      onDone(`Sent to ${r.transfer.toEmail}. Nothing moves until they accept.`, 'success');
      setPicking(null); setEmail(''); refresh();
    } catch (e: any) { onDone(e?.message || 'Could not send the transfer.', 'error'); } finally { setBusy(false); }
  };
  const cancel = async (id: string) => {
    try { await cancelTransfer(id); refresh(); } catch (e: any) { onDone(e?.message || 'Could not cancel.', 'error'); }
  };
  const target = data.businesses.find(b => b.id === picking);
  const footprint = picking ? businessFootprint(data, picking) : null;

  return (
    <div className="bg-white rounded-xl p-5 border border-zinc-100 shadow-xs space-y-3 text-xs text-zinc-600" data-testid="transfer-business">
      <div className="flex items-center gap-1.5">
        <ArrowRightLeft className="w-4 h-4 text-zinc-500" />
        <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">Transfer a business to someone else</span>
      </div>
      <p className="text-[11px] text-zinc-500 leading-normal">Move a business, with its invoices, services, expenses and the clients it works with, into another person's Frilensa account. They need an account already, and nothing moves until they accept. Their PayPal connection, booking page and keys are theirs; yours stay with you. Download a copy first if you want one.</p>

      {data.businesses.length > 1 && !picking && (
        <ul className="divide-y divide-zinc-100 border border-zinc-100 rounded-lg overflow-hidden">
          {data.businesses.map(b => (
            <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="truncate font-semibold text-zinc-800">{b.name || 'Unnamed business'}</span>
              <button type="button" onClick={() => setPicking(b.id)} disabled={pending.some(p => p.businessName === b.name)} className="shrink-0 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer">Transfer…</button>
            </li>
          ))}
        </ul>
      )}

      {picking && target && footprint && (
        <div className="border border-sky-200 bg-sky-50 rounded-lg p-3 space-y-2" role="dialog" aria-label="Transfer a business">
          <p className="font-semibold text-sky-900">Transfer “{target.name}”</p>
          <p className="text-sky-900">This moves {describeCounts({ documents: footprint.documents, other: footprint.other, clients: footprint.clients })}. Clients you also work with in another business are copied, not moved. Once they accept, it is no longer in your account.</p>
          <label className="block text-[11px] text-sky-900">The new owner's email address
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus aria-label="New owner's email" placeholder="name@example.com"
              className="mt-1 w-full bg-white border border-sky-200 rounded-lg py-1.5 px-3 text-xs focus:outline-none focus:border-sky-500" />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setPicking(null); setEmail(''); }} className="flex-1 border border-zinc-200 bg-white text-zinc-700 font-semibold py-2 rounded-lg cursor-pointer">Cancel</button>
            <button type="button" onClick={send} disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())} className="flex-1 bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white font-semibold py-2 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer">
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Send the offer
            </button>
          </div>
        </div>
      )}

      {pending.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">Waiting for an answer</p>
          {pending.map(p => (
            <div key={p.id} className="flex items-center justify-between gap-2 border border-zinc-100 rounded-lg px-3 py-2">
              <span className="truncate"><b className="text-zinc-800">{p.businessName}</b> to {p.toEmail}</span>
              <button type="button" onClick={() => cancel(p.id)} aria-label={`Cancel the transfer of ${p.businessName}`} className="shrink-0 flex items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-600 cursor-pointer"><X className="w-3 h-3" /> Cancel</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
