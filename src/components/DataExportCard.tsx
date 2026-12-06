import React, { useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { auth } from '../lib/firebase';
import { EXPORT_REMIND_DAYS, daysSince, exportDue } from '../lib/dataExport';

/** Settings → Backups: "Download everything" (server/account.ts GET /api/account/export), with a reminder when it has been a while. */
export default function DataExportCard() {
  const [last, setLast] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const headers = async () => ({ Authorization: `Bearer ${await auth.currentUser!.getIdToken()}` });
  useEffect(() => {
    let live = true;
    (async () => {
      try { const r = await fetch('/api/account/export/status', { headers: await headers() }); const b = await r.json(); if (live) setLast(r.ok ? b.lastExportAt : null); } catch { if (live) setLast(null); }
    })();
    return () => { live = false; };
  }, []);

  const download = async () => {
    setBusy(true); setProblem(null);
    try {
      const r = await fetch('/api/account/export', { headers: await headers() });
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || (r.status === 429 ? 'You have downloaded a lot in the last hour. Try again later.' : 'The download didn’t work. Try again.'));
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `frilensa-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
      setLast(new Date().toISOString());
    } catch (e: any) { setProblem(e?.message || 'The download didn’t work. Try again.'); } finally { setBusy(false); }
  };

  const days = daysSince(last);
  return (
    <div className="bg-white rounded-xl p-5 border border-zinc-100 shadow-xs space-y-3 text-xs text-zinc-600">
      <span className="block text-[10px] font-semibold text-zinc-400 uppercase tracking-widest">Download everything</span>
      <p className="text-[11px] text-zinc-500 leading-normal">One file with your clients, documents, expenses, transactions, services and projects, plus your booking requests, bookings and marketplace records. Sign-in details, access links and keys are left out. Keep a copy somewhere safe; you can restore the main records from it under Backups.</p>
      {last !== undefined && exportDue(last) && <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">{days === null ? 'You haven’t downloaded a copy yet.' : `It has been ${days} days since your last download (we suggest every ${EXPORT_REMIND_DAYS}).`}</p>}
      {last && !exportDue(last) && <p className="text-[11px] text-zinc-400">Last downloaded {days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}.</p>}
      {problem && <p className="text-[11px] text-rose-600" role="alert">{problem}</p>}
      <button type="button" onClick={download} disabled={busy} className="bg-zinc-900 hover:bg-zinc-800 text-white font-medium py-2 px-4 rounded-lg text-[11px] flex items-center gap-1.5 disabled:opacity-60 cursor-pointer">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Download everything
      </button>
    </div>
  );
}
