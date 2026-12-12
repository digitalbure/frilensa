import { plural } from '../lib/plural';
import React, { useState, useMemo } from 'react';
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
  const [periodFilter, setPeriodFilter] = useState<'this_month' | 'last_month' | 'quarter' | 'ytd' | 'all'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyMissingReceipt, setOnlyMissingReceipt] = useState<boolean>(false);
  
  // Modals & Lightbox
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);

  const activeBusiness = data.businesses.find(b => b.id === data.activeBusinessId) || data.businesses[0];
  const currentVatRate = data.userProfile.defaultVatRate ?? 12.5;

  // Extract all expenses (from both explicit data.expenses and negative transactions)
  const allExpenses: ExpenseRecord[] = useMemo(() => {
    const list: ExpenseRecord[] = [];
    const seenIds = new Set<string>();

    // 1. Explicit expenses in CRMData
    if (data.expenses && data.expenses.length > 0) {
      data.expenses.forEach(e => {
        if (e.bill?.voided) { seenIds.add(e.id); return; }
        if (!data.activeBusinessId || e.businessId === data.activeBusinessId || !e.businessId) {
          list.push(e);
          seenIds.add(e.id);
        }
      });
    }

    // 2. Map negative transactions that aren't already represented as explicit expenses
    if (data.transactions && data.transactions.length > 0) {
      data.transactions.forEach(tx => {
        // Bill payments belong to their bill, which is already counted.
        if (tx.amount < 0 && !seenIds.has(tx.id) && !tx.expenseId && !isOwnerLine(tx)) {
          if (!data.activeBusinessId || tx.businessId === data.activeBusinessId || !tx.businessId) {
            const cost = Math.abs(tx.amount);
            const calculatedVat = tx.vatAmount !== undefined ? tx.vatAmount : (cost - (cost / (1 + currentVatRate / 100)));
            list.push({
              id: tx.id,
              date: tx.date,
              vendor: tx.vendor || tx.description.split(' - ')[0] || tx.description,
              description: tx.description,
              amount: cost,
              category: tx.category || 'Other Expense',
              paymentMethod: tx.paymentMethod || tx.bankName || 'Cash',
              vatAmount: calculatedVat,
              isTaxDeductible: tx.isTaxDeductible !== false,
              isVatClaimable: tx.isVatClaimable !== false,
              receiptImage: tx.receiptImage,
              receiptFileName: tx.receiptFileName,
              notes: tx.notes,
              businessId: tx.businessId,
              projectId: tx.projectId,
              clientId: tx.clientId
            });
            seenIds.add(tx.id);
          }
        }
      });
    }

    // Sort newest first
    return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [data.expenses, data.transactions, data.activeBusinessId, currentVatRate]);

  // Whether a YYYY-MM-DD date falls in the selected period (used for income and expenses alike).
  const inPeriod = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    return (dateStr: string | undefined) => {
      if (periodFilter === 'all') return true;
      const itemDate = new Date(dateStr || '');
      if (isNaN(itemDate.getTime())) return false;
      const itemYear = itemDate.getFullYear();
      const itemMonth = itemDate.getMonth();
      if (periodFilter === 'this_month') return itemYear === currentYear && itemMonth === currentMonth;
      if (periodFilter === 'last_month') {
        const lastMonth = currentMonth === 0 ? 11 : currentMonth - 1;
        const lastMonthYear = currentMonth === 0 ? currentYear - 1 : currentYear;
        return itemYear === lastMonthYear && itemMonth === lastMonth;
      }
      if (periodFilter === 'quarter') return itemYear === currentYear && Math.floor(itemMonth / 3) === Math.floor(currentMonth / 3);
      if (periodFilter === 'ytd') return itemYear === currentYear;
      return true;
    };
  }, [periodFilter]);

  // Date filtering logic
  const filteredExpenses = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    return allExpenses.filter(item => {
      const itemDate = new Date(item.date);
      const itemYear = itemDate.getFullYear();
      const itemMonth = itemDate.getMonth();

      // Period filter
      if (periodFilter === 'this_month') {
        if (itemYear !== currentYear || itemMonth !== currentMonth) return false;
      } else if (periodFilter === 'last_month') {
        const lastMonth = currentMonth === 0 ? 11 : currentMonth - 1;
        const lastMonthYear = currentMonth === 0 ? currentYear - 1 : currentYear;
        if (itemYear !== lastMonthYear || itemMonth !== lastMonth) return false;
      } else if (periodFilter === 'quarter') {
        const currentQuarter = Math.floor(currentMonth / 3);
        const itemQuarter = Math.floor(itemMonth / 3);
        if (itemYear !== currentYear || itemQuarter !== currentQuarter) return false;
      } else if (periodFilter === 'ytd') {
        if (itemYear !== currentYear) return false;
      }

      // Category filter
      if (selectedCategory !== 'all' && item.category !== selectedCategory) {
        return false;
      }

      // Payment method filter
      if (selectedPaymentMethod !== 'all' && item.paymentMethod !== selectedPaymentMethod) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matches = 
          item.vendor.toLowerCase().includes(query) ||
          item.description.toLowerCase().includes(query) ||
          item.category.toLowerCase().includes(query) ||
          (item.notes && item.notes.toLowerCase().includes(query));
        if (!matches) return false;
      }

      return true;
    });
  }, [allExpenses, periodFilter, selectedCategory, selectedPaymentMethod, searchQuery]);

  // Calculate Inflow / Revenue with Multi-Currency Normalization
  const revenueSummary = useMemo(() => {
    let totalRevenue = 0;
    let outputVat = 0;
    let reimbursed = 0;
    const paidDocIds = new Set<string>();
    const settledDocIds = new Set<string>();

    // Money received, each amount once: invoice payments on their own dates. A receipt for an invoice is
    // evidence of that payment, not more income; only a stand-alone receipt counts (see receivedIncome).
    const baseCurrency = data.userProfile?.defaultCurrency || 'FJD';
    const docsById = new Map((data.documents || []).map(d => [d.id, d]));
    const received = receivedIncome(data.documents || [], data.transactions || [], { businessId: data.activeBusinessId || undefined, baseCurrency });
    received.forEach(line => {
      paidDocIds.add(line.docId);
      if (line.settles) settledDocIds.add(line.docId);
      if (!inPeriod(line.date)) return;
      const doc = docsById.get(line.docId)!;
      // Costs passed on to the client are recovered, not earned: they're left out of income,
      // and the matching expenses are left out of expenses below.
      const recovered = doc.total > 0 ? lineTotals(doc.items || []).recoveredCost * (line.homeAmount / doc.total) : 0;
      reimbursed += recovered;
      totalRevenue += line.homeAmount - recovered;
      outputVat += line.vatHome;
    });

    // Also include positive bank ledger transactions that aren't already represented by paid documents
    (data.transactions || []).forEach(tx => {
      if (tx.amount > 0 && !isOwnerLine(tx)) {
        if (!data.activeBusinessId || tx.businessId === data.activeBusinessId) {
          const isLinkedToPaidDoc = tx.documentId && tx.documentId.split(',').some(dId => paidDocIds.has(dId.trim()));
          if (!isLinkedToPaidDoc && inPeriod(tx.date)) {
            totalRevenue += (tx.netReceived ?? tx.amount);
            if (tx.vatAmount) outputVat += tx.vatAmount;
          }
        }
      }
    });

    return { totalRevenue, outputVat, reimbursed, paidDocIds, settledDocIds };
  }, [data.documents, data.transactions, data.activeBusinessId, data.userProfile?.defaultCurrency, inPeriod]);

  // Calculate P&L aggregates
  const pnlStats = useMemo(() => {
    const recoveredExpenses = filteredExpenses.filter(item => item.billedDocumentId && revenueSummary.settledDocIds.has(item.billedDocumentId));
    const recoveredExpenseTotal = recoveredExpenses.reduce((sum, item) => sum + item.amount, 0);
    const totalExpenses = filteredExpenses.reduce((sum, item) => sum + claimableOf(item), 0) - recoveredExpenseTotal;
    const inputVat = filteredExpenses
      .filter(item => item.isVatClaimable !== false)
      .reduce((sum, item) => sum + claimableVatOf(item), 0);
    
    const taxDeductibleTotal = filteredExpenses
      .filter(item => item.isTaxDeductible !== false)
      .reduce((sum, item) => sum + claimableOf(item), 0);

    const totalRevenue = revenueSummary.totalRevenue;
    const outputVat = revenueSummary.outputVat;
    const netProfit = totalRevenue - totalExpenses;
    const profitMargin = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;
    const netVatPayable = Math.max(0, outputVat - inputVat);

    // Group expenses by category
    const categoryTotals: Record<string, number> = {};
    filteredExpenses.forEach(item => {
      categoryTotals[item.category] = (categoryTotals[item.category] || 0) + item.amount;
    });

    // Top expense category
    let topCat = 'None';
    let topCatAmt = 0;
    Object.entries(categoryTotals).forEach(([cat, amt]) => {
      if (amt > topCatAmt) {
        topCat = cat;
        topCatAmt = amt;
      }
    });

    // Top vendors
    const vendorTotals: Record<string, number> = {};
    filteredExpenses.forEach(item => {
      vendorTotals[item.vendor] = (vendorTotals[item.vendor] || 0) + item.amount;
    });

    const topVendors = Object.entries(vendorTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const periodLabels: Record<string, string> = {
      this_month: 'This month',
      last_month: 'Last month',
      quarter: 'This quarter',
      ytd: `${new Date().getFullYear()} year to date`,
      all: 'All time'
    };

    return {
      totalRevenue,
      totalExpenses,
      netProfit,
      profitMargin,
      outputVat,
      inputVat,
      netVatPayable,
      taxDeductibleTotal,
      categoryTotals,
      topExpenseCategory: topCat,
      topVendors,
      reimbursed: revenueSummary.reimbursed,
      recoveredExpenseTotal,
      periodLabel: periodLabels[periodFilter] || 'Selected period'
    };
  }, [filteredExpenses, revenueSummary, periodFilter]);

  // Handle Delete Expense
  const handleDeleteExpense = async (id: string) => {
    const target = (data.expenses || []).find(e => e.id === id);
    if (!(await appConfirm(target?.bill?.payments?.length ? 'Delete this bill and the payments recorded against it?' : 'Delete this expense?'))) return;

    // Update data.expenses
    const updatedExpenses = (data.expenses || []).filter(e => e.id !== id);

    // Also clean from data.transactions if present
    const updatedTransactions = (data.transactions || []).filter(t => t.id !== id && t.expenseId !== id);

    onUpdateData({
      ...data,
      expenses: updatedExpenses,
      transactions: updatedTransactions
    });
  };

  const allCategories = [
    'Office Supplies', 'Internet & Utilities', 'Software SaaS', 'Travel & Transport', 
    'Meals & Entertainment', 'Electricity & Utilities', 'Hardware & Equipment', 
    'Tax & Licensing', 'Subcontractors', 'Wages & Salaries', 'Marketing & Ads', 'Other Expense'
  ];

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

      {/* Period selector */}
      <div role="tablist" aria-label="Period" className="flex flex-wrap gap-1">
        {(['all', 'ytd', 'quarter', 'this_month', 'last_month'] as const).map(period => {
          const labels = {
            all: 'All time',
            ytd: `${new Date().getFullYear()} to date`,
            quarter: 'This quarter',
            this_month: 'This month',
            last_month: 'Last month'
          };
          const isActive = periodFilter === period;
          return (
            <button
              key={period}
              role="tab"
              aria-selected={isActive}
              onClick={() => setPeriodFilter(period)}
              className={`h-9 px-3 rounded-lg text-sm font-medium transition-colors ${isActive ? 'bg-sky-50 text-sky-800' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {labels[period]}
            </button>
          );
        })}
      </div>

      {/* Key figures */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <h3 className="text-sm text-slate-600">Income</h3>
          <p className="mt-1 text-2xl font-semibold text-slate-900 num">{formatMoney(pnlStats.totalRevenue)}</p>
          <p className="mt-2 text-sm text-slate-600">
            Paid invoices and receipts{pnlStats.reimbursed > 0 ? `. Excludes ${formatMoney(pnlStats.reimbursed)} of costs clients paid back.` : ''}
          </p>
        </Card>
        <Card>
          <h3 className="text-sm text-slate-600">Expenses</h3>
          <p className="mt-1 text-2xl font-semibold text-slate-900 num">{formatMoney(pnlStats.totalExpenses)}</p>
          <p className="mt-2 text-sm text-slate-600">{filteredExpenses.length} {filteredExpenses.length === 1 ? 'expense' : 'expenses'}</p>
        </Card>
        <Card>
          <h3 className="text-sm text-slate-600">Net profit</h3>
          <p className={`mt-1 text-2xl font-semibold num ${pnlStats.netProfit < 0 ? 'text-red-700' : 'text-slate-900'}`}>{formatMoney(pnlStats.netProfit)}</p>
          <p className="mt-2 text-sm text-slate-600 num">Margin {pnlStats.profitMargin.toFixed(1)}%</p>
        </Card>
        <Card>
          <h3 className="text-sm text-slate-600">VAT {pnlStats.netVatPayable < 0 ? 'refundable' : 'owed'}</h3>
          <p className="mt-1 text-2xl font-semibold text-slate-900 num">{formatMoney(Math.abs(pnlStats.netVatPayable))}</p>
          <p className="mt-2 text-sm text-slate-600 num">VAT you paid on costs: {formatMoney(pnlStats.inputVat)}</p>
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
            <option value="Vodafone M-PAiSA">Vodafone M-PAiSA</option>
            <option value="Digicel MyCash">Digicel MyCash</option>
            <option value="Cash">Cash</option>
            <option value="Westpac Fiji">Westpac Fiji</option>
            <option value="ANZ Fiji">ANZ Fiji</option>
            <option value="BSP Fiji">BSP Fiji</option>
            <option value="Credit Card">Credit card</option>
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
                {visibleExpenses.map((expense) => (
                  <tr key={expense.id} className="h-14 hover:bg-slate-50">
                    <td className="px-4 py-2 text-slate-700 num whitespace-nowrap">{formatDate(expense.date)}</td>
                    <td className="px-4 py-2 max-w-[16rem]">
                      <div className="font-medium text-slate-900 truncate">{expense.vendor}</div>
                      {expense.description && <div className="text-slate-600 truncate">{expense.description}</div>}
                    </td>
                    <td className="px-4 py-2 text-slate-700 hidden md:table-cell">{expense.category}</td>
                    <td className="px-4 py-2 text-slate-700 hidden lg:table-cell">{expense.paymentMethod}</td>
                    <td className="px-4 py-2 text-right text-slate-700 num hidden sm:table-cell">
                      {expense.vatAmount ? formatAmount(expense.vatAmount) : <span className="text-slate-500">–</span>}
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
                    FJD ${pnlStats.netProfit.toFixed(2)}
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
