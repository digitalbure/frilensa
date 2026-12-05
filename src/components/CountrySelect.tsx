import React from 'react';
import { MapPin } from 'lucide-react';
import { COUNTRIES } from '../lib/regions';

/** "Where is your business based?" Fiji first, then the Pacific countries Frilensa is rolling out to. */
export default function CountrySelect({ value, onChange, className = '' }: { value: string; onChange: (code: string) => void; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor="business-country" className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Where is your business based? *</label>
      <div className="relative">
        <span className="absolute left-3 top-2.5 text-slate-400"><MapPin className="w-3.5 h-3.5" /></span>
        <select id="business-country" value={value} onChange={e => onChange(e.target.value)}
          className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2 pl-9 pr-3 text-xs font-semibold text-slate-800 focus:outline-none focus:border-sky-500 cursor-pointer">
          {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </div>
    </div>
  );
}
