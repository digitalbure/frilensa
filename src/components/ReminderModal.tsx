import React, { useState } from 'react';
import { Copy, Mail, MessageCircle, MessageSquareText, Share2, X } from 'lucide-react';
import type { Client, CRMDocument } from '../types';
import { chaseMessage, phoneDigits, smsLink, whatsappLink, type OwedInvoice } from '../lib/chase';
import { sendInvoiceReminder } from '../lib/api';
import { trackAction } from '../lib/analytics';

// "Send reminder" for one invoice you are owed: email it from Frilensa, or send the same words yourself from WhatsApp, SMS,
// any app through the phone's share sheet, or copy them. Only the Email button sends anything from Frilensa, only to the
// client on the invoice, and only when you press it.

const today = () => new Date().toISOString().slice(0, 10);

export default function ReminderModal({ owed, client, businessName, onClose, onReminderSent }: {
  owed: OwedInvoice; client?: Client; businessName: string; onClose: () => void;
  /** The invoice with the reminder just recorded, so the app's copy matches the server's. */
  onReminderSent?: (doc: CRMDocument) => void;
}) {
  const [text, setText] = useState(() => chaseMessage(owed, businessName, today()));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const phone = phoneDigits(owed.phone);
  const email = (client?.email || '').trim();
  const canShare = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function';
  const overdue = owed.daysOverdue > 0;

  const sendEmail = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await sendInvoiceReminder(owed.doc.id);
      trackAction('reminder_email');
      onReminderSent?.({ ...owed.doc, remindersSent: [...(owed.doc.remindersSent || []), { level: r.level as 1 | 2 | 3, sentAt: r.sentAt, to: r.to, by: 'owner' }] });
      setNote({ kind: 'ok', text: `Reminder emailed to ${r.to}.` });
    } catch (e: any) {
      setNote({ kind: 'error', text: e?.message || 'The reminder could not be sent. Try WhatsApp or SMS instead.' });
    } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); trackAction('reminder_copy'); setNote({ kind: 'ok', text: 'Copied. Paste it into any app.' }); }
    catch { setNote({ kind: 'error', text: 'Copy is blocked here. Select the message and copy it.' }); }
  };
  const share = async () => {
    try { await (navigator as any).share({ text }); trackAction('reminder_share'); } catch { /* closed without sharing */ }
  };
  const btn = 'text-xs font-bold rounded-lg px-3 py-2 flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Send reminder" data-testid="reminder-modal" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md p-4 space-y-3 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-800">Send a reminder to {owed.clientName}</h3>
            <p className="text-[11px] text-slate-500">Invoice {owed.doc.documentNumber} · {owed.currency} {owed.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} owed · {overdue ? `${owed.daysOverdue} day${owed.daysOverdue === 1 ? '' : 's'} overdue` : `due ${owed.dueDate}`}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
        </div>
        <label className="block text-[11px] font-bold text-slate-600" htmlFor="reminder-text">Message for WhatsApp, SMS, sharing or copying (edit it if you like)</label>
        <textarea id="reminder-text" value={text} onChange={e => setText(e.target.value)} rows={7} className="w-full text-xs border border-slate-300 rounded-lg p-2 font-sans" />
        <div className="grid grid-cols-2 gap-2">
          <a href={whatsappLink(phone, text)} target="_blank" rel="noopener noreferrer" onClick={() => trackAction('chase_whatsapp')} className={`${btn} bg-emerald-600 text-white`}><MessageCircle className="w-3.5 h-3.5" /> WhatsApp</a>
          <a href={smsLink(phone, text)} onClick={() => trackAction('chase_sms')} className={`${btn} border border-slate-300 text-slate-700`}><MessageSquareText className="w-3.5 h-3.5" /> SMS</a>
          {canShare && <button type="button" onClick={share} className={`${btn} border border-slate-300 text-slate-700`}><Share2 className="w-3.5 h-3.5" /> Share…</button>}
          <button type="button" onClick={copy} className={`${btn} border border-slate-300 text-slate-700`}><Copy className="w-3.5 h-3.5" /> Copy message</button>
        </div>
        <div className="border-t border-slate-100 pt-3 space-y-1.5">
          <button type="button" onClick={sendEmail} disabled={busy || !email || !overdue} className={`${btn} w-full bg-slate-900 text-white`}><Mail className="w-3.5 h-3.5" /> {busy ? 'Sending…' : email ? `Email a reminder to ${email}` : 'Email (add an email to this client)'}</button>
          <p className="text-[10px] text-slate-400">{overdue ? 'The email is Frilensa\'s standard reminder, with the tone for how late the invoice is, with a link to view and pay. Only you can send it, and only once a day per invoice.' : 'Email reminders go out once an invoice is overdue. WhatsApp, SMS and copy work any time.'}{!phone && ' Add a phone number to the client to open WhatsApp or SMS straight to them.'}</p>
        </div>
        {note && <p role="status" className={`text-xs font-bold ${note.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{note.text}</p>}
      </div>
    </div>
  );
}
