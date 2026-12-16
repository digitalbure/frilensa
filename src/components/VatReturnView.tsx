import { useMemo, useState } from 'react';
import TypedDateInput from './TypedDateInput';
import FigureValue from './FigureValue';
import { vatReturnNet } from '../lib/figures';
import { AlertTriangle, Download, Printer, FileSpreadsheet } from 'lucide-react';
import type { CRMData } from '../types';
import { computeVatReturn, vatPeriod, type VatBasis } from '../lib/vatReturn';
import { todayIn } from '../lib/retainers';
import { latestUnfiledPeriod, isFiled, markFiled, unmarkFiled } from '../lib/vatFilings';
import FiscalNoticeCard from './FiscalNoticeCard';
import Card from './ui/Card';
import Button from './ui/Button';
import { formatMoney, formatAmount, formatDate } from '../lib/format';
import { documentsCsv, lineItemsCsv, expensesCsv, clientsCsv, transactionsCsv, vatReturnCsv, downloadCsv } from '../lib/exports';
import { PACK_CURRENCY } from '../lib/countryPack';

type PeriodKind = 'this_month' | 'last_month' | 'this_quarter' | 'last_quarter' | 'this_half' | 'last_half' | 'this_year' | 'last_year' | 'custom';

const PERIODS: { id: PeriodKind; label: string }[] = [
  { id: 'last_month', label: 'Last month' },
  { id: 'this_month', label: 'This month' },
  { id: 'last_quarter', label: 'Last quarter' },
  { id: 'this_quarter', label: 'This quarter' },
  { id: 'last_half', label: 'Last 6 months (Jan–Jun or Jul–Dec)' },
  { id: 'this_half', label: 'This half-year' },
  { id: 'last_year', label: 'Last year' },
  { id: 'this_year', label: 'This year' },
  { id: 'custom', label: 'Custom dates' }
];

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Bookkeeping → VAT return: the figures for a VAT period, the lines behind them, and CSV exports. */
export default function VatReturnView({ data, onUpdateData }: { data: CRMData; onUpdateData?: (d: CRMData) => void }) {
  const today = todayIn();
  // Open on the current business's latest period not yet marked filed (last month when there is nothing to go on).
  const startBusiness = data.activeBusinessId || (data.businesses.length === 1 ? data.businesses[0]?.id : '') || '';
  const startPeriod = (startBusiness && latestUnfiledPeriod(data, startBusiness, today)) || vatPeriod('last_month', today);
  const lastMonth = vatPeriod('last_month', today);
  const startsOnLastMonth = startPeriod.from === lastMonth.from && startPeriod.to === lastMonth.to;
  const [periodKind, setPeriodKind] = useState<PeriodKind>(startsOnLastMonth ? 'last_month' : 'custom');
  const [custom, setCustom] = useState(() => startPeriod);
  const [basis, setBasis] = useState<VatBasis>('invoice');
  const [businessId, setBusinessId] = useState<string>(data.activeBusinessId || (data.businesses.length > 1 ? '' : (data.businesses[0]?.id || '')));
  const [showLines, setShowLines] = useState(false);

  const period = periodKind === 'custom' ? custom : vatPeriod(periodKind, today);
  const validPeriod = /^\d{4}-\d{2}-\d{2}$/.test(period.from) && /^\d{4}-\d{2}-\d{2}$/.test(period.to) && period.from <= period.to;
  const vat = useMemo(
    () => (validPeriod ? computeVatReturn(data, { from: period.from, to: period.to, basis, businessId: businessId || null }) : null),
    [data, period.from, period.to, basis, businessId, validPeriod]
  );

  const money = (n: number) => formatMoney(n, vat?.currency || PACK_CURRENCY);
  const businessName = businessId ? data.businesses.find(b => b.id === businessId)?.name || '' : 'All businesses';
  const netFigure = useMemo(() => (validPeriod ? vatReturnNet({ data, businessId: businessId || null, period: { from: period.from, to: period.to }, today }, basis) : null), [data, businessId, period.from, period.to, basis, validPeriod, today]);
  const fileStem = `${(businessId ? businessName : 'all').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${period.from}-to-${period.to}`;
  const range = { from: period.from, to: period.to, businessId: businessId || null };

  // On-screen figures: same format as every other screen, negatives in brackets, never "-0.00".
  const show = (n: number) => formatMoney(Math.abs(n) < 0.005 ? 0 : n, vat?.currency || PACK_CURRENCY, { brackets: true });
  const rows = vat ? [
    { label: 'Standard-rated sales (excl. VAT)', amount: vat.sales.standardRated },
    { label: 'Zero-rated sales (0%)', amount: vat.sales.zeroRated },
    { label: 'Exempt sales', amount: vat.sales.exempt },
    ...(vat.sales.uncoded ? [{ label: 'Zero-rated or exempt: choose a VAT code (Services → review)', amount: vat.sales.uncoded }] : []),
    ...(vat.sales.outOfScope ? [{ label: 'Out of scope (not on the return)', amount: vat.sales.outOfScope }] : []),
    ...(vat.sales.reimbursedNoVat ? [{ label: 'Costs reimbursed by clients, no VAT (not sales)', amount: vat.sales.reimbursedNoVat }] : []),
    { label: 'Output VAT on sales', amount: vat.sales.outputVat, strong: true },
    ...(vat.creditNotes.count ? [{ label: `Less VAT on credit notes (${vat.creditNotes.count})`, amount: -vat.creditNotes.vat }] : []),
    { label: 'Purchases with claimable VAT (excl. VAT)', amount: vat.purchases.net },
    { label: 'Input VAT you can claim', amount: -vat.purchases.inputVat, strong: true }
  ] : [];

  const print = () => {
    if (!vat) return;
    const w = window.open('', '_blank');
    if (!w) return;
    const tr = (l: string, a: string, strong = false) => `<tr${strong ? ' style="font-weight:700"' : ''}><td>${escapeHtml(l)}</td><td style="text-align:right">${escapeHtml(a)}</td></tr>`;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>VAT return ${period.from} to ${period.to}</title>
<style>body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;margin:32px;font-size:13px}h1{font-size:18px;margin:0}p{margin:4px 0;color:#475569}table{border-collapse:collapse;width:100%;margin-top:16px}td,th{border-bottom:1px solid #e2e8f0;padding:6px 4px;text-align:left}th{font-size:11px;text-transform:uppercase;color:#64748b}.small{font-size:11px}</style></head><body>
<h1>VAT return: ${escapeHtml(businessName)}</h1>
<p>${period.from} to ${period.to} · ${vat.basis === 'payments' ? 'Payments basis' : 'Invoice basis'} · amounts in ${vat.currency}</p>
<table>${rows.map(r => tr(r.label, money(r.amount), r.strong)).join('')}${tr(vat.netVat >= 0 ? 'Net VAT payable' : 'Net VAT refundable', money(Math.abs(vat.netVat)), true)}</table>
${vat.warnings.length ? `<p class="small" style="margin-top:16px"><b>Check before filing:</b></p><ul class="small">${vat.warnings.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
<table class="small"><tr><th>Date</th><th>Type</th><th>Reference</th><th>Client or supplier</th><th style="text-align:right">Net</th><th style="text-align:right">VAT</th></tr>
${vat.lines.map(l => `<tr><td>${l.date}</td><td>${l.kind === 'sale' ? 'Sale' : l.kind === 'purchase' ? 'Purchase' : 'Credit note'}</td><td>${escapeHtml(l.reference)}</td><td>${escapeHtml(l.party)}</td><td style="text-align:right">${l.net.toFixed(2)}</td><td style="text-align:right">${l.vat.toFixed(2)}</td></tr>`).join('')}</table>
<p class="small" style="margin-top:16px">Prepared with Frilensa from the records in your workspace. Check the figures before filing your return with FRCS.</p>
<script>window.onload=function(){window.print()}</script></body></html>`);
    w.document.close();
  };

  const field = 'h-10 w-full bg-white border border-slate-300 rounded-lg px-3 text-sm text-slate-900';
  const label = 'block text-sm font-medium text-slate-700 mb-1';

  return (
    <div className="space-y-5 max-w-[1200px] mr-auto">
      <FiscalNoticeCard data={data} businessId={businessId || undefined} />
      <Card>
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">VAT return</h2>
          <p className="text-sm text-slate-500 mt-1">The figures for your VAT return, worked out from your invoices, receipts, credit notes and expenses. Check them before you file with FRCS; Frilensa doesn't file for you.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label>
            <span className={label}>Period</span>
            <select value={periodKind} onChange={e => setPeriodKind(e.target.value as PeriodKind)} className={field}>
              {PERIODS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label>
            <span className={label}>Basis</span>
            <select value={basis} onChange={e => setBasis(e.target.value as VatBasis)} className={field}>
              <option value="invoice">Invoice basis (when invoiced)</option>
              <option value="payments">Payments basis (when paid)</option>
            </select>
          </label>
          <label>
            <span className={label}>Business</span>
            <select value={businessId} onChange={e => setBusinessId(e.target.value)} className={field}>
              {data.businesses.length > 1 && <option value="">All businesses</option>}
              {data.businesses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        </div>
        {periodKind === 'custom' && (
          <div className="flex gap-2 items-center text-sm text-slate-600 mt-3">
            <TypedDateInput aria-label="From" value={custom.from} onChange={e => setCustom(c => ({ ...c, from: e.target.value }))} className={`${field} !w-auto`} />
            <span>to</span>
            <TypedDateInput aria-label="To" value={custom.to} onChange={e => setCustom(c => ({ ...c, to: e.target.value }))} className={`${field} !w-auto`} />
          </div>
        )}
        {validPeriod && businessId && onUpdateData && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            {isFiled(data, businessId, period) ? (
              <>
                <span className="text-emerald-700 font-medium">Marked as filed with FRCS</span>
                <button type="button" onClick={() => onUpdateData(unmarkFiled(data, businessId, period))} className="text-slate-500 underline cursor-pointer">Reopen this period</button>
              </>
            ) : (
              <>
                <Button variant="secondary" onClick={() => onUpdateData(markFiled(data, businessId, period))}>I've filed this period</Button>
                <span className="text-slate-500">Only a note for you. Frilensa doesn't file, and the next time you open this page it starts on the next period.</span>
              </>
            )}
          </div>
        )}
        <p className="text-sm text-slate-500 mt-3">
          {validPeriod ? `${formatDate(period.from)} to ${formatDate(period.to)}. ` : ''}Use the basis you're registered for with FRCS; if unsure, ask your accountant.
        </p>
      </Card>

      {!vat ? (
        <p className="text-sm text-red-700">Choose a start date on or before the end date.</p>
      ) : (
        <>
          <Card>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-base font-semibold text-slate-900">VAT statement</h3>
              <span className="text-xs text-slate-500">Amounts in {vat.currency}</span>
            </div>
            <table className="w-full text-sm">
              <tbody>
                {rows.map(r => (
                  <tr key={r.label} className="border-b border-slate-100">
                    <td className={`py-2.5 pr-4 ${r.strong ? 'font-medium text-slate-900' : 'text-slate-600'}`}>{r.label}</td>
                    <td className={`py-2.5 text-right num whitespace-nowrap ${r.strong ? 'font-medium text-slate-900' : 'text-slate-700'}`}>{show(r.amount)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="pt-4 text-base font-semibold text-slate-900">{vat.netVat >= 0 ? 'Net VAT payable' : 'Net VAT refundable'}</td>
                  <td className="pt-4 text-right">
                    <div className="inline-block text-right">
                      <FigureValue figure={netFigure!} hideCaption className={`text-base font-semibold num whitespace-nowrap ${vat.netVat >= 0 ? 'text-slate-900' : 'text-green-700'}`} />
                      <span className="block text-xs text-slate-600 font-normal">{netFigure!.caption}</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="text-sm text-slate-500 mt-4">
              {vat.sales.count} sale{vat.sales.count === 1 ? '' : 's'} and {vat.purchases.count} purchase{vat.purchases.count === 1 ? '' : 's'} included.
              {vat.purchases.notClaimedCount > 0 && ` ${vat.purchases.notClaimedCount} expense${vat.purchases.notClaimedCount === 1 ? '' : 's'} (${show(vat.purchases.notClaimedGross)}) not marked VAT claimable, so not claimed.`}
            </p>
          </Card>

          {vat.vatMissed.length > 0 && (
            <Card>
              <h3 className="text-base font-semibold text-slate-900" data-testid="vat-missed-list">VAT was missed</h3>
              <p className="text-sm text-slate-600 mt-1">You marked these sales as ones where VAT should have been charged. Nothing on them was changed. The fix is a credit note for each invoice and a corrected invoice, which you make yourself; Frilensa never makes them or emails the client.</p>
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {vat.vatMissed.map(m => <li key={m.id} className="py-1.5 flex justify-between gap-3"><span className="font-medium text-slate-800">{m.reference}{m.party ? ` · ${m.party}` : ''}</span><span className="text-slate-500">{m.date}</span></li>)}
              </ul>
            </Card>
          )}

          {vat.warnings.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-1" role="note">
              <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> Check before filing</p>
              <ul className="list-disc pl-6 text-sm text-amber-900 space-y-0.5">
                {vat.warnings.map(w => <li key={w}>{w}</li>)}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => downloadCsv(`vat-return-${fileStem}.csv`, vatReturnCsv(vat))}>
              <Download className="w-4 h-4" aria-hidden="true" /> Download CSV
            </Button>
            <Button variant="secondary" onClick={print}>
              <Printer className="w-4 h-4" aria-hidden="true" /> Print or save as PDF
            </Button>
            <Button variant="secondary" onClick={() => setShowLines(s => !s)}>
              {showLines ? 'Hide' : 'Show'} the {vat.lines.length} lines
            </Button>
          </div>

          {showLines && (
            <Card padded={false} className="overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead>
                  <tr className="text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                    <th className="px-4 py-3">Date</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Reference</th><th className="px-4 py-3">Client or supplier</th>
                    <th className="px-4 py-3 text-right">Net ({vat.currency})</th><th className="px-4 py-3 text-right">VAT ({vat.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {vat.lines.map(l => (
                    <tr key={`${l.kind}-${l.id}`} className="border-t border-slate-100">
                      <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(l.date)}</td>
                      <td className="px-4 py-2.5">{l.kind === 'sale' ? 'Sale' : l.kind === 'purchase' ? 'Purchase' : 'Credit note'}{l.note ? <span className="text-slate-500"> · {l.note}</span> : null}</td>
                      <td className="px-4 py-2.5">{l.reference}</td>
                      <td className="px-4 py-2.5">{l.party}</td>
                      <td className="px-4 py-2.5 text-right num">{formatAmount(l.net)}</td>
                      <td className="px-4 py-2.5 text-right num">{formatAmount(l.vat)}</td>
                    </tr>
                  ))}
                  {vat.lines.length === 0 && <tr><td colSpan={6} className="px-4 py-4 text-slate-500">Nothing in this period.</td></tr>}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}

      <Card>
        <div className="mb-3">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900"><FileSpreadsheet className="w-4 h-4 text-slate-500" aria-hidden="true" /> Exports for your accountant</h3>
          <p className="text-sm text-slate-500 mt-1">CSV files that open in Excel, Google Sheets or accounting software. Dated records use the period and business chosen above.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[
            { label: 'Invoices, quotes and receipts', file: 'documents', make: () => documentsCsv(data, range) },
            { label: 'Invoice line items', file: 'line-items', make: () => lineItemsCsv(data, range) },
            { label: 'Expenses', file: 'expenses', make: () => expensesCsv(data, range) },
            { label: 'Bank transactions', file: 'transactions', make: () => transactionsCsv(data, range) },
            { label: 'Clients (all, with amounts owed)', file: 'clients', make: () => clientsCsv(data), allTime: true }
          ].map(x => (
            <button
              key={x.file}
              type="button"
              onClick={() => downloadCsv(x.allTime ? `clients-${today}.csv` : `${x.file}-${fileStem}.csv`, x.make())}
              className="flex items-center justify-between gap-2 text-left text-sm px-3 h-10 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 cursor-pointer"
            >
              <span>{x.label}</span>
              <Download className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
