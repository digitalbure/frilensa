import React, { useEffect, useState } from 'react';
import { Mail, MapPin } from 'lucide-react';
import { fetchUpdatesForm, subscribeToUpdates } from '../lib/api';
import { regionMessage, UPDATE_ROLES } from '../lib/regions';
import { USE_CASES } from '../lib/focusProfile';
import { useBranding } from '../lib/branding';

/**
 * "Frilensa isn't in your region yet": the message for someone whose business is outside the open countries, with a
 * short form to hear when it opens. Double opt-in: they confirm from the email we send.
 */
export default function UpdatesForm({ country, initialEmail = '' }: { country: string; initialEmail?: string }) {
  const brand = useBranding();
  const msg = regionMessage(country, brand.name);
  const [form, setForm] = useState<{ token: string; consent: string } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [role, setRole] = useState('');
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');

  useEffect(() => { fetchUpdatesForm().then(setForm); }, []);

  if (sentTo) {
    return (
      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-[12px] text-emerald-900 space-y-1" role="status">
        <p className="font-bold flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-emerald-600" /> Check your email</p>
        <p>We've sent a message to {sentTo}. Press "Yes, keep me posted" in it to confirm, and we'll tell you the moment {brand.name} opens for you. It may land in spam.</p>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError(''); setBusy(true);
    try {
      await subscribeToUpdates({ name, email, country, role, consent, formToken: form.token, website });
      setSentTo(email.trim());
    } catch (err: any) { setError(err?.message || 'Couldn’t sign you up. Please try again.'); }
    finally { setBusy(false); }
  };

  const input = 'w-full bg-white border border-sky-200 rounded-xl py-1.5 px-2.5 text-xs text-slate-800 focus:outline-none focus:border-sky-500';
  return (
    <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3.5 space-y-2.5">
      <p className="flex items-center gap-1.5 text-sky-900 font-bold text-sm"><MapPin className="w-4 h-4 text-sky-600" /> {msg.title}</p>
      <p className="text-[11px] text-sky-900 leading-snug">{msg.body}</p>
      <form onSubmit={submit} className="space-y-2">
        <input className={input} value={name} onChange={e => setName(e.target.value)} placeholder="Your name (optional)" maxLength={80} autoComplete="name" aria-label="Your name" />
        <input type="email" className={input} value={email} onChange={e => setEmail(e.target.value)} placeholder="Your email" maxLength={120} required autoComplete="email" aria-label="Your email" />
        <select className={input} value={role} onChange={e => setRole(e.target.value)} aria-label="What do you do?">
          <option value="">What do you do? (optional)</option>
          {USE_CASES.filter(u => UPDATE_ROLES.includes(u.id)).map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
        </select>
        <label className="flex items-start gap-2 text-[11px] text-sky-900 cursor-pointer">
          <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5" required />
          <span>{form?.consent || 'Email me news about Frilensa, including when it opens in my country. I can unsubscribe at any time.'}</span>
        </label>
        <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={e => setWebsite(e.target.value)} style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />
        {error && <p className="text-[11px] font-bold text-rose-600" role="alert">{error}</p>}
        <button type="submit" disabled={busy || !form || !consent} className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-bold py-2 rounded-xl cursor-pointer">
          {busy ? 'Sending…' : 'Tell me when it opens'}
        </button>
      </form>
    </div>
  );
}
