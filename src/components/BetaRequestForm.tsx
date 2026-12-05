import React, { useEffect, useState } from 'react';
import { Mail, Send, Sparkles } from 'lucide-react';
import { fetchBetaForm, fetchOpenRegions, rememberCountry, rememberedCountry, requestBetaAccess } from '../lib/api';
import CountrySelect from './CountrySelect';
import UpdatesForm from './UpdatesForm';

/**
 * Sign-up screen, invite-only mode: "No invite code? Request beta access." The person gives a name and email and
 * the server emails them a personal sign-up link. Only shown when an admin has switched the beta form on.
 */
export default function BetaRequestForm({ startOpen = false, primary = false, onAvailable }: { startOpen?: boolean; /** The main thing on the page (campaign visitors), not a collapsed link. */ primary?: boolean; /** Tells the page whether the form is switched on. */ onAvailable?: (open: boolean) => void }) {
  const [form, setForm] = useState<{ open: boolean; token: string } | null>(null);
  const [open, setOpen] = useState(startOpen || primary);
  const [country, setCountry] = useState(rememberedCountry() || 'FJ');
  const [openIn, setOpenIn] = useState<string[]>(['FJ']);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');

  useEffect(() => { fetchOpenRegions().then(setOpenIn); }, []);
  useEffect(() => { rememberCountry(country); }, [country]);
  useEffect(() => { fetchBetaForm().then(f => { setForm(f); onAvailable?.(!!f?.open); }); }, []);
  if (!form?.open) return null;

  if (sentTo) {
    return (
      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-[12px] text-emerald-900 space-y-1" role="status">
        <p className="font-bold flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-emerald-600" /> Check your email</p>
        <p>If {sentTo} can receive email, your personal sign-up link is on its way. It can take a minute, and it may land in spam.</p>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await requestBetaAccess({ name, email, formToken: form.token, website });
      setSentTo(email.trim());
    } catch (err: any) {
      setError(err?.message || 'Couldn’t send your request. Please try again.');
    } finally { setBusy(false); }
  };

  const input = 'w-full bg-white border border-sky-200 rounded-xl py-1.5 px-2.5 text-xs text-slate-800 focus:outline-none focus:border-sky-500';
  return (
    <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3 space-y-2">
      {primary ? (
        <p className="flex items-center gap-1.5 text-sky-900 font-bold text-sm"><Sparkles className="w-4 h-4 text-sky-600" /> Join the Frilensa beta</p>
      ) : (
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
          className="w-full flex items-center gap-1.5 text-sky-900 font-bold text-xs cursor-pointer text-left">
          <Sparkles className="w-3.5 h-3.5 text-sky-600" /> No invite code? Request beta access
        </button>
      )}
      {open && (
        <div className="space-y-2">
          <CountrySelect value={country} onChange={setCountry} />
          {!openIn.includes(country) ? <UpdatesForm country={country} initialEmail={email} /> : (
          <form onSubmit={submit} className="space-y-2">
          <p className="text-[11px] text-sky-900">{primary ? 'Frilensa is in a small, invite-only beta for Fiji. Leave your name and email and we\'ll send you a personal sign-up link, usually within a minute.' : 'Tell us who you are and we\'ll email you a personal sign-up link.'}</p>
          <input className={input} value={name} onChange={e => setName(e.target.value)} placeholder="Your name" maxLength={80} required autoComplete="name" aria-label="Your name" />
          <input type="email" className={input} value={email} onChange={e => setEmail(e.target.value)} placeholder="Your email" maxLength={120} required autoComplete="email" aria-label="Your email" />
          {/* Hidden from people; bots fill it in. */}
          <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={e => setWebsite(e.target.value)} style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />
          {error && <p className="text-[11px] font-bold text-rose-600" role="alert">{error}</p>}
          <button type="submit" disabled={busy} className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-bold py-2 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer">
            <Send className="w-3.5 h-3.5" /> {busy ? 'Sending…' : 'Email me my sign-up link'}
          </button>
          </form>
          )}
        </div>
      )}
    </div>
  );
}
