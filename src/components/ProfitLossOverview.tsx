import { plural } from '../lib/plural';
import { markOwnUndo } from '../lib/moneyUndo';
import FigureValue from './FigureValue';
import PeriodPicker, { usePeriod } from './PeriodPicker';
import { pageOf, PAGE_SIZE } from '../lib/paging';
import ShowMore from './ShowMore';
import { categoryChoices, paymentMethodChoices } from '../lib/choices';
import { expenseRecords, income as incomeFigure, expenses as expensesFigure, profit as profitFigure, pnlVat, reimbursedCosts, periodLabel } from '../lib/figures';
import React, { useState, useMemo, useRef } from 'react';
import { showToast } from '../lib/toast';
import { restoreExpense, describeExpense } from '../lib/undoDelete';
import { claimableOf, claimableVatOf, isOwnerLine } from '../lib/expenseUse';
import { motion, AnimatePresence } from 'motion/react';
import { 
  TrendingUp, TrendingDown, DollarSign, Plus, Camera, Sparkles, Filter, 
  Search, Calendar, Download, Printer, Eye, Trash2, Edit3, ArrowUpRight, 
  ArrowDownRight, CheckCircle2, AlertCircle, Building, Receipt, 
  Layers, ChevronRight, X, PieChart, BarChart3, HelpCircle, ShieldCheck, Paperclip
} from 'lucide-react';
import { CRMData, Transaction, ExpenseRecord } from '../types';
import { lineTotals } from '../lib/invoiceTotals';
import { receivedIncome } from '../lib/currencies';
import { appConfirm } from '../lib/appConfirm';
import Card from './ui/Card';
import Button from './ui/Button';
import PageHeader from './ui/PageHeader';
import EmptyState from './ui/EmptyState';
import { formatMoney, formatAmount, formatDate } from '../lib/format';
import { describeCreatedVia } from '../lib/createdVia';
import { PACK_CURRENCY, PACK_VAT_RATE } from '../lib/countryPack';

interface ProfitLossOverviewProps {
  data: CRMData;
  onUpdateData: (newData: CRMData) => void;
  onOpenExpenseModal: (expense?: ExpenseRecord | null, mode?: 'manual' | 'camera_ocr') => void;
  onOpenAiAdvisor: () => void;
  onOpenAiCategorizer?: () => void;
}

export default function ProfitLossOverview({
  data,
  onUpdateData,
  onOpenExpenseModal,
  onOpenAiAdvisor,
  onOpenAiCategorizer
}: ProfitLossOverviewProps) {
  // Filters
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyMissingReceipt, setOnlyMissingReceipt] = useState<boolean>(false);
  
  // Modals & Lightbox
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);

  const activeBusiness = data.businesses.find(b => b.id === data.activeBusinessId) || data.businesses[0];
  const currentVatRate = data.userProfile.defaultVatRate ?? PACK_VAT_RATE;

  const periodState = usePeriod(activeBusiness);
  const today = periodState.today;
  const figureCtx = useMemo(() => ({ data, businessId: data.activeBusinessId, period: { from: periodState.period.from, to: periodState.period.to }, today }), [data, periodState.period.from, periodState.period.to, today]);

  // Every cost (explicit expenses plus money-out ledger lines), from the shared figures service.
  const allExpenses: ExpenseRecord[] = useMemo(() => expenseRecords(data, data.activeBusinessId), [data.expenses, data.transactions, data.activeBusinessId, data.userProfile?.defaultVatRate]);

  const inPeriodOnly = useMemo(() => allExpenses.filter(item => {
    const d = (item.date || '').slice(0, 10);
    return (!periodState.period.from || d >= periodState.period.from) && d <= periodState.period.to;
  }), [allExpenses, periodState.period.from, periodState.period.to]);

  // The list follows the filters; the headline figures below never do.
  const filteredExpenses = useMemo(() => inPeriodOnly.filter(item => {
    if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
    if (selectedPaymentMethod !== 'all' && item.paymentMethod !== selectedPaymentMethod) return false;
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const matches = item.vendor.toLowerCase().includes(query) || item.description.toLowerCase().includes(query) || item.category.toLowerCase().includes(query) || (item.notes && item.notes.toLowerCase().includes(query));
      if (!matches) return false;
    }
    return true;
  }), [inPeriodOnly, selectedCategory, selectedPaymentMethod, searchQuery]);

  const incomeFig = useMemo(() => incomeFigure(figureCtx), [figureCtx]);
  const expensesFig = useMemo(() => expensesFigure(figureCtx), [figureCtx]);
  const profitFig = useMemo(() => profitFigure(figureCtx), [figureCtx]);
  const vatFig = useMemo(() => pnlVat(figureCtx), [figureCtx]);
  const reimbursedAmt = useMemo(() => reimbursedCosts(figureCtx), [figureCtx]);

  const pnlStats = useMemo(() => {
    const totalRevenue = incomeFig.value;
    const totalExpenses = expensesFig.value;
    const netProfit = profitFig.value;
    const taxDeductibleTotal = inPeriodOnly.filter(item => item.isTaxDeductible !== false).reduce((sum, item) => sum + claimableOf(item), 0);
    const categoryTotals: Record<string, number> = {};
    inPeriodOnly.forEach(item => { categoryTotals[item.category] = (categoryTotals[item.category] || 0) + item.amount; });
    let topCat = 'None', topCatAmt = 0;
    Object.entries(categoryTotals).forEach(([cat, amt]) => { if (amt > topCatAmt) { topCat = cat; topCatAmt = amt; } });
    const vendorTotals: Record<string, number> = {};
    inPeriodOnly.forEach(item => { vendorTotals[item.vendor] = (vendorTotals[item.vendor] || 0) + item.amount; });
    const topVendors = Object.entries(vendorTotals).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      totalRevenue, totalExpenses, netProfit,
      profitMargin: totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0,
      outputVat: vatFig.outputVat, inputVat: vatFig.inputVat, netVatPayable: vatFig.net,
      taxDeductibleTotal, categoryTotals, topExpenseCategory: topCat, topVendors,
      reimbursed: reimbursedAmt, recoveredExpenseTotal: 0,
      periodLabel: periodLabel(periodState.period)
    };
  }, [incomeFig, expensesFig, profitFig, vatFig, reimbursedAmt, inPeriodOnly, periodState.period]);

  // Handle Delete Expense
  const dataRef = useRef(data);
  dataRef.current = data;
  const handleDeleteExpense = async (id: string) => {
    const target = (data.expenses || []).find(e => e.id === id);
    const label = target ? describeExpense(target, data.userProfile?.defaultCurrency || PACK_CURRENCY) : 'this expense';
    const question = target?.bill?.payments?.length
      ? `Delete the bill ${label} and the payments recorded against it? You can undo it for a few seconds afterwards.`
      : `Delete ${label}? You can undo it for a few seconds afterwards.`;
    if (!(await appConfirm(question))) return;

    const removedTx = (data.transactions || []).filter(t => t.id === id || t.expenseId === id);
    markOwnUndo();
    onUpdateData({
      ...data,
      expenses: (data.expenses || []).filter(e => e.id !== id),
      transactions: (data.transactions || []).filter(t => t.id !== id && t.expenseId !== id)
    });
    if (target) showToast(`Deleted ${label}.`, { undo: () => { markOwnUndo(); onUpdateData(restoreExpense(dataRef.current, target, removedTx)); } });
  };

  const allCategories = useMemo(() => categoryChoices(allExpenses), [allExpenses]);
  const methodChoices = useMemo(() => paymentMethodChoices(allExpenses), [allExpenses]);

  const [shownRows, setShownRows] = useState(PAGE_SIZE);
  const visibleExpenses = onlyMissingReceipt ? filteredExpenses.filter(e => !e.receiptImage) : filteredExpenses;

  return (
    <div className="space-y-6 text-slate-800">
      
      <PageHeader
        title="Profit and loss"
        subtitle="What came in, what went out and what's left."
        actions={
          <>
            <Button onClick={() => setShowPrintModal(true)} title="Print profit and loss statement">
              <Printer className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">P&amp;L statement</span>
            </Button>
            <Button onClick={() => onOpenExpenseModal(null, 'camera_ocr')} title="Scan a receipt with your camera">
              <Camera className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">Scan receipt</span>
            </Button>
            <Button variant="primary" onClick={() => onOpenExpenseModal(null)}>
              <Plus className="w-4 h-4" aria-hidden="true" /> Add expense
            </Button>
          </>
        }
      />

      <PeriodPicker state={periodState} />

      {/* Key figures */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <h3 className="text-sm text-slate-600">Income</h3>
          <div className="mt-1"><FigureValue figure={incomeFig} /></div>
          {pnlStats.reimbursed > 0 && <p className="mt-2 text-xs text-slate-600">Excludes {formatMoney(pnlStats.reimbursed)} of costs clients paid back.</p>}
        </Card>
        <Card>
          <h3 className="text-sm text-slate-600">Expenses</h3>
          <div className="mt-1"><FigureValue figure={expensesFig} /></div>
          <p className="mt-2 text-xs text-slate-600">{plural(inPeriodOnly.length, 'expense')}</p>
        </Card>
        <Card>
          <h3 className="text-sm text-slate-600">Net profit</h3>
          <div className={`mt-1 ${pnlStats.netProfit < 0 ? 'text-red-700' : ''}`}><FigureValue figure={profitFig} className={`text-2xl font-semibold num ${pnlStats.netProfit < 0 ? 'text-red-700' : 'text-slate-900'}`} /></div>
          <p className="mt-2 text-xs text-slate-600 num">Margin {pnlStats.profitMargin.toFixed(1)}%</p>
        </Card>
        <Card>
          <h3 className="text-sm text-slate-600">VAT {pnlStats.netVatPayable < 0 ? 'refundable' : 'owed'}</h3>
          <p className="mt-1 text-2xl font-semibold text-slate-900 num">{formatMoney(Math.abs(pnlStats.netVatPayable))}</p>
          <p className="mt-2 text-xs text-slate-600">VAT on money received less VAT on costs · {periodLabel(periodState.period)} · {incomeFig.currency}</p>
          <p className="mt-1 text-xs text-slate-600 num">VAT you paid on costs: {formatMoney(pnlStats.inputVat)}</p>
        </Card>
      </div>

      {/* Category Expense Breakdown */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Expenses by category</h2>
          <span className="text-sm text-slate-600 num">Total {formatMoney(pnlStats.totalExpenses)}</span>
        </div>

        {pnlStats.totalExpenses === 0 ? (
          <EmptyState
            icon={<Receipt className="w-5 h-5" />}
            title="No expenses in this period"
            body="Add an expense and it will show up here by category."
            action={<Button variant="primary" onClick={() => onOpenExpenseModal(null)}>Add expense</Button>}
          />
        ) : (
          <ul className="space-y-3">
            {(Object.entries(pnlStats.categoryTotals) as [string, number][])
              .sort((a, b) => b[1] - a[1])
              .map(([catName, amount]) => {
                const percent = pnlStats.totalExpenses > 0 ? (amount / pnlStats.totalExpenses) * 100 : 0;
                return (
                  <li key={catName}>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-800">{catName}</span>
                      <span className="text-slate-900 num">
                        {formatAmount(amount)} <span className="text-slate-600">({percent.toFixed(1)}%)</span>
                      </span>
                    </div>
                    <div className="mt-1 h-2 bg-slate-100 rounded-full overflow-hidden" role="presentation">
                      <div className="h-full bg-sky-600 rounded-full" style={{ width: `${percent}%` }} />
                    </div>
                  </li>
                );
              })}
          </ul>
        )}
      </Card>

      {/* Itemized expenses */}
      <Card padded={false} className="overflow-hidden">
        <div className="p-5 pb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Expenses</h2>
            <p className="text-sm text-slate-600">Every expense with its VAT and receipt. Amounts in FJD.</p>
          </div>
          <span className="text-sm text-slate-600 num">{visibleExpenses.length} {visibleExpenses.length === 1 ? 'expense' : 'expenses'}</span>
        </div>

        <div className="px-5 pb-4 grid grid-cols-1 sm:grid-cols-4 gap-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-500" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search expenses"
              placeholder="Search vendor or description"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 bg-white border border-slate-300 rounded-lg pl-9 pr-3 text-sm placeholder:text-slate-500"
            />
          </div>
          <select
            aria-label="Category"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full h-10 bg-white border border-slate-300 rounded-lg px-3 text-sm text-slate-900"
          >
            <option value="all">All categories</option>
            {allCategories.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
          <select
            aria-label="Payment method"
            value={selectedPaymentMethod}
            onChange={(e) => setSelectedPaymentMethod(e.target.value)}
            className="w-full h-10 bg-white border border-slate-300 rounded-lg px-3 text-sm text-slate-900"
          >
            <option value="all">All payment methods</option>
            {methodChoices.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <label className="flex items-center gap-2 h-10 text-sm text-slate-800">
            <input type="checkbox" checked={onlyMissingReceipt} onChange={(e) => setOnlyMissingReceipt(e.target.checked)} className="w-4 h-4 rounded border-slate-300" />
            Missing receipt
          </label>
        </div>

        {visibleExpenses.length === 0 ? (
          <div className="border-t border-slate-200">
            {filteredExpenses.length === 0 && !searchQuery && selectedCategory === 'all' && selectedPaymentMethod === 'all' ? (
              <EmptyState
                icon={<Receipt className="w-5 h-5" />}
                title="No expenses yet"
                body="Add what you spend on the business and Frilensa works out the VAT you can claim."
                action={<Button variant="primary" onClick={() => onOpenExpenseModal(null)}>Add your first expense</Button>}
              />
            ) : (
              <EmptyState
                icon={<Search className="w-5 h-5" />}
                title="No expenses match these filters"
                body="Try a different search or period."
                action={<Button onClick={() => { setSearchQuery(''); setSelectedCategory('all'); setSelectedPaymentMethod('all'); setOnlyMissingReceipt(false); }}>Clear filters</Button>}
              />
            )}
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-slate-200">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-600 border-b border-slate-200">
                  <th scope="col" className="px-4 py-3 text-left">Date</th>
                  <th scope="col" className="px-4 py-3 text-left">Vendor</th>
                  <th scope="col" className="px-4 py-3 text-left hidden md:table-cell">Category</th>
                  <th scope="col" className="px-4 py-3 text-left hidden lg:table-cell">Paid with</th>
                  <th scope="col" className="px-4 py-3 text-right hidden sm:table-cell">VAT (FJD)</th>
                  <th scope="col" className="px-4 py-3 text-right">Amount (FJD)</th>
                  <th scope="col" className="px-4 py-3 w-28"><span className="sr-only">Receipt and actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageOf<ExpenseRecord>(visibleExpenses, shownRows).map((expense) => (
                  <tr key={expense.id} className="h-14 hover:bg-slate-50">
                    <td className="px-4 py-2 text-slate-700 num whitespace-nowrap">{formatDate(expense.date)}</td>
                    <td className="px-4 py-2 max-w-[16rem]">
                      <div className="font-medium text-slate-900 truncate">{expense.vendor}</div>
                      {expense.description && <div className="text-slate-600 truncate">{expense.description}</div>}
                      {expense.createdVia && <div data-testid="created-via" className="text-xs text-slate-500 truncate">{describeCreatedVia(expense.createdVia)}</div>}
                    </td>
                    <td className="px-4 py-2 text-slate-700 hidden md:table-cell">{expense.category}</td>
                    <td className="px-4 py-2 text-slate-700 hidden lg:table-cell">{expense.paymentMethod}</td>
                    <td className="px-4 py-2 text-right text-slate-700 num hidden sm:table-cell">
                      {expense.vatAmount ? <>{formatAmount(expense.vatAmount)}{expense.isVatClaimable === false && <span className="block text-xs text-slate-600">Not claimed</span>}</> : <span className="text-slate-500">–</span>}
                    </td>
                    <td className="px-4 py-2 text-right font-medium text-slate-900 num">{formatAmount(expense.amount)}</td>
                    <td className="px-2 py-2">
                      <div className="flex items-center justify-end gap-0.5">
                        {expense.receiptImage ? (
                          <button
                            type="button"
                            onClick={() => setLightboxImage({ url: expense.receiptImage!, title: expense.vendor })}
                            className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                            title="View receipt"
                            aria-label={`View receipt for ${expense.vendor}`}
                          >
                            <Paperclip className="w-4 h-4" aria-hidden="true" />
                          </button>
                        ) : <span className="w-8" />}
                        <button
                          onClick={() => onOpenExpenseModal(expense)}
                          className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                          title="Edit expense"
                          aria-label={`Edit expense from ${expense.vendor}`}
                        >
                          <Edit3 className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          onClick={() => handleDeleteExpense(expense.id)}
                          className="p-2 rounded-lg text-red-700 hover:bg-red-50"
                          title="Delete expense"
                          aria-label={`Delete expense from ${expense.vendor}`}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              <ShowMore colSpan={9} shown={shownRows} total={visibleExpenses.length} onMore={() => setShownRows(n => n + PAGE_SIZE)} />
</tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Receipt Photo Lightbox Modal */}
      {lightboxImage && (
        <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 z-60 animate-fade-in">
          <div className="bg-slate-900 text-white rounded-3xl p-4 max-w-lg w-full space-y-3 shadow-2xl border border-slate-800">
            <div className="flex justify-between items-center pb-2 border-b border-slate-800">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 truncate">
                Receipt: {lightboxImage.title}
              </h4>
              <button
                onClick={() => setLightboxImage(null)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[70vh] flex items-center justify-center overflow-hidden rounded-2xl bg-black">
              <img 
                src={lightboxImage.url} 
                alt="Full receipt" 
                className="max-h-[68vh] object-contain rounded-xl"
              />
            </div>
          </div>
        </div>
      )}

      {/* Formal Printable Fiji P&L Statement Modal */}
      {showPrintModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-60 animate-fade-in overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-3xl border border-slate-200 shadow-2xl overflow-hidden my-auto text-slate-800">
            {/* Header */}
            <div className="bg-slate-900 text-white p-4 sm:p-5 flex justify-between items-center print:hidden">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-sky-400" />
                <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white">
                  Profit and loss statement
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="bg-sky-600 hover:bg-sky-500 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print / PDF</span>
                </button>
                <button
                  onClick={() => setShowPrintModal(false)}
                  className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Printable Statement Document */}
            <div className="p-6 sm:p-8 space-y-6 text-left font-sans max-h-[75vh] overflow-y-auto print:max-h-none print:overflow-visible">
              
              {/* Business Header */}
              <div className="flex justify-between items-start border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-lg font-black text-slate-900">
                    {activeBusiness?.name || 'Frilensa Freelancer Studio'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {activeBusiness?.address || 'Suva, Fiji Islands'}
                  </p>
                  <p className="text-xs font-mono text-slate-600 mt-1">
                    TIN: <strong>{data.userProfile.tin || activeBusiness?.tin || 'Not set'}</strong>
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-xs font-black uppercase text-slate-400 tracking-widest block">
                    Profit and loss
                  </span>
                  <p className="text-xs font-bold text-slate-700 mt-0.5">
                    Period: {pnlStats.periodLabel}
                  </p>
                  <p className="text-[10px] text-slate-400 font-mono">
                    Printed: {new Date().toLocaleDateString('en-GB')}
                  </p>
                </div>
              </div>

              {/* 1. Revenue Section */}
              <div className="space-y-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 bg-slate-100 p-2 rounded-lg">
                  1. Income
                </h4>
                <div className="space-y-1.5 px-2 text-xs">
                  <div className="flex justify-between text-slate-700">
                    <span>Invoiced and other income</span>
                    <span className="font-mono font-bold">${pnlStats.totalRevenue.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-900 font-bold border-t border-slate-200 pt-1.5">
                    <span>Total income (FJD)</span>
                    <span className="font-mono text-emerald-600">${pnlStats.totalRevenue.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* 2. Operating Expenses Section */}
              <div className="space-y-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 bg-slate-100 p-2 rounded-lg">
                  2. Expenses
                </h4>
                <div className="space-y-1.5 px-2 text-xs">
                  {(Object.entries(pnlStats.categoryTotals) as [string, number][]).map(([cat, amt]) => (
                    <div key={cat} className="flex justify-between text-slate-700">
                      <span>{cat}</span>
                      <span className="font-mono">${amt.toFixed(2)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between text-slate-900 font-bold border-t border-slate-200 pt-1.5">
                    <span>Total expenses (FJD)</span>
                    <span className="font-mono text-rose-600">${pnlStats.totalExpenses.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* 3. Net Profit / (Loss) */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex justify-between items-center text-sm font-black">
                  <span>Net profit / (loss) before tax</span>
                  <span className={`font-mono text-base ${pnlStats.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {formatMoney(pnlStats.netProfit)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Profit margin</span>
                  <span className="font-mono font-bold text-indigo-700">{pnlStats.profitMargin.toFixed(1)}%</span>
                </div>
              </div>

              {/* 4. Fiji FRCS VAT Summary */}
              <div className="space-y-2 text-xs">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 bg-slate-100 p-2 rounded-lg">
                  3. VAT summary ({currentVatRate}%)
                </h4>
                <div className="space-y-1 px-2">
                  <div className="flex justify-between text-slate-600">
                    <span>Output VAT on sales</span>
                    <span className="font-mono">${pnlStats.outputVat.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Less input VAT on purchases</span>
                    <span className="font-mono text-emerald-600">-${pnlStats.inputVat.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1">
                    <span>Net VAT payable / (credit)</span>
                    <span className="font-mono text-sky-800">${pnlStats.netVatPayable.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Signature / Declaration */}
              <div className="pt-8 border-t border-slate-200 grid grid-cols-2 gap-8 text-[10px] text-slate-500">
                <div>
                  <p className="font-bold text-slate-700">Prepared by</p>
                  <p className="mt-6 border-t border-slate-300 pt-1">
                    {data.userProfile.name || activeBusiness?.name}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-slate-700">Date</p>
                  <p className="mt-6 border-t border-slate-300 pt-1">
                    {new Date().toLocaleDateString('en-GB')}
                  </p>
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

    </div>
  );
}
