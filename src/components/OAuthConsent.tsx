import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { getOAuthClient, approveOAuth } from '../lib/api';
import type { CRMData } from '../types';
import { starterWorkspace } from '../lib/starterWorkspace';

interface Props {
  email?: string | null;
  onSignOut: () => void;
  /** A new account without a workspace: set up the business first (saved like any workspace). */
  setup?: { data: CRMData; onSave: (data: CRMData) => void } | null;
  /** Someone else's books are open (team access): the connection is always for the user's own account. */
  sharedOwnerName?: string | null;
  onUseOwnBooks?: () => void;
}

const CURRENCIES = ['FJD', 'AUD', 'NZD', 'USD', 'WST', 'TOP', 'VUV', 'SBD', 'PGK'];
const FIRST_PARTY = new Set(['mode', 'oobCode', 'apiKey', 'lang', 'continueUrl']);

/**
 * Consent page for connecting an app (e.g. Claude) to Frilensa: /oauth/authorize?client_id=…
 * The server checks the client and redirect address before anything is shown or sent.
 */
export default function OAuthConsent({ email, onSignOut, setup, sharedOwnerName, onUseOwnBooks }: Props) {
  // The connection request, without the email-verification parameters that may have brought the user back here.
  const params = useMemo(() => Object.fromEntries([...new URLSearchParams(window.location.search)].filter(([k]) => !FIRST_PARTY.has(k))), []);
  const [client, setClient] = useState<{ clientName: string; redirectHost: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wantsDrafts = !params.scope || params.scope.split(/\s+/).includes('draft');
  const wantsBook = Boolean(params.scope) && params.scope.split(/\s+/).includes('bookkeeping');
  const [access, setAccess] = useState<'draft' | 'read' | 'bookkeeping'>(wantsBook ? 'bookkeeping' : wantsDrafts ? 'draft' : 'read');

  useEffect(() => {
    if (!params.client_id || !params.redirect_uri) {
      setError("This connection request is incomplete. Start again from the app you're connecting.");
      return;
    }
    getOAuthClient(params.client_id, params.redirect_uri).then(setClient).catch(err => setError(err.message));
  }, [params]);

  const decide = async (decision: 'allow' | 'deny') => {
    setBusy(true);
    setError(null);
    try {
      const { redirectTo } = await approveOAuth({ ...params, decision, access });
      window.location.href = redirectTo;
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6 space-y-4">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-900">Connect to Frilensa</h1>
            <p className="text-[11px] text-slate-500">Signed in as {email || 'you'}</p>
          </div>
        </div>

        {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">{error}</p>}

        {!client && !error && <p className="text-xs text-slate-500">Checking the request…</p>}

        {client && sharedOwnerName && (
          <div className="space-y-2">
            <p className="text-sm text-slate-700">You have {sharedOwnerName}'s books open. <span className="font-bold">{client.clientName}</span> will connect to your own account, not theirs.</p>
            <button type="button" onClick={onUseOwnBooks} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">Use my own books</button>
          </div>
        )}

        {client && !sharedOwnerName && setup && <StarterSetup clientName={client.clientName} email={email || ''} setup={setup} />}

        {client && !sharedOwnerName && !setup && (
          <>
            <p className="text-sm text-slate-700">
              <span className="font-bold">{client.clientName}</span> wants to use your Frilensa workspace.
              You'll go back to <span className="font-mono text-xs">{client.redirectHost}</span> afterwards.
            </p>

            <fieldset className="space-y-2">
              <legend className="text-[11px] font-semibold text-slate-500 mb-1">Allow it to</legend>
              {wantsDrafts && (
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="radio" name="access" checked={access === 'bookkeeping'} onChange={() => setAccess('bookkeeping')} className="mt-0.5" />
                  <span><span className="font-semibold">Read, create drafts and propose changes to your books.</span> It can ask to record payments, owner's account entries, transfers and corrections. Nothing changes until you approve each one in Frilensa, and it can never mark anything paid by itself. Off unless you choose it.</span>
                </label>
              )}
              {wantsDrafts && (
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="radio" name="access" checked={access === 'draft'} onChange={() => setAccess('draft')} className="mt-0.5" />
                  <span><span className="font-semibold">Read and create drafts.</span> See your clients, quotes, invoices, expenses and summaries; add clients, draft quotes and invoices, expenses and booking requests, and keep a copy of your gear.</span>
                </label>
              )}
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="radio" name="access" checked={access === 'read'} onChange={() => setAccess('read')} className="mt-0.5" />
                <span><span className="font-semibold">Read only.</span> See your records without changing anything.</span>
              </label>
            </fieldset>

            <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-px text-emerald-600" />
              It can't send anything to your clients or mark anything paid. You can disconnect it any time in Settings → API keys and AI assistants.
            </p>

            <div className="flex gap-2 justify-end pt-1">
              <button type="button" disabled={busy} onClick={() => decide('deny')} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-60">
                Cancel
              </button>
              <button type="button" disabled={busy} onClick={() => decide('allow')} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer disabled:opacity-60">
                {busy ? 'Connecting…' : 'Allow'}
              </button>
            </div>
          </>
        )}

        <button type="button" onClick={onSignOut} className="text-[11px] text-slate-500 underline cursor-pointer">
          Not you? Sign out
        </button>
      </div>
    </div>
  );
}

/** First time here: the business the connection is for. One step, then the consent question. */
function StarterSetup({ clientName, email, setup }: { clientName: string; email: string; setup: { data: CRMData; onSave: (data: CRMData) => void } }) {
  const [name, setName] = useState(setup.data.userProfile?.name || '');
  const [businessName, setBusinessName] = useState('');
  const [currency, setCurrency] = useState('FJD');
  const [vatRegistered, setVatRegistered] = useState(false);
  const [vatRate, setVatRate] = useState('12.5');
  const [problem, setProblem] = useState<string | null>(null);
  const input = 'w-full bg-white border border-slate-300 rounded-xl py-2 px-3 text-sm text-slate-900 focus:outline-none focus:border-slate-900';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const data = starterWorkspace(setup.data, { name, businessName, email, currency, vatRegistered, vatRate: Number(vatRate) });
    if (typeof data === 'string') return setProblem(data);
    setup.onSave(data);
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-testid="oauth-setup">
      <p className="text-sm text-slate-700">Welcome to Frilensa. Before <span className="font-bold">{clientName}</span> can connect, tell us about your business. You can add more later.</p>
      <div><label htmlFor="su-name" className="text-[11px] font-semibold text-slate-500 block mb-1">Your name</label>
        <input id="su-name" required className={input} value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></div>
      <div><label htmlFor="su-biz" className="text-[11px] font-semibold text-slate-500 block mb-1">Business name (on your quotes and invoices)</label>
        <input id="su-biz" className={input} value={businessName} onChange={e => setBusinessName(e.target.value)} placeholder="Same as your name if left empty" autoComplete="organization" /></div>
      <div className="flex gap-3 items-end">
        <div className="flex-1"><label htmlFor="su-cur" className="text-[11px] font-semibold text-slate-500 block mb-1">Currency</label>
          <select id="su-cur" className={input} value={currency} onChange={e => setCurrency(e.target.value)}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></div>
        <label className="flex items-center gap-1.5 text-xs text-slate-700 pb-2"><input type="checkbox" checked={vatRegistered} onChange={e => setVatRegistered(e.target.checked)} /> VAT registered</label>
        {vatRegistered && <div className="w-20"><label htmlFor="su-vat" className="text-[11px] font-semibold text-slate-500 block mb-1">VAT %</label>
          <input id="su-vat" type="number" min="0" max="50" step="0.5" className={input} value={vatRate} onChange={e => setVatRate(e.target.value)} /></div>}
      </div>
      {problem && <p className="text-xs text-rose-700">{problem}</p>}
      <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">Continue</button></div>
    </form>
  );
}
