/** Minutes without activity before sign-out when nothing is chosen. */
export const DEFAULT_INACTIVITY_MINUTES = 60;
/** Shortest timeout offered. Older accounts saved 5 or 10 minutes, which cut people off mid-task, so they get this instead. */
export const MIN_INACTIVITY_MINUTES = 15;

/** The timeout to use: 0 means off, a missing value means the default, and anything shorter than the minimum is raised to it. */
export function effectiveInactivityMinutes(saved?: number | null): number {
  if (saved === undefined || saved === null || !Number.isFinite(Number(saved))) return DEFAULT_INACTIVITY_MINUTES;
  const n = Number(saved);
  if (n <= 0) return 0;
  return n < MIN_INACTIVITY_MINUTES ? DEFAULT_INACTIVITY_MINUTES : n;
}
