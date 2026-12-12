/**
 * The choices for a dropdown, always including the value the record already holds. A native <select> whose
 * value is not among its options shows the first option while the form still saves the real value, so what
 * the person saw was not what got saved (a suggested "Hardware & Equipment" showed as "Consulting Revenue").
 */
export function optionsWithCurrent(options: readonly string[], current: string | undefined | null): string[] {
  const list = [...options];
  const value = (current ?? '').trim();
  if (value && !list.some(o => o === value)) list.push(value);
  return list;
}

/** Matches a suggestion to a listed choice ignoring case and spacing; null when it isn't one of them. */
export function matchOption(options: readonly string[], suggestion: string | undefined | null): string | null {
  const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const want = key(suggestion ?? '');
  if (!want) return null;
  return options.find(o => key(o) === want) ?? null;
}
