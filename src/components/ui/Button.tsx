import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
const V: Record<Variant, string> = {
  primary: 'bg-sky-700 text-white hover:bg-sky-800 border border-transparent',
  secondary: 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50',
  quiet: 'bg-transparent text-slate-700 border border-transparent hover:bg-slate-100',
  danger: 'bg-white text-red-700 border border-red-300 hover:bg-red-50',
};

export default function Button({ variant = 'secondary', size = 'md', className = '', ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:opacity-50 disabled:pointer-events-none ${size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-sm'} ${V[variant]} ${className}`}
    />
  );
}
