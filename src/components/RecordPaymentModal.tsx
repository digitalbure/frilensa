import { EXTRA_KINDS, type ExtraKind } from '../lib/extraMoney';
import { useSimple } from './ViewModeContext';
import { plain } from '../lib/simpleMode';
import { resolveAccount } from '../lib/accounts';
import { setOpenDialog } from '../lib/returnTo';
import { noEnterSubmit } from '../lib/enterGuard';
import React, { useState, useEffect } from 'react';
import TypedDateInput from './TypedDateInput';
import { motion, AnimatePresence } from 'motion/react';
import { 
  DollarSign, ArrowRightLeft, CheckCircle2, X, Percent, 
  Building2, ShieldCheck, Clock, AlertCircle, Info, Sparkles, 
  HelpCircle, Receipt, ArrowDownRight, Wallet, Check
} from 'lucide-react';
import { CRMDocument, CRMData, Business, Client, PaymentAttachment } from '../types';
import { SUPPORTED_CURRENCIES, getCurrencyConfig, computeFxConversion, formatCurrencyAmount } from '../lib/currencies';
import PaymentAttachmentWidget from './PaymentAttachmentWidget';
import AccountSelect from './AccountSelect';
import { publishedPlatformConfig, DEFAULT_PLATFORM_CONFIG } from '../lib/platformConfig';
import { balanceDueOf, withPaymentTotals } from '../lib/documentPayments';
import { previewPayment } from '../lib/paymentPreview';
import Button from './ui/Button';
import { formatMoney } from '../lib/format';
import { PACK_CURRENCY } from '../lib/countryPack';

interface RecordPaymentModalProps {
  isOpen: boolean;
  document: CRMDocument | null;
  data: CRMData;
  onClose: () => void;
  onConfirmPayment: (
    docId: string,
    paymentDetails: {
      paymentMethod: string;
      paidAmountForeign?: number;
      paidAmountHome?: number;
      exchangeRate?: number;
      bankFeesDeduction?: number;
      netReceivedHome?: number;
      paymentExchangeNotes?: string;
      notes?: string;
      paymentDate?: string;
      autoLogTransaction?: boolean;
      paymentAttachments?: PaymentAttachment[];
      withholdingTax?: number;
      withholdingRate?: number;
      withholdingCertificate?: boolean;
      accountId?: string;
    }
  ) => void;
}

// The form only mounts while open, so its hooks always run in the same order.
export default function RecordPaymentModal(props: RecordPaymentModalProps) {
  if (!props.isOpen || !props.document) return null;
  return <RecordPaymentForm key={props.document.id} {...props} document={props.document} />;
}

const RecordPaymentForm: React.FC<RecordPaymentModalProps & { document: CRMDocument }> = ({
  document,
  data,
  onClose,
  onConfirmPayment
}) => {
  const simple = useSimple();
  useEffect(() => { setOpenDialog(`record:${document.id}`); return () => setOpenDialog(null); }, [document.id]);

  const homeCurrency = data.userProfile.defaultCurrency || PACK_CURRENCY;
  const docCurrency = document.currency || homeCurrency;
  const isForeignCurrency = docCurrency.toUpperCase() !== homeCurrency.toUpperCase();

  const docCurrencyCfg = getCurrencyConfig(docCurrency);
  const homeCurrencyCfg = getCurrencyConfig(homeCurrency);
  const client = data.clients.find(c => c.id === document.clientId);
  const business = data.businesses.find(b => b.id === document.businessId) || data.businesses[0];

  // Each payment is its own entry: the amount defaults to what is still owed, and a smaller one is a part payment.
  const balanceDue = balanceDueOf(withPaymentTotals(document));
  const alreadyPaid = Math.round((document.total - balanceDue) * 100) / 100;

  // Form states
  const [foreignAmount, setForeignAmount] = useState<number>(balanceDue);
  const [exchangeRate, setExchangeRate] = useState<number>(() => {
    return document.exchangeRate || docCurrencyCfg.approxFjdMultiplier || 1.485;
  });
  const [grossHomeAmount, setGrossHomeAmount] = useState<number>(() => {
    const rate = document.exchangeRate || docCurrencyCfg.approxFjdMultiplier || 1.0;
    return Number((balanceDue * rate).toFixed(2));
  });
  const [calculationMode, setCalculationMode] = useState<'rate' | 'gross'>('rate');
  const [bankDeduction, setBankDeduction] = useState<number>(document.bankFeesDeduction || 0);
  const [paymentMethod, setPaymentMethod] = useState<string>(() => {
    if (document.paymentMethod) return document.paymentMethod;
    return isForeignCurrency ? 'Overseas Telegraphic Transfer (TT)' : 'Vodafone M-PAiSA';
  });
  const [paymentDate, setPaymentDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [referenceNotes, setReferenceNotes] = useState<string>('');
  const [notes, setNotes] = useState<string>(() => {
    return document.notes || '';
  });
  const [autoLogTx, setAutoLogTx] = useState<boolean>(true);
  const [accountId, setAccountId] = useState<string>('');
  const [accountPicked, setAccountPicked] = useState(false);
  const [attachments, setAttachments] = useState<PaymentAttachment[]>([]);
  // Provisional tax the client withheld (local currency only: PT is for payments to Fiji residents).
  const ptRate = (publishedPlatformConfig() || DEFAULT_PLATFORM_CONFIG).withholding.rate;
  const ptBase = Math.max(0, document.total - (document.isTaxExempt ? 0 : (document.vatAmount || 0)));
  const ptSuggestion = Math.round(ptBase * ptRate) / 100;
  const [withheld, setWithheld] = useState<number>(0);
  const [certificateReceived, setCertificateReceived] = useState<boolean>(!!document.withholdingTax?.certificateReceived);

  // Sync state if document changes
  useEffect(() => {
    if (!document) return;
    setForeignAmount(balanceDue);
    const rate = document.exchangeRate || docCurrencyCfg.approxFjdMultiplier || 1.485;
    setExchangeRate(rate);
    setGrossHomeAmount(Number((balanceDue * rate).toFixed(2)));
    setCalculationMode('rate');
    setBankDeduction(document.bankFeesDeduction || 0);
    setPaymentMethod(document.paymentMethod || (isForeignCurrency ? 'Overseas Telegraphic Transfer (TT)' : 'Vodafone M-PAiSA'));
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setReferenceNotes('');
    setNotes(document.notes || '');
    setAttachments([]);
    setWithheld(0);
    setCertificateReceived(false);
  }, [document?.id]);

  // Sync calculations whenever inputs change
  const fxResult = computeFxConversion({
    foreignAmount,
    foreignCurrency: docCurrency,
    homeCurrency,
    exchangeRate: calculationMode === 'rate' ? exchangeRate : undefined,
    grossHomeAmount: calculationMode === 'gross' ? grossHomeAmount : undefined,
    bankFeesDeduction: bankDeduction
  });

  const handleRateChange = (newRate: number) => {
    setCalculationMode('rate');
    setExchangeRate(newRate);
    if (foreignAmount > 0) {
      setGrossHomeAmount(Number((foreignAmount * newRate).toFixed(2)));
    }
  };

  const handleGrossChange = (newGross: number) => {
    setCalculationMode('gross');
    setGrossHomeAmount(newGross);
    if (foreignAmount > 0) {
      setExchangeRate(Number((newGross / foreignAmount).toFixed(4)));
    }
  };

  const handleForeignAmountChange = (newForeign: number) => {
    setForeignAmount(newForeign);
    if (calculationMode === 'rate') {
      setGrossHomeAmount(Number((newForeign * exchangeRate).toFixed(2)));
    } else if (newForeign > 0) {
      setExchangeRate(Number((grossHomeAmount / newForeign).toFixed(4)));
    }
  };

  const preview = previewPayment(data, document, foreignAmount, { logToLedger: autoLogTx });
  const overAmount = foreignAmount - balanceDue;
  // Money above the invoice is allowed on a home-currency invoice, once you say what the extra is.
  const canTakeExtra = !isForeignCurrency;
  const [extraKind, setExtraKind] = useState<ExtraKind>('expense_refund');
  const hasExtra = canTakeExtra && overAmount > 0.005;
  const overBalance = foreignAmount > balanceDue + 0.005 && !hasExtra;
  const isPartial = foreignAmount > 0 && foreignAmount < balanceDue - 0.005;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (overBalance || !(foreignAmount > 0)) return;

    if (isForeignCurrency) {
      onConfirmPayment(document.id, {
        paymentMethod,
        paidAmountForeign: foreignAmount,
        paidAmountHome: fxResult.grossHomeAmount,
        exchangeRate: fxResult.exchangeRate,
        bankFeesDeduction: fxResult.bankFeesDeduction,
        netReceivedHome: fxResult.netReceivedHome,
        paymentExchangeNotes: referenceNotes.trim() || `Paid ${docCurrency} ${foreignAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })} @ ${fxResult.exchangeRate} ${homeCurrency}/${docCurrency}. Fee: ${homeCurrency} $${fxResult.bankFeesDeduction}. Net: ${homeCurrency} $${fxResult.netReceivedHome.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`,
        reference: referenceNotes.trim() || undefined,
        notes: notes.trim(),
        paymentDate,
        autoLogTransaction: autoLogTx,
        paymentAttachments: attachments,
        ...(accountId ? { accountId } : {})
      });
    } else {
      // Local currency payment
      const gross = hasExtra ? balanceDue : foreignAmount;
      const deduction = bankDeduction;
      const tax = Math.min(gross, Math.max(0, withheld));
      const net = Math.max(0, Math.round((gross - deduction - tax) * 100) / 100);
      const feeNote = deduction > 0 ? `Transaction fee: ${homeCurrency} $${deduction}.` : '';
      const taxNote = tax > 0 ? `Provisional tax withheld: ${homeCurrency} $${tax.toFixed(2)}.` : '';

      onConfirmPayment(document.id, {
        paymentMethod,
        paidAmountForeign: gross,
        paidAmountHome: gross,
        exchangeRate: 1.0,
        bankFeesDeduction: deduction,
        netReceivedHome: net,
        paymentExchangeNotes: referenceNotes.trim() || (feeNote || taxNote ? [feeNote, taxNote, `Net banked: ${homeCurrency} $${net.toFixed(2)}.`].filter(Boolean).join(' ') : undefined),
        reference: referenceNotes.trim() || undefined,
        notes: notes.trim(),
        paymentDate,
        autoLogTransaction: autoLogTx,
        paymentAttachments: attachments,
        ...(hasExtra ? { extra: { amount: Math.round(overAmount * 100) / 100, kind: extraKind } } : {}),
        ...(accountId ? { accountId } : {}),
        ...(tax > 0 ? { withholdingTax: tax, withholdingRate: ptRate, withholdingCertificate: certificateReceived } : {})
      });
    }
    onClose();
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          role="dialog" aria-modal="true" aria-labelledby="record-payment-title" className="bg-white rounded-xl w-full max-w-lg shadow-xl border border-slate-200 overflow-hidden flex flex-col my-auto max-h-[92vh]"
        >
          {/* Header */}
          <div className="p-5 pb-4 border-b border-slate-200 shrink-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="record-payment-title" className="text-lg font-semibold text-slate-900">
                  {isPartial ? 'Record part payment' : 'Record payment'}
                </h2>
                <p className="text-sm text-slate-600 mt-0.5 truncate">
                  <span className="num">{document.documentNumber}</span> · {client?.name || 'Client'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="text-slate-500 hover:text-slate-900 p-2 -m-2 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
              <div><dt className="text-slate-600">Invoice total</dt><dd className="font-medium text-slate-900 num">{formatMoney(document.total, docCurrency)}</dd></div>
              <div><dt className="text-slate-600">Already paid</dt><dd className="font-medium text-slate-900 num">{formatMoney(alreadyPaid, docCurrency)}</dd></div>
              <div><dt className="text-slate-600">Balance due</dt><dd className="font-semibold text-slate-900 num">{formatMoney(balanceDue, docCurrency)}</dd></div>
            </dl>
          </div>

          {/* Form Body */}
          <form onKeyDown={noEnterSubmit} onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 text-left flex-1">
            
            {/* Multi-Currency Conversion Workspace */}
            {isForeignCurrency ? (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-slate-900 font-medium text-sm">
                    <ArrowRightLeft className="w-4 h-4 text-sky-600" />
                    <span>Currency conversion</span>
                  </div>
                  <span className="bg-slate-200 text-slate-800 text-xs font-medium px-2 py-0.5 rounded-full">
                    {docCurrency} ➔ {homeCurrency}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Foreign Amount Paid */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Amount received ({docCurrency})
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-600">
                        {docCurrencyCfg.flag} {docCurrency}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={foreignAmount}
                        onChange={(e) => handleForeignAmountChange(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-300 rounded-lg h-10 pl-20 pr-3 text-sm text-right num font-medium text-slate-900"
                      />
                    </div>
                  </div>

                  {/* Calculation Mode Toggle & Exchange Rate */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-sm font-medium text-slate-700">
                        Exchange rate (1 {docCurrency} = X {homeCurrency})
                      </label>
                      <button
                        type="button"
                        onClick={() => handleRateChange(docCurrencyCfg.approxFjdMultiplier || 1.485)}
                        className="text-sm text-sky-800 hover:underline cursor-pointer flex items-center gap-0.5"
                        title="Use the estimated rate"
                      >
                        <Sparkles className="w-2.5 h-2.5" /> Est. rate
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        required
                        value={exchangeRate}
                        onChange={(e) => handleRateChange(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm text-right num font-medium text-slate-900"
                        placeholder="e.g. 1.4850"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* Gross Converted Home Amount */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Amount in {homeCurrency} before fees
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-600">
                        {homeCurrencyCfg.flag} {homeCurrency}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={grossHomeAmount}
                        onChange={(e) => handleGrossChange(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-300 rounded-lg h-10 pl-20 pr-3 text-sm text-right num font-medium text-slate-900"
                      />
                    </div>
                  </div>

                  {/* Bank Fees & International Wire Deductions */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Bank fees ({homeCurrency})
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-600">
                        {homeCurrencyCfg.flag} -
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={bankDeduction}
                        onChange={(e) => setBankDeduction(parseFloat(e.target.value) || 0)}
                        placeholder="0.00"
                        className="w-full bg-white border border-slate-300 rounded-lg h-10 pl-12 pr-3 text-sm text-right num font-medium text-slate-900"
                      />
                    </div>
                    <span className="text-sm text-slate-600 mt-0.5 block">e.g. $15 telegraphic transfer fee</span>
                  </div>
                </div>

                {/* What actually reached the account: the difference from the converted amount is the bank/FX fee. */}
                <div>
                  <label htmlFor="pay-fjd-received" className="block text-sm font-medium text-slate-700 mb-1">
                    {simple ? `How much ${homeCurrency} arrived?` : `${homeCurrency} received (what reached your account)`}
                  </label>
                  <input
                    id="pay-fjd-received"
                    type="number"
                    step="0.01"
                    min="0"
                    value={Number.isFinite(fxResult.netReceivedHome) ? fxResult.netReceivedHome : ''}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value) || 0;
                      if (v > grossHomeAmount) { handleGrossChange(v); setBankDeduction(0); }
                      else setBankDeduction(Math.round((grossHomeAmount - v) * 100) / 100);
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm text-right num font-medium text-slate-900"
                  />
                  <span className="text-sm text-slate-600 mt-0.5 block">Type what the bank paid in. The difference from the converted amount goes to bank fees and exchange differences.</span>
                </div>

                {/* Net Summary Calculation Card */}
                <div className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium text-slate-700 block">
                      Net received ({homeCurrency})
                    </span>
                    <span className="text-sm text-slate-600 flex items-center gap-1 mt-0.5">
                      <span>Effective rate:</span>
                      <strong className="font-mono">1 {docCurrency} = {fxResult.effectiveNetExchangeRate} {homeCurrency}</strong>
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="text-base font-semibold num text-slate-900 block">
                      {formatMoney(fxResult.netReceivedHome, homeCurrency)}
                    </span>
                    {fxResult.bankFeesDeduction > 0 && (
                      <span className="text-sm text-slate-600 num">
                        (-{formatMoney(fxResult.bankFeesDeduction, homeCurrency)} fee)
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Local Currency Settlement */
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pay-amount" className="block text-sm font-medium text-slate-700 mb-1">
                      Amount received
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-600">{homeCurrency}</span>
                      <input
                        id="pay-amount"
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={foreignAmount}
                        onChange={(e) => setForeignAmount(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-300 rounded-lg h-11 pl-14 pr-3 text-lg text-right num font-semibold text-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Fees taken off ({homeCurrency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={bankDeduction}
                      onChange={(e) => setBankDeduction(parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                      className="w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm text-right num font-medium text-slate-900"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <label htmlFor="pt-withheld" className="block text-sm font-medium text-slate-700">
                    Tax withheld by the client ({homeCurrency}, provisional tax)
                  </label>
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      id="pt-withheld"
                      type="number"
                      step="0.01"
                      min="0"
                      value={withheld || ''}
                      onChange={(e) => setWithheld(parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                      className="w-36 bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm text-right num font-medium text-slate-900"
                    />
                    <button type="button" onClick={() => setWithheld(ptSuggestion)} className="text-sm text-sky-800 border border-sky-200 bg-white rounded-lg px-2 py-1.5 cursor-pointer">
                      {ptRate}% of {formatMoney(ptBase, homeCurrency)} excl. VAT
                    </button>
                  </div>
                  {withheld > 0 && (
                    <>
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" checked={certificateReceived} onChange={(e) => setCertificateReceived(e.target.checked)} className="rounded border-slate-300 w-3.5 h-3.5" />
                        I have their withholding certificate
                      </label>
                      <p className="text-sm text-slate-600">The invoice counts as paid in full. The client pays this tax to FRCS for you and it counts towards your income tax: see Finance, Contractors.</p>
                    </>
                  )}
                </div>

                {(bankDeduction > 0 || withheld > 0) && (
                  <div className="flex items-center justify-between text-sm pt-1 border-t border-slate-200">
                    <span className="text-slate-700 font-medium">Net received</span>
                    <span className="num font-semibold text-slate-900">
                      {formatMoney(Math.max(0, foreignAmount - bankDeduction - withheld), homeCurrency)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Payment Method & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Payment method *
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => {
                    setPaymentMethod(e.target.value);
                    // The account follows the method until you pick one yourself.
                    if (!accountPicked) { const a = resolveAccount((data.bankAccounts || []).filter(x => !x.archived), { method: e.target.value, businessId: document.businessId }); setAccountId(a?.id || ''); }
                  }}
                  className="w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm text-slate-900 cursor-pointer"
                >
                  {isForeignCurrency ? (
                    <>
                      <option value="Overseas Telegraphic Transfer (TT)">Overseas telegraphic transfer (TT)</option>
                      <option value="ANZ Fiji International Wire">ANZ Fiji international transfer</option>
                      <option value="Westpac Fiji International TT">Westpac Fiji international TT</option>
                      <option value="BSP Fiji International Wire">BSP Fiji international transfer</option>
                      <option value="Vodafone M-PAiSA International">M-PAiSA international transfer</option>
                      <option value="Stripe / International Credit Card">Stripe / international card</option>
                      <option value="PayPal / Payoneer">PayPal / Payoneer</option>
                      <option value="Foreign Currency Cash">Foreign currency cash</option>
                      <option value="Direct Bank Deposit">Bank deposit</option>
                    </>
                  ) : (
                    <>
                      <option value="Vodafone M-PAiSA">Vodafone M-PAiSA</option>
                      <option value="Digicel MyCash">Digicel MyCash</option>
                      <option value="Westpac Fiji Bank Transfer">Westpac Fiji bank transfer</option>
                      <option value="BSP Fiji Bank Transfer">BSP Fiji bank transfer</option>
                      <option value="ANZ Fiji Bank Transfer">ANZ Fiji bank transfer</option>
                      <option value="HFC Bank Transfer">HFC bank transfer</option>
                      <option value="Credit / Debit Card">Credit or debit card</option>
                      <option value="Cash / Cheque">Cash or cheque</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Payment date *
                </label>
                <TypedDateInput
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm num text-slate-900"
                />
              </div>
            </div>

            <AccountSelect data={data} businessId={document.businessId} method={paymentMethod} value={accountId} onChange={(v) => { setAccountPicked(true); setAccountId(v); }} label="Money went into" id="payment-account" />

            {/* Reference Number & Bank Notes */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Reference (optional)
              </label>
              <input
                type="text"
                value={referenceNotes}
                onChange={(e) => setReferenceNotes(e.target.value)}
                placeholder="e.g. TT ref ANZ-99824, M-PAiSA receipt 8812"
                className="w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm text-slate-900 placeholder-slate-500"
              />
            </div>

            {/* Auto-record in bookkeeping transactions checkbox. Simple mode always records it: one action, all records. */}
            {simple ? (
              <p className="text-sm text-slate-600" data-testid="simple-payment-note">Saving records the money, the receipt and your income in one step.</p>
            ) : (
            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
              <label className="flex items-center gap-2.5 cursor-pointer text-sm text-slate-800 select-none">
                <input
                  type="checkbox"
                  checked={autoLogTx}
                  onChange={(e) => setAutoLogTx(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600 focus:ring-sky-500 w-4 h-4"
                />
                <div>
                  <span className="font-medium text-slate-900 block">Add to bookkeeping</span>
                  <span className="text-sm text-slate-600 block">
                    Adds {formatMoney(isForeignCurrency ? fxResult.netReceivedHome : Math.max(0, foreignAmount - bankDeduction - withheld), homeCurrency)} to your income{withheld > 0 ? `, plus ${formatMoney(withheld, homeCurrency)} tax withheld` : ''}.
                  </span>
                </div>
              </label>
            </div>
            )}

            {/* Notes Section */}
            <div id="payment-modal-notes-section">
              <div className="flex items-center justify-between mb-1">
                <label 
                  htmlFor="payment-modal-notes-input" 
                  className="block text-sm font-medium text-slate-700"
                >
                  Notes (optional)
                </label>
                {notes && (
                  <button
                    type="button"
                    onClick={() => setNotes('')}
                    className="text-sm text-slate-600 hover:text-red-700 transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <textarea
                id="payment-modal-notes-input"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Received at Westpac Suva, TT slip filed"
                className="w-full bg-white border border-slate-300 rounded-lg py-2 px-3 text-sm text-slate-900 placeholder-slate-500 resize-none"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {[
                  'Payment cleared in full',
                  'Telegraphic transfer verified',
                  'Bank wire fee absorbed'
                ].map((tag, idx) => (
                  <button
                    key={tag}
                    id={`payment-note-preset-${idx}`}
                    type="button"
                    onClick={() => setNotes(prev => prev ? `${prev} • ${tag}` : tag)}
                    className="text-sm bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                  >
                    + {tag}
                  </button>
                ))}
              </div>
            </div>

            {/* Payment Record & Proof Attachments */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
              <PaymentAttachmentWidget
                attachments={attachments}
                onChange={setAttachments}
                title="Proof of payment"
                description="Attach an M-PAiSA SMS screenshot, transfer receipt, TT slip or deposit slip."
                allowCamera={true}
              />
            </div>

            {/* The summary and the buttons stay in view at the bottom while the form scrolls */}
            <div className="sticky -bottom-5 -mx-5 px-5 pb-5 pt-3 bg-white border-t border-slate-200 space-y-3">
            {/* What this payment does, said before saving */}
            <div role="status" className={`text-sm rounded-lg px-3 py-2 border space-y-1 ${overBalance ? 'bg-red-50 text-red-800 border-red-200' : isPartial ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-emerald-50 text-emerald-900 border-emerald-200'}`}>
              {overBalance ? (
                <p>{`That is more than the ${formatMoney(balanceDue, docCurrency)} still owed. Lower the amount.`}</p>
              ) : hasExtra ? (
                <div className="space-y-2" data-testid="extra-money">
                  <p className="font-medium">{`${formatMoney(overAmount, docCurrency)} more than the invoice. The invoice is paid in full and the extra gets its own ${simple ? 'money record' : 'Ledger line'}.`}</p>
                  <label className="block text-sm">What is the extra?
                    <select value={extraKind} onChange={e => setExtraKind(e.target.value as ExtraKind)} className="mt-1 w-full h-10 border border-slate-300 rounded-lg px-3 bg-white text-slate-900">
                      {EXTRA_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
                    </select>
                  </label>
                </div>
              ) : (
                <>
                  <p className="font-medium">{isPartial ? 'Part payment. ' : ''}{preview.summary} ({docCurrency})</p>
                  <p>{plain(preview.happens, simple)}</p>
                </>
              )}
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-2">
              <Button onClick={onClose}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={overBalance || !(foreignAmount > 0)}>
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> {isPartial ? 'Record part payment' : 'Record payment'}
              </Button>
            </div>
            </div>

          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
