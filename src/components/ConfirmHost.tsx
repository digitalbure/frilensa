import { useCallback, useEffect, useRef, useState } from 'react';
import { registerConfirmHost, type ConfirmRequest } from '../lib/appConfirm';

/** The app's confirm dialog (see lib/appConfirm). Mount once near the root. Questions wait in a line if several arrive. */
export default function ConfirmHost() {
  const [queue, setQueue] = useState<ConfirmRequest[]>([]);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const current = queue[0];

  useEffect(() => {
    registerConfirmHost(req => setQueue(q => [...q, req]));
    return () => registerConfirmHost(null);
  }, []);

  const textRef = useRef('');
  textRef.current = text;
  const answer = useCallback((ok: boolean) => {
    setQueue(q => {
      const first = q[0];
      if (first?.prompt && ok && first.prompt.required && !textRef.current.trim()) return q;
      first?.resolve(ok, textRef.current);
      return q.slice(1);
    });
  }, []);

  useEffect(() => {
    if (!current) return;
    // A question that deletes something starts on "Keep it", so Enter never deletes by accident.
    setText(current.prompt?.defaultValue ?? '');
    (current.prompt ? inputRef.current : current.danger ? cancelRef.current : confirmRef.current)?.focus();
    const previous = document.activeElement as HTMLElement | null;
    return () => previous?.focus?.();
  }, [current?.id]);

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); answer(false); }
      if (e.key === 'Tab') {
        // Keep focus inside the dialog.
        const a = current.notice ? confirmRef.current : (current.prompt ? inputRef.current : cancelRef.current), b = confirmRef.current;
        if (!a || !b) return;
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
        else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [current?.id, answer]);

  if (!current) return null;
  const titleId = `confirm-title-${current.id}`, bodyId = `confirm-body-${current.id}`;
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/50" onMouseDown={e => { if (e.target === e.currentTarget) answer(false); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId} className="w-full max-w-sm bg-white rounded-xl border border-slate-200 shadow-xl p-5">
        <h2 id={titleId} className="text-base font-semibold text-slate-900">{current.title}</h2>
        <p id={bodyId} className="mt-2 text-sm text-slate-600 whitespace-pre-line">{current.message}</p>
        {current.prompt && (
          <div className="mt-3">
            <label htmlFor={`${bodyId}-input`} className="sr-only">{current.prompt.label}</label>
            <input id={`${bodyId}-input`} ref={inputRef} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); answer(true); } }}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          {!current.notice && <button ref={cancelRef} type="button" onClick={() => answer(false)} className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">{current.cancelLabel}</button>}
          <button ref={confirmRef} type="button" onClick={() => answer(true)} className={`h-10 px-4 rounded-lg text-sm font-medium text-white cursor-pointer ${current.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-sky-700 hover:bg-sky-800'}`}>{current.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
