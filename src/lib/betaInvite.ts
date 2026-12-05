// Beta tester invitations. Pure rules and wording (no database, no network) so they can be tested:
// the beta settings, how a name is cleaned, and the email a person gets with their sign-up link.
// The server (server/betaAccess.ts) stores the invites and sends the email.

export interface BetaSettings {
  /** Whether the public "Request beta access" form works. Off until an admin switches it on. */
  enabled: boolean;
  /** Most requests accepted per Fiji day, so the form can't be used to flood inboxes. */
  dailyCap: number;
  /** Most beta places to hand out in total through the form (0 = none left). */
  seatCap: number;
  /** How long an emailed invitation stays valid. */
  days: number;
  plan: 'free' | 'pro' | 'premium';
}

export const DEFAULT_BETA: BetaSettings = { enabled: false, dailyCap: 50, seatCap: 100, days: 14, plan: 'free' };

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function cleanBetaSettings(input: any): BetaSettings {
  const b = input || {};
  return {
    enabled: b.enabled === true,
    dailyCap: int(b.dailyCap, 1, 500, DEFAULT_BETA.dailyCap),
    seatCap: int(b.seatCap, 0, 10_000, DEFAULT_BETA.seatCap),
    days: int(b.days, 1, 90, DEFAULT_BETA.days),
    plan: ['pro', 'premium'].includes(b.plan) ? b.plan : 'free'
  };
}

/** A person's name as typed, with anything that could break an email or a page taken out. */
export const cleanPersonName = (v: unknown) =>
  String(v ?? '').replace(/[\u0000-\u001f\u007f<>"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** The first word of a name, for a friendly greeting. Falls back to "there". */
export const firstName = (name: string) => cleanPersonName(name).split(' ')[0] || 'there';

export type InviteKind = 'invited' | 'requested';

/** The sign-up link in the email: opens Frilensa's sign-up with the invite code (and email) filled in. */
export function inviteLink(base: string, code: string, email: string) {
  const u = new URL(base.replace(/\/$/, '') + '/');
  u.searchParams.set('invite', code);
  if (email) u.searchParams.set('email', email);
  return u.toString();
}

/** The words of the email. `invited` is sent when an admin invites someone; `requested` after someone fills in the beta form. */
export function inviteEmailContent(opts: { kind: InviteKind; name: string; appName?: string; days: number }) {
  const app = opts.appName || 'Frilensa';
  const hi = firstName(opts.name);
  const valid = opts.days > 0 ? ` It stays open for ${opts.days} days.` : '';
  if (opts.kind === 'invited') {
    return {
      subject: `${hi}, you're invited to try ${app}`,
      heading: `Hi ${hi}, you're invited`,
      lines: [
        `You've been invited to join the ${app} beta: invoicing, bookkeeping and Fiji tax for freelancers and small businesses.`,
        `Create your account with the button below. This invitation is for this email address only and works once.${valid}`,
        'As a beta tester you help shape the app. If something is confusing or missing, just reply to this email and tell us.'
      ],
      actionLabel: 'Create my account',
      footer: `You're getting this because ${app} invited you. If it wasn't meant for you, you can ignore this email.`
    };
  }
  return {
    subject: `Your ${app} beta sign-up link`,
    heading: `Thanks, ${hi}`,
    lines: [
      `Thanks for asking to join the ${app} beta. Your place is ready.`,
      `Create your account with the button below. The link is for this email address only and works once.${valid}`,
      'As a beta tester you help shape the app. If something is confusing or missing, just reply to this email and tell us.'
    ],
    actionLabel: 'Create my account',
    footer: `You're getting this because this email address was entered on the ${app} beta form. If it wasn't you, you can ignore this email.`
  };
}
