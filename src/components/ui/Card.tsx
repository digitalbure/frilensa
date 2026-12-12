import type { HTMLAttributes } from 'react';

/** The one card style: white, 1px border, 12px radius, 20px padding. */
export default function Card({ className = '', padded = true, ...rest }: HTMLAttributes<HTMLDivElement> & { padded?: boolean }) {
  return <div {...rest} className={`bg-white border border-slate-200 rounded-xl ${padded ? 'p-5' : ''} ${className}`} />;
}
