import { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { formatTypedDate, parseTypedDate } from '../lib/typedDate';

type Change = { target: { value: string } };
interface Props {
  /** YYYY-MM-DD, or '' when empty. */
  value: string;
  /** Called with `{ target: { value } }` (YYYY-MM-DD, or '' when cleared), so it can replace <input type="date"> as it stands. */
  onChange: (e: Change) => void;
  min?: string; max?: string; required?: boolean; disabled?: boolean;
  className?: string; id?: string; name?: string; placeholder?: string; title?: string;
  'aria-label'?: string; 'data-testid'?: string; autoFocus?: boolean;
}

/**
 * A date field you can type in as dd/mm/yyyy (and still pick from a calendar). It keeps what you typed while you type,
 * saves a real date as soon as there is one, and says so when what you typed isn't a date. The value is always YYYY-MM-DD.
 */
export default function TypedDateInput({ value, onChange, min, max, required, disabled, className = '', placeholder = 'dd/mm/yyyy', ...rest }: Props) {
  const [text, setText] = useState(formatTypedDate(value));
  const [bad, setBad] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  // Follow the value when it changes from outside (the calendar, a reset, switching record).
  useEffect(() => {
    if (parseTypedDate(text) !== (value || null) && !(value === '' && text.trim() === '')) { setText(formatTypedDate(value)); setBad(false); }
  }, [value]);

  const commit = (raw: string) => {
    setText(raw);
    if (raw.trim() === '') { setBad(false); onChange({ target: { value: '' } }); return; }
    const iso = parseTypedDate(raw);
    if (iso && (!min || iso >= min) && (!max || iso <= max)) { setBad(false); if (iso !== value) onChange({ target: { value: iso } }); }
    else setBad(false); // not a date yet: judged when the field is left
  };

  return (
    <span className="relative inline-flex w-full">
      <input
        {...rest} type="text" inputMode="numeric" autoComplete="off" value={text} placeholder={placeholder} required={required} disabled={disabled}
        aria-invalid={bad || undefined}
        onChange={e => commit(e.target.value)}
        onBlur={() => { const iso = parseTypedDate(text); if (iso && (!min || iso >= min) && (!max || iso <= max)) { setText(formatTypedDate(iso)); setBad(false); if (iso !== value) onChange({ target: { value: iso } }); } else setBad(text.trim() !== ''); }}
        className={`${className} pr-9 ${bad ? 'border-red-500' : ''}`}
      />
      <button type="button" tabIndex={-1} disabled={disabled} aria-label="Choose from a calendar" onClick={() => { try { picker.current?.showPicker?.(); } catch { picker.current?.focus(); } }}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer disabled:opacity-40">
        <Calendar className="w-4 h-4" aria-hidden="true" />
      </button>
      <input ref={picker} type="date" tabIndex={-1} aria-hidden="true" value={value || ''} min={min} max={max}
        onChange={e => { setBad(false); setText(formatTypedDate(e.target.value)); onChange({ target: { value: e.target.value } }); }}
        className="absolute right-2 bottom-0 w-0 h-0 opacity-0 pointer-events-none" />
      {bad && <span role="alert" className="absolute left-0 top-full mt-0.5 text-xs text-red-700">Type a date like 25/12/2026.</span>}
    </span>
  );
}
