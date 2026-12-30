// Pay frequencies and which pay period of the year a pay date falls in. Calendar maths only, the same in every country.

export type PayFrequency = 'weekly' | 'fortnightly' | 'monthly';
export const PERIODS_PER_YEAR: Record<PayFrequency, number> = { weekly: 52, fortnightly: 26, monthly: 12 };
export const FREQUENCY_NAMES: Record<PayFrequency, string> = { weekly: 'Weekly', fortnightly: 'Fortnightly', monthly: 'Monthly' };

/** Which pay period of the tax year (calendar year) a pay date is in: 1..F. */
export function periodNumber(payDate: string, frequency: PayFrequency) {
  const d = new Date(`${payDate}T00:00:00Z`);
  if (frequency === 'monthly') return d.getUTCMonth() + 1;
  const day = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
  return Math.min(PERIODS_PER_YEAR[frequency], Math.ceil(day / (frequency === 'weekly' ? 7 : 14)));
}
