import React, { useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import { auth, signInWithCustomToken } from '../lib/firebase';

// "Look around with demo data" on the sign-in page, shown only while an admin has the demo switched on
// (server/demo.ts). It signs in as the look-only demo visitor and opens the made-up books. Nothing can be changed.
export default function DemoEntry() {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { fetch('/api/public/demo').then(r => r.json()).then(b => setOn(b?.enabled === true)).catch(() => {}); }, []);
  if (!on) return null;
  const start = async () => {
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/public/demo/session', { method: 'POST' });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b?.error || 'The demo isn\'t available right now.');
      try { sessionStorage.setItem('frilensa_shared_books', b.ownerUid); sessionStorage.removeItem('frilensa_own_books'); } catch {}
      await signInWithCustomToken(auth, b.token);
    } catch (err: any) { setError(err?.message || 'The demo isn\'t available right now.'); setBusy(false); }
  };
  return (
    <div className="mb-4 text-center space-y-1" data-testid="demo-entry">
      <button type="button" onClick={start} disabled={busy} className="w-full flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-sm font-bold py-3 cursor-pointer disabled:opacity-60">
        <Eye className="w-4 h-4" /> {busy ? 'Opening the demo…' : 'Look around with demo data'}
      </button>
      <p className="text-[11px] text-slate-400">A made-up design studio. Look only: nothing you do is saved.</p>
      {error && <p className="text-[11px] text-rose-600">{error}</p>}
    </div>
  );
}
