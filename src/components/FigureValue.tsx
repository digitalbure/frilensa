import { useEffect, useRef, useState } from 'react';
import { X, AlertTriangle } from 'lucide-react';
import ModalPortal from './ModalPortal';
import type { Figure, FigureRecord } from '../lib/figures';
import { foreignText } from '../lib/figures';
import { formatMoney, formatDate } from '../lib/format';
import { plural } from '../lib/plural';

// A number that explains itself: the amount, a caption saying what it is (basis, period, currency), and a tap
// that lists every record it is made of. The list always adds up to the amount shown.

interface Props {
  figure: Figure;
  /** Called with a record's invoice or expense id so the screen can open it. */
  onOpenRecord?: (record: FigureRecord) => void;
  /** Text size classes for the amount. */
  className?: string;
  /** Hide the caption (when the screen shows one caption for a row of figures). */
  hideCaption?: boolean;
  /** Show the amount without a sign for costs. */
  bracketsForNegative?: boolean;
}

export default function FigureValue({ figure, onOpenRecord, className = 'text-2xl font-semibold text-slate-900 num', hideCaption, bracketsForNegative }: Props) {
  const [open, setOpen] = useState(false);
  const est = figure.estimated.length;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block text-left cursor-pointer group" aria-haspopup="dialog"
        aria-label={`${figure.label}: ${formatMoney(figure.value, figure.currency)}. ${figure.caption}. Show what it is made of.`}>
        <span className={`${className} group-hover:underline decoration-dotted underline-offset-4`}>{formatMoney(figure.value, figure.currency, { brackets: bracketsForNegative })}</span>
        {!hideCaption && <span className="block mt-1 text-xs text-slate-600">{figure.caption}</span>}
      </button>
      {est > 0 && !hideCaption && (
        <p className="mt-1 text-xs text-amber-800 flex items-center gap-1"><AlertTriangle className="w-3 h-3" aria-hidden="true" />{plural(est, 'amount')} at an estimated rate</p>
      )}
      {open && <FigureDrawer figure={figure} onClose={() => setOpen(false)} onOpenRecord={onOpenRecord} />}
    </>
  );
}

export function FigureDrawer({ figure, onClose, onOpenRecord }: { figure: Figure; onClose: () => void; onOpenRecord?: (r: FigureRecord) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);
  const rows = [...figure.records].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[100] flex justify-end bg-slate-900/50" onClick={onClose} role="presentation">
        <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${figure.label}: what it is made of`}
          className="bg-white w-full max-w-lg h-full flex flex-col shadow-2xl outline-none" onClick={e => e.stopPropagation()}>
          <div className="p-5 border-b border-slate-200 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{figure.label}</h2>
              <p className="text-2xl font-semibold text-slate-900 num mt-1">{formatMoney(figure.value, figure.currency)}</p>
              <p className="text-sm text-slate-600 mt-1">{figure.caption}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {rows.length === 0 ? (
              <p className="p-5 text-sm text-slate-600">Nothing counted in this period.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {rows.map(r => (
                  <li key={r.id} className="px-5 py-3 flex items-start justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="text-slate-900 truncate">{r.label}</p>
                      <p className="text-xs text-slate-600">{formatDate(r.date)}{r.party ? ` · ${r.party}` : ''}</p>
                      {r.foreign && (
                        <p className={`text-xs mt-0.5 ${r.foreign.rateSource === 'estimated' ? 'text-amber-800' : 'text-slate-600'}`}>
                          {foreignText(r.foreign, Math.abs(r.amount), figure.currency)}
                        </p>
                      )}
                      {onOpenRecord && r.docId && (
                        <button type="button" onClick={() => { onClose(); onOpenRecord(r); }} className="text-xs text-sky-800 hover:underline cursor-pointer mt-0.5">Open</button>
                      )}
                    </div>
                    <span className="num text-slate-900 shrink-0">{formatMoney(r.amount, figure.currency, { brackets: true })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="p-5 border-t border-slate-200 flex items-center justify-between text-sm">
            <span className="text-slate-600">{plural(rows.length, 'record')}</span>
            <span className="font-semibold text-slate-900 num">Total {formatMoney(figure.value, figure.currency)}</span>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
