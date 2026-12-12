import { useState } from 'react';
import { XCircle } from 'lucide-react';

/** "Decline" for a client looking at a quote: asks for an optional reason, then declines only on the second press. */
export default function DeclineQuoteButton({ onDecline, className = '' }: { onDecline: (reason: string) => Promise<void>; className?: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} data-testid="decline-quote"
        className={`px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer flex items-center justify-center gap-1.5 ${className}`}>
        <XCircle className="w-4 h-4" aria-hidden="true" /> Decline
      </button>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-xl border border-slate-200 bg-white p-3" data-testid="decline-form">
      <label className="block text-xs font-bold text-slate-700" htmlFor="decline-reason">Why are you declining? (optional)</label>
      <textarea id="decline-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={3}
        className="w-full rounded-lg border border-slate-300 p-2 text-sm" placeholder="For example: the price is over our budget" />
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onDecline(reason); } finally { setBusy(false); } }}
          className="px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer">Decline this quote</button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer">Keep it open</button>
      </div>
    </div>
  );
}
