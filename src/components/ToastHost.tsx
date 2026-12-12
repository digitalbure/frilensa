import { useEffect, useState } from 'react';
import { registerToastHost, type ToastRequest } from '../lib/toast';

/** Shows messages from lib/toast. Mount once near the root. */
export default function ToastHost() {
  const [toast, setToast] = useState<ToastRequest | null>(null);
  useEffect(() => { registerToastHost(t => setToast(t)); return () => registerToastHost(null); }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.seconds * 1000);
    return () => clearTimeout(timer);
  }, [toast?.id]);
  if (!toast) return null;
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[250] w-[calc(100%-2rem)] max-w-md" role="status" aria-live="polite">
      <div className="bg-slate-900 text-white rounded-xl shadow-xl px-4 py-3 flex items-center justify-between gap-3 text-sm">
        <span className="min-w-0">{toast.message}</span>
        <span className="flex items-center gap-2 shrink-0">
          {toast.actionLabel && <button type="button" onClick={() => { const a = toast.onAction; setToast(null); a?.(); }} className="font-semibold text-sky-300 hover:text-sky-200 cursor-pointer px-2 py-1">{toast.actionLabel}</button>}
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className="text-slate-400 hover:text-white cursor-pointer px-1">✕</button>
        </span>
      </div>
    </div>
  );
}
