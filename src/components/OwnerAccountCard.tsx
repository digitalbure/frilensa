import React, { useMemo, useState } from 'react';
import TypedDateInput from './TypedDateInput';
import type { CRMData } from '../types';
import { OWNER_ENTRY_LABEL, makeOwnerEntry, ownerAccountOf, type OwnerEntryKind } from '../lib/expenseUse';
import { appConfirm } from '../lib/appConfirm';
import { trackAction } from '../lib/analytics';
import { PACK_CURRENCY } from '../lib/countryPack';

const money = (n: number, cur: string) => `${cur} ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The owner's account: what the business owes the owner for money put in and costs the owner paid, less repayments. */
export default function OwnerAccountCard({ data, onUpdateData }: { data: CRMData; onUpdateData: (d: CRMData) => void }) {
  const businessId = data.activeBusinessId || data.businesses[0]?.id || '';
  const cur = data.userProfile.defaultCurrency || PACK_CURRENCY;
  const acct = useMemo(() => ownerAccountOf(data, businessId), [data, businessId]);
  const [kind, setKind] = useState<OwnerEntryKind | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState('');
  const accounts = (data.bankAccounts || []).filter(a => !a.archived && (!a.businessId || a.businessId === businessId));

  // Accounts marked as the owner's own, and the unmarked ones that look like it (named "…personally") for the owner to mark.
  const ownerAccounts = accounts.filter(a => a.personal);
  const looksPersonal = accounts.filter(a => !a.personal && /\b(personal|personally|my own|owner)\b/i.test(a.name));
  const perAccount = ownerAccounts.map(a => {
    const lines = (data.transactions || []).filter(t => t.accountId === a.id);
    return { id: a.id, name: a.name, received: lines.reduce((s, t) => s + (t.amount > 0 ? t.amount : 0), 0), paid: lines.reduce((s, t) => s + (t.amount < 0 ? -t.amount : 0), 0) };
  });
  const markOwn = async (id: string) => { if (!(await appConfirm('Mark this account as your own money? Costs paid from it count as money you put into the business, and money received into it counts as money you hold for the business. No Ledger line changes; you can undo this in Finance → Accounts.', { confirmLabel: 'Mark as mine', danger: false, title: 'Mark as your own account' }))) return; onUpdateData({ ...data, bankAccounts: (data.bankAccounts || []).map(a => a.id === id ? { ...a, personal: true, isDefault: false } : a) }); };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseFloat(amount);
    if (!kind || !Number.isFinite(n) || n <= 0) return;
    const bank = accounts.find(a => a.id === accountId);
    const tx = makeOwnerEntry(kind, { amount: n, date, note, accountId: accountId || undefined, bankName: bank?.name, businessId });
    onUpdateData({ ...data, transactions: [tx, ...(data.transactions || [])] });
    trackAction('owner_account_entry');
    setKind(null); setAmount(''); setNote('');
  };

  return (
    <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3" data-testid="owner-account">
      <div>
        <h3 className="text-sm font-bold text-zinc-800">Owner's account</h3>
        <p className="text-[11px] text-zinc-500 leading-snug">
          Costs you paid personally for the business (including anything paid from an account marked as your own) and money you put in add to what the business owes you; repayments, and business money received into your own account, reduce it.
          Drawings are recorded here but don't change it. None of these count as income or as business costs twice.
        </p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
        <div className="rounded-lg bg-zinc-50 p-2"><div className="text-zinc-500">{acct.balance >= 0 ? 'Business owes you' : 'You owe the business'}</div><div className="font-bold text-zinc-900 font-mono">{money(acct.balance, cur)}</div></div>
        <div className="rounded-lg bg-zinc-50 p-2"><div className="text-zinc-500">Paid personally</div><div className="font-mono">{money(acct.paidPersonally, cur)}</div></div>
        {acct.receivedPersonally > 0 && <div className="rounded-lg bg-zinc-50 p-2"><div className="text-zinc-500">Received personally</div><div className="font-mono">{money(acct.receivedPersonally, cur)}</div></div>}
        <div className="rounded-lg bg-zinc-50 p-2"><div className="text-zinc-500">Put in / repaid</div><div className="font-mono">{money(acct.funded, cur)} / {money(acct.repaid, cur)}</div></div>
        <div className="rounded-lg bg-zinc-50 p-2"><div className="text-zinc-500">Drawings</div><div className="font-mono">{money(acct.drawings, cur)}</div></div>
      </div>
      {perAccount.length > 0 && (
        <ul className="text-[11px] text-zinc-700 space-y-0.5" data-testid="owner-account-accounts">
          {perAccount.map(a => <li key={a.id}><span className="font-semibold">{a.name}</span>: received {money(a.received, cur)}, paid {money(a.paid, cur)}</li>)}
        </ul>
      )}
      {looksPersonal.map(a => (
        <div key={a.id} className="text-[11px] rounded-lg border border-amber-200 bg-amber-50 p-2 flex items-center justify-between gap-2" data-testid="owner-account-suggest">
          <span>“{a.name}” is not marked as your own money, so the Owner's account leaves it out.</span>
          <button type="button" onClick={() => markOwn(a.id)} className="shrink-0 px-2 py-1 rounded-lg bg-zinc-900 text-white font-bold cursor-pointer">Mark as mine</button>
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5">
        {(['funding', 'repayment', 'drawing'] as OwnerEntryKind[]).map(k => (
          <button key={k} type="button" onClick={() => setKind(kind === k ? null : k)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${kind === k ? 'bg-zinc-900 text-white border-zinc-900' : 'bg-white text-zinc-700 border-zinc-200'}`}>
            {OWNER_ENTRY_LABEL[k]}
          </button>
        ))}
      </div>
      {kind && (
        <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
          <input type="number" step="0.01" min="0" required placeholder="Amount" value={amount} onChange={e => setAmount(e.target.value)} className="border border-zinc-200 rounded-lg px-2 py-1.5 text-xs" />
          <TypedDateInput required value={date} onChange={e => setDate(e.target.value)} className="border border-zinc-200 rounded-lg px-2 py-1.5 text-xs" />
          <select value={accountId} onChange={e => setAccountId(e.target.value)} className="border border-zinc-200 rounded-lg px-2 py-1.5 text-xs">
            <option value="">Account (optional)</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input type="text" placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} className="border border-zinc-200 rounded-lg px-2 py-1.5 text-xs" />
          <button type="submit" className="bg-zinc-900 text-white rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer">Add</button>
        </form>
      )}
      {acct.lines.length > 0 && (
        <ul className="divide-y divide-zinc-100 text-[11px] max-h-48 overflow-auto border border-zinc-100 rounded-lg">
          {acct.lines.slice().reverse().slice(0, 50).map((l, i) => (
            <li key={i} className="flex justify-between gap-2 px-2.5 py-1.5">
              <span className="min-w-0 truncate"><span className="font-mono text-zinc-400">{l.date}</span> {l.description}</span>
              <span className="font-mono shrink-0">{l.kind === 'drawing' ? 'drawing' : `${l.amount < 0 ? '-' : '+'}${Math.abs(l.amount).toFixed(2)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
