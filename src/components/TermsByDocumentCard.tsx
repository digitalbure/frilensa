// Terms and conditions by document (quotes, invoices, receipts), each with a Services block, a Rentals block and a one-line summary.
// The rentals block prints only on a document that has a rental line. Terms are copied onto each document when it is saved.
import React, { useState } from 'react';
import { FileText } from 'lucide-react';
import type { Business } from '../types';
import { cleanTerms, TERMS_DOC_TYPES, termsVersion, type BusinessTerms, type TermsDocType } from '../lib/terms';

export default function TermsByDocumentCard({ business, onSave }: { business: Business; onSave: (terms: BusinessTerms | undefined) => void }) {
  const [terms, setTerms] = useState<BusinessTerms>(() => business.terms || {});
  const [tab, setTab] = useState<TermsDocType>('quote');
  const [saved, setSaved] = useState(false);
  const cur = terms[tab] || {};
  const set = (patch: Partial<NonNullable<BusinessTerms[TermsDocType]>>) => { setSaved(false); setTerms({ ...terms, [tab]: { ...cur, ...patch } }); };
  const input = 'w-full bg-white border border-zinc-200 rounded-lg px-3 py-2 text-xs text-zinc-800 mt-1 normal-case font-normal';
  const version = termsVersion(cur);

  return (
    <form onSubmit={e => { e.preventDefault(); onSave(cleanTerms(terms)); setSaved(true); }} className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-sm space-y-3 lg:col-span-2" data-testid="terms-by-document">
      <div className="flex items-center gap-1.5">
        <FileText className="w-4 h-4 text-zinc-700" />
        <h3 className="text-xs font-black uppercase text-zinc-500 tracking-wider">Terms and conditions by document</h3>
      </div>
      <p className="text-xs text-zinc-600">Separate terms for each kind of document, with Services and Rentals apart. They print on a final page in smaller type, with your one-line summary near the total. The Rentals block prints only when the document has a rental line. A document keeps the terms it was saved with, so changing them never changes a document you already issued.</p>
      <div className="flex gap-1.5" role="tablist">
        {TERMS_DOC_TYPES.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} data-testid={`terms-tab-${t.id}`}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${tab === t.id ? 'bg-zinc-900 text-white border-zinc-900' : 'border-zinc-200 text-zinc-600'}`}>{t.label}</button>
        ))}
      </div>
      <label className="block text-[10px] font-bold text-zinc-400 uppercase">One-line summary (printed near the total)
        <input value={cur.summary || ''} onChange={e => set({ summary: e.target.value })} maxLength={240} placeholder="e.g. Payment due in 14 days. Rentals must be returned in good order. Full terms apply." className={input} data-testid="terms-summary" />
      </label>
      <label className="block text-[10px] font-bold text-zinc-400 uppercase">Services
        <textarea value={cur.services || ''} onChange={e => set({ services: e.target.value })} rows={5} maxLength={8000} className={input} data-testid="terms-services" />
      </label>
      <label className="block text-[10px] font-bold text-zinc-400 uppercase">Rentals (only on documents with a rental line)
        <textarea value={cur.rentals || ''} onChange={e => set({ rentals: e.target.value })} rows={5} maxLength={8000} className={input} data-testid="terms-rentals" />
      </label>
      <label className="flex items-center gap-2 text-xs text-zinc-700">
        <input type="checkbox" checked={!!terms.linkToRateCard} onChange={e => { setSaved(false); setTerms({ ...terms, linkToRateCard: e.target.checked }); }} data-testid="terms-link" />
        Print only the summary and a link to the full terms on my rate card page (needs a rate card link; the quote terms are shown there)
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" className="px-3.5 py-2 rounded-xl bg-zinc-900 text-white text-xs font-bold cursor-pointer" data-testid="terms-save">Save terms</button>
        <span className="text-[11px] text-zinc-500">{cur.services || cur.rentals || cur.summary ? `Version ${version}` : 'Nothing set for this document'}{saved ? ' · saved' : ''}</span>
      </div>
    </form>
  );
}
