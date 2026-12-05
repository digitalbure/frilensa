import React from 'react';
import { useBranding, type AppBranding } from '../lib/branding';

/**
 * Frilensa's name: the uploaded wordmark picture when there is one, otherwise the name as text.
 * `onDark` turns the (usually dark) wordmark white so it reads on dark backgrounds.
 */
export default function BrandName({ height = 20, onDark = false, branding, className = '', textClassName = '' }: {
  height?: number; onDark?: boolean; branding?: AppBranding; className?: string; textClassName?: string;
}) {
  const live = useBranding();
  const b = branding || live;
  if (b.wordmarkUrl) {
    return <img src={b.wordmarkUrl} alt={b.name} style={{ height }} className={`w-auto object-contain ${onDark ? 'brightness-0 invert' : ''} ${className}`} />;
  }
  return <span className={textClassName}>{b.name}</span>;
}
