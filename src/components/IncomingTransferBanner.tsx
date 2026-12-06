import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, Loader2 } from 'lucide-react';
import { acceptTransfer, declineTransfer, describeCounts, loadTransfers, type Transfer } from '../lib/transfers';

/** Shown when someone has offered to transfer a business to this account (server/transfer.ts). Nothing moves until you accept. */
export default function IncomingTransferBanner({ enabled }: { enabled: boolean }) {
  const [offers, setOffers] = useState<Transfer[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadTransfers().then(t => { if (live) setOffers(t.incoming); }).catch(() => {});
    return () => { live = false; };
  }, [enabled]);

  const offer = offers[0];
  if (!offer && !note) return null;
  const act = async (kind: 'accept' | 'decline') => {
    setBusy(true); setNote(null);
    try {
      if (kind === 'accept') {
        await acceptTransfer(offer.id);
        try { window.history.replaceState({}, '', window.location.pathname); } catch {}
        window.location.reload(); // open the books again so the new business is there
        return;
      }
      await declineTransfer(offer.id);
      setOffers(o => o.slice(1));
    } catch (e: any) { setNote(e?.message || 'That did not work. Try again.'); } finally { setBusy(false); }
  };
  return (
    <div className="bg-violet-50 text-violet-950 border-b border-violet-200 px-4 py-3 text-[11px] shrink-0 z-20 space-y-1.5" role="region" aria-label="Business transfer offer">
      {offer && (
        <>
          <p className="font-bold flex items-center gap-1.5"><ArrowRightLeft className="w-3.5 h-3.5" /> {offer.fromName} ({offer.fromEmail}) wants to transfer “{offer.businessName}” to you</p>
          <p>It comes with {describeCounts(offer.counts)}. It would be added to your account as another business; your own businesses stay as they are. Nothing moves until you accept, and you can say no.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => act('accept')} className="bg-violet-700 hover:bg-violet-800 text-white font-bold rounded-lg px-3 py-1.5 flex items-center gap-1.5 disabled:opacity-60 cursor-pointer">{busy && <Loader2 className="w-3 h-3 animate-spin" />} Accept the transfer</button>
            <button type="button" disabled={busy} onClick={() => act('decline')} className="bg-white border border-violet-200 text-violet-900 font-bold rounded-lg px-3 py-1.5 cursor-pointer disabled:opacity-60">Decline</button>
          </div>
        </>
      )}
      {note && <p className="text-rose-700 font-semibold" role="alert">{note}</p>}
    </div>
  );
}
