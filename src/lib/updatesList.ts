// The "Get updates" list: people who aren't in an open country yet (or who just want news) leave their email
// and country. Pure wording and cleaning (no database, no network) so it can be tested; server/updates.ts keeps the list.
import { cleanPersonName, firstName } from './betaInvite';
import { cleanCountry, countryName, UPDATE_ROLES } from './regions';

export type UpdateStatus = 'pending' | 'confirmed' | 'unsubscribed';

/** The words next to the tick box, kept with each sign-up so we know what they agreed to. */
export const CONSENT_TEXT = 'Email me news about Frilensa, including when it opens in my country. I can unsubscribe at any time.';

export interface UpdateInput { name: string; email: string; country: string; role: string }

/** A sign-up as typed, with anything unknown dropped. Returns an error message when it can't be used. */
export function cleanUpdateInput(b: any): { ok: true; value: UpdateInput } | { ok: false; error: string } {
  const email = String(b?.email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) return { ok: false, error: 'Please add a valid email address.' };
  const country = cleanCountry(b?.country);
  if (!country) return { ok: false, error: 'Please choose where your business is based.' };
  if (b?.consent !== true) return { ok: false, error: 'Please tick the box to say you would like updates.' };
  const role = UPDATE_ROLES.includes(String(b?.role)) ? String(b.role) : '';
  return { ok: true, value: { name: cleanPersonName(b?.name), email, country, role } };
}

/** "Please confirm" email: nobody is on the list until they press the button. */
export function confirmEmailContent(o: { name: string; appName: string }) {
  const hi = firstName(o.name);
  return {
    subject: `Please confirm: updates from ${o.appName}`,
    heading: `One more step, ${hi}`,
    lines: [`Thanks for your interest in ${o.appName}. Press the button to confirm that you'd like to hear from us, including when we open in your country.`],
    actionLabel: 'Yes, keep me posted',
    footer: `If this wasn't you, just ignore this email and you won't be added.`
  };
}

/** The "we're open in your country" email. The unsubscribe link goes in the footer. */
export function openEmailContent(o: { name: string; appName: string; country: string; unsubscribeUrl: string }) {
  const hi = firstName(o.name);
  const where = countryName(o.country);
  return {
    subject: `${o.appName} is now open in ${where}`,
    heading: `${o.appName} is open in ${where}, ${hi}`,
    lines: [`You asked us to let you know: ${o.appName} now works for businesses in ${where}. Invoices, bookkeeping and tax, in one place.`, `Open the app to create your account.`],
    actionLabel: `Open ${o.appName}`,
    footer: `You're getting this because you asked for updates. Unsubscribe: ${o.unsubscribeUrl}`
  };
}
