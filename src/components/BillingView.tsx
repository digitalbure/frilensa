import { lineFromService, rateExVat, currencyNote } from '../lib/serviceModel';
import { packageDocLines } from '../lib/packages';
import { snapshotTerms, termsForSave } from '../lib/terms';
import { templateToDraft, templateFromQuote } from '../lib/quoteTemplates';
import { groupLines, filterCatalogue, KINDS, kindOf, recentFirst, recentItemIds } from '../lib/catalogue';
import React, { Fragment, useState, useEffect, useMemo, useRef } from 'react';
import { markOwnUndo } from '../lib/moneyUndo';
import { effectiveStatus, declineQuote, extendQuote } from '../lib/quoteStatus';
import ReceiptOtherIncome from './ReceiptOtherIncome';
import { takePendingDialog } from '../lib/returnTo';
import { trackAction } from '../lib/analytics';
import { allowFeature } from '../lib/billingClient';
import { allowAnother } from '../lib/billingClient';
import { motion, AnimatePresence } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { 
  Banknote, FileText, Plus, Search, Filter, Calendar, DollarSign, ArrowRight, Check,
  Trash2, X, Share2, Printer, CheckCircle2, RefreshCw, Layers, Sparkles, AlertCircle,
  Waves, Briefcase, Building2, ShieldCheck, Clock, ChevronDown, ChevronUp, Play, Pause,
  TrendingUp, Send, Copy, FileCheck, Sliders, CalendarClock, ArrowUpRight, Globe, QrCode, ExternalLink, Zap,
  Ban, AlertTriangle, Edit3, MessageSquare, ToggleLeft, ToggleRight, RotateCcw, Calculator, Download, Mail, Paperclip, Bell,
  MoreHorizontal,
} from 'lucide-react';
import { CRMData, CRMDocument, Client, ProductService, DocumentItem, Business, RecurringInvoice, TaxConfig, FeeConfig, AppliedChargeItem, PlanTier, Transaction, PaymentAttachment } from '../types';
import DateInput from './DateInput';
import LineItemEditForm from './LineItemEditForm';
import DiscountRoundingCard, { type DiscountDraft, type RoundingRule } from './DiscountRoundingCard';
import { cents, cleanDiscount, beforeTaxDiscount, afterTaxDiscount, roundingFor } from '../lib/documentAdjustments';
import OnlineDocumentModal from './OnlineDocumentModal';
import SubscriptionPaywallModal from './SubscriptionPaywallModal';
import { suggestDocumentNumber as suggestNextDocumentNumber } from '../lib/documentNumbers';
import { documentPublicUrl, generateShareToken } from '../lib/documentLinks';
import { paymentSavedMessage } from '../lib/paymentMessage';
import { paymentsOf } from '../lib/documentPayments';
import { applyConfirmedPayment, addReceiptForInvoice, applyPartialPayment } from '../lib/payments';
import { withPaymentTotals } from '../lib/documentPayments';
import { runDueRetainers, generateRetainerNow, retainerVatRate, todayIn } from '../lib/retainers';
import { lineTotals, isReimbursement, reimbursementLines, linkBilledExpenses, recalcDocumentTotals, chargeLabel, taxStateForDoc, totalChangeMessage } from '../lib/invoiceTotals';
import { openOwnFile } from '../lib/files';
import { docHomeTotal } from '../lib/currencies';
import RecordPaymentModal from './RecordPaymentModal';
import SplitDepositModal from './SplitDepositModal';
import InvoicePaymentsModal from './InvoicePaymentsModal';
import ExchangeRateCalculatorModal from './ExchangeRateCalculatorModal';
import PdfExportModal from './PdfExportModal';
import EmailDocumentModal from './EmailDocumentModal';
import ReminderModal from './ReminderModal';
import { owedInvoices } from '../lib/chase';
import PaymentAttachmentWidget from './PaymentAttachmentWidget';
import { downloadDocumentPdf, numberLabel } from '../lib/pdfGenerator';
import { docVatCode, conditionVatCode, isVatCode, suggestCode, docCodeChangeEntries, LOCAL_SALE_HINT, VAT_CODE_LABEL, VAT_CODE_HINT, MISSED_LABEL, MISSED_HINT, markVatMissed, type VatCode } from '../lib/vatCodes';
import { vatCodeChangeRefusal } from '../lib/vatFilings';
import { SUPPORTED_CURRENCIES, getCurrencyConfig, convertCurrency, orderedCurrencies } from '../lib/currencies';
import { priceFor, partsLabel } from '../lib/rateConditions';
import { documentDefaults, paymentTermsDays } from '../lib/documentTerms';
import { depositFor as depositRuleFor } from '../lib/bookings';
import { tradingAsLine } from '../lib/businessName';
import DocAdjustmentRows from './DocAdjustmentRows';
import { showToast } from '../lib/toast';
import { saveDraft, loadDraft, clearDraft } from '../lib/formDraft';
import { auth } from '../lib/firebase';
import { restoreDocument, describeDocument } from '../lib/undoDelete';
import { pageOf, PAGE_SIZE } from '../lib/paging';
import ShowMore from './ShowMore';
import { appConfirm, appAlert, appPrompt } from '../lib/appConfirm';
import Card from './ui/Card';
import Button from './ui/Button';
import EmptyState from './ui/EmptyState';
import StatusBadge, { statusLabel, type StatusKey } from './ui/StatusBadge';
import PageHeader from './ui/PageHeader';
import { formatAmount, formatMoney, formatDate, relativeDue } from '../lib/format';
import { PACK_CURRENCY, PACK_VAT_RATE } from '../lib/countryPack';


interface BillingViewProps {
  data: CRMData;
  onUpdateData: (newData: CRMData) => void;
  selectedDocId?: string | null;
  onClearSelectedDocId?: () => void;
}

export default function BillingView({ data, onUpdateData, selectedDocId, onClearSelectedDocId }: BillingViewProps) {
  const [depositFor, setDepositFor] = useState<string | null>(null);
  // The latest data, so an Undo a few seconds later restores on top of anything that changed since.
  const dataRef = useRef(data);
  const [shownDocs, setShownDocs] = useState(PAGE_SIZE);
  dataRef.current = data;
  // Navigation & Filtering
  const [billingSubTab, setBillingSubTab] = useState<'documents' | 'retainers'>('documents');
  const [filterType, setFilterType] = useState<'all' | 'quote' | 'invoice' | 'receipt' | 'credit_note'>('all');
  const [extendTo, setExtendTo] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'draft' | 'sent' | 'partial' | 'paid' | 'overdue' | 'cancelled' | 'expired'>(() => { try { const v = sessionStorage.getItem('frilensa.billingFilter'); if (v === 'expired') { sessionStorage.removeItem('frilensa.billingFilter'); return 'expired'; } } catch { /* ignore */ } return 'all'; });
  const [searchQuery, setSearchQuery] = useState('');
  const [openStatusMenuDocId, setOpenStatusMenuDocId] = useState<string | null>(null);

  // Retainers subtab filtering & search
  const [retainerFilterStatus, setRetainerFilterStatus] = useState<'all' | 'active' | 'paused'>('all');
  const [retainerSearch, setRetainerSearch] = useState('');
  const [expandedRetainerId, setExpandedRetainerId] = useState<string | null>(null);

  // Recurring Retainer Editor State
  const [showRetainerEditor, setShowRetainerEditor] = useState(false);
  const [editingRetainer, setEditingRetainer] = useState<RecurringInvoice | null>(null);
  const [retClientId, setRetClientId] = useState('');
  const [retBusinessId, setRetBusinessId] = useState(data.activeBusinessId);
  const [retProjectId, setRetProjectId] = useState('');
  const [retProjectName, setRetProjectName] = useState('');
  const [retInterval, setRetInterval] = useState<'monthly' | 'quarterly' | 'bi-weekly' | 'annual'>('monthly');
  const [retBillingDay, setRetBillingDay] = useState(1);
  const [retPaymentTermsDays, setRetPaymentTermsDays] = useState(14);
  const [retAutoSendMode, setRetAutoSendMode] = useState<'draft' | 'sent'>('sent');
  const [retAutoGenerate, setRetAutoGenerate] = useState(true);
  const [retNotes, setRetNotes] = useState('Monthly retainer for ongoing consulting and maintenance.');
  const [retStartDate, setRetStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [retEndDate, setRetEndDate] = useState('');
  const [retStatus, setRetStatus] = useState<'active' | 'paused'>('active');
  const [retItems, setRetItems] = useState<DocumentItem[]>([]);
  const [autoGenNotification, setAutoGenNotification] = useState<string | null>(null);

  // Retainer item builder inputs
  const [retSelectedCatalogItemId, setRetSelectedCatalogItemId] = useState('');
  const [retItemName, setRetItemName] = useState('');
  const [retItemQty, setRetItemQty] = useState(1);
  const [retItemRate, setRetItemRate] = useState(0);

  // Document Creator/Editor modal state
  const [showEditor, setShowEditor] = useState(false);
  const [editingDoc, setEditingDoc] = useState<CRMDocument | null>(null);
  // The stored copy of the document being edited: changes made while the editor is open ("VAT was missed") live here, not in the copy loaded when it opened.
  const liveEditingDoc = editingDoc ? data.documents.find(d => d.id === editingDoc.id) || editingDoc : null;

  // Document Cancellation Modal state
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [docToCancel, setDocToCancel] = useState<CRMDocument | null>(null);
  const [cancelReason, setCancelReason] = useState('Client cancelled the order');
  const [cancelNotes, setCancelNotes] = useState('');
  const [generateCreditNote, setGenerateCreditNote] = useState(true);

  // Toast / Share status feedback
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [sheetMenu, setSheetMenu] = useState(false);

  // Document Viewer modal state
  const [selectedDoc, setSelectedDoc] = useState<CRMDocument | null>(null);
  const [showOnlineDocModal, setShowOnlineDocModal] = useState(false);
  const [showPaywallModal, setShowPaywallModal] = useState(false);
  const [paywallReason, setPaywallReason] = useState<string | undefined>(undefined);

  // Creator Form States
  const [docType, setDocType] = useState<'quote' | 'invoice' | 'receipt' | 'credit_note'>('invoice');
  const [docNumber, setDocNumber] = useState('');
  const [clientId, setClientId] = useState('');
  const [docProjectId, setDocProjectId] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().split('T')[0]);
  const [dueDate, setDueDate] = useState(new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
  const [items, setItems] = useState<DocumentItem[]>([]);
  // Line being edited in place (quote/invoice editor and retainer editor), and the line as typed so far.
  // Totals use the draft so they update while typing; saving the document keeps it.
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  // Discount and rounding on the quote or invoice being edited
  const NO_DISCOUNT: DiscountDraft = { type: 'percent', value: '', timing: 'before_tax', label: '' };
  const [discountDraft, setDiscountDraft] = useState<DiscountDraft>(NO_DISCOUNT);
  const [roundingRule, setRoundingRule] = useState<RoundingRule | null>(null);
  const [draftLine, setDraftLine] = useState<DocumentItem | null>(null);
  const stopEditingLine = () => { setEditingLineId(null); setDraftLine(null); };
  const withDraft = (list: DocumentItem[]) => draftLine && editingLineId === draftLine.id
    ? list.map(it => it.id === draftLine.id ? draftLine : it)
    : list;
  const liveItems = useMemo(() => withDraft(items), [items, draftLine, editingLineId]);
  // VAT codes on an issued document: read-only in a VAT period marked filed (or before 2026); never able to add or remove VAT on a total the client already has.
  const issuedEditing = !!editingDoc && editingDoc.status !== 'draft';
  const codeRefusal = editingDoc ? vatCodeChangeRefusal(data, editingDoc) : null;
  const codeLocked = !!codeRefusal;
  // Opening, closing or switching a document or retainer ends any line edit.
  useEffect(() => { stopEditingLine(); }, [showEditor, showRetainerEditor, editingDoc, editingRetainer]);
  const [showExpensePicker, setShowExpensePicker] = useState(false);
  const [pickedExpenseIds, setPickedExpenseIds] = useState<string[]>([]);
  const [expenseMarkup, setExpenseMarkup] = useState(0);
  const [expenseChargeVat, setExpenseChargeVat] = useState(false);
  const [notes, setNotes] = useState('Vinaka vakalevu for your business!');
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [docStatus, setDocStatus] = useState<'draft' | 'sent' | 'paid' | 'cancelled' | 'accepted'>('draft');

  // Tax Component ON / OFF Toggle
  const [isTaxExempt, setIsTaxExempt] = useState(false);
  const [exemptCode, setExemptCode] = useState<VatCode | ''>(''); // which code applies while tax is off; '' = not chosen yet (no default for a local sale)
  const [perLineVat, setPerLineVat] = useState(false); // "Different VAT per line": each line may carry its own code, the document's code is the default

  // New Item Temporary Input in Document Builder
  const [selectedCatalogItemId, setSelectedCatalogItemId] = useState('');
  // Rate condition for the catalogue item being added (e.g. international production), and whether
  // to add its parts (gear, labour) as separate lines.
  const [itemConditionId, setItemConditionId] = useState('');
  const [itemSplit, setItemSplit] = useState(false);
  const [itemConditionNote, setItemConditionNote] = useState<string | null>(null);
  const [itemQty, setItemQty] = useState(1);
  const [itemRate, setItemRate] = useState(0);
  const [customItemName, setCustomItemName] = useState('');

  // Dynamic Taxes and Fees selection in Document Creator
  const [selectedTaxIds, setSelectedTaxIds] = useState<string[]>([]);
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([]);
  const [showTaxFeeDetails, setShowTaxFeeDetails] = useState(true);

  // Multi-Currency States
  const [docCurrency, setDocCurrency] = useState<string>(data.userProfile.defaultCurrency || PACK_CURRENCY);
  const [retCurrency, setRetCurrency] = useState<string>(data.userProfile.defaultCurrency || PACK_CURRENCY);
  const [paymentModalDoc, setPaymentModalDoc] = useState<CRMDocument | null>(null);
  // Back from a session that ended: open the payment window the person was in.
  useEffect(() => {
    const d = takePendingDialog('payments:') || takePendingDialog('record:');
    if (!d) return;
    const [kind, id] = d.split(':');
    const doc = (data.documents || []).find(x => x.id === id);
    if (!doc) return;
    if (kind === 'payments') setManagePaymentsId(id); else setPaymentModalDoc(doc);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [managePaymentsId, setManagePaymentsId] = useState<string | null>(null);
  const [pdfModalDoc, setPdfModalDoc] = useState<CRMDocument | null>(null);
  const [emailModalDoc, setEmailModalDoc] = useState<CRMDocument | null>(null);
  const [reminderDocId, setReminderDocId] = useState<string | null>(null);
  const [showFxCalculator, setShowFxCalculator] = useState<boolean>(false);

  const activeBusiness = data.businesses.find(b => b.id === data.activeBusinessId) || data.businesses[0];
  const docBusiness = selectedDoc ? (data.businesses.find(b => b.id === selectedDoc.businessId) || activeBusiness) : null;

  // Intercept selection from Dashboard quick links
  useEffect(() => {
    if (selectedDocId) {
      if (selectedDocId === 'NEW_QUOTE') {
        handleNewDocument('quote');
      } else if (selectedDocId === 'NEW_INVOICE') {
        handleNewDocument('invoice');
      } else if (selectedDocId === 'NEW_RECEIPT') {
        handleNewDocument('receipt');
      } else if (selectedDocId === 'NEW_RETAINER') {
        setBillingSubTab('retainers');
        handleNewRetainer();
      } else if (selectedDocId === 'VIEW_RETAINERS') {
        setBillingSubTab('retainers');
      } else if (selectedDocId === 'FX_CALCULATOR' || selectedDocId === 'EXCHANGE_CALCULATOR') {
        setShowFxCalculator(true);
      } else if (selectedDocId.startsWith('NEW_INVOICE_FOR_PROJECT_')) {
        // Checked before NEW_INVOICE_FOR_, which would otherwise read the project id as a client id.
        const targetProjId = selectedDocId.replace('NEW_INVOICE_FOR_PROJECT_', '');
        const proj = (data.projects || []).find(p => p.id === targetProjId);
        if (proj) {
          handleNewDocument('invoice', proj.clientId || '', proj.id);
        }
      } else if (selectedDocId.startsWith('NEW_INVOICE_FOR_')) {
        const targetClientId = selectedDocId.replace('NEW_INVOICE_FOR_', '');
        handleNewDocument('invoice', targetClientId);
      } else if (selectedDocId.startsWith('NEW_QUOTE_FOR_PROJECT_')) {
        const targetProjId = selectedDocId.replace('NEW_QUOTE_FOR_PROJECT_', '');
        const proj = (data.projects || []).find(p => p.id === targetProjId);
        if (proj) {
          handleNewDocument('quote', proj.clientId || '', proj.id);
        }
      } else {
        // Find existing document
        const doc = data.documents.find(d => d.id === selectedDocId);
        if (doc) {
          setSelectedDoc(doc);
        }
      }
      // Clear parent trigger state
      onClearSelectedDocId?.();
    }
  }, [selectedDocId]);

  // Handle document auto-number helper
  const suggestDocumentNumber = (type: 'quote' | 'invoice' | 'receipt', targetBusinessId?: string) =>
    suggestNextDocumentNumber(data, type, targetBusinessId || activeBusiness?.id);

  // Quote templates: start a new quote from a saved one, or save the quote being written as a template (they live on the business).
  const quoteTemplates = activeBusiness?.quoteTemplates || [];
  const applyTemplate = (tplId: string) => {
    const tpl = quoteTemplates.find(t => t.id === tplId);
    if (!tpl || !activeBusiness) return;
    const d = templateToDraft(tpl, data.services, activeBusiness, new Date().toISOString().split('T')[0], { vatRate: data.userProfile.defaultVatRate ?? PACK_VAT_RATE, baseCurrency: data.userProfile.defaultCurrency || PACK_CURRENCY, idPrefix: `item-${Date.now()}` });
    setItems(d.items);
    setNotes(d.notes);
    setDueDate(d.dueDate);
    if (d.currency) setDocCurrency(d.currency);
    showToast(`Started from "${tpl.name}".${d.warnings.length ? ' ' + d.warnings.join(' ') : ''}`);
  };
  const saveAsTemplate = async () => {
    if (!activeBusiness || !items.length) return;
    const name = await appPrompt('Name this template. It keeps the lines, notes and how long the quote is valid, so you can start a new quote from it.', { title: 'Save as template', label: 'Template name', confirmLabel: 'Save template', required: true });
    if (!name?.trim()) return;
    const days = Math.max(1, Math.round((new Date(dueDate).getTime() - new Date(issueDate).getTime()) / 86400000)) || undefined;
    const tpl = templateFromQuote(name, `tpl-${Date.now()}`, items, { currency: docCurrency, validDays: days, notes }, data.services);
    onUpdateData({ ...data, businesses: data.businesses.map(b => b.id === activeBusiness.id ? { ...b, quoteTemplates: [...(b.quoteTemplates || []), tpl] } : b) });
    showToast(`Saved the template "${tpl.name}".`);
  };
  const deleteTemplate = async (tplId: string) => {
    const tpl = quoteTemplates.find(t => t.id === tplId);
    if (!tpl || !activeBusiness) return;
    if (!(await appConfirm(`Delete the template "${tpl.name}"? Quotes already made from it are not changed.`, { confirmLabel: 'Delete template', title: 'Delete template' }))) return;
    onUpdateData({ ...data, businesses: data.businesses.map(b => b.id === activeBusiness.id ? { ...b, quoteTemplates: (b.quoteTemplates || []).filter(t => t.id !== tplId) } : b) });
  };

  const handleNewDocument = (type: 'quote' | 'invoice' | 'receipt' | 'credit_note', forcedClientId: string = '', forcedProjectId: string = '') => {
    setEditingDoc(null);
    setDiscountDraft(NO_DISCOUNT);
    setRoundingRule(null);
    setShowExpensePicker(false);
    setPickedExpenseIds([]);
    setExpenseMarkup(0);
    setExpenseChargeVat(false);
    setDocType(type);
    setDocNumber(suggestDocumentNumber(type === 'credit_note' ? 'invoice' : type).replace(/^INV-|^QT-|^REC-/, type === 'credit_note' ? 'CN-' : '$&'));
    const targetClientId = forcedClientId || (data.clients[0]?.id || '');
    setClientId(targetClientId);
    setDocProjectId(forcedProjectId);
    
    // Resolve currency from project or client or fallback to home currency
    const clientObj = data.clients.find(c => c.id === targetClientId);
    const projObj = data.projects?.find(p => p.id === forcedProjectId);
    setDocCurrency(projObj?.currency || clientObj?.currency || data.userProfile.defaultCurrency || PACK_CURRENCY);

    const today = new Date().toISOString().split('T')[0];
    const defaults = documentDefaults(activeBusiness, type === 'quote' ? 'quote' : 'invoice', today);
    setIssueDate(today);
    setDueDate(defaults.dueDate);
    setItems([]);
    setNotes(
      type === 'receipt' ? 'Payment received. Vinaka vakalevu.' :
      type === 'credit_note' ? 'Credit note against the original invoice.' :
      defaults.notes
    );
    setPaymentMethod('Bank Transfer');
    setDocStatus(type === 'receipt' || type === 'credit_note' ? 'paid' : 'draft');
    setIsTaxExempt(data.userProfile.enableTax === false);
    setExemptCode('');
    setPerLineVat(false);
    
    // Reset item picker
    setSelectedCatalogItemId('');
    setItemQty(1);
    setItemRate(0);
    setCustomItemName('');

    // Pre-select active default platform & business taxes
    const defaultTaxIds = [
      ...(data.platformTaxes || []).filter(t => t.isActive && t.isDefault).map(t => t.id),
      ...(data.businessTaxes || []).filter(t => t.isActive && t.isDefault && (!t.businessId || t.businessId === data.activeBusinessId)).map(t => t.id)
    ];
    setSelectedTaxIds(defaultTaxIds.length > 0 ? defaultTaxIds : ['ptax-1']);

    // Pre-select active default platform & business fees
    const defaultFeeIds = [
      ...(data.platformFees || []).filter(f => f.isActive && f.isDefault).map(f => f.id),
      ...(data.businessFees || []).filter(f => f.isActive && f.isDefault && (!f.businessId || f.businessId === data.activeBusinessId)).map(f => f.id)
    ];
    setSelectedFeeIds(defaultFeeIds);

    // Anything typed into a new document before a sign-out or a closed tab comes back (only when no client was forced by a link).
    const saved = forcedClientId || forcedProjectId ? null : loadDraft<any>(auth.currentUser?.uid, `doc-new-${type}`);
    if (saved && Array.isArray(saved.items) && saved.items.length) {
      if (saved.clientId && data.clients.some(c => c.id === saved.clientId)) setClientId(saved.clientId);
      setItems(saved.items);
      if (typeof saved.notes === 'string') setNotes(saved.notes);
      if (saved.issueDate) setIssueDate(saved.issueDate);
      if (saved.dueDate) setDueDate(saved.dueDate);
      if (saved.docCurrency) setDocCurrency(saved.docCurrency);
      showToast('Restored what you were typing.');
    }

    setShowEditor(true);
  };

  // Keep a new document's lines and details on this device while it is open, so a sign-out doesn't lose them.
  useEffect(() => {
    if (!showEditor || editingDoc) return;
    const uid = auth.currentUser?.uid;
    if (!items.length) return;
    saveDraft(uid, `doc-new-${docType}`, { items, clientId, notes, issueDate, dueDate, docCurrency });
  }, [showEditor, editingDoc, docType, items, clientId, notes, issueDate, dueDate, docCurrency]);

  // Populate editor with existing document (Full Document Editing)
  const handleEditDocument = (doc: CRMDocument) => {
    setEditingDoc(doc);
    setShowExpensePicker(false);
    setPickedExpenseIds([]);
    setExpenseMarkup(0);
    setExpenseChargeVat(false);
    setDocType(doc.type);
    setDocNumber(doc.documentNumber);
    setClientId(doc.clientId);
    setDocProjectId(doc.projectId || '');
    
    // Resolve project/client currency if doc doesn't have one explicitly set
    const linkedProj = doc.projectId ? (data.projects || []).find(p => p.id === doc.projectId) : undefined;
    const linkedClient = doc.clientId ? data.clients.find(c => c.id === doc.clientId) : undefined;
    const resolvedCur = doc.currency || linkedProj?.currency || linkedClient?.currency || data.userProfile.defaultCurrency || PACK_CURRENCY;
    setDocCurrency(resolvedCur);
    setIssueDate(doc.issueDate);
    setDueDate(doc.dueDate || '');
    setItems(doc.items.map(it => ({ ...it })));
    setDiscountDraft(doc.discount
      ? { type: doc.discount.type, value: String(doc.discount.value), timing: doc.discount.timing, label: doc.discount.label || '' }
      : NO_DISCOUNT);
    // Older rounding without a rule is kept as a fixed total.
    setRoundingRule(doc.roundingRule || (doc.roundingAdjustment ? { mode: 'target', target: doc.total } : null));
    setNotes(doc.notes || '');
    setPaymentMethod(doc.paymentMethod || 'Bank Transfer');
    setDocStatus(doc.status);
    const taxState = taxStateForDoc(doc, data.userProfile.enableTax !== false);
    setIsTaxExempt(taxState.exempt);
    // A document made with tax off and no code stays uncoded: opening and saving it must not pick Exempt for the owner.
    setExemptCode(isVatCode(doc.vatCode) && doc.vatCode !== 'standard' ? doc.vatCode : '');
    setPerLineVat(doc.items.some(it => !!it.vatCode));
    setSelectedTaxIds(taxState.taxIds.length ? taxState.taxIds : ['ptax-1']);

    if (doc.appliedFees && doc.appliedFees.length > 0) {
      setSelectedFeeIds(doc.appliedFees.map(f => f.id));
    } else {
      setSelectedFeeIds([]);
    }
    
    setSelectedDoc(null);
    setShowEditor(true);
  };

  // Inline updater for existing items
  const handleUpdateItemLine = (lineId: string, field: 'name' | 'quantity' | 'rate', value: any) => {
    setItems(items.map(it => {
      if (it.id === lineId) {
        const updated = { ...it, [field]: value };
        const q = field === 'quantity' ? Math.max(0, Number(value) || 0) : it.quantity;
        const r = field === 'rate' ? Math.max(0, Number(value) || 0) : it.rate;
        updated.total = q * r;
        return updated;
      }
      return it;
    }));
  };

  // Convert Quote -> Invoice or Invoice -> Receipt
  const handleQuickConvert = (doc: CRMDocument) => {
    if (doc.type === 'quote') {
      // Convert to a draft invoice with its own number and "view online" link, the business's
      // payment terms, and none of the quote's acceptance or payment history.
      const today = new Date().toISOString().split('T')[0];
      const business = data.businesses.find(b => b.id === doc.businessId) || activeBusiness;
      const defaults = documentDefaults(business, 'invoice', today);
      const now = new Date().toISOString();
      // Deposits already invoiced for this quote come off the final invoice.
      const deposits = data.documents.filter(d => d.type === 'invoice' && d.isDeposit && d.sourceQuoteId === doc.id && d.status !== 'cancelled');
      const finalItems = [...doc.items, ...deposits.map((dep, i) => ({
        id: `item-less-deposit-${Date.now()}-${i}`, name: `Less deposit (invoice #${dep.documentNumber})`, description: '',
        quantity: 1, rate: -dep.subtotal, total: -dep.subtotal
      }))];
      const finalTotals = deposits.length
        ? recalcDocumentTotals(doc, finalItems, data.userProfile.enableTax === false, { keepAdjustments: true })
        : { items: doc.items, subtotal: doc.subtotal, vatRate: doc.vatRate, vatAmount: doc.vatAmount, appliedTaxes: doc.appliedTaxes, appliedFees: doc.appliedFees, taxTotal: doc.taxTotal, feeTotal: doc.feeTotal, discount: doc.discount, roundingAdjustment: doc.roundingAdjustment, roundingRule: doc.roundingRule, total: doc.total };
      const newInv: CRMDocument = {
        ...(snapshotTerms(data.businesses.find(b => b.id === doc.businessId), 'invoice', finalItems, undefined) ? { terms: snapshotTerms(data.businesses.find(b => b.id === doc.businessId), 'invoice', finalItems, undefined) } : {}),
        isTaxExempt: doc.isTaxExempt,
        ...(doc.vatCode ? { vatCode: doc.vatCode } : {}),
        id: `doc-${Date.now()}`,
        type: 'invoice',
        documentNumber: suggestDocumentNumber('invoice', doc.businessId),
        businessId: doc.businessId,
        clientId: doc.clientId,
        projectId: doc.projectId,
        currency: doc.currency,
        issueDate: today,
        dueDate: defaults.dueDate,
        ...finalTotals,
        status: 'draft',
        notes: `${defaults.notes}\nFor quote #${doc.documentNumber}.${deposits.length ? ` Less the deposit${deposits.length > 1 ? 's' : ''} already invoiced.` : ''}`,
        paymentMethod: doc.paymentMethod,
        industrySector: doc.industrySector,
        jobRefLabel: doc.jobRefLabel, jobRefValue: doc.jobRefValue,
        secondaryRefLabel: doc.secondaryRefLabel, secondaryRefValue: doc.secondaryRefValue,
        customJobFields: doc.customJobFields,
        sourceQuoteId: doc.id,
        shareToken: generateShareToken(),
        updatedAt: now
      };
      Object.keys(newInv).forEach(k => (newInv as any)[k] === undefined && delete (newInv as any)[k]);

      onUpdateData({
        ...data,
        // The quote and the invoice point at each other (the invoice has sourceQuoteId).
        documents: [newInv, ...data.documents.map(d => d.id === doc.id ? { ...d, convertedToInvoiceId: d.convertedToInvoiceId || newInv.id, status: d.status === 'draft' ? d.status : (d.status === 'sent' ? d.status : 'accepted' as const), updatedAt: now } : d)]
      });
      setSelectedDoc(newInv);
    } else if (doc.type === 'invoice') {
      // An unpaid invoice is paid by recording the payment (which also issues the receipt).
      if (doc.status !== 'paid') {
        setPaymentModalDoc(doc);
        return;
      }
      // Already paid: make (or open) its receipt (shared builder: own number, own share link, linked to this invoice)
      const { data: next, receipt } = addReceiptForInvoice(data, doc.id, { paymentMethod: doc.paymentMethod });
      onUpdateData(next);
      if (receipt) setSelectedDoc(receipt);
    }
  };

  // A deposit invoice for a quote, from the business's (or services') deposit rules.
  const depositAmount = (quote: CRMDocument) => {
    const business = data.businesses.find(b => b.id === quote.businessId) || activeBusiness;
    return quote.type === 'quote' ? depositRuleFor(business?.booking, quote.items) : null;
  };
  const handleCreateDepositInvoice = (quote: CRMDocument) => {
    const deposit = depositAmount(quote);
    if (!deposit) return;
    const business = data.businesses.find(b => b.id === quote.businessId) || activeBusiness;
    const today = new Date().toISOString().split('T')[0];
    const defaults = documentDefaults(business, 'invoice', today);
    const pct = quote.subtotal > 0 ? Math.round(deposit / quote.subtotal * 1000) / 10 : 0;
    const items = [{ id: `item-deposit-${Date.now()}`, name: `Deposit for quote #${quote.documentNumber}`, description: `${pct}% of ${quote.currency || data.userProfile.defaultCurrency || PACK_CURRENCY} ${quote.subtotal.toFixed(2)} before VAT`, quantity: 1, rate: deposit, total: deposit }];
    const totals = recalcDocumentTotals({ ...quote, appliedFees: undefined }, items, data.userProfile.enableTax === false);
    const inv: CRMDocument = {
      id: `doc-${Date.now()}`,
      type: 'invoice',
      documentNumber: suggestDocumentNumber('invoice', quote.businessId),
      businessId: quote.businessId,
      clientId: quote.clientId,
      projectId: quote.projectId,
      currency: quote.currency,
      issueDate: today,
      dueDate: defaults.dueDate,
      ...totals,
      isTaxExempt: quote.isTaxExempt,
      ...(quote.vatCode ? { vatCode: quote.vatCode } : {}),
      status: 'draft',
      notes: `Deposit to confirm the booking in quote #${quote.documentNumber}. The rest is invoiced later.`,
      sourceQuoteId: quote.id,
      isDeposit: true,
      shareToken: generateShareToken(),
      updatedAt: new Date().toISOString()
    };
    Object.keys(inv).forEach(k => (inv as any)[k] === undefined && delete (inv as any)[k]);
    onUpdateData({ ...data, documents: [inv, ...data.documents] });
    setSelectedDoc(inv);
    setShareToast(`Deposit invoice ${inv.documentNumber} created as a draft. Send it so the client can pay with Pay now.`);
    setTimeout(() => setShareToast(null), 5000);
  };

  // Status choices by type: a quote is draft, sent or accepted (never paid); an invoice follows its payments.
  const statusOptionsFor = (type: CRMDocument['type']): ReadonlyArray<'draft' | 'sent' | 'partial' | 'paid' | 'accepted' | 'declined'> =>
    type === 'quote' ? ['draft', 'sent', 'accepted', 'declined'] : ['draft', 'sent', 'partial', 'paid'];

  // Direct Document Status Quick Change & Toggle
  const handleDirectStatusChange = (
    doc: CRMDocument, 
    newStatus: 'draft' | 'sent' | 'partial' | 'paid' | 'cancelled' | 'accepted' | 'declined',
    customPartialAmount?: number
  ) => {
    if (newStatus === 'declined' && doc.type === 'quote') {
      void appPrompt(`Why did the client decline quote ${doc.documentNumber}? (optional)`, { title: 'Mark quote declined', label: 'Reason', confirmLabel: 'Mark declined' }).then(reason => {
        if (reason === null) return;
        const updated = declineQuote(doc, reason);
        onUpdateData({ ...data, documents: data.documents.map(d => d.id === doc.id ? updated : d) });
        if (selectedDoc && selectedDoc.id === doc.id) setSelectedDoc(updated);
        setShareToast('Quote marked declined.');
        setTimeout(() => setShareToast(null), 3000);
      });
      return;
    }
    if (newStatus === 'cancelled') {
      handleOpenCancelModal(doc);
      return;
    }
    // Money only sits on invoices: a quote is never paid. Convert it to an invoice first.
    if (doc.type === 'quote' && (newStatus === 'paid' || newStatus === 'partial')) {
      void appConfirm(`A quote can’t be paid, because money only sits on invoices. Convert quote ${doc.documentNumber} to an invoice now? You can then record the payment on the invoice.`, { title: 'Convert to invoice?', confirmLabel: 'Convert to invoice', cancelLabel: 'Not now', danger: false })
        .then(ok => { if (ok) handleQuickConvert(doc); });
      return;
    }
    // An invoice with payments recorded stays partial or paid; it can't be set back to draft or sent.
    if (doc.type === 'invoice' && (newStatus === 'draft' || newStatus === 'sent') && (doc.payments?.length || 0) > 0) {
      setShareToast('This invoice has payments recorded, so its status follows them. It can’t be set back to ' + newStatus + '.');
      setTimeout(() => setShareToast(null), 4500);
      return;
    }
    if (newStatus === 'partial') {
      if (customPartialAmount !== undefined) {
        handleSavePartialPayment(
          doc.id,
          customPartialAmount,
          doc.paymentMethod || 'Vodafone M-PAiSA',
          new Date().toISOString().split('T')[0],
          'Part payment'
        );
      } else {
        setPaymentModalDoc(doc);
      }
      return;
    }
    if (newStatus === 'paid' && doc.type === 'invoice' && doc.status !== 'paid') {
      // Record the payment properly: ledger entry and receipt.
      setPaymentModalDoc(doc);
      return;
    }
    const todayDate = new Date().toISOString().split('T')[0];
    const updated: CRMDocument = {
      ...doc,
      status: newStatus,
      paymentDate: newStatus === 'paid' ? (doc.paymentDate || todayDate) : (newStatus === 'draft' ? undefined : doc.paymentDate),
      paidAmountForeign: newStatus === 'paid' ? doc.total : (newStatus === 'draft' ? undefined : doc.paidAmountForeign),
      partiallyPaidAmount: newStatus === 'paid' ? undefined : (newStatus === 'draft' ? undefined : doc.partiallyPaidAmount),
      updatedAt: new Date().toISOString()
    };
    const updatedDocs = data.documents.map(d => d.id === doc.id ? updated : d);
    onUpdateData({
      ...data,
      documents: updatedDocs
    });
    if (selectedDoc && selectedDoc.id === doc.id) {
      setSelectedDoc(updated);
    }
    setShareToast(`Status changed to ${newStatus.toUpperCase()}`);
    setTimeout(() => setShareToast(null), 3000);
  };

  // Record & Save Partial Payment
  const handleSavePartialPayment = (
    docId: string,
    partialAmount: number,
    pmMethod: string,
    pmDate: string,
    notes: string,
    attachments?: PaymentAttachment[]
  ) => {
    const target = data.documents.find(d => d.id === docId);
    if (!target) return;

    const next = applyPartialPayment(data, docId, {
      amountSoFar: partialAmount, paymentMethod: pmMethod, paymentDate: pmDate, notes, makeReceipt: true,
      paymentAttachments: attachments !== undefined ? attachments : target.paymentAttachments
    });
    onUpdateData(next);
    const updated = next.documents.find(d => d.id === docId)!;
    if (selectedDoc && selectedDoc.id === docId) {
      setSelectedDoc(updated);
    }
    setShareToast(`Part payment of ${target.currency || data.userProfile.defaultCurrency || PACK_CURRENCY} $${partialAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })} recorded on #${target.documentNumber}`);
    setTimeout(() => setShareToast(null), 4000);
  };

  // Open Invoice Cancellation Workflow Modal
  const handleOpenCancelModal = (doc: CRMDocument) => {
    setDocToCancel(doc);
    setCancelReason('Client cancelled the order');
    setCancelNotes('');
    setGenerateCreditNote(true);
    setShowCancelModal(true);
  };

  // Confirm Invoice Cancellation & Generate Credit Note
  const handleConfirmCancelInvoice = () => {
    if (!docToCancel) return;

    const todayStr = new Date().toISOString().split('T')[0];
    // Next number in this business's credit note series (CN-YYYY-1000, 1001, …).
    const lastCreditNote = Math.max(999, ...data.documents
      .filter(d => d.type === 'credit_note' && d.businessId === docToCancel.businessId)
      .map(d => parseInt(String(d.documentNumber).split('-').pop() || '', 10))
      .filter(n => !isNaN(n)));
    const creditNoteNum = generateCreditNote
      ? `CN-${new Date().getFullYear()}-${lastCreditNote + 1}`
      : undefined;

    const updatedCancelledDoc: CRMDocument = {
      ...docToCancel,
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
      cancellationReason: cancelReason + (cancelNotes.trim() ? ` — ${cancelNotes.trim()}` : ''),
      cancelledBy: data.userProfile.name || 'Account Admin',
      creditNoteNumber: creditNoteNum,
      updatedAt: new Date().toISOString()
    };

    let newDocs = data.documents.map(d => d.id === docToCancel.id ? updatedCancelledDoc : d);

    if (generateCreditNote && creditNoteNum) {
      const creditNoteDoc: CRMDocument = {
        id: `doc-cn-${Date.now()}`,
        type: 'credit_note',
        documentNumber: creditNoteNum,
        businessId: docToCancel.businessId,
        clientId: docToCancel.clientId,
        projectId: docToCancel.projectId,
        issueDate: todayStr,
        items: docToCancel.items.map(it => ({
          ...it,
          id: `cn-it-${Date.now()}-${it.id}`,
          rate: it.rate,
          total: it.total
        })),
        subtotal: docToCancel.subtotal,
        vatRate: docToCancel.vatRate,
        vatAmount: docToCancel.vatAmount,
        appliedTaxes: docToCancel.appliedTaxes,
        appliedFees: docToCancel.appliedFees,
        taxTotal: docToCancel.taxTotal,
        feeTotal: docToCancel.feeTotal,
        total: docToCancel.total,
        status: 'paid',
        notes: `Credit note for cancelled invoice #${docToCancel.documentNumber}.\nReason: ${cancelReason}${cancelNotes ? ` (${cancelNotes})` : ''}`,
        originalInvoiceId: docToCancel.id,
        isTaxExempt: docToCancel.isTaxExempt,
        ...(docToCancel.vatCode ? { vatCode: docToCancel.vatCode } : {})
      };
      newDocs = [creditNoteDoc, ...newDocs];
    }

    onUpdateData({
      ...data,
      documents: newDocs,
      // Expenses billed on the cancelled invoice can be billed again.
      expenses: linkBilledExpenses(data.expenses || [], docToCancel.id, null)
    });

    setSelectedDoc(updatedCancelledDoc);
    setShowCancelModal(false);
    setDocToCancel(null);
    setShareToast(`Invoice #${docToCancel.documentNumber} cancelled.${generateCreditNote ? ` Credit note ${creditNoteNum} issued.` : ''}`);
    setTimeout(() => setShareToast(null), 5000);
  };

  // Share Document via Web Share API or Clipboard Fallback
  const handleShareDoc = async (doc: CRMDocument) => {
    const docBiz = data.businesses.find(b => b.id === doc.businessId) || activeBusiness;
    const shareUrl = documentPublicUrl(doc);
    if (!shareUrl) {
      setShareToast('Save the document first to get its online link.');
      setTimeout(() => setShareToast(null), 3500);
      return;
    }
    if (doc.status === 'draft') {
      setShareToast('Drafts are hidden from clients. Mark it as sent so the link shows the document.');
      setTimeout(() => setShareToast(null), 5000);
    }
    
    const docTitle = doc.type === 'invoice' ? 'Tax Invoice' : 
                     doc.type === 'receipt' ? 'Receipt' :
                     doc.type === 'quote' ? 'Quote' : 'Credit Note';

    const shareData = {
      title: `${docTitle} #${doc.documentNumber} - ${docBiz.name}`,
      text: `Bula! Here is your ${docTitle} #${doc.documentNumber} from ${docBiz.name} (${data.userProfile.defaultCurrency} $${doc.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}).`,
      url: shareUrl
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        // Fallback to clipboard
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareToast(`Link copied. Paste it into WhatsApp, Viber or an email.`);
      setTimeout(() => setShareToast(null), 4000);
    } catch (err) {
      setShareToast(`Share link: ${shareUrl}`);
      setTimeout(() => setShareToast(null), 5000);
    }
  };

  // Print Document Cleanly
  const handlePrintDoc = () => {
    window.print();
  };

  // PDF Generation & Download
  const handleOpenPdfModal = (doc: CRMDocument) => {
    if (!allowFeature('allowExportPdf')) return;
    setPdfModalDoc(doc);
  };

  const handleDirectDownloadPdf = (e: React.MouseEvent, doc: CRMDocument) => {
    e.stopPropagation();
    const docBiz = data.businesses.find(b => b.id === doc.businessId) || activeBusiness;
    const docClient = data.clients.find(c => c.id === doc.clientId);
    try {
      downloadDocumentPdf(doc, docBiz, docClient, data.userProfile);
      setShareToast(`PDF downloaded for #${doc.documentNumber}`);
      setTimeout(() => setShareToast(null), 3500);
    } catch (err) {
      console.error('Error generating PDF:', err);
      setShareToast('Couldn\'t download the PDF directly. Opening PDF options…');
      setPdfModalDoc(doc);
      setTimeout(() => setShareToast(null), 2500);
    }
  };

  // Delete Document
  const handleDeleteDoc = async (id: string) => {
    const doc = data.documents.find(d => d.id === id);
    const label = doc ? describeDocument(doc, data.userProfile.defaultCurrency) : 'this document';
    if ((await appConfirm(`Delete ${label}? You can undo it for a few seconds afterwards.`))) {
      const before = data;
      const updatedDocs = data.documents.filter(d => d.id !== id);
      markOwnUndo();
      onUpdateData({
        ...data,
        documents: updatedDocs,
        // Expenses billed on it can be billed again.
        expenses: linkBilledExpenses(data.expenses || [], id, null)
      });
      setSelectedDoc(null);
      if (doc) showToast(`Deleted ${label}.`, { undo: () => { markOwnUndo(); onUpdateData(restoreDocument(dataRef.current, doc, before)); } });
    }
  };

  // Record Payment Handler (multi-currency, FX conversions, deductions)
  const handleConfirmPayment = (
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
    }
  ) => {
    const targetDoc = data.documents.find(d => d.id === docId);
    if (!targetDoc) return;
    const docCur = targetDoc.currency || data.userProfile.defaultCurrency || PACK_CURRENCY;
    const finalPaymentDate = paymentDetails.paymentDate || new Date().toISOString().split('T')[0];
    const finalAttachments = paymentDetails.paymentAttachments || targetDoc.paymentAttachments || [];
    // Paying an invoice also issues its receipt (as confirming a client's payment report does).
    const withReceipt = applyConfirmedPayment(data, docId, { ...paymentDetails, makeReceipt: true });
    const afterDoc = withReceipt.documents.find(d => d.id === docId);
    const receipt = afterDoc?.receiptId ? withReceipt.documents.find(d => d.id === afterDoc.receiptId) || null : null;
    if (withReceipt === data) {
      setShareToast('That payment could not be recorded. Only an invoice can be paid.');
      setTimeout(() => setShareToast(null), 4000);
      setPaymentModalDoc(null);
      return;
    }
    onUpdateData(withReceipt);

    setPaymentModalDoc(null);
    setSelectedDoc(prev => prev && prev.id === targetDoc.id && afterDoc ? afterDoc : prev);

    // The message states what was actually saved: the new payment on the invoice, not what was typed
    // or the balance that is left.
    setShareToast(paymentSavedMessage(targetDoc, afterDoc, receipt?.documentNumber));
    setTimeout(() => setShareToast(null), 6000);
  };

  // Handler when user chooses to Draft Invoice with FX calculations from FX Calculator
  const handleCreateDocFromFx = ({
    currency,
    amount,
    exchangeRate,
    fjdEquivalent,
    notes: fxNotes
  }: {
    currency: string;
    amount: number;
    exchangeRate: number;
    fjdEquivalent: number;
    notes: string;
  }) => {
    setDocType('invoice');
    setDocCurrency(currency);
    const nextNum = suggestDocumentNumber('invoice');
    setDocNumber(nextNum);
    setDocStatus('draft');
    setEditingDoc(null);
    setItems([
      {
        id: `it-${Date.now()}`,
        name: `Professional Services (${currency})`,
        description: `Billed in ${currency} at 1 ${currency} = ${exchangeRate.toFixed(4)} FJD (about FJ$ ${fjdEquivalent.toFixed(2)})`,
        quantity: 1,
        rate: Number(amount.toFixed(2)),
        total: Number(amount.toFixed(2))
      }
    ]);
    setNotes(fxNotes || 'Vinaka vakalevu for your business!');
    setShowEditor(true);
    setShareToast(`Draft invoice filled in with ${currency} ${amount.toFixed(2)} at ${exchangeRate.toFixed(4)} FJD`);
    setTimeout(() => setShareToast(null), 4000);
  };

  const docBusinessConditions = (data.businesses.find(b => b.id === (editingDoc?.businessId || data.activeBusinessId))?.rateConditions) || [];

  // Fills in the line for a catalogue item under a rate condition: its rate (in this document's currency,
  // switching an empty document to the condition's currency), its name, and VAT for VAT-free conditions.
  const applyCatalogCondition = (serviceId: string, conditionId: string) => {
    const srv = data.services.find(s => s.id === serviceId);
    setItemConditionId(conditionId);
    setItemConditionNote(null);
    if (!srv) return;
    const base = data.userProfile.defaultCurrency || PACK_CURRENCY;
    const condition = docBusinessConditions.find(c => c.id === conditionId) || null;
    const priced = priceFor(srv, condition, base);
    setCustomItemName(condition ? `${srv.name} (${condition.name})` : srv.name);
    if (!priced) {
      setItemRate(0);
      setItemConditionNote(`${srv.name} has no ${condition!.currency} rate for ${condition!.name}. Enter the rate.`);
      return;
    }
    const notes: string[] = [];
    let rate = priced.rate;
    if (priced.currency.toUpperCase() !== docCurrency.toUpperCase()) {
      if (items.length === 0) {
        setDocCurrency(priced.currency);
        notes.push(`This ${docType} is now in ${priced.currency}.`);
      } else {
        rate = Math.round(convertCurrency(priced.rate, priced.currency, docCurrency).convertedAmount * 100) / 100;
        notes.push(`${priced.currency} ${priced.rate.toFixed(2)} converted to about ${docCurrency} ${rate.toFixed(2)}. Check the rate.`);
      }
    }
    if (condition?.noVat && !isTaxExempt) {
      setIsTaxExempt(true);
      // A saved code is used; an old "No VAT" tick box becomes Zero-rated only with an overseas signal, otherwise it is left for the owner to choose.
      const saved = isVatCode(condition.vatCode) && condition.vatCode !== 'standard' ? condition.vatCode : null;
      const cc: VatCode | '' = saved || suggestCode(`${condition.name} ${condition.description || ''}`, condition.currency || priced.currency, data.userProfile.defaultCurrency || PACK_CURRENCY).code || '';
      setExemptCode(cc);
      notes.push(cc ? `${condition.name} is ${VAT_CODE_LABEL[cc].toLowerCase()}, so VAT is off for this ${docType}.` : `${condition.name} has no VAT, so VAT is off for this ${docType}. Choose its VAT code.`);
    }
    if (priced.parts.length) notes.push(partsLabel(priced.parts, priced.currency));
    setItemRate(rate);
    setItemConditionNote(notes.join(' ') || null);
  };

  const [pickerKind, setPickerKind] = useState<'all' | (typeof KINDS)[number]['id']>('all');
  const pickerRecent = useMemo(() => recentItemIds(data.documents), [data.documents]);
  // The picker's items: the chosen Kind only, items you used lately first, then by name. Archived items are left out.
  const pickerServices = (businessId?: string) => recentFirst(
    filterCatalogue(data.services.filter(x => !x.businessId || x.businessId === businessId), { kind: pickerKind, status: 'active' }), pickerRecent);

  // Handle Catalog Item Selection change in builder
  const handleCatalogSelect = (id: string) => {
    // A package adds each of its items as its own line under the package's name, at the items' prices today.
    const pkg = id && id !== 'custom' ? data.services.find(x => x.id === id) : undefined;
    if (pkg && kindOf(pkg) === 'package') {
      const res = packageDocLines(pkg, data.services, { vatRate: data.userProfile.defaultVatRate ?? PACK_VAT_RATE, currency: docCurrency || data.userProfile.defaultCurrency || PACK_CURRENCY, baseCurrency: data.userProfile.defaultCurrency || PACK_CURRENCY, business: activeBusiness, units: itemQty > 0 ? itemQty : 1, idPrefix: `item-${Date.now()}` });
      const lines = res.lines;
      if (lines.length) {
        setItems([...items, ...lines]);
        setSelectedCatalogItemId(''); setCustomItemName(''); setItemRate(0); setItemQty(1);
        setItemConditionNote(null);
        showToast(`Added ${lines.length} line${lines.length === 1 ? '' : 's'} from ${pkg.name}.${res.converted.length ? ` ${res.converted.join(', ')} had no price in ${docCurrency}: converted, check it.` : ''}${res.missingFixed ? ` No fixed price in ${docCurrency}, so the items' prices are charged.` : ''}`);
        return;
      }
    }

    setSelectedCatalogItemId(id);
    setItemConditionId('');
    setItemSplit(false);
    setItemConditionNote(null);
    if (id === 'custom') {
      setCustomItemName('');
      setItemRate(0);
    } else {
      const catalogItem = data.services.find(s => s.id === id);
      if (catalogItem) {
        setCustomItemName(catalogItem.name);
        const exRate = rateExVat(catalogItem.rate, catalogItem.priceIncludesVat, data.userProfile.defaultVatRate ?? PACK_VAT_RATE);
        // The stored rate is in the item's own currency ("Rate is in"). On a document in another currency it is converted at the document's rate, and said so.
        if (catalogItem.currency && docCurrency && catalogItem.currency.toUpperCase() !== docCurrency.toUpperCase()) {
          const conv = Math.round(convertCurrency(exRate, catalogItem.currency, docCurrency).convertedAmount * 100) / 100;
          setItemRate(conv);
          setItemConditionNote(`This rate is ${catalogItem.currency} ${exRate.toFixed(2)}, converted to about ${docCurrency} ${conv.toFixed(2)}. Check the rate.`);
        } else {
          setItemRate(exRate);
          setItemConditionNote(currencyNote(catalogItem, docCurrency));
        }
        // Items with rates by condition start on the first condition they have a rate for.
        const first = docBusinessConditions.find(c => catalogItem.conditionRates?.some(r => r.conditionId === c.id));
        if (first) applyCatalogCondition(catalogItem.id, first.id);
      }
    }
  };

  // Add Item Line to current list
  const handleAddItemLine = () => {
    if (!customItemName || itemQty <= 0 || itemRate < 0) return;

    // Parts (e.g. gear and labour) as separate lines, scaled to the rate shown (it may have been converted or edited).
    const srv = data.services.find(s => s.id === selectedCatalogItemId);
    const condition = docBusinessConditions.find(c => c.id === itemConditionId);
    const priced = srv && condition ? priceFor(srv, condition, data.userProfile.defaultCurrency || PACK_CURRENCY) : null;
    if (itemSplit && srv && priced && priced.parts.length && priced.rate > 0) {
      const scale = itemRate / priced.rate;
      const stamp = Date.now();
      const lines: DocumentItem[] = priced.parts.map((p, i) => {
        const rate = Math.round(p.rate * scale * 100) / 100;
        return lineFromService(srv, itemQty, rate, `item-${stamp}-${i}`, `${customItemName} – ${p.label}`);
      });
      setItems([...items, ...lines]);
      setSelectedCatalogItemId(''); setCustomItemName(''); setItemQty(1); setItemRate(0);
      setItemConditionId(''); setItemSplit(false); setItemConditionNote(null);
      return;
    }

    const newItem: DocumentItem = srv
      ? lineFromService(srv, itemQty, itemRate, `item-${Date.now()}`, customItemName)
      : {
        id: `item-${Date.now()}`,
        itemId: selectedCatalogItemId !== 'custom' ? selectedCatalogItemId : undefined,
        name: customItemName,
        quantity: itemQty,
        rate: itemRate,
        total: itemQty * itemRate
      };

    setItems([...items, newItem]);
    
    // Reset inputs
    setSelectedCatalogItemId('');
    setCustomItemName('');
    setItemQty(1);
    setItemRate(0);
    setItemConditionId('');
    setItemSplit(false);
    setItemConditionNote(null);
  };

  const handleRemoveItemLine = (lineId: string) => {
    setItems(items.filter(it => it.id !== lineId));
    if (editingLineId === lineId) stopEditingLine();
  };

  // Compute subtotal, itemized taxes, itemized fees, and grand total
  const totals = useMemo(() => {
    const items = liveItems;
    const subtotal = cents(items.reduce((acc, curr) => acc + curr.total, 0));
    // Reimbursable expenses are passed on without VAT or fees unless the line is marked taxable.
    const { taxableBase: lineTaxableBase, vatBase: lineVatBase, reimbursementsNoVat } = lineTotals(items);
    // A discount before tax lowers what taxes and percentage fees are charged on.
    const discountRule = (docType === 'quote' || docType === 'invoice' || docType === 'receipt') ? cleanDiscount({ ...discountDraft, value: Number(discountDraft.value) }) : null;
    const before = beforeTaxDiscount(discountRule, subtotal);
    const taxableBase = cents(lineTaxableBase * before.factor);
    const vatBase = cents(lineVatBase * before.factor); // lines with a non-Standard code of their own carry no VAT
    // After-tax discount and rounding come last, on the taxed total.
    const finish = (taxedTotal: number) => {
      const afterAmount = afterTaxDiscount(discountRule, taxedTotal);
      const totalBeforeRounding = cents(taxedTotal - afterAmount);
      const rule = (docType === 'quote' || docType === 'invoice' || docType === 'receipt') ? roundingRule : null;
      const roundingAdjustment = rule ? roundingFor(totalBeforeRounding, rule.mode === 'target' ? { target: rule.target } : { step: rule.step, direction: rule.direction }) : 0;
      const discount = discountRule ? { ...discountRule, amount: discountRule.timing === 'before_tax' ? before.amount : afterAmount } : undefined;
      return { discount, discountAmount: discount?.amount || 0, totalBeforeRounding, roundingAdjustment, total: cents(totalBeforeRounding + roundingAdjustment) };
    };

    const availableTaxes = [
      ...(data.platformTaxes || []),
      ...(data.businessTaxes || []).filter(t => !t.businessId || t.businessId === (editingDoc?.businessId || data.activeBusinessId))
    ];

    const availableFees = [
      ...(data.platformFees || []),
      ...(data.businessFees || []).filter(f => !f.businessId || f.businessId === (editingDoc?.businessId || data.activeBusinessId))
    ];

    const appliedFees: AppliedChargeItem[] = [];
    selectedFeeIds.forEach(feeId => {
      const fee = availableFees.find(f => f.id === feeId);
      if (fee) {
        const amount = cents(fee.rateType === 'flat' ? fee.rate : taxableBase * (fee.rate / 100));
        appliedFees.push({
          id: fee.id,
          name: fee.name,
          type: 'fee',
          rate: fee.rate,
          rateType: fee.rateType,
          amount
        });
      }
    });

    const feeTotal = cents(appliedFees.reduce((acc, f) => acc + f.amount, 0));

    // If tax component is disabled globally OR this document is tax-exempt
    if (isTaxExempt || data.userProfile.enableTax === false) {
      return {
        subtotal,
        appliedTaxes: [],
        appliedFees,
        taxTotal: 0,
        feeTotal,
        vatRate: 0,
        vatAmount: 0,
        reimbursementsNoVat,
        ...finish(cents(subtotal - before.amount + feeTotal))
      };
    }

    const appliedTaxes: AppliedChargeItem[] = [];
    selectedTaxIds.forEach(taxId => {
      const tax = availableTaxes.find(t => t.id === taxId);
      if (tax) {
        // If this is standard VAT, ensure rate matches userProfile's default VAT rate
        const isVat = tax.id === 'ptax-1' || tax.category === 'vat' || tax.name.toLowerCase().includes('vat');
        const effectiveRate = isVat ? (data.userProfile.defaultVatRate ?? tax.rate ?? PACK_VAT_RATE) : tax.rate;
        const amount = cents(tax.rateType === 'flat' ? effectiveRate : (isVat ? vatBase : taxableBase) * (effectiveRate / 100));
        appliedTaxes.push({
          id: tax.id,
          name: isVat ? `Fiji VAT (${effectiveRate}%)` : tax.name,
          type: 'tax',
          rate: effectiveRate,
          rateType: tax.rateType,
          amount
        });
      } else if (taxId === 'ptax-1') {
        const rate = data.userProfile.defaultVatRate ?? PACK_VAT_RATE;
        appliedTaxes.push({
          id: 'ptax-1',
          name: `Fiji VAT (${rate}%)`,
          type: 'tax',
          rate,
          rateType: 'percentage',
          amount: cents(vatBase * (rate / 100))
        });
      }
    });

    const taxTotal = cents(appliedTaxes.reduce((acc, t) => acc + t.amount, 0));

    // Primary Fiji VAT rate & amount
    const vatTax = appliedTaxes.find(t => t.id === 'ptax-1' || t.name.toLowerCase().includes('vat'));
    const vatRate = vatTax ? vatTax.rate : (data.userProfile.defaultVatRate ?? PACK_VAT_RATE);
    const vatAmount = vatTax ? vatTax.amount : cents(vatBase * (vatRate / 100));

    return {
      subtotal,
      appliedTaxes,
      appliedFees,
      taxTotal,
      feeTotal,
      vatRate,
      vatAmount,
      reimbursementsNoVat,
      ...finish(cents(subtotal - before.amount + taxTotal + feeTotal))
    };
  }, [liveItems, selectedTaxIds, selectedFeeIds, isTaxExempt, data.userProfile.enableTax, data.platformTaxes, data.platformFees, data.businessTaxes, data.businessFees, data.userProfile.defaultVatRate, data.activeBusinessId, editingDoc, docType, discountDraft, roundingRule]);

  // Form Submission for standard document
  const handleSubmitDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    const items = liveItems;
    if (draftLine) { setItems(items); stopEditingLine(); }
    if (!clientId || items.length === 0) {
      void appAlert('Choose a client and add at least one line item.');
      return;
    }
    // A new invoice counts towards the plan's invoices this month.
    if (!editingDoc && docType === 'invoice' && !allowAnother(data, 'invoices')) return;
    // Documents in another currency are a plan feature.
    if ((docCurrency || PACK_CURRENCY).toUpperCase() !== (data.userProfile.defaultCurrency || PACK_CURRENCY).toUpperCase() && !allowFeature('allowMultiCurrency')) return;
    if (!editingDoc) trackAction(`${docType}_created`);

    // Anything that changes the total (client, tax, currency, lines) is shown before it is saved.
    if (editingDoc) {
      const change = totalChangeMessage(editingDoc.total, totals.total, docCurrency || editingDoc.currency || data.userProfile.defaultCurrency || PACK_CURRENCY);
      if (change) {
        if (!(await appConfirm(`${change} Save anyway?`, { confirmLabel: 'Save', danger: false, title: 'Total changes' }))) return;
      }
    }

    const docPayload: CRMDocument = {
      id: editingDoc ? editingDoc.id : `doc-${Date.now()}`,
      type: docType,
      documentNumber: docNumber,
      businessId: editingDoc?.businessId || data.activeBusinessId,
      clientId,
      issueDate,
      dueDate: docType !== 'receipt' ? dueDate : undefined,
      items,
      subtotal: totals.subtotal,
      vatRate: totals.vatRate,
      vatAmount: totals.vatAmount,
      appliedTaxes: totals.appliedTaxes,
      appliedFees: totals.appliedFees,
      taxTotal: totals.taxTotal,
      feeTotal: totals.feeTotal,
      discount: totals.discount,
      roundingAdjustment: totals.roundingAdjustment || undefined,
      roundingRule: totals.roundingAdjustment || roundingRule ? roundingRule || undefined : undefined,
      total: totals.total,
      status: docType === 'quote' && (docStatus === 'paid' || (docStatus as string) === 'partial') ? 'sent' : docStatus,
      currency: docCurrency || data.userProfile.defaultCurrency || PACK_CURRENCY,
      notes,
      paymentMethod: docType === 'receipt' ? paymentMethod : undefined,
      projectId: docProjectId || undefined,
      terms: termsForSave(editingDoc, snapshotTerms(activeBusiness, docType, items, activeBusiness?.rateCardToken ? `${window.location.origin}/?rates=${activeBusiness.rateCardToken}` : undefined)),
      isTaxExempt: codeLocked ? editingDoc!.isTaxExempt : isTaxExempt || data.userProfile.enableTax === false,
      ...(codeLocked ? (editingDoc!.vatCode ? { vatCode: editingDoc!.vatCode } : {}) : (isTaxExempt || data.userProfile.enableTax === false) && exemptCode ? { vatCode: exemptCode } : {}),
      ...(liveEditingDoc?.vatMissed ? { vatMissed: liveEditingDoc.vatMissed } : {}),
      cancelledAt: editingDoc?.cancelledAt,
      cancellationReason: editingDoc?.cancellationReason,
      cancelledBy: editingDoc?.cancelledBy,
      creditNoteNumber: editingDoc?.creditNoteNumber,
      originalInvoiceId: editingDoc?.originalInvoiceId,
      // Editing an invoice never loses its payments: they keep their own dates and amounts.
      ...(editingDoc && docType === 'invoice' ? {
        payments: editingDoc.payments, amountPaid: editingDoc.amountPaid, balanceDue: editingDoc.balanceDue,
        partiallyPaidAmount: editingDoc.partiallyPaidAmount, partialLoggedAmount: editingDoc.partialLoggedAmount,
        paymentDate: editingDoc.paymentDate, paymentMethod: editingDoc.paymentMethod, receiptId: editingDoc.receiptId,
        paidAmountForeign: editingDoc.paidAmountForeign, paidAmountHome: editingDoc.paidAmountHome, exchangeRate: editingDoc.exchangeRate,
        bankFeesDeduction: editingDoc.bankFeesDeduction, netReceivedHome: editingDoc.netReceivedHome,
        withholdingTax: editingDoc.withholdingTax, paymentAttachments: editingDoc.paymentAttachments
      } : {}),
      updatedAt: new Date().toISOString()
    };
    Object.keys(docPayload).forEach(k => (docPayload as any)[k] === undefined && delete (docPayload as any)[k]);
    // The status of an invoice with payments follows them.
    const savedPayload: CRMDocument = docPayload.type === 'invoice' && docPayload.payments?.length ? withPaymentTotals(docPayload) : docPayload;

    let updatedDocs = [];
    if (editingDoc) {
      updatedDocs = data.documents.map(d => d.id === editingDoc.id ? savedPayload : d);
    } else {
      updatedDocs = [savedPayload, ...data.documents];
    }

    const codeLog = editingDoc && liveEditingDoc ? docCodeChangeEntries(liveEditingDoc, savedPayload, { by: data.userProfile?.email || data.userProfile?.name, screen: 'Document editor' }) : [];
    onUpdateData({
      ...data,
      documents: updatedDocs,
      expenses: linkBilledExpenses(data.expenses || [], docPayload.id, docPayload.items),
      ...(codeLog.length ? { activityLogs: [...codeLog, ...(data.activityLogs || [])].slice(0, 500) } : {})
    });

    clearDraft(auth.currentUser?.uid, `doc-new-${docType}`);
    setShowEditor(false);
    setSelectedDoc(docPayload); // Open details preview of the newly saved document!
  };

  // =========================================================================
  // RECURRING INVOICE & RETAINER ENGINE (CALCULATIONS & GENERATION)
  // =========================================================================

  // Helper to calculate total from retainer line items
  const liveRetItems = useMemo(() => withDraft(retItems), [retItems, draftLine, editingLineId]);
  const retCalculatedTotals = useMemo(() => {
    const subtotal = cents(liveRetItems.reduce((acc, it) => acc + (it.total || it.quantity * it.rate), 0));
    const vatRate = data.userProfile.defaultVatRate ?? PACK_VAT_RATE;
    const vatAmount = cents(subtotal * (vatRate / 100));
    const total = cents(subtotal + vatAmount);
    return { subtotal, vatRate, vatAmount, total };
  }, [liveRetItems, data.userProfile.defaultVatRate]);

  // Retainer item builder handlers
  const handleRetCatalogSelect = (id: string) => {
    setRetSelectedCatalogItemId(id);
    if (id === 'custom') {
      setRetItemName('');
      setRetItemRate(0);
    } else {
      const srv = data.services.find(s => s.id === id);
      if (srv) {
        setRetItemName(srv.name);
        setRetItemRate(srv.rate);
      }
    }
  };

  const handleAddRetItemLine = () => {
    if (!retItemName || retItemQty <= 0 || retItemRate < 0) return;
    const newItem: DocumentItem = {
      id: `ret-item-${Date.now()}`,
      itemId: retSelectedCatalogItemId !== 'custom' ? retSelectedCatalogItemId : undefined,
      name: retItemName,
      quantity: retItemQty,
      rate: retItemRate,
      total: retItemQty * retItemRate
    };
    setRetItems([...retItems, newItem]);
    setRetSelectedCatalogItemId('');
    setRetItemName('');
    setRetItemQty(1);
    setRetItemRate(0);
  };

  const handleRemoveRetItemLine = (id: string) => {
    setRetItems(retItems.filter(it => it.id !== id));
  };

  // Compute Next Billing Date and Days Remaining for any retainer schedule
  const getNextBillingSchedule = (ret: RecurringInvoice) => {
    if (ret.status === 'paused') {
      return { dateStr: 'Paused', daysRemaining: 9999, isDue: false, label: 'Paused' };
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const interval = ret.interval || 'monthly';
    const billingDay = Math.min(Math.max(ret.billingDay || 1, 1), 28);
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth(); // 0-11
    const currentDate = today.getDate();

    let nextDate: Date;

    if (interval === 'monthly') {
      if (ret.lastGeneratedDate) {
        const lastGen = new Date(ret.lastGeneratedDate);
        // If already generated this month, next is next month on billingDay
        if (lastGen.getFullYear() === currentYear && lastGen.getMonth() === currentMonth) {
          nextDate = new Date(currentYear, currentMonth + 1, billingDay);
        } else {
          // Has not been generated this month yet
          if (currentDate >= billingDay) {
            // Already due this month!
            nextDate = new Date(currentYear, currentMonth, billingDay);
          } else {
            nextDate = new Date(currentYear, currentMonth, billingDay);
          }
        }
      } else {
        // Never generated
        if (currentDate >= billingDay) {
          nextDate = new Date(currentYear, currentMonth, billingDay);
        } else {
          nextDate = new Date(currentYear, currentMonth, billingDay);
        }
      }
    } else if (interval === 'quarterly') {
      const baseDate = ret.lastGeneratedDate ? new Date(ret.lastGeneratedDate) : new Date(ret.startDate);
      nextDate = new Date(baseDate);
      nextDate.setMonth(nextDate.getMonth() + 3);
    } else if (interval === 'bi-weekly') {
      const baseDate = ret.lastGeneratedDate ? new Date(ret.lastGeneratedDate) : new Date(ret.startDate);
      nextDate = new Date(baseDate.getTime() + 14 * 24 * 60 * 60 * 1000);
    } else { // annual
      const baseDate = ret.lastGeneratedDate ? new Date(ret.lastGeneratedDate) : new Date(ret.startDate);
      nextDate = new Date(baseDate);
      nextDate.setFullYear(nextDate.getFullYear() + 1);
    }

    nextDate.setHours(0, 0, 0, 0);
    const diffMs = nextDate.getTime() - today.getTime();
    const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    const isDue = daysRemaining <= 0;

    const formattedDate = nextDate.toLocaleDateString('en-FJ', { month: 'short', day: 'numeric', year: 'numeric' });

    let label = '';
    if (isDue) {
      label = 'Due today';
    } else if (daysRemaining === 1) {
      label = 'Due tomorrow';
    } else {
      label = `In ${daysRemaining} days (${formattedDate})`;
    }

    return {
      dateStr: formattedDate,
      daysRemaining,
      isDue,
      label
    };
  };

  // Automated Retainer Billing Processor (same engine as the daily server job; see lib/retainers.ts)
  const processAutoRetainerBilling = (silent: boolean = false) => {
    const { data: next, created } = runDueRetainers(data, todayIn(), { onlyAutoGenerate: silent });
    if (created.length > 0) {
      const totalSpawnedValue = created.reduce((sum, d) => sum + d.total, 0);
      onUpdateData(next);
      setAutoGenNotification(`Created ${created.length} retainer invoice(s) totalling ${data.userProfile.defaultCurrency} $${totalSpawnedValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`);
      setTimeout(() => setAutoGenNotification(null), 9000);
    } else if (!silent) {
      setAutoGenNotification("No retainer invoices are due today.");
      setTimeout(() => setAutoGenNotification(null), 5000);
    }
  };

  // Generate an immediate invoice for a specific retainer schedule on demand
  const handleTriggerRetainerInvoice = (ret: RecurringInvoice) => {
    const { data: next, invoice } = generateRetainerNow(data, ret, todayIn());
    onUpdateData(next);
    setAutoGenNotification(`Created tax invoice ${invoice.documentNumber} (${invoice.currency} $${invoice.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}) for ${ret.projectName || 'this retainer'}.`);
    setTimeout(() => setAutoGenNotification(null), 6000);
  };

  // Convert an existing Invoice into a Recurring Retainer Schedule
  const handleConvertInvoiceToRetainer = (doc: CRMDocument) => {
    setEditingRetainer(null);
    setRetClientId(doc.clientId);
    setRetBusinessId(doc.businessId);
    setRetProjectId(doc.projectId || '');
    setRetCurrency(doc.currency || data.userProfile.defaultCurrency || PACK_CURRENCY);
    
    const client = data.clients.find(c => c.id === doc.clientId);
    setRetProjectName(`${client?.name || 'Client'} retainer`);
    setRetInterval('monthly');
    setRetBillingDay(1);
    setRetPaymentTermsDays(paymentTermsDays(activeBusiness));
    setRetAutoSendMode('sent');
    setRetAutoGenerate(true);
    setRetStartDate(new Date().toISOString().split('T')[0]);
    setRetEndDate('');
    setRetStatus('active');
    setRetNotes(doc.notes || 'Monthly retainer. Tax invoice created automatically.');

    // Clone line items from invoice
    setRetItems(doc.items && doc.items.length > 0 ? [...doc.items] : [{
      id: `ret-item-${Date.now()}`,
      name: 'Monthly retainer',
      quantity: 1,
      rate: doc.subtotal,
      total: doc.subtotal
    }]);

    setSelectedDoc(null);
    setBillingSubTab('retainers');
    setShowRetainerEditor(true);
  };

  // Open Retainer Creator Modal
  const handleNewRetainer = () => {
    setEditingRetainer(null);
    const firstClient = data.clients[0];
    setRetClientId(firstClient?.id || '');
    setRetBusinessId(data.activeBusinessId);
    setRetProjectId('');
    setRetCurrency(firstClient?.currency || data.userProfile.defaultCurrency || PACK_CURRENCY);
    setRetProjectName('');
    setRetInterval('monthly');
    setRetBillingDay(1);
    setRetPaymentTermsDays(paymentTermsDays(activeBusiness));
    setRetAutoSendMode('sent');
    setRetAutoGenerate(true);
    setRetStartDate(new Date().toISOString().split('T')[0]);
    setRetEndDate('');
    setRetStatus('active');
    setRetNotes('Monthly retainer for ongoing maintenance and support. Pay by bank transfer or M-PAiSA.');
    
    // Default initial line item
    setRetItems([{
      id: `ret-item-${Date.now()}`,
      name: 'Monthly consulting and maintenance retainer',
      quantity: 1,
      rate: 1200,
      total: 1200
    }]);

    // Reset item inputs
    setRetSelectedCatalogItemId('');
    setRetItemName('');
    setRetItemQty(1);
    setRetItemRate(0);

    setShowRetainerEditor(true);
  };

  // Open Retainer Editor for existing schedule
  const handleEditRetainer = (ret: RecurringInvoice) => {
    setEditingRetainer(ret);
    setRetClientId(ret.clientId);
    setRetBusinessId(ret.businessId || data.activeBusinessId);
    setRetProjectId(ret.projectId || '');
    const client = data.clients.find(c => c.id === ret.clientId);
    setRetCurrency(ret.currency || client?.currency || data.userProfile.defaultCurrency || PACK_CURRENCY);
    setRetProjectName(ret.projectName || '');
    setRetInterval(ret.interval || 'monthly');
    setRetBillingDay(ret.billingDay || 1);
    setRetPaymentTermsDays(ret.paymentTermsDays || 14);
    setRetAutoSendMode(ret.autoSendMode || 'sent');
    setRetAutoGenerate(ret.autoGenerate);
    setRetStartDate(ret.startDate || new Date().toISOString().split('T')[0]);
    setRetEndDate(ret.endDate || '');
    setRetStatus(ret.status);
    setRetNotes(ret.notes || '');

    if (ret.items && ret.items.length > 0) {
      setRetItems([...ret.items]);
    } else {
      setRetItems([{
        id: `ret-item-${Date.now()}`,
        name: ret.projectName || 'Monthly retainer',
        quantity: 1,
        rate: ret.amount || 1000,
        total: ret.amount || 1000
      }]);
    }

    setRetSelectedCatalogItemId('');
    setRetItemName('');
    setRetItemQty(1);
    setRetItemRate(0);

    setShowRetainerEditor(true);
  };

  // Toggle active/paused status
  const handleToggleRetainerStatus = (ret: RecurringInvoice) => {
    const newStatus = ret.status === 'active' ? 'paused' : 'active';
    const updated = (data.recurringInvoices || []).map(r => 
      r.id === ret.id ? { ...r, status: newStatus as 'active' | 'paused' } : r
    );
    onUpdateData({
      ...data,
      recurringInvoices: updated
    });
  };

  // Toggle auto-generate toggle
  const handleToggleAutoGenerate = (ret: RecurringInvoice) => {
    const updated = (data.recurringInvoices || []).map(r => 
      r.id === ret.id ? { ...r, autoGenerate: !r.autoGenerate } : r
    );
    onUpdateData({
      ...data,
      recurringInvoices: updated
    });
  };

  // Delete Retainer schedule
  const handleDeleteRetainer = async (id: string) => {
    if ((await appConfirm('Delete this retainer? No more invoices will be created from it.'))) {
      const updated = (data.recurringInvoices || []).filter(r => r.id !== id);
      onUpdateData({
        ...data,
        recurringInvoices: updated
      });
    }
  };

  // Submit Retainer Schedule
  const handleSubmitRetainer = (e: React.FormEvent) => {
    e.preventDefault();
    const retItems = liveRetItems;
    if (draftLine) { setRetItems(retItems); stopEditingLine(); }
    if (!retClientId || !retProjectName || retItems.length === 0) {
      void appAlert('Choose a client, enter a retainer name and add at least one line item.');
      return;
    }

    const calculatedSubtotal = retItems.reduce((acc, it) => acc + (it.total || it.quantity * it.rate), 0);

    const payload: RecurringInvoice = {
      id: editingRetainer ? editingRetainer.id : `rec-${Date.now()}`,
      clientId: retClientId,
      businessId: retBusinessId || data.activeBusinessId,
      projectId: retProjectId || undefined,
      projectName: retProjectName,
      currency: retCurrency || data.userProfile.defaultCurrency || PACK_CURRENCY,
      amount: calculatedSubtotal,
      billingDay: Number(retBillingDay),
      interval: retInterval,
      paymentTermsDays: Number(retPaymentTermsDays),
      autoSendMode: retAutoSendMode,
      status: retStatus,
      autoGenerate: retAutoGenerate,
      startDate: retStartDate,
      endDate: retEndDate || undefined,
      notes: retNotes,
      lastGeneratedDate: editingRetainer ? editingRetainer.lastGeneratedDate : undefined,
      generatedDocIds: editingRetainer ? editingRetainer.generatedDocIds : [],
      items: retItems
    };

    // New retainers are a plan feature.
    if (!editingRetainer && !allowFeature('allowRecurringInvoices')) return;
    let updated = [];
    const currentRecs = data.recurringInvoices || [];
    if (editingRetainer) {
      updated = currentRecs.map(r => r.id === editingRetainer.id ? payload : r);
    } else {
      updated = [payload, ...currentRecs];
    }

    onUpdateData({
      ...data,
      recurringInvoices: updated
    });

    setShowRetainerEditor(false);
    setAutoGenNotification(`Retainer saved for ${retProjectName}. Billing on day ${retBillingDay} (${retInterval}).`);
    setTimeout(() => setAutoGenNotification(null), 6000);
  };

  // Background automated retainer billing check on component mount
  useEffect(() => {
    const timer = setTimeout(() => {
      processAutoRetainerBilling(true);
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  // Compute Status & Overdue Metrics
  const todayStr = new Date().toISOString().split('T')[0];
  // Quotes expire on the business's own calendar day (Fiji), worked out when shown and never stored.
  const quoteToday = todayIn();

  const documentStatusCounts = useMemo(() => {
    const bizDocs = data.documents.filter(d => d.businessId === data.activeBusinessId);
    let drafts = 0;
    let sent = 0;
    let partial = 0;
    let paid = 0;
    let overdue = 0;
    let overdueSum = 0;
    let expired = 0;

    bizDocs.forEach(d => {
      if (effectiveStatus(d, quoteToday) === 'expired') expired++;
      const isOd = d.type === 'invoice' && d.status !== 'paid' && d.status !== 'cancelled' && !!d.dueDate && d.dueDate < todayStr;
      if (isOd) {
        overdue++;
        overdueSum += docHomeTotal(data, d);
      }
      if (d.status === 'draft') drafts++;
      else if (d.status === 'sent') sent++;
      else if (d.status === 'partial') partial++;
      else if (d.status === 'paid') paid++;
    });

    return {
      total: bizDocs.length,
      drafts,
      sent,
      partial,
      paid,
      overdue,
      overdueSum,
      expired
    };
  }, [data.documents, data.activeBusinessId, todayStr, quoteToday]);

  // Quick One-Click Status Cycler (Draft -> Sent -> Partial -> Paid -> Draft)
  const handleCycleInvoiceStatus = (doc: CRMDocument) => {
    if (doc.status === 'draft') {
      handleDirectStatusChange(doc, 'sent');
    } else if (doc.status === 'sent') {
      setPaymentModalDoc(doc);
    } else if (doc.status === 'partial') {
      handleDirectStatusChange(doc, 'paid');
    } else if (doc.status === 'paid') {
      handleDirectStatusChange(doc, 'draft');
    }
  };

  // Filter & Search Documents
  const filteredDocuments = data.documents.filter(doc => {
    if (doc.businessId !== data.activeBusinessId) return false;
    if (filterType !== 'all' && doc.type !== filterType) return false;

    const isOverdue = doc.type === 'invoice' && doc.status !== 'paid' && doc.status !== 'cancelled' && !!doc.dueDate && doc.dueDate < todayStr;
    const docStatus = isOverdue ? 'overdue' : doc.status;

    if (filterStatus !== 'all') {
      if (filterStatus === 'overdue') {
        if (!isOverdue) return false;
      } else if (filterStatus === 'expired') {
        if (effectiveStatus(doc, quoteToday) !== 'expired') return false;
      } else if (filterStatus === 'sent') {
        if (effectiveStatus(doc, quoteToday) !== 'sent') return false;
      } else if (filterStatus === 'partial') {
        if (doc.status !== 'partial') return false;
      } else if (filterStatus === 'draft') {
        if (doc.status !== 'draft') return false;
      } else if (filterStatus === 'paid') {
        if (doc.status !== 'paid') return false;
      } else {
        if (doc.status !== filterStatus) return false;
      }
    }

    const client = data.clients.find(c => c.id === doc.clientId);
    const matchClient = client ? client.name.toLowerCase().includes(searchQuery.toLowerCase()) : false;
    const matchNumber = doc.documentNumber.toLowerCase().includes(searchQuery.toLowerCase());
    const matchStatus = docStatus.toLowerCase().includes(searchQuery.toLowerCase()) || doc.status.toLowerCase().includes(searchQuery.toLowerCase());

    return matchClient || matchNumber || matchStatus;
  });

  // Retainers filtered list and statistics for active business
  const businessRetainers = (data.recurringInvoices || []).filter(r => r.businessId === data.activeBusinessId);

  const filteredRetainers = businessRetainers.filter(ret => {
    if (retainerFilterStatus !== 'all' && ret.status !== retainerFilterStatus) return false;
    if (retainerSearch) {
      const client = data.clients.find(c => c.id === ret.clientId);
      const matchClient = client ? client.name.toLowerCase().includes(retainerSearch.toLowerCase()) : false;
      const matchProject = (ret.projectName || '').toLowerCase().includes(retainerSearch.toLowerCase());
      return matchClient || matchProject;
    }
    return true;
  });

  // Retainers MRR and Metrics
  const retainerMetrics = useMemo(() => {
    let activeCount = 0;
    let mrr = 0;
    let dueCount = 0;

    businessRetainers.forEach(ret => {
      if (ret.status === 'active') {
        activeCount++;
        const subtotal = ret.items && ret.items.length > 0 
          ? ret.items.reduce((sum, it) => sum + (it.total || it.quantity * it.rate), 0)
          : ret.amount;
        
        const vatRate = retainerVatRate(data);
        const total = subtotal * (1 + vatRate / 100);

        if (ret.interval === 'quarterly') {
          mrr += total / 3;
        } else if (ret.interval === 'bi-weekly') {
          mrr += total * 2.16;
        } else if (ret.interval === 'annual') {
          mrr += total / 12;
        } else {
          mrr += total; // monthly
        }

        const schedule = getNextBillingSchedule(ret);
        if (schedule.isDue) {
          dueCount++;
        }
      }
    });

    const arr = mrr * 12;
    return { activeCount, mrr, arr, dueCount };
  }, [businessRetainers, data.userProfile.defaultVatRate]);

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6 max-w-[1200px] mr-auto pb-24 font-sans select-none text-left">
      
      <PageHeader
        title="Billing"
        subtitle="Invoices, quotes, receipts and retainers"
        actions={
          <>
            <Button variant="quiet" onClick={() => setShowFxCalculator(true)} title="Exchange rate calculator">
              <Calculator className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">FX calculator</span>
            </Button>
            {billingSubTab === 'documents' ? (
              <>
                <Button onClick={() => handleNewDocument('quote')}>New quote</Button>
                <Button onClick={() => handleNewDocument('receipt')}>New receipt</Button>
                <Button variant="primary" onClick={() => handleNewDocument('invoice')}><Plus className="w-4 h-4" aria-hidden="true" /> New invoice</Button>
              </>
            ) : (
              <Button variant="primary" onClick={handleNewRetainer}><Plus className="w-4 h-4" aria-hidden="true" /> New retainer</Button>
            )}
          </>
        }
      />

      {/* Auto-generation Notification banner */}
      {autoGenNotification && (
        <div className="bg-sky-50 border border-sky-100 p-3 rounded-xl flex items-start gap-2 shadow-sm text-left animate-fade-in">
          <Sparkles className="w-4 h-4 text-sky-500 mt-0.5 shrink-0 animate-pulse" />
          <div className="flex-1">
            <h4 className="text-[11px] font-black uppercase text-sky-800">Retainer billing</h4>
            <p className="text-[10.5px] text-sky-700 mt-0.5 leading-normal">{autoGenNotification}</p>
          </div>
          <button 
            onClick={() => setAutoGenNotification(null)}
            className="text-sky-400 hover:text-sky-600 font-bold text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      <div role="tablist" className="flex gap-6 border-b border-slate-200">
        {([['documents', 'Invoices and quotes'], ['retainers', 'Retainers']] as const).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={billingSubTab === k}
            onClick={() => setBillingSubTab(k)}
            className={`-mb-px pb-3 text-sm font-medium border-b-2 transition-colors ${billingSubTab === k ? 'border-sky-700 text-sky-800' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
          >
            {label}
            {k === 'retainers' && retainerMetrics.dueCount > 0 && (
              <span className="ml-2 rounded-full bg-red-50 text-red-800 text-xs px-1.5 py-0.5">{retainerMetrics.dueCount} due</span>
            )}
          </button>
        ))}
      </div>

      {billingSubTab === 'documents' ? (
        <>
          {/* Summary strip: click to filter */}
          {(() => {
            const cur = data.userProfile.defaultCurrency || PACK_CURRENCY;
            const biz = data.documents.filter(d => d.businessId === data.activeBusinessId && d.type === 'invoice' && (d.currency || cur) === cur);
            const outstanding = biz.filter(d => d.status === 'sent' || d.status === 'partial').reduce((s, d) => s + Math.max(0, d.total - (d.partiallyPaidAmount || 0)), 0);
            const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
            const paid30 = biz.filter(d => d.status === 'paid' && (d.paymentDate || '') >= since).reduce((s, d) => s + d.total, 0);
            const cards: Array<{ label: string; value: number; tone: string; filter: typeof filterStatus }> = [
              { label: 'Outstanding', value: outstanding, tone: 'text-slate-900', filter: 'sent' },
              { label: 'Overdue', value: documentStatusCounts.overdueSum, tone: documentStatusCounts.overdueSum > 0 ? 'text-red-700' : 'text-slate-900', filter: 'overdue' },
              { label: 'Paid in the last 30 days', value: paid30, tone: 'text-slate-900', filter: 'paid' },
            ];
            return (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {cards.map(c => (
                  <button key={c.label} type="button" onClick={() => setFilterStatus(filterStatus === c.filter ? 'all' : c.filter)}
                    aria-pressed={filterStatus === c.filter}
                    className={`text-left bg-white border rounded-xl p-4 transition-colors hover:border-slate-300 ${filterStatus === c.filter ? 'border-sky-700 ring-1 ring-sky-700' : 'border-slate-200'}`}>
                    <div className="text-sm text-slate-600">{c.label}</div>
                    <div className={`mt-1 text-xl font-semibold num ${c.tone}`}>{formatMoney(c.value, cur)}</div>
                  </button>
                ))}
              </div>
            );
          })()}

          {/* Search, type tabs and status filters */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
              <div className="relative sm:max-w-sm w-full">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search documents"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by number, client or status"
                  className="w-full h-10 bg-white border border-slate-300 rounded-lg pl-9 pr-3 text-sm placeholder:text-slate-500"
                />
              </div>
              <div role="tablist" aria-label="Document type" className="flex gap-1">
                {(['all', 'invoice', 'quote', 'receipt'] as const).map((t) => (
                  <button
                    key={t}
                    role="tab"
                    aria-selected={filterType === t}
                    onClick={() => setFilterType(t)}
                    className={`h-9 px-3 rounded-lg text-sm font-medium transition-colors ${filterType === t ? 'bg-sky-50 text-sky-800' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    {t === 'all' ? 'All' : t === 'quote' ? 'Quotes' : t === 'invoice' ? 'Invoices' : 'Receipts'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
              {(['all', 'draft', 'sent', 'partial', 'paid', 'overdue', 'expired'] as const).filter(st => st !== 'expired' || documentStatusCounts.expired > 0 || filterStatus === 'expired').map((status) => {
                const count =
                  status === 'draft' ? documentStatusCounts.drafts :
                  status === 'sent' ? documentStatusCounts.sent :
                  status === 'partial' ? documentStatusCounts.partial :
                  status === 'paid' ? documentStatusCounts.paid :
                  status === 'overdue' ? documentStatusCounts.overdue :
                  status === 'expired' ? documentStatusCounts.expired :
                  documentStatusCounts.total;
                const active = filterStatus === status;
                return (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilterStatus(status)}
                    className={`h-8 px-3 rounded-full text-sm border transition-colors ${active ? 'bg-sky-700 border-sky-700 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'}`}
                  >
                    {status === 'all' ? 'All' : statusLabel(status)} <span className={`num ${active ? 'text-sky-100' : 'text-slate-500'}`}>{count}</span>
                  </button>
                );
              })}
              {(filterStatus !== 'all' || filterType !== 'all' || searchQuery) && (
                <button type="button" className="text-sm text-sky-800 hover:underline ml-1"
                  onClick={() => { setSearchQuery(''); setFilterStatus('all'); setFilterType('all'); }}>
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {/* Documents List */}
          {filteredDocuments.length === 0 ? (
            <Card padded={false}>
              {data.documents.some(d => d.businessId === data.activeBusinessId) ? (
                <EmptyState
                  icon={<Search className="w-5 h-5" />}
                  title="Nothing matches these filters"
                  body="Try a different search or status."
                  action={<Button onClick={() => { setSearchQuery(''); setFilterStatus('all'); setFilterType('all'); }}>Clear filters</Button>}
                />
              ) : (
                <EmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title="No invoices yet"
                  body="Create your first invoice and send it to a client. You'll see what you're owed here."
                  action={<Button variant="primary" onClick={() => handleNewDocument('invoice')}>New invoice</Button>}
                />
              )}
            </Card>
          ) : (
            <Card padded={false} className="overflow-hidden">
              <div className="overflow-x-auto relative">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th scope="col" className="px-4 py-3 text-left">Number</th>
                    <th scope="col" className="px-4 py-3 text-left">Client</th>
                    <th scope="col" className="px-4 py-3 text-left hidden md:table-cell">Issue date</th>
                    <th scope="col" className="px-4 py-3 text-left hidden sm:table-cell">Due date</th>
                    <th scope="col" className="px-4 py-3 text-left">Status</th>
                    <th scope="col" className="px-4 py-3 text-right">Amount</th>
                    <th scope="col" className="px-4 py-3 w-24"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
              {pageOf(filteredDocuments, shownDocs).map((doc) => {
                const client = data.clients.find(c => c.id === doc.clientId);
                const todayStr = new Date().toISOString().split('T')[0];
                const isOverdue = doc.type === 'invoice' && doc.status !== 'paid' && doc.status !== 'cancelled' && !!doc.dueDate && doc.dueDate < todayStr;
                const displayStatus: StatusKey = isOverdue ? 'overdue' : (effectiveStatus(doc, quoteToday) as StatusKey);
                const cur = doc.currency || data.userProfile.defaultCurrency || PACK_CURRENCY;
                const isStatusMenuOpen = openStatusMenuDocId === doc.id;
                const paidSoFar = doc.partiallyPaidAmount || 0;
                const canPay = doc.type === 'invoice' && (doc.status === 'sent' || doc.status === 'partial');

                return (
                  <tr
                    key={doc.id}
                    onClick={() => setSelectedDoc(doc)}
                    className="h-14 cursor-pointer hover:bg-slate-50 transition-colors"
                  >
                    <td className="px-4 py-2 align-middle">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setSelectedDoc(doc); }}
                        className="font-medium text-sky-800 hover:underline num"
                      >
                        {doc.documentNumber}
                      </button>
                      <div className="text-xs text-slate-500 capitalize">{doc.type.replace('_', ' ')}</div>
                    </td>
                    <td className="px-4 py-2 align-middle text-slate-900 max-w-[14rem] truncate">{client?.name || 'Unknown client'}</td>
                    <td className="px-4 py-2 align-middle text-slate-700 hidden md:table-cell num">{formatDate(doc.issueDate)}</td>
                    <td className="px-4 py-2 align-middle hidden sm:table-cell">
                      {doc.dueDate ? (
                        <>
                          <div className="text-slate-700 num">{formatDate(doc.dueDate)}</div>
                          {doc.status !== 'paid' && doc.status !== 'cancelled' && doc.type === 'invoice' && (
                            <div className={`text-xs ${isOverdue ? 'text-red-700 font-medium' : 'text-slate-500'}`}>{relativeDue(doc.dueDate, todayStr)}</div>
                          )}
                        </>
                      ) : <span className="text-slate-400">–</span>}
                    </td>
                    <td className="px-4 py-2 align-middle">
                      <div className="relative inline-block" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setOpenStatusMenuDocId(isStatusMenuOpen ? null : doc.id)}
                          aria-haspopup="menu"
                          aria-expanded={isStatusMenuOpen}
                          aria-label={`Status: ${statusLabel(displayStatus)}. Change status`}
                          className="rounded-full"
                        >
                          <StatusBadge status={displayStatus} className="gap-1 hover:ring-1 hover:ring-slate-300">
                            {statusLabel(displayStatus)}
                            <ChevronDown className="w-3 h-3 opacity-60" aria-hidden="true" />
                          </StatusBadge>
                        </button>
                        {isStatusMenuOpen && (
                          <div role="menu" className="absolute left-0 top-full mt-1 bg-white border border-slate-200 shadow-lg rounded-lg p-1 z-30 min-w-[150px] flex flex-col">
                            {statusOptionsFor(doc.type).map((st) => (
                              <button
                                key={st}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenStatusMenuDocId(null);
                                  if (st === 'partial') setPaymentModalDoc(doc);
                                  else handleDirectStatusChange(doc, st);
                                }}
                                className={`text-left px-2 py-1.5 rounded-md text-sm flex items-center justify-between hover:bg-slate-100 ${doc.status === st ? 'text-sky-800 font-medium' : 'text-slate-700'}`}
                              >
                                {statusLabel(st as StatusKey)}
                                {doc.status === st && <Check className="w-4 h-4" aria-hidden="true" />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {doc.status === 'partial' && (
                        <div className="mt-1 text-xs text-slate-600 num">
                          {formatAmount(paidSoFar)} paid · {formatAmount(Math.max(0, doc.total - paidSoFar))} left
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 align-middle text-right">
                      <div className="font-medium text-slate-900 num">{cur === 'FJD' ? '' : cur + ' '}{formatAmount(doc.total)}</div>
                    </td>
                    <td className="px-2 py-2 align-middle">
                      <div className="flex items-center justify-end gap-0.5">
                        {canPay && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setPaymentModalDoc(doc); }}
                            title="Record payment"
                            aria-label={`Record payment for ${doc.documentNumber}`}
                            className="p-2 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50"
                          >
                            <Banknote className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setEmailModalDoc(doc); }}
                          title="Email to client"
                          aria-label={`Email ${doc.documentNumber} to client`}
                          className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                        >
                          <Mail className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleEditDocument(doc); }}
                          title="Edit"
                          aria-label={`Edit ${doc.documentNumber}`}
                          className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                        >
                          <Edit3 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
                <ShowMore colSpan={6} shown={shownDocs} total={filteredDocuments.length} onMore={() => setShownDocs(n => n + PAGE_SIZE)} />
</tbody>
              </table>
              </div>
            </Card>
          )}
        </>
      ) : (
        <div className="space-y-4">
          
          {/* Retainer Summary Metric Cards */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white p-3 rounded-2xl border border-slate-100 shadow-xs">
              <span className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider block">Active</span>
              <span className="text-base font-black text-slate-800 mt-0.5 block">{retainerMetrics.activeCount}</span>
              <span className="text-[8.5px] text-slate-400 mt-0.5 block">Client retainers</span>
            </div>
            <div className="bg-white p-3 rounded-2xl border border-slate-100 shadow-xs">
              <span className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider block">Monthly</span>
              <span className="text-xs font-black text-sky-700 mt-0.5 block font-mono">
                {formatMoney(retainerMetrics.mrr, data.userProfile.defaultCurrency)}
              </span>
              <span className="text-[8.5px] text-emerald-600 font-bold mt-0.5 block">Recurring revenue</span>
            </div>
            <div className="bg-white p-3 rounded-2xl border border-slate-100 shadow-xs">
              <span className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider block">Yearly</span>
              <span className="text-xs font-black text-slate-800 mt-0.5 block font-mono">
                {formatMoney(retainerMetrics.arr, data.userProfile.defaultCurrency)}
              </span>
              <span className="text-[8.5px] text-slate-400 mt-0.5 block">Projected</span>
            </div>
          </div>

          {/* Bula AI Automated Billing Run Banner */}
          <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-slate-900 text-white p-4 rounded-2xl shadow-md border border-slate-700/40 space-y-3 text-left relative overflow-hidden">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-sky-500/20 text-sky-400 rounded-lg border border-sky-500/30">
                  <Sparkles className="w-4 h-4 animate-pulse" />
                </span>
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-sky-400">Retainer billing</h4>
                  <p className="text-[10px] text-slate-300 leading-normal">
                    Checks your retainers and creates tax invoices, with {data.userProfile.defaultVatRate ?? PACK_VAT_RATE}% VAT, for any that are due.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1 border-t border-slate-800">
              <button
                onClick={() => processAutoRetainerBilling(false)}
                className="flex-1 bg-sky-500 hover:bg-sky-400 text-white font-extrabold py-2 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Bill due retainers</span>
              </button>
              
              <button
                onClick={handleNewRetainer}
                className="bg-white/10 hover:bg-white/20 text-white font-bold py-2 px-3 rounded-xl text-xs flex items-center gap-1 transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </div>

          {/* Retainers Filter & Search Bar */}
          <div className="space-y-2">
            <div className="relative">
              <span className="absolute left-3.5 top-2.5 text-slate-400">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                value={retainerSearch}
                onChange={(e) => setRetainerSearch(e.target.value)}
                placeholder="Search by client or project"
                className="w-full bg-white border border-slate-200 rounded-xl py-1.5 pl-9 pr-3 text-xs focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex gap-1 bg-slate-100 p-0.5 rounded-lg">
                {(['all', 'active', 'paused'] as const).map(st => (
                  <button
                    key={st}
                    onClick={() => setRetainerFilterStatus(st)}
                    className={`px-2.5 py-1 rounded-md text-[10px] font-bold capitalize transition-all cursor-pointer ${
                      retainerFilterStatus === st
                        ? 'bg-white text-slate-800 shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {st === 'all' ? 'All' : st}
                  </button>
                ))}
              </div>

              <span className="text-[10px] text-slate-400 font-bold">
                {filteredRetainers.length} retainer{filteredRetainers.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {/* Retainers List Renderer */}
          {filteredRetainers.length === 0 ? (
            <div className="bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-8 text-center space-y-2">
              <RefreshCw className="w-8 h-8 text-slate-300 mx-auto stroke-1" />
              <p className="text-xs text-slate-500 font-medium">No retainers here yet. Add one to bill a client on a schedule.</p>
              <button
                onClick={handleNewRetainer}
                className="mt-2 text-xs bg-sky-600 hover:bg-sky-700 text-white font-bold py-1.5 px-3 rounded-xl cursor-pointer shadow-xs inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> New retainer
              </button>
            </div>
          ) : (
            <div className="space-y-3 text-left">
              {filteredRetainers.map((ret) => {
                const client = data.clients.find(c => c.id === ret.clientId);
                const schedule = getNextBillingSchedule(ret);
                const linkedProject = ret.projectId ? (data.projects || []).find(p => p.id === ret.projectId) : null;
                const isExpanded = expandedRetainerId === ret.id;
                
                // Past generated invoices
                const generatedDocs = (ret.generatedDocIds || [])
                  .map(docId => data.documents.find(d => d.id === docId))
                  .filter((d): d is CRMDocument => Boolean(d));

                // Retainer subtotal & total
                const lineItems = ret.items && ret.items.length > 0 
                  ? ret.items 
                  : [{ id: 'item-def', name: ret.projectName || 'Monthly retainer', quantity: 1, rate: ret.amount, total: ret.amount }];
                const subtotal = lineItems.reduce((acc, it) => acc + (it.total || it.quantity * it.rate), 0);
                const vatRate = retainerVatRate(data);
                const vatAmount = subtotal * (vatRate / 100);
                const totalWithVat = subtotal + vatAmount;

                return (
                  <div 
                    key={ret.id} 
                    className={`bg-white p-4 rounded-2xl border transition-all space-y-3 ${
                      ret.status === 'active' ? 'border-slate-150 shadow-xs hover:border-sky-200' : 'border-slate-200/60 opacity-85'
                    }`}
                  >
                    {/* Header: Client & Title */}
                    <div className="flex justify-between items-start gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="text-xs font-black text-slate-800 truncate">{client?.name || 'Unknown client'}</h4>
                          {linkedProject && (
                            <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-[8px] font-bold truncate max-w-[120px]">
                              {linkedProject.name}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">
                          {ret.projectName}
                        </p>
                      </div>

                      {/* Status and Active Toggle */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handleToggleRetainerStatus(ret)}
                          className={`px-2 py-0.5 rounded-full text-[8.5px] font-extrabold uppercase tracking-wide flex items-center gap-1 cursor-pointer transition-all ${
                            ret.status === 'active' 
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-100 hover:bg-emerald-100' 
                              : 'bg-amber-50 text-amber-700 border border-amber-100 hover:bg-amber-100'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${ret.status === 'active' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                          {ret.status}
                        </button>
                      </div>
                    </div>

                    {/* Schedule & Price Details Box */}
                    <div className="grid grid-cols-2 gap-2 bg-slate-50/80 p-2.5 rounded-xl text-[10px]">
                      <div>
                        <span className="text-slate-400 block uppercase text-[8px] font-black tracking-wider">Schedule</span>
                        <span className="font-bold text-slate-700 mt-0.5 block capitalize flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-sky-600" />
                          {ret.interval === 'quarterly' ? 'Quarterly' :
                           ret.interval === 'bi-weekly' ? 'Fortnightly' :
                           ret.interval === 'annual' ? 'Yearly' :
                           `Monthly (day ${ret.billingDay || 1})`}
                        </span>
                        <span className="text-[8.5px] text-slate-400 block mt-0.5">
                          Terms: net {ret.paymentTermsDays || 14} days
                        </span>
                      </div>

                      <div className="text-right">
                        <span className="text-slate-400 block uppercase text-[8px] font-black tracking-wider">Amount</span>
                        <span className="font-black text-slate-900 mt-0.5 block font-mono text-xs text-sky-700">
                          {formatMoney(totalWithVat, data.userProfile.defaultCurrency)}
                        </span>
                        <span className="text-[8.5px] text-slate-400 block mt-0.5">
                          incl. {vatRate}% Fiji VAT
                        </span>
                      </div>

                      {/* Timeline & Next Cycle */}
                      <div className="col-span-2 pt-2 border-t border-slate-200/60 flex flex-wrap justify-between items-center text-[9px] gap-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded text-[8.5px] font-bold ${
                            schedule.isDue 
                              ? 'bg-rose-100 text-rose-700 font-extrabold animate-pulse' 
                              : ret.status === 'paused' 
                              ? 'bg-slate-200 text-slate-600'
                              : 'bg-sky-100 text-sky-800'
                          }`}>
                            {schedule.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 text-slate-500">
                          <span>Auto-invoice:</span>
                          <button
                            onClick={() => handleToggleAutoGenerate(ret)}
                            className={`px-1.5 py-0.2 rounded font-extrabold text-[8px] cursor-pointer transition-all ${
                              ret.autoGenerate ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {ret.autoGenerate ? 'On' : 'Off'}
                          </button>
                        </div>
                      </div>

                      {/* Last Billed Info */}
                      <div className="col-span-2 text-[8.5px] text-slate-400 italic flex justify-between">
                        <span>Started: {ret.startDate} {ret.endDate ? `• Ends: ${ret.endDate}` : ''}</span>
                        <span>{ret.lastGeneratedDate ? `Last billed: ${ret.lastGeneratedDate}` : 'Not billed yet'}</span>
                      </div>
                    </div>

                    {/* Itemized Line Items summary */}
                    <div className="space-y-1 bg-white/60 p-2 rounded-lg border border-slate-100">
                      <span className="text-[8.5px] font-bold text-slate-400 uppercase tracking-wider block">Line items</span>
                      {lineItems.map((item, idx) => (
                        <div key={item.id || idx} className="flex justify-between text-[10px] text-slate-600">
                          <span className="truncate pr-2 font-medium">• {item.name} ({item.quantity}x)</span>
                          <span className="font-mono font-bold shrink-0">
                            {formatMoney((item.total || item.quantity * item.rate), data.userProfile.defaultCurrency)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Collapsible History of Generated Invoices */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedRetainerId(isExpanded ? null : ret.id)}
                        className="w-full text-left flex items-center justify-between text-[10px] text-slate-500 hover:text-slate-800 font-bold py-1 px-1 rounded transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          Invoices ({generatedDocs.length})
                        </span>
                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>

                      {isExpanded && (
                        <div className="mt-2 space-y-1.5 pl-2 border-l-2 border-sky-200">
                          {generatedDocs.length === 0 ? (
                            <p className="text-[9.5px] text-slate-400 italic py-1">
                              No invoices yet. Tap "Bill now" or wait for the next billing date.
                            </p>
                          ) : (
                            generatedDocs.map(gDoc => (
                              <div
                                key={gDoc.id}
                                onClick={() => setSelectedDoc(gDoc)}
                                className="bg-slate-50 hover:bg-sky-50/80 p-2 rounded-xl border border-slate-100 flex justify-between items-center text-[10px] cursor-pointer transition-all"
                              >
                                <div>
                                  <span className="font-bold text-slate-800 block">#{gDoc.documentNumber}</span>
                                  <span className="text-[8.5px] text-slate-400">{gDoc.issueDate}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className={`px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase ${
                                    gDoc.status === 'paid' ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700'
                                  }`}>
                                    {gDoc.status}
                                  </span>
                                  <span className="font-mono font-bold text-slate-700">
                                    {formatMoney(gDoc.total, data.userProfile.defaultCurrency)}
                                  </span>
                                  <ArrowUpRight className="w-3 h-3 text-slate-400" />
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Bottom Action Row */}
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          onClick={() => handleEditRetainer(ret)}
                          className="text-sky-600 hover:text-sky-700 font-bold cursor-pointer"
                        >
                          Edit
                        </button>
                        <span className="text-slate-200">|</span>
                        <button
                          onClick={() => handleDeleteRetainer(ret.id)}
                          className="text-rose-500 hover:text-rose-600 font-bold cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>

                      <button
                        onClick={() => handleTriggerRetainerInvoice(ret)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold py-1.5 px-3 rounded-xl text-[10.5px] flex items-center gap-1 transition-all active:scale-95 cursor-pointer shadow-xs"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Bill now</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Creator/Editor Document Modal Overlay */}
      {showEditor && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-lg w-full max-w-2xl max-h-[90vh] border border-slate-200 shadow-xl flex flex-col overflow-hidden text-left min-w-0"
          >
            {/* Header */}
            <div className="flex justify-between items-center p-5 pb-4 border-b border-slate-200 shrink-0">
              <h2 className="text-lg font-semibold text-slate-900 truncate">
                <span>{editingDoc ? `Edit ${docType}` : `New ${docType}`}</span>
              </h2>
              <button 
                type="button"
                aria-label="Close"
                onClick={() => setShowEditor(false)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0 ml-2"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form id="doc-editor-form" onSubmit={handleSubmitDocument} className="flex-1 overflow-y-auto overflow-x-hidden p-5 space-y-4 scrollbar-none text-sm text-slate-700 min-w-0 w-full">
              {/* Document Type Selector (only if creating new) */}
              {!editingDoc && (
                <div>
                  <label className="block text-sm font-medium text-slate-700">Type</label>
                  <div className="grid grid-cols-3 gap-1 mt-1 bg-slate-100 p-1 rounded-lg">
                    {(['quote', 'invoice', 'receipt'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setDocType(t);
                          setDocNumber(suggestDocumentNumber(t));
                          setDocStatus(t === 'receipt' ? 'paid' : 'draft');
                        }}
                        className={`py-1.5 rounded-lg text-xs font-bold capitalize transition-all cursor-pointer ${
                          docType === t 
                            ? 'bg-white text-slate-800 shadow-xs' 
                            : 'text-slate-500 hover:text-slate-700'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {docType === 'quote' && !editingDoc && (quoteTemplates.length > 0 || items.length > 0) && (
                <div className="flex flex-wrap items-center gap-2" data-testid="quote-templates">
                  {quoteTemplates.length > 0 && (
                    <>
                      <label className="text-xs font-semibold text-slate-600" htmlFor="tpl-pick">Start from a template</label>
                      <select id="tpl-pick" data-testid="template-pick" value="" onChange={(e) => { if (e.target.value) applyTemplate(e.target.value); }} className="border border-slate-300 rounded-lg h-8 px-2 text-xs bg-white">
                        <option value="">Choose…</option>
                        {quoteTemplates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                      <select aria-label="Delete a template" value="" onChange={(e) => { if (e.target.value) void deleteTemplate(e.target.value); }} className="border border-slate-200 rounded-lg h-8 px-2 text-[11px] text-slate-500 bg-white">
                        <option value="">Delete a template…</option>
                        {quoteTemplates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </>
                  )}
                  {items.length > 0 && <button type="button" onClick={() => void saveAsTemplate()} data-testid="save-template" className="text-xs font-bold text-sky-700 hover:underline cursor-pointer">Save as template</button>}
                </div>
              )}
              {/* Number and Client row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <label className="block text-sm font-medium text-slate-700">Number *</label>
                  <input
                    type="text"
                    required
                    value={docNumber}
                    onChange={(e) => setDocNumber(e.target.value)}
                    className="w-full max-w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm mt-1 num font-bold text-slate-800 box-border"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-sm font-medium text-slate-700">Client *</label>
                  <select
                    required
                    value={clientId}
                    onChange={(e) => {
                      const cId = e.target.value;
                      setClientId(cId);
                      if (cId) {
                        const c = data.clients.find(cli => cli.id === cId);
                        if (c?.currency && !docProjectId) {
                          setDocCurrency(c.currency);
                        }
                      }
                    }}
                    className="w-full max-w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm mt-1 box-border"
                  >
                    <option value="">Choose a client</option>
                    {data.clients.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.currency ? `(${c.currency})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Document Status Selector */}
              <div className="min-w-0">
                <label className="block text-sm font-medium text-slate-700">Status</label>
                <div className={`grid ${docType === 'quote' ? 'grid-cols-4' : 'grid-cols-5'} gap-1 mt-1 bg-slate-100 p-1 rounded-lg`}>
                  {[
                    { key: 'draft', label: 'Draft', color: 'text-slate-700 bg-white shadow-xs font-bold' },
                    { key: 'sent', label: 'Sent', color: 'text-sky-700 bg-white shadow-xs font-semibold' },
                    // A quote is accepted, never paid: money sits on the invoice made from it.
                    ...(docType === 'quote'
                      ? [{ key: 'accepted', label: 'Accepted', color: 'text-emerald-700 bg-white shadow-xs font-semibold' }]
                      : [
                          { key: 'partial', label: 'Partial', color: 'text-amber-800 bg-white shadow-xs font-semibold' },
                          { key: 'paid', label: 'Paid', color: 'text-emerald-700 bg-white shadow-xs font-semibold' }
                        ]),
                    { key: 'cancelled', label: 'Cancelled', color: 'text-rose-700 bg-white shadow-xs font-semibold' }
                  ].map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setDocStatus(st.key as any)}
                      className={`py-1.5 rounded-lg text-xs font-bold capitalize transition-all cursor-pointer text-center ${
                        docStatus === st.key 
                          ? st.color 
                          : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Project & Currency Association */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="min-w-0">
                    <label className="block text-sm font-medium text-slate-700">Project (optional)</label>
                    <select
                      value={docProjectId}
                      onChange={(e) => {
                        const pId = e.target.value;
                        setDocProjectId(pId);
                        if (pId) {
                          const p = (data.projects || []).find(prj => prj.id === pId);
                          if (p?.currency) {
                            setDocCurrency(p.currency);
                          }
                        }
                      }}
                      className="w-full max-w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm mt-1 box-border"
                    >
                      <option value="">No project</option>
                      {(data.projects || []).filter(p => p.businessId === data.activeBusinessId).map(p => (
                        <option key={p.id} value={p.id}>{p.name} {p.currency ? `(${p.currency})` : ''}</option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center justify-between">
                      <label className="block text-sm font-medium text-slate-700">Currency *</label>
                      <button
                        type="button"
                        onClick={() => setShowFxCalculator(true)}
                        className="text-xs font-bold text-sky-800 hover:underline flex items-center gap-0.5 cursor-pointer"
                      >
                        <Calculator className="w-2.5 h-2.5" /> Calculator
                      </button>
                    </div>
                    <select
                      value={docCurrency}
                      onChange={(e) => setDocCurrency(e.target.value)}
                      className="w-full max-w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm mt-1 font-bold text-sky-900 focus:ring-1 focus:ring-sky-500 box-border cursor-pointer"
                    >
                      {activeBusiness?.workingCurrencies && activeBusiness.workingCurrencies.length > 0 && (
                        <optgroup label="Your currencies">
                          {activeBusiness.workingCurrencies.map(code => {
                            const c = SUPPORTED_CURRENCIES.find(curr => curr.code === code) || { code, name: code, symbol: '$', flag: '🌐' };
                            const customRate = activeBusiness.customExchangeRates?.[code];
                            return (
                              <option key={`biz-${c.code}`} value={c.code}>
                                {c.flag} {c.code} ({c.symbol}) - {c.name} {customRate ? `[Fixed: ${customRate} ${activeBusiness.currency || PACK_CURRENCY}]` : ''}
                              </option>
                            );
                          })}
                        </optgroup>
                      )}
                      <optgroup label="All currencies">
                        {orderedCurrencies(data.userProfile?.otherCurrencies, data.userProfile?.defaultCurrency).map(c => (
                          <option key={c.code} value={c.code}>
                            {c.flag} {c.code} ({c.symbol}) - {c.name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                </div>

                {/* Quick Currency Selector Switcher Pills & Project Sync Status */}
                <div className="bg-sky-50/60 border border-sky-100/80 rounded-lg p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="text-sm text-slate-700 mr-1">
                      {activeBusiness?.workingCurrencies ? 'Your currencies:' : 'Quick pick:'}
                    </span>
                    {(activeBusiness?.workingCurrencies && activeBusiness.workingCurrencies.length > 0
                      ? activeBusiness.workingCurrencies
                      : ['FJD', 'AUD', 'USD', 'NZD', 'EUR', 'GBP']
                    ).map((code) => {
                      const isSelected = docCurrency.toUpperCase() === code;
                      const hasCustom = !!activeBusiness?.customExchangeRates?.[code];
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setDocCurrency(code)}
                          title={hasCustom ? `Agreed rate: 1 ${code} = ${activeBusiness?.customExchangeRates?.[code]} ${activeBusiness?.currency || PACK_CURRENCY}` : undefined}
                          className={`px-2 py-0.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                            isSelected
                              ? 'bg-sky-600 text-white shadow-xs'
                              : 'bg-white text-slate-700 hover:bg-sky-100/70 border border-slate-200/80'
                          }`}
                        >
                          <span>{code}</span>
                          {hasCustom && (
                            <span className={`text-xs px-1 py-0 rounded num ${isSelected ? 'bg-sky-800 text-white' : 'bg-sky-100 text-sky-700'}`}>
                              fx
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Project Currency Match Indicator */}
                  {docProjectId && (() => {
                    const linkedProj = (data.projects || []).find(p => p.id === docProjectId);
                    const projCur = linkedProj?.currency || PACK_CURRENCY;
                    const isSynced = docCurrency.toUpperCase() === projCur.toUpperCase();
                    return (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isSynced ? (
                          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            ✓ Matches project ({projCur})
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDocCurrency(projCur)}
                            className="text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 flex items-center gap-1 cursor-pointer transition-all"
                            title={`Project is set to ${projCur}. Click to match.`}
                          >
                            <span>Use project currency ({projCur})</span>
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Dates Row - Optimized to prevent horizontal overhang */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <DateInput
                  label="Issue date"
                  required
                  value={issueDate}
                  onChange={setIssueDate}
                  placeholder="Select issue date"
                  align="left"
                  customPresets={[
                    { label: 'Today', special: 'today' },
                    { label: 'Yesterday', daysOffset: -1 },
                  ]}
                />

                {docType !== 'receipt' ? (
                  <DateInput
                    label={docType === 'quote' ? 'Expiry date' : 'Due date'}
                    required
                    min={issueDate}
                    value={dueDate}
                    onChange={setDueDate}
                    placeholder="Select due date"
                    align="right"
                    customPresets={[
                      { label: '+7 days', daysOffset: 7 },
                      { label: '+14 days', daysOffset: 14 },
                      { label: '+30 days', daysOffset: 30 },
                      { label: 'End of month', special: 'end_of_month' },
                    ]}
                  />
                ) : (
                  <div className="min-w-0">
                    <label className="block text-sm font-medium text-slate-700">Payment method</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="w-full max-w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm mt-1 box-border min-w-0"
                    >
                      <option value="M-Paisa">Vodafone M-PAiSA</option>
                      <option value="MyCash">Digicel MyCash</option>
                      <option value="Bank Transfer">Bank transfer</option>
                      <option value="Cash">Cash</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Line Items Builder Section */}
              <div className="border-t border-slate-100 pt-3 space-y-3">
                <div className="flex justify-between items-center">
                  <label className="block text-sm font-medium text-slate-700">Line items ({items.length})</label>
                  <span className="text-xs font-bold text-sky-700">Currency: {docCurrency}</span>
                </div>

                {/* Add new item controller */}
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-sm font-medium text-slate-700">From catalog</label>
                      <div className="flex gap-1 mt-0.5 overflow-x-auto" role="tablist" aria-label="Kind of item" data-testid="picker-kinds">
                        {([{ id: 'all', label: 'All' }, ...KINDS.map(k => ({ id: k.id, label: k.plural }))] as { id: typeof pickerKind; label: string }[]).map(k => (
                          <button key={k.id} type="button" role="tab" aria-selected={pickerKind === k.id} data-testid={`picker-kind-${k.id}`}
                            onClick={() => setPickerKind(k.id)}
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap border ${pickerKind === k.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{k.label}</button>
                        ))}
                      </div>
                      <select
                        value={selectedCatalogItemId}
                        onChange={(e) => handleCatalogSelect(e.target.value)}
                        data-testid="picker-select"
                        className="w-full bg-white border border-slate-100 rounded-lg py-1.5 px-2 text-sm mt-1"
                      >
                        <option value="">Choose an item</option>
                        <option value="custom">Custom item</option>
                        {pickerServices(data.activeBusinessId).map(s => (
                          <option key={s.id} value={s.id}>{kindOf(s) === 'package' ? `${s.name} (package of ${(s.packageItems || []).length})` : `${s.name} (${formatMoney(s.rate, s.currency || docCurrency)})`}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700">Description</label>
                      <input
                        type="text"
                        value={customItemName}
                        onChange={(e) => setCustomItemName(e.target.value)}
                        placeholder="Service description"
                        className="w-full bg-white border border-slate-100 rounded-lg py-1.5 px-2 text-sm mt-0.5"
                      />
                    </div>
                  </div>

                  {(() => {
                    const srv = data.services.find(sv => sv.id === selectedCatalogItemId);
                    if (!srv || !srv.conditionRates?.length || docBusinessConditions.length === 0) return null;
                    const condition = docBusinessConditions.find(c => c.id === itemConditionId);
                    const priced = condition ? priceFor(srv, condition, data.userProfile.defaultCurrency || PACK_CURRENCY) : null;
                    return (
                      <div className="space-y-1.5">
                        <label className="block text-sm font-medium text-slate-700">Rate for</label>
                        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Rate condition">
                          {[{ id: '', name: 'Standard rate', currency: data.userProfile.defaultCurrency || PACK_CURRENCY }, ...docBusinessConditions].map(c => {
                            const p = priceFor(srv, c.id ? (c as any) : null, data.userProfile.defaultCurrency || PACK_CURRENCY);
                            return (
                              <button key={c.id || 'std'} type="button" role="radio" aria-checked={itemConditionId === c.id} onClick={() => applyCatalogCondition(srv.id, c.id)}
                                className={`px-2 py-1 rounded-lg text-xs font-bold border cursor-pointer ${itemConditionId === c.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
                                {c.name}{p ? ` · ${p.currency} ${p.rate.toLocaleString()}` : ''}
                              </button>
                            );
                          })}
                        </div>
                        {priced && priced.parts.length > 0 && (
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                            <input type="checkbox" checked={itemSplit} onChange={e => setItemSplit(e.target.checked)} />
                            Add {priced.parts.map(p => p.label.toLowerCase()).join(' and ')} as separate lines
                          </label>
                        )}
                        {itemConditionNote && <p className="text-xs text-sky-800 bg-sky-50 border border-sky-100 rounded-lg px-2 py-1">{itemConditionNote}</p>}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-sm font-medium text-slate-700">Qty / hours</label>
                      <input
                        type="number"
                        min={0.5}
                        step="any"
                        value={itemQty}
                        onChange={(e) => setItemQty(Number(e.target.value))}
                        className="w-full bg-white border border-slate-100 rounded-lg py-1.5 px-2 text-sm mt-0.5"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700">Rate ({docCurrency})</label>
                      <input
                        type="number"
                        step="0.01"
                        inputMode="decimal"
                        min={0}
                        value={itemRate}
                        onChange={(e) => setItemRate(Number(e.target.value))}
                        className="w-full bg-white border border-slate-100 rounded-lg py-1.5 px-2 text-sm mt-0.5"
                      />
                    </div>

                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={handleAddItemLine}
                        className="w-full bg-sky-600 hover:bg-sky-700 text-white font-bold py-1.5 rounded-lg text-xs transition-all text-center cursor-pointer"
                      >
                        Add line
                      </button>
                    </div>
                  </div>
                </div>

                {/* Reimbursable expenses for this client */}
                {(() => {
                  const available = (data.expenses || []).filter(e =>
                    clientId && e.billToClientId === clientId &&
                    (!e.billedDocumentId || e.billedDocumentId === editingDoc?.id) &&
                    !items.some(it => it.expenseId === e.id)
                  );
                  if (!clientId || (available.length === 0 && !showExpensePicker)) return null;
                  return (
                    <div className="bg-amber-50/60 border border-amber-200 rounded-lg p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-amber-900">
                          {available.length} expense{available.length === 1 ? '' : 's'} to bill to this client
                        </span>
                        <button type="button" onClick={() => setShowExpensePicker(v => !v)} className="text-sm font-bold text-amber-900 underline cursor-pointer">
                          {showExpensePicker ? 'Close' : 'Add expenses'}
                        </button>
                      </div>
                      {showExpensePicker && (
                        <div className="space-y-2">
                          {available.map(e => (
                            <label key={e.id} className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
                              <input type="checkbox" className="mt-0.5" checked={pickedExpenseIds.includes(e.id)}
                                onChange={ev => setPickedExpenseIds(ids => ev.target.checked ? [...ids, e.id] : ids.filter(x => x !== e.id))} />
                              <span className="flex-1 min-w-0">
                                <span className="font-semibold">{e.vendor}</span> · {e.date}{e.description && e.description !== e.vendor ? ` · ${e.description}` : ''}
                                {!e.receiptFile && <span className="text-amber-700"> · no receipt</span>}
                              </span>
                              <span className="num shrink-0">{formatMoney(e.amount, e.currency || docCurrency)}</span>
                            </label>
                          ))}
                          <div className="flex flex-wrap items-center gap-3 pt-1 text-sm text-slate-700">
                            <label className="flex items-center gap-1">
                              Markup
                              <input type="number" min={0} max={100} step="any" inputMode="decimal" value={expenseMarkup} onChange={ev => setExpenseMarkup(Math.max(0, Number(ev.target.value) || 0))} className="w-14 bg-white border border-slate-200 rounded px-1.5 py-0.5" />%
                            </label>
                            <label className="flex items-center gap-1">
                              <input type="checkbox" checked={expenseChargeVat} onChange={ev => setExpenseChargeVat(ev.target.checked)} />
                              Charge VAT on these
                            </label>
                            <button
                              type="button"
                              disabled={pickedExpenseIds.length === 0}
                              onClick={() => {
                                const picked = available.filter(e => pickedExpenseIds.includes(e.id));
                                setItems([...items, ...reimbursementLines(picked, { markupPercent: expenseMarkup, chargeVat: expenseChargeVat })]);
                                setPickedExpenseIds([]);
                                setShowExpensePicker(false);
                              }}
                              className="ml-auto bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold px-3 py-1 rounded-lg cursor-pointer"
                            >
                              Add {pickedExpenseIds.length || ''} to invoice
                            </button>
                          </div>
                          <p className="text-xs text-slate-500">
                            Passed on at cost without VAT unless you tick "Charge VAT". Whether VAT applies depends on how you paid for it; check with your accountant if unsure.
                            Expenses in another currency are added at their recorded {data.userProfile.defaultCurrency || PACK_CURRENCY} amount.
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Items Added Table */}
                <div className="space-y-1.5">
                  {items.length === 0 ? (
                    <p className="text-xs text-slate-400 italic text-center py-2">No line items yet. Add one above.</p>
                  ) : (
                    items.map((it, idx) => editingLineId !== null && editingLineId === it.id ? (
                      <LineItemEditForm
                        key={it.id}
                        item={it}
                        currency={docCurrency}
                        amountLocked={isReimbursement(it)}
                        onDraftChange={setDraftLine}
                        documentTotal={totals.total}
                        documentTotalLabel={`${docType === 'quote' ? 'Quote' : docType === 'credit_note' ? 'Credit note' : docType === 'receipt' ? 'Receipt' : 'Invoice'} total incl. taxes`}
                        onCancel={stopEditingLine}
                        onSave={updated => { setItems(items.map(x => x.id === it.id ? updated : x)); stopEditingLine(); }}
                      />
                    ) : (
                      <div key={it.id || idx} className="bg-white p-2.5 rounded-lg border border-slate-100 flex justify-between items-center text-sm">
                        <div className="min-w-0 pr-2">
                          <span className="font-bold text-slate-800 block truncate">{it.name}</span>
                          <span className="text-xs text-slate-400 block mt-0.5">
                            {isReimbursement(it) ? (it.description || 'Reimbursable expense') : `${it.quantity} x ${docCurrency} $${Number(it.rate).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          </span>
                          {!isReimbursement(it) && it.description && (
                            <span className="text-xs text-slate-500 block mt-0.5 line-clamp-2">{it.description}</span>
                          )}
                          {isReimbursement(it) && (
                            <span className="flex flex-wrap items-center gap-2 mt-1">
                              <span className="text-xs font-medium text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">Reimbursable</span>
                              <label className="flex items-center gap-1 text-xs text-slate-600 cursor-pointer">
                                <input type="checkbox" checked={it.taxable === true}
                                  onChange={ev => setItems(items.map(x => x.id === it.id ? { ...x, taxable: ev.target.checked } : x))} />
                                VAT
                              </label>
                              {it.receiptFileId
                                ? <button type="button" onClick={() => openOwnFile(it.receiptFileId!).catch(err => void appAlert(err.message))} className="text-xs font-bold text-sky-700 underline cursor-pointer">Receipt</button>
                                : <span className="text-xs text-amber-700">No receipt</span>}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {perLineVat && !isReimbursement(it) && (() => {
                            const eff: VatCode | '' = it.vatCode || (isTaxExempt ? exemptCode : 'standard');
                            const fixed = codeLocked || (issuedEditing && eff === 'standard');
                            const opts: VatCode[] = isTaxExempt || issuedEditing ? ['zero_rated', 'exempt', 'out_of_scope'] : ['standard', 'zero_rated', 'exempt', 'out_of_scope'];
                            return (
                              <select data-testid="line-vat-code" aria-label={`VAT code for ${it.name}`} value={eff} disabled={fixed}
                                title={fixed && !codeLocked ? 'VAT is charged on this line. To add or remove VAT on an issued document, use "VAT was missed".' : eff ? VAT_CODE_HINT[eff] : LOCAL_SALE_HINT}
                                onChange={e => setItems(items.map(x => x.id === it.id ? { ...x, vatCode: e.target.value as VatCode } : x))}
                                className="bg-white border border-slate-200 rounded px-1 py-0.5 text-[11px] font-semibold text-slate-700 max-w-[7.5rem]">
                                {eff === '' && <option value="">Same as the document</option>}
                                {(fixed && eff && !opts.includes(eff) ? [eff, ...opts] : opts).map(c => <option key={c} value={c}>{VAT_CODE_LABEL[c]}</option>)}
                              </select>
                            );
                          })()}
                          <span className="font-bold text-slate-700 num shrink-0">
                            {formatMoney(it.total, docCurrency)}
                          </span>
                          {it.id && (
                            <button
                              type="button"
                              onClick={() => setEditingLineId(it.id)}
                              className="p-1 text-slate-400 hover:text-sky-600 rounded cursor-pointer"
                              aria-label={`Edit ${it.name}`}
                              title="Edit line"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveItemLine(it.id)}
                            className="p-1 text-slate-400 hover:text-rose-500 rounded cursor-pointer"
                            aria-label={`Delete ${it.name}`}
                            title="Delete line"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Taxes, Levies & Additional Fees/Surcharges Selector */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-sky-600" />
                    <span className="text-sm font-semibold text-slate-900">Taxes and fees</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {/* Tax ON / OFF Switch */}
                    <button
                      type="button"
                      onClick={() => { if (!isTaxExempt && !exemptCode) setExemptCode(suggestCode('', docCurrency, data.userProfile.defaultCurrency || PACK_CURRENCY).code || ''); setIsTaxExempt(!isTaxExempt); }}
                      disabled={codeLocked}
                      className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-bold transition-all border cursor-pointer ${
                        !isTaxExempt
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100/60'
                          : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200/60'
                      }`}
                      title={!isTaxExempt ? 'Tax is on. Click to turn it off (tax exempt).' : 'Tax is off (exempt). Click to turn it on.'}
                    >
                      <span className={`w-2 h-2 rounded-full ${!isTaxExempt ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                      <span>{!isTaxExempt ? 'Tax on' : 'Tax off (exempt)'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowTaxFeeDetails(!showTaxFeeDetails)}
                      className="text-xs text-sky-600 font-semibold hover:underline flex items-center gap-0.5 cursor-pointer"
                    >
                      {showTaxFeeDetails ? 'Hide options' : 'Show options'}
                      {showTaxFeeDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  </div>
                </div>

                {codeLocked && (
                  <p className="p-2 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-700" role="note" data-testid="vat-code-locked">{codeRefusal}</p>
                )}
                {(
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" data-testid="per-line-vat" checked={perLineVat}
                        disabled={codeLocked || (issuedEditing && perLineVat && items.some(it => !!it.vatCode))}
                        onChange={e => { setPerLineVat(e.target.checked); if (!e.target.checked) setItems(items.map(({ vatCode: _v, ...rest }) => rest)); }} />
                      <span className="font-semibold">Different VAT per line</span>
                    </label>
                    <span className="text-slate-500">{perLineVat ? 'VAT is worked out on Standard lines only. The code above is the default for every line.' : 'One code for the whole document.'}</span>
                    {issuedEditing && !codeLocked && editingDoc && editingDoc.type !== 'quote' && (
                      liveEditingDoc?.vatMissed
                        ? <span className="font-bold text-amber-800" data-testid="vat-missed-flag">Marked: {MISSED_LABEL}</span>
                        : <button type="button" data-testid="vat-missed-btn" title={MISSED_HINT} className="font-bold text-amber-800 underline cursor-pointer"
                            onClick={async () => {
                              if (!(await appConfirm(`${MISSED_HINT} Mark this document?`, { confirmLabel: MISSED_LABEL, danger: false, title: MISSED_LABEL }))) return;
                              onUpdateData(markVatMissed(data, editingDoc.id, { by: data.userProfile?.email || data.userProfile?.name, screen: 'Document editor' }));
                            }}>{MISSED_LABEL}</button>
                    )}
                  </div>
                )}

                {/* Notice if tax is toggled OFF */}
                {isTaxExempt && (
                  <div className="flex items-center justify-between p-2 bg-amber-50/80 border border-amber-200/80 rounded-lg text-xs text-amber-900">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold">VAT code:</span>
                      <select
                        data-testid="doc-vat-code"
                        value={exemptCode}
                        disabled={codeLocked}
                        onChange={e => setExemptCode(e.target.value as VatCode | '')}
                        className="bg-white border border-amber-300 rounded px-1.5 py-0.5 text-xs font-bold text-amber-900"
                        title={exemptCode ? VAT_CODE_HINT[exemptCode] : LOCAL_SALE_HINT}
                      >
                        <option value="">Choose</option>
                        {(['zero_rated', 'exempt', 'out_of_scope'] as VatCode[]).map(c => <option key={c} value={c}>{VAT_CODE_LABEL[c]}</option>)}
                      </select>
                      <span>No VAT or other taxes will be added. {exemptCode ? `${VAT_CODE_HINT[exemptCode]}.` : <span data-testid="doc-vat-hint">{LOCAL_SALE_HINT}</span>}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsTaxExempt(false)}
                      className="text-xs font-bold text-amber-800 underline hover:text-amber-950 cursor-pointer"
                    >
                      Turn on tax
                    </button>
                  </div>
                )}

                {showTaxFeeDetails && (
                  <div className="space-y-3 pt-1 border-t border-slate-200/60">
                    {/* Platform & Business Statutory Taxes */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-sm font-medium text-slate-700 block">
                          Taxes and levies
                        </span>
                        {isTaxExempt && (
                          <span className="text-sm font-medium text-amber-800">
                            (Tax is off)
                          </span>
                        )}
                      </div>
                      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-1.5 ${isTaxExempt ? 'opacity-50 pointer-events-none' : ''}`}>
                        {[
                          ...(data.platformTaxes || []).filter(t => t.isActive !== false || selectedTaxIds.includes(t.id)),
                          ...(data.businessTaxes || []).filter(t => !t.businessId || t.businessId === (editingDoc?.businessId || data.activeBusinessId))
                        ].map((tax) => {
                          const isChecked = selectedTaxIds.includes(tax.id);
                          return (
                            <label
                              key={tax.id}
                              className={`flex items-center justify-between p-2 rounded-lg border text-sm cursor-pointer transition-all ${
                                isChecked && !isTaxExempt
                                  ? 'bg-sky-50/80 border-sky-300 text-sky-950 font-medium'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100/50'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0 pr-1">
                                <input
                                  type="checkbox"
                                  disabled={isTaxExempt}
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedTaxIds([...selectedTaxIds, tax.id]);
                                    } else {
                                      setSelectedTaxIds(selectedTaxIds.filter(id => id !== tax.id));
                                    }
                                  }}
                                  className="w-3.5 h-3.5 text-sky-600 rounded border-slate-300 focus:ring-sky-500"
                                />
                                <span className="truncate">{tax.name}</span>
                              </div>
                              <span className="text-xs num font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                                {tax.rateType === 'flat' ? `$${tax.rate}` : `${tax.rate}%`}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Platform & Business Surcharges & Fees */}
                    <div>
                      <span className="text-sm font-medium text-slate-700 block mb-1">
                        Fees and surcharges
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {[
                          ...(data.platformFees || []).filter(f => f.isActive !== false || selectedFeeIds.includes(f.id)),
                          ...(data.businessFees || []).filter(f => !f.businessId || f.businessId === (editingDoc?.businessId || data.activeBusinessId))
                        ].map((fee) => {
                          const isChecked = selectedFeeIds.includes(fee.id);
                          return (
                            <label
                              key={fee.id}
                              className={`flex items-center justify-between p-2 rounded-lg border text-sm cursor-pointer transition-all ${
                                isChecked
                                  ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950 font-medium'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100/50'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0 pr-1">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedFeeIds([...selectedFeeIds, fee.id]);
                                    } else {
                                      setSelectedFeeIds(selectedFeeIds.filter(id => id !== fee.id));
                                    }
                                  }}
                                  className="w-3.5 h-3.5 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                                />
                                <span className="truncate">{fee.name}</span>
                              </div>
                              <span className="text-xs num font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                                {fee.rateType === 'flat' ? `$${fee.rate}` : `${fee.rate}%`}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Calculation Breakdown */}
                <div className="space-y-2 mt-3 p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm">
                  <div className="flex justify-between text-slate-700">
                    <span>Subtotal</span>
                    <span className="num">{formatMoney(totals.subtotal, docCurrency)}</span>
                  </div>

                  {totals.discount && totals.discount.timing === 'before_tax' && totals.discountAmount > 0 && (
                    <div className="flex justify-between text-slate-700">
                      <span>{totals.discount.label || 'Discount'}{totals.discount.type === 'percent' ? ` (${totals.discount.value}%)` : ''} before tax</span>
                      <span className="num">−{formatMoney(totals.discountAmount, docCurrency)}</span>
                    </div>
                  )}

                  {totals.reimbursementsNoVat > 0 && (
                    <div className="flex justify-between text-slate-700">
                      <span>Includes reimbursable expenses (no VAT)</span>
                      <span className="num">{formatMoney(totals.reimbursementsNoVat, docCurrency)}</span>
                    </div>
                  )}

                  {isTaxExempt ? (
                    <div className="flex justify-between text-slate-700">
                      <span>Tax (exempt)</span>
                      <span className="num">{formatMoney(0, docCurrency)}</span>
                    </div>
                  ) : (
                    totals.appliedTaxes.map((tax) => (
                      <div key={tax.id} className="flex justify-between text-slate-700">
                        <span>{chargeLabel(tax)}</span>
                        <span className="num">{formatMoney(tax.amount, docCurrency)}</span>
                      </div>
                    ))
                  )}

                  {totals.appliedFees.map((fee) => (
                    <div key={fee.id} className="flex justify-between text-slate-700">
                      <span>{fee.name} ({fee.rateType === 'flat' ? `$${fee.rate}` : `${fee.rate}%`})</span>
                      <span className="num">{formatMoney(fee.amount, docCurrency)}</span>
                    </div>
                  ))}

                  {totals.discount && totals.discount.timing === 'after_tax' && totals.discountAmount > 0 && (
                    <div className="flex justify-between text-slate-700">
                      <span>{totals.discount.label || 'Discount'}{totals.discount.type === 'percent' ? ` (${totals.discount.value}%)` : ''} after tax</span>
                      <span className="num">−{formatMoney(totals.discountAmount, docCurrency)}</span>
                    </div>
                  )}

                  {totals.roundingAdjustment !== 0 && (
                    <div className="flex justify-between text-slate-700">
                      <span>Rounding</span>
                      <span className="num">{totals.roundingAdjustment > 0 ? '+' : '−'}{formatMoney(Math.abs(totals.roundingAdjustment), docCurrency)}</span>
                    </div>
                  )}

                  <div className="flex justify-between text-base font-semibold text-slate-900 pt-2 border-t border-slate-300">
                    <span>Total</span>
                    <span className="num text-slate-900">{formatMoney(totals.total, docCurrency)}</span>
                  </div>
                </div>
              </div>

              {(docType === 'quote' || docType === 'invoice' || docType === 'receipt') && (
                <DiscountRoundingCard
                  currency={docCurrency}
                  discount={discountDraft}
                  onDiscount={setDiscountDraft}
                  discountAmount={totals.discountAmount}
                  rounding={roundingRule}
                  onRounding={setRoundingRule}
                  roundingAdjustment={totals.roundingAdjustment}
                  totalBeforeRounding={totals.totalBeforeRounding}
                  isTaxInvoice={(docType === 'invoice' || docType === 'receipt') && !isTaxExempt}
                />
              )}

              {/* Notes */}
              <div>
                <label className="block text-sm font-medium text-slate-700">Terms and notes</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  className="w-full bg-white border border-slate-300 rounded-lg h-10 px-3 text-sm mt-1"
                />
              </div>
            </form>

            {/* Fixed Bottom Action Bar */}
            <div className="p-4 bg-white border-t border-slate-200 shrink-0 flex justify-end gap-2 z-10">
              <Button onClick={() => { if (!editingDoc) clearDraft(auth.currentUser?.uid, `doc-new-${docType}`); setShowEditor(false); }}>Cancel</Button>
              <Button type="submit" form="doc-editor-form" variant="primary">{editingDoc ? 'Save changes' : docType === 'invoice' ? 'Save invoice' : `Save ${docType}`}</Button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Interactive PDF Document Viewer Overlay */}
      <AnimatePresence>
        {selectedDoc && (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 flex items-end justify-center">
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 220 }}
              className="bg-slate-100 rounded-t-[2.5rem] w-full max-w-md h-[92vh] shadow-2xl flex flex-col overflow-hidden text-left"
            >
              {/* Sheet header: what this is, its status and the amount; everything you can do is in the bar below */}
              <div className="px-4 pt-3.5 pb-3 bg-white border-b border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wide">{selectedDoc.type}</span>
                    <span className="font-mono text-xs font-bold text-slate-800 truncate">#{selectedDoc.documentNumber}</span>
                    {(() => {
                      const overdue = selectedDoc.type === 'invoice' && selectedDoc.status !== 'paid' && selectedDoc.status !== 'cancelled' && !!selectedDoc.dueDate && selectedDoc.dueDate < todayStr;
                      const tone = overdue ? 'bg-rose-100 text-rose-700' : selectedDoc.status === 'paid' || selectedDoc.status === 'accepted' ? 'bg-emerald-100 text-emerald-700' : selectedDoc.status === 'partial' ? 'bg-amber-100 text-amber-800' : selectedDoc.status === 'cancelled' ? 'bg-slate-200 text-slate-600' : 'bg-slate-100 text-slate-600';
                      return <span data-testid="sheet-status" className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${tone}`}>{overdue ? 'Overdue' : selectedDoc.status}</span>;
                    })()}
                  </div>
                  <button
                    onClick={() => { setSheetMenu(false); setSelectedDoc(null); }}
                    aria-label="Close"
                    className="p-1.5 text-slate-400 hover:text-slate-600 rounded-full bg-slate-100 cursor-pointer shrink-0"
                  >
                    <X className="w-4.5 h-4.5" />
                  </button>
                </div>
                {(() => {
                  const cur = selectedDoc.currency || data.userProfile.defaultCurrency || PACK_CURRENCY;
                  const owing = selectedDoc.type === 'invoice' && selectedDoc.status !== 'paid' && selectedDoc.status !== 'cancelled';
                  const left = Math.max(0, selectedDoc.total - (selectedDoc.partiallyPaidAmount || 0));
                  return (
                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <span className="text-[11px] text-slate-500 truncate">{data.clients.find(c => c.id === selectedDoc.clientId)?.name || ''}</span>
                      <span className="text-right shrink-0">
                        <span className="text-[10px] font-bold text-slate-400 uppercase mr-1.5">{owing ? (selectedDoc.status === 'partial' ? 'Balance' : 'Due') : 'Total'}</span>
                        <span data-testid="sheet-amount" className="font-mono text-lg font-black text-slate-900">{formatMoney(owing ? left : selectedDoc.total, cur)}</span>
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Visual PDF Mockup Area */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-none">
                
                {/* Cancellation Banner if Document is Cancelled */}
                {selectedDoc.status === 'cancelled' && (
                  <div className="bg-rose-50 border border-rose-200 p-3.5 rounded-2xl text-xs text-rose-900 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold flex items-center gap-1.5 text-rose-700">
                        <AlertTriangle className="w-4 h-4 text-rose-600" />
                        Cancelled
                      </span>
                      {selectedDoc.cancelledAt && (
                        <span className="text-[10px] text-rose-600 font-medium">
                          {selectedDoc.cancelledAt.split('T')[0]}
                        </span>
                      )}
                    </div>
                    {selectedDoc.cancellationReason && (
                      <p className="text-[11px] text-rose-800">
                        <span className="font-bold">Reason:</span> {selectedDoc.cancellationReason}
                      </p>
                    )}
                    {selectedDoc.creditNoteNumber && (
                      <p className="text-[10.5px] text-rose-700 font-mono font-bold">
                        Credit note: #{selectedDoc.creditNoteNumber}
                      </p>
                    )}
                    <div className="pt-1.5 flex gap-2">
                      <button
                        onClick={() => handleDirectStatusChange(selectedDoc, 'draft')}
                        className="bg-white hover:bg-rose-100 border border-rose-200 text-rose-800 font-bold px-2.5 py-1 rounded-lg text-[10px] transition-all cursor-pointer"
                      >
                        Restore as draft
                      </button>
                    </div>
                  </div>
                )}

                {/* Overdue Warning in Drawer */}
                {selectedDoc.type === 'invoice' && selectedDoc.status !== 'paid' && selectedDoc.status !== 'cancelled' && selectedDoc.dueDate && selectedDoc.dueDate < todayStr && (
                  <div className="bg-rose-50 border border-rose-200 p-3 rounded-2xl flex items-center justify-between text-xs text-rose-800 animate-pulse">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <div>
                        <span className="font-extrabold block">Payment overdue</span>
                        <span className="text-[10px] text-rose-600">
                          Was due on {selectedDoc.dueDate}. Follow up with the client or record a payment.
                        </span>
                        {(selectedDoc.remindersSent || []).length > 0 && (
                          <span className="text-[10px] text-rose-700 font-semibold block">
                            Reminders sent: {(selectedDoc.remindersSent || []).map(r => `${r.level === 1 ? 'friendly' : r.level === 2 ? 'second' : 'final'} on ${r.sentAt.slice(0, 10)}`).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPaymentModalDoc(selectedDoc)}
                      className="bg-rose-600 hover:bg-rose-700 text-white font-bold px-2.5 py-1 rounded-lg text-[10px] transition-all cursor-pointer whitespace-nowrap shadow-xs"
                    >
                      Record payment
                    </button>
                  </div>
                )}

                {selectedDoc.type === 'invoice' && paymentsOf(selectedDoc).length > 0 && (
                  <button type="button" onClick={() => setManagePaymentsId(selectedDoc.id)} className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                    Payments ({paymentsOf(selectedDoc).length}): edit or remove
                  </button>
                )}

                {/* Partial Payment Summary Card in Drawer */}
                {selectedDoc.status === 'partial' && (
                  <div className="bg-amber-50 border border-amber-200 p-3 rounded-2xl space-y-2">
                    <div className="flex justify-between items-center text-xs text-amber-900 font-bold">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500" />
                        Partially paid
                      </span>
                      <button
                        type="button"
                        onClick={() => setPaymentModalDoc(selectedDoc)}
                        className="text-[10px] text-amber-800 underline font-bold hover:text-amber-950 cursor-pointer"
                      >
                        Edit payment
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="bg-white/80 p-2 rounded-xl border border-amber-100">
                        <span className="text-[9px] text-slate-500 uppercase font-bold block">Amount received</span>
                        <span className="font-extrabold text-emerald-700">
                          {formatMoney((selectedDoc.partiallyPaidAmount || 0), selectedDoc.currency || data.userProfile.defaultCurrency || PACK_CURRENCY)}
                        </span>
                      </div>
                      <div className="bg-white/80 p-2 rounded-xl border border-amber-100">
                        <span className="text-[9px] text-slate-500 uppercase font-bold block">Balance due</span>
                        <span className="font-extrabold text-amber-800">
                          {formatMoney(Math.max(0, selectedDoc.total - (selectedDoc.partiallyPaidAmount || 0)), selectedDoc.currency || data.userProfile.defaultCurrency || PACK_CURRENCY)}
                        </span>
                      </div>
                    </div>
                    <div className="w-full bg-amber-200/70 rounded-full h-1.5 overflow-hidden">
                      <div 
                        className="bg-amber-500 h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(100, Math.max(5, ((selectedDoc.partiallyPaidAmount || 0) / (selectedDoc.total || 1)) * 100))}%` }}
                      />
                    </div>
                  </div>
                )}

                {selectedDoc.type === 'receipt' && <ReceiptOtherIncome doc={data.documents.find(d => d.id === selectedDoc.id) || selectedDoc} data={data} onUpdateData={onUpdateData} />}
                {/* Quick Status Transition Stepper & Toolbar */}
                {selectedDoc.status !== 'cancelled' && (
                  <div className="bg-slate-50 border border-slate-200/80 p-3 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Status</span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                        selectedDoc.status === 'paid' ? 'bg-emerald-100 text-emerald-800' :
                        selectedDoc.status === 'partial' ? 'bg-amber-100 text-amber-800' :
                        selectedDoc.status === 'sent' ? 'bg-sky-100 text-sky-800' :
                        selectedDoc.status === 'accepted' ? 'bg-indigo-100 text-indigo-800' :
                        selectedDoc.status === 'declined' ? 'bg-red-100 text-red-800' :
                        'bg-slate-200 text-slate-700'
                      }`}>
                        {selectedDoc.status === 'partial' ? 'Partially paid' : effectiveStatus(selectedDoc, quoteToday)}
                      </span>
                    </div>

                    {selectedDoc.type === 'quote' && effectiveStatus(selectedDoc, quoteToday) === 'expired' && (
                      <div data-testid="expired-actions" className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                        <p className="text-xs text-slate-700">This quote passed its valid-until date ({selectedDoc.dueDate?.slice(0, 10)}). Nothing is sent to the client for any of these.</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <input type="date" data-testid="extend-date" min={quoteToday} value={extendTo} onChange={e => setExtendTo(e.target.value)} className="border border-slate-300 rounded-lg px-2 py-1 text-xs" aria-label="New valid-until date" />
                          <button type="button" data-testid="extend-quote" disabled={!extendTo || extendTo < quoteToday} onClick={() => { const u = extendQuote(selectedDoc, extendTo); onUpdateData({ ...data, documents: data.documents.map(d => d.id === u.id ? u : d) }); setSelectedDoc(u); setExtendTo(''); }} className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">Extend valid-until</button>
                          <button type="button" data-testid="decline-expired" onClick={() => handleDirectStatusChange(selectedDoc, 'declined')} className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">Mark declined</button>
                          <button type="button" data-testid="cancel-expired" onClick={() => handleDirectStatusChange(selectedDoc, 'cancelled')} className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">Cancel quote</button>
                        </div>
                      </div>
                    )}
                    {selectedDoc.type === 'quote' && selectedDoc.status === 'declined' && (
                      <p data-testid="decline-reason" className="text-xs text-slate-600">Declined{selectedDoc.declinedAt ? ` on ${selectedDoc.declinedAt.slice(0, 10)}` : ''}{selectedDoc.declineReason ? `: ${selectedDoc.declineReason}` : '.'}</p>
                    )}

                    {/* 4-State Interactive Stepper Toggle */}
                    <div className="grid grid-cols-4 gap-1 bg-white p-1 rounded-xl border border-slate-200/60 shadow-2xs">
                      {statusOptionsFor(selectedDoc.type).map((st) => {
                        const isCurrent = selectedDoc.status === st;
                        let activeStyle = 'bg-slate-800 text-white shadow-xs';
                        if (st === 'draft') activeStyle = 'bg-slate-700 text-white shadow-xs';
                        if (st === 'sent') activeStyle = 'bg-sky-600 text-white shadow-xs';
                        if (st === 'partial') activeStyle = 'bg-amber-600 text-white shadow-xs';
                        if (st === 'paid') activeStyle = 'bg-emerald-600 text-white shadow-xs';

                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              if (st === 'partial') {
                                setPaymentModalDoc(selectedDoc);
                              } else {
                                handleDirectStatusChange(selectedDoc, st);
                              }
                            }}
                            className={`py-1.5 px-1 rounded-lg text-[10px] font-bold capitalize transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                              isCurrent ? activeStyle : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <span>{st}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Secondary Context Actions */}
                    <div className="flex items-center gap-1.5 pt-1 justify-end flex-wrap">
                      {selectedDoc.type === 'invoice' && selectedDoc.status !== 'paid' && selectedDoc.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => setPaymentModalDoc(selectedDoc)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-2.5 py-1 rounded-lg text-[10px] transition-all flex items-center gap-1 cursor-pointer shadow-xs"
                          title="Record a payment in any currency, with exchange rate and fees"
                        >
                          <DollarSign className="w-3 h-3" /> Record payment
                        </button>
                      )}

                      {selectedDoc.type === 'invoice' && selectedDoc.status !== 'paid' && selectedDoc.status !== 'cancelled' && selectedDoc.status !== 'draft' && (
                        <button
                          type="button"
                          onClick={() => setDepositFor(selectedDoc.id)}
                          className="bg-white hover:bg-slate-50 border border-emerald-600 text-emerald-700 font-bold px-2.5 py-1 rounded-lg text-[10px] transition-all flex items-center gap-1 cursor-pointer"
                          title="One bank deposit paid this and other invoices"
                        >
                          <DollarSign className="w-3 h-3" /> One deposit, several invoices
                        </button>
                      )}

                      {selectedDoc.type === 'invoice' && selectedDoc.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => handleOpenCancelModal(selectedDoc)}
                          className="bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold px-2 py-1 rounded-lg text-[10px] transition-all cursor-pointer flex items-center gap-1"
                        >
                          <AlertTriangle className="w-3 h-3" /> Cancel
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Visual conversion banner */}
                {selectedDoc.type !== 'receipt' && selectedDoc.type !== 'credit_note' && selectedDoc.status !== 'paid' && selectedDoc.status !== 'cancelled'
                  && !(selectedDoc.type === 'quote' && data.documents.some(d => d.sourceQuoteId === selectedDoc.id && !d.isDeposit)) && (
                  <div className="bg-amber-50 border border-amber-100 p-3 rounded-2xl flex items-center justify-between text-xs text-amber-800">
                    <span className="font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-500 fill-amber-500" />
                      Ready for the next step?
                    </span>
                    <button
                      onClick={() => handleQuickConvert(selectedDoc)}
                      className="bg-amber-600 text-white font-bold py-1 px-2.5 rounded-lg text-[10px] hover:bg-amber-700 transition-all flex items-center gap-0.5 cursor-pointer"
                    >
                      Convert to {selectedDoc.type === 'quote' ? 'invoice' : 'receipt'} <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {/* Deposit for a booking */}
                {selectedDoc.type === 'quote' && (selectedDoc.status === 'sent' || selectedDoc.status === 'accepted') && depositAmount(selectedDoc) && (() => {
                  const existing = data.documents.find(d => d.isDeposit && d.sourceQuoteId === selectedDoc.id && d.status !== 'cancelled');
                  return (
                    <div className="bg-violet-50 border border-violet-100 p-3 rounded-2xl flex items-center justify-between gap-2 text-xs text-violet-900">
                      <span className="font-semibold">{existing ? `Deposit invoice #${existing.documentNumber} (${existing.status})` : `Deposit: ${selectedDoc.currency || data.userProfile.defaultCurrency || PACK_CURRENCY} ${depositAmount(selectedDoc)!.toFixed(2)} before VAT`}</span>
                      {existing ? (
                        <button onClick={() => setSelectedDoc(existing)} className="bg-white border border-violet-200 font-bold py-1 px-2.5 rounded-lg text-[10px] cursor-pointer">Open</button>
                      ) : (
                        <button onClick={() => handleCreateDepositInvoice(selectedDoc)} className="bg-violet-600 text-white font-bold py-1 px-2.5 rounded-lg text-[10px] hover:bg-violet-700 cursor-pointer">Create deposit invoice</button>
                      )}
                    </div>
                  );
                })()}

                {/* Make this a recurring retainer quick action banner */}
                {selectedDoc.type === 'invoice' && (
                  <div className="bg-sky-50 border border-sky-100 p-3 rounded-2xl flex items-center justify-between text-xs text-sky-800">
                    <div className="flex items-center gap-1.5 min-w-0 pr-2">
                      <RefreshCw className="w-4 h-4 text-sky-600 shrink-0" />
                      <span className="font-semibold text-[11px] truncate">Bill this client on a schedule?</span>
                    </div>
                    <button
                      onClick={() => handleConvertInvoiceToRetainer(selectedDoc)}
                      className="bg-sky-600 text-white font-bold py-1 px-2.5 rounded-lg text-[10px] hover:bg-sky-700 transition-all shrink-0 cursor-pointer flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Make retainer
                    </button>
                  </div>
                )}

                {/* Printable Invoice Container */}
                <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-md space-y-5 print:p-0 font-sans text-slate-600 text-[11px] leading-relaxed relative">
                  
                  {/* Business Branding Ribbon */}
                  {(() => {
                    const docBiz = data.businesses.find(b => b.id === selectedDoc.businessId) || activeBusiness;
                    return (
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            {(!docBiz?.logoType || docBiz?.logoType === 'symbol') && (
                              <div 
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
                                style={{ backgroundColor: docBiz?.colorTheme || '#0284c7' }}
                              >
                                {docBiz?.logoSymbol === 'Briefcase' && <Briefcase className="w-4.5 h-4.5" />}
                                {docBiz?.logoSymbol === 'Building2' && <Building2 className="w-4.5 h-4.5" />}
                                {docBiz?.logoSymbol === 'ShieldCheck' && <ShieldCheck className="w-4.5 h-4.5" />}
                                {docBiz?.logoSymbol === 'Sparkles' && <Sparkles className="w-4.5 h-4.5" />}
                                {(!docBiz?.logoSymbol || docBiz?.logoSymbol === 'Waves') && <Waves className="w-4.5 h-4.5" />}
                              </div>
                            )}
                            {docBiz?.logoType === 'text' && (
                              <div 
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-white tracking-wider shrink-0"
                                style={{ backgroundColor: docBiz?.colorTheme || '#0284c7' }}
                              >
                                {docBiz?.logoText || 'LOGO'}
                              </div>
                            )}
                            {docBiz?.logoType === 'image' && docBiz?.logoUrl && (
                              <img 
                                src={docBiz.logoUrl} 
                                alt="Logo" 
                                className="h-8 w-auto object-contain shrink-0"
                                referrerPolicy="no-referrer"
                              />
                            )}
                            <h3 className="font-extrabold text-slate-800 text-sm">{docBiz?.name || data.userProfile.name}</h3>
                          </div>
                          {tradingAsLine(docBiz) && <p className="text-slate-600 text-[10px]">{tradingAsLine(docBiz)}</p>}
                          <p className="text-slate-400 text-[10px]">{docBiz?.address || ''}</p>
                          <p className="text-slate-400 text-[10px]">TIN: <span className="font-mono font-bold text-slate-700">{docBiz?.tin || data.userProfile.tin}</span></p>
                        </div>

                        <div className="text-right flex flex-col items-end">
                          <span className="font-mono font-black text-xs text-sky-700 uppercase block tracking-wider">
                            {selectedDoc.type === 'invoice' ? 'TAX INVOICE' : selectedDoc.type.toUpperCase()}
                          </span>
                          <span className="font-mono font-bold text-slate-800 text-xs mt-0.5 block">{numberLabel(selectedDoc.documentNumber)}</span>
                          <span className="text-[10px] text-slate-400 mt-0.5 block">Issued: {selectedDoc.issueDate}</span>
                          {selectedDoc.dueDate && (
                            <span className="text-[10px] text-slate-400 block">Due: {selectedDoc.dueDate}</span>
                          )}

                          {/* Autogenerated QR Code for Document Verification & Online Pay */}
                          <div 
                            onClick={() => setShowOnlineDocModal(true)}
                            className="mt-2 bg-slate-50 hover:bg-sky-50/80 p-1.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col items-center gap-0.5 cursor-pointer transition-all hover:scale-105"
                            title="Open online version"
                          >
                            <QRCodeSVG
                              value={documentPublicUrl(selectedDoc) || 'Save the document to get its link'}
                              size={52}
                              level="M"
                            />
                            <span className="text-[7px] font-mono font-black text-sky-800 uppercase tracking-tighter flex items-center gap-0.5">
                              <ExternalLink className="w-2 h-2" /> Scan or view online
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Bill To */}
                  {(() => {
                    const client = data.clients.find(c => c.id === selectedDoc.clientId);
                    return (
                      <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100">
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Bill to</span>
                        <h4 className="font-bold text-slate-800 text-xs mt-0.5">{client?.name || 'Client'}</h4>
                        <p className="text-slate-500 text-[10px]">{client?.email}</p>
                        <p className="text-slate-500 text-[10px]">{client?.phone}</p>
                        {client?.tin && <p className="text-slate-500 text-[10px]">TIN: <span className="font-mono font-bold">{client.tin}</span></p>}
                      </div>
                    );
                  })()}

                  {/* Items List */}
                  <div className="space-y-2">
                    <div className="border-b border-slate-200 pb-1 flex justify-between text-[9px] font-bold uppercase text-slate-400">
                      <span>Description</span>
                      <span>Total</span>
                    </div>

                    {groupLines<DocumentItem>(selectedDoc.items).map((g, gi) => (<Fragment key={gi}>
                    {g.heading && <div className="pt-1 text-[9px] font-bold uppercase tracking-wider text-slate-500" data-testid="doc-group-heading">{g.heading}</div>}
                    {g.lines.map((it, idx) => (
                      <div key={it.id || idx} className="flex justify-between items-center py-1 border-b border-slate-50">
                        <div>
                          <span className="font-bold text-slate-700 block">{it.name}</span>
                          {isReimbursement(it) ? (
                            <span className="text-[9.5px] text-slate-400 block">
                              <span className="font-bold text-amber-800">Reimbursable{it.taxable ? '' : ', no VAT'}</span>
                              {it.description ? ` · ${it.description}` : ''}
                              {it.receiptFileId && <> · <button type="button" onClick={() => openOwnFile(it.receiptFileId!).catch(err => void appAlert(err.message))} className="underline text-sky-700 cursor-pointer">receipt</button></>}
                            </span>
                          ) : (
                            <span className="text-[9.5px] text-slate-400">{it.quantity} x {formatMoney(it.rate, selectedDoc.currency || data.userProfile.defaultCurrency)}</span>
                          )}
                        </div>
                        <span className="font-mono font-bold text-slate-800">
                          {formatMoney(it.total, selectedDoc.currency || data.userProfile.defaultCurrency)}
                        </span>
                      </div>
                    ))}
                    {g.heading && <div className="flex justify-between text-[10px] font-bold text-slate-500 pb-1" data-testid="doc-group-subtotal"><span>{g.heading} subtotal</span><span className="font-mono">{formatMoney(g.subtotal || 0, selectedDoc.currency || data.userProfile.defaultCurrency)}</span></div>}
                    </Fragment>))}
                  </div>

                  {/* Totals Calculation */}
                  <div className="space-y-1.5 pt-2 border-t border-slate-200 text-[10px]">
                    <div className="flex justify-between text-slate-500">
                      <span>Subtotal:</span>
                      <span className="font-mono">{formatMoney(selectedDoc.subtotal, selectedDoc.currency || data.userProfile.defaultCurrency)}</span>
                    </div>
                    <DocAdjustmentRows doc={selectedDoc} currency={selectedDoc.currency || data.userProfile.defaultCurrency} position="before" colon />

                    {selectedDoc.appliedTaxes && selectedDoc.appliedTaxes.length > 0 ? (
                      selectedDoc.appliedTaxes.map((tax) => (
                        <div key={tax.id} className="flex justify-between text-sky-800">
                          <span>{chargeLabel(tax)}:</span>
                          <span className="font-mono">{formatMoney(tax.amount, selectedDoc.currency || data.userProfile.defaultCurrency)}</span>
                        </div>
                      ))
                    ) : (
                      <div className="flex justify-between text-slate-500">
                        <span>Fiji VAT ({selectedDoc.vatRate || PACK_VAT_RATE}%):</span>
                        <span className="font-mono">{formatMoney((selectedDoc.vatAmount || 0), selectedDoc.currency || data.userProfile.defaultCurrency)}</span>
                      </div>
                    )}

                    {selectedDoc.appliedFees && selectedDoc.appliedFees.length > 0 && (
                      selectedDoc.appliedFees.map((fee) => (
                        <div key={fee.id} className="flex justify-between text-emerald-800">
                          <span>{fee.name} ({fee.rateType === 'flat' ? `$${fee.rate}` : `${fee.rate}%`}):</span>
                          <span className="font-mono">{formatMoney(fee.amount, selectedDoc.currency || data.userProfile.defaultCurrency)}</span>
                        </div>
                      ))
                    )}

                    <DocAdjustmentRows doc={selectedDoc} currency={selectedDoc.currency || data.userProfile.defaultCurrency} position="after" colon />
                    <div className="flex justify-between text-slate-900 font-black text-xs pt-1.5 border-t border-slate-200">
                      <span>Total due:</span>
                      <span className="font-mono text-sky-700">{formatMoney(selectedDoc.total, selectedDoc.currency || data.userProfile.defaultCurrency)}</span>
                    </div>
                    {(() => {
                      const home = data.userProfile.defaultCurrency || PACK_CURRENCY;
                      const cur = selectedDoc.currency || home;
                      if (cur === home || !(selectedDoc.total > 0)) return null;
                      const homeTotal = docHomeTotal(data, selectedDoc);
                      const homeVat = selectedDoc.total ? (selectedDoc.vatAmount || 0) * (homeTotal / selectedDoc.total) : 0;
                      return (
                        <div className="text-[10px] text-slate-500 pt-1 space-y-0.5" data-testid="home-equivalent">
                          <div className="flex justify-between"><span>About {home} (at the current rate{selectedDoc.status === 'paid' ? ', as received' : ''}):</span><span className="font-mono">{formatMoney(homeTotal, home)}</span></div>
                          {(selectedDoc.vatAmount || 0) > 0 && <div className="flex justify-between"><span>of which VAT ({home}):</span><span className="font-mono">{formatMoney(homeVat, home)}</span></div>}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Bank Details */}
                  {activeBusiness?.bankDetails && (
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-[9px] text-slate-500">
                      <span className="font-bold text-slate-700 uppercase block mb-0.5">Bank details:</span>
                      <p className="whitespace-pre-line leading-tight font-mono">{activeBusiness.bankDetails}</p>
                    </div>
                  )}

                  {/* Notes */}
                  {selectedDoc.notes && (
                    <div className="text-[9.5px] text-slate-400">
                      <span className="font-bold text-slate-500 block">Terms and notes:</span>
                      <p className="mt-0.5 leading-tight">{selectedDoc.notes}</p>
                    </div>
                  )}

                  {/* Payment Records & Attachments Section */}
                  <div className="bg-slate-50/80 p-3 rounded-2xl border border-slate-200/80 space-y-2">
                    <PaymentAttachmentWidget
                      attachments={selectedDoc.paymentAttachments || []}
                      onChange={(newAtts) => {
                        const updated = {
                          ...selectedDoc,
                          paymentAttachments: newAtts,
                          updatedAt: new Date().toISOString()
                        };
                        const updatedDocs = data.documents.map(d => d.id === selectedDoc.id ? updated : d);
                        onUpdateData({
                          ...data,
                          documents: updatedDocs
                        });
                        setSelectedDoc(updated);
                        setShareToast(`Updated attachments for #${selectedDoc.documentNumber}`);
                        setTimeout(() => setShareToast(null), 3000);
                      }}
                      title="Proof of payment"
                      description="Receipts, M-PAiSA screenshots, transfer slips or bank confirmations for this document."
                      allowCamera={true}
                    />
                  </div>
                </div>
              </div>

              {/* Sheet actions: one main action for where the document is now, the rest under More */}
              {(() => {
                const d = selectedDoc;
                const cancelled = d.status === 'cancelled';
                const payable = d.type === 'invoice' && (d.status === 'sent' || d.status === 'partial');
                const primary = cancelled
                  ? { label: 'Download PDF', icon: <Download className="w-4 h-4" />, run: () => handleOpenPdfModal(d), tone: 'bg-slate-900 hover:bg-slate-800 shadow-slate-900/10' }
                  : payable
                    ? { label: 'Record payment', icon: <CheckCircle2 className="w-4 h-4" />, run: () => setPaymentModalDoc(d), tone: 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/15' }
                    : d.status === 'draft' || d.type === 'quote'
                      ? { label: d.status === 'draft' ? 'Email to client' : 'Email again', icon: <Mail className="w-4 h-4" />, run: () => setEmailModalDoc(d), tone: 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/15' }
                      : { label: 'Download PDF', icon: <Download className="w-4 h-4" />, run: () => handleOpenPdfModal(d), tone: 'bg-slate-900 hover:bg-slate-800 shadow-slate-900/10' };
                const item = (label: string, icon: React.ReactNode, run: () => void, danger = false) => (
                  <button key={label} type="button" role="menuitem" onClick={() => { setSheetMenu(false); run(); }} className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-sm font-semibold cursor-pointer ${danger ? 'text-rose-600 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-50'}`}>
                    <span className={danger ? 'text-rose-500' : 'text-slate-400'}>{icon}</span>{label}
                  </button>
                );
                return (
                  <div className="relative p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white border-t border-slate-100">
                    {sheetMenu && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setSheetMenu(false)} aria-hidden />
                        <div role="menu" data-testid="sheet-menu" className="absolute right-3 bottom-full mb-2 z-20 w-60 bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden py-1">
                          {!cancelled && (primary.label !== 'Email to client' && primary.label !== 'Email again') && item('Email to client', <Mail className="w-4 h-4" />, () => setEmailModalDoc(d))}
                          {primary.label !== 'Download PDF' && item('Download PDF', <Download className="w-4 h-4" />, () => handleOpenPdfModal(d))}
                          {item('Client portal', <Globe className="w-4 h-4" />, () => setShowOnlineDocModal(true))}
                          {d.type === 'invoice' && (d.status === 'sent' || d.status === 'partial') && item('Send a reminder', <Bell className="w-4 h-4" />, () => setReminderDocId(d.id))}
                          {item('Share link', <Share2 className="w-4 h-4" />, () => handleShareDoc(d))}
                          {item('Print', <Printer className="w-4 h-4" />, () => window.print())}
                          <div className="my-1 border-t border-slate-100" />
                          {item('Delete', <Trash2 className="w-4 h-4" />, () => handleDeleteDoc(d.id), true)}
                        </div>
                      </>
                    )}
                    <div className="flex gap-2">
                      <button data-testid="sheet-primary" onClick={() => { setSheetMenu(false); primary.run(); }} className={`flex-1 min-w-0 text-white font-black py-3 rounded-xl text-sm flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer active:scale-[0.98] ${primary.tone}`}>
                        {primary.icon}<span className="truncate">{primary.label}</span>
                      </button>
                      <button onClick={() => { setSheetMenu(false); handleEditDocument(d); }} className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm cursor-pointer">Edit</button>
                      <button data-testid="sheet-more" type="button" aria-label="More actions" aria-haspopup="menu" aria-expanded={sheetMenu} onClick={() => setSheetMenu(v => !v)} className={`relative z-20 px-3 py-3 rounded-xl font-bold cursor-pointer ${sheetMenu ? 'bg-slate-900 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-800'}`}><MoreHorizontal className="w-5 h-5" /></button>
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Retainer Schedule Creator / Editor Modal */}
      {showRetainerEditor && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-3xl w-full max-w-md max-h-[85vh] sm:max-h-[88vh] shadow-2xl border border-slate-100 flex flex-col overflow-hidden text-left min-w-0"
          >
            <div className="flex justify-between items-center p-4 sm:p-5 pb-3 border-b border-slate-100 shrink-0">
              <h3 className="text-xs font-black text-slate-800 flex items-center gap-1.5 uppercase tracking-wide truncate">
                <RefreshCw className="w-4 h-4 text-sky-500 shrink-0" />
                <span>{editingRetainer ? 'Edit retainer' : 'New retainer'}</span>
              </h3>
              <button 
                onClick={() => setShowRetainerEditor(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-xs p-1 cursor-pointer shrink-0 ml-2"
              >
                ✕
              </button>
            </div>

            <form id="retainer-editor-form" onSubmit={handleSubmitRetainer} className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5 py-3 space-y-3.5 text-xs text-slate-600 min-w-0 w-full scrollbar-none">
              
              {/* Business Venture and Client Selection */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Business</label>
                  <select
                    value={retBusinessId}
                    onChange={(e) => setRetBusinessId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-2.5 text-xs mt-1"
                  >
                    {data.businesses.map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Client *</label>
                  <select
                    required
                    value={retClientId}
                    onChange={(e) => setRetClientId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-2.5 text-xs mt-1"
                  >
                    <option value="">Choose a client</option>
                    {data.clients.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Retainer Plan Name */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Retainer name *</label>
                <input
                  type="text"
                  required
                  value={retProjectName}
                  onChange={(e) => setRetProjectName(e.target.value)}
                  placeholder="e.g. Monthly website maintenance"
                  className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs mt-1 font-semibold text-slate-800"
                />
              </div>

              {/* Linked Project & Currency */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Project (optional)</label>
                  <select
                    value={retProjectId}
                    onChange={(e) => {
                      const pId = e.target.value;
                      setRetProjectId(pId);
                      if (pId) {
                        const p = (data.projects || []).find(prj => prj.id === pId);
                        if (p?.currency) setRetCurrency(p.currency);
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs mt-1"
                  >
                    <option value="">No project</option>
                    {(data.projects || []).filter(p => !retBusinessId || p.businessId === retBusinessId).map(p => (
                      <option key={p.id} value={p.id}>{p.name} {p.currency ? `(${p.currency})` : ''}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Currency *</label>
                    <button
                      type="button"
                      onClick={() => setShowFxCalculator(true)}
                      className="text-[9.5px] font-bold text-sky-600 hover:text-sky-800 flex items-center gap-0.5 cursor-pointer"
                    >
                      <Calculator className="w-2.5 h-2.5" /> Calculator
                    </button>
                  </div>
                  <select
                    value={retCurrency}
                    onChange={(e) => setRetCurrency(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-150 rounded-xl py-2 px-3 text-xs mt-1 font-bold text-sky-800"
                  >
                    {orderedCurrencies(data.userProfile?.otherCurrencies, data.userProfile?.defaultCurrency).map(c => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.code} ({c.symbol}) - {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Schedule Frequency & Billing Day */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Billing interval *</label>
                  <select
                    value={retInterval}
                    onChange={(e) => setRetInterval(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs mt-1 font-bold text-slate-800"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly (every 3 months)</option>
                    <option value="bi-weekly">Fortnightly</option>
                    <option value="annual">Yearly</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    {retInterval === 'monthly' ? 'Day of month (1–28) *' : 'Billing day'}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={28}
                    value={retBillingDay}
                    onChange={(e) => setRetBillingDay(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs mt-1 font-bold text-slate-800"
                  />
                </div>
              </div>

              {/* Payment Terms & Auto-Send Status */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Payment terms</label>
                  <select
                    value={retPaymentTermsDays}
                    onChange={(e) => setRetPaymentTermsDays(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs mt-1"
                  >
                    <option value={7}>Net 7 days</option>
                    <option value={14}>Net 14 days</option>
                    <option value={30}>Net 30 days</option>
                    <option value={0}>Due on receipt</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">New invoices</label>
                  <select
                    value={retAutoSendMode}
                    onChange={(e) => setRetAutoSendMode(e.target.value as 'draft' | 'sent')}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs mt-1"
                  >
                    <option value="sent">Mark as sent</option>
                    <option value="draft">Save as draft to review</option>
                  </select>
                </div>
              </div>

              {/* Start Date & End Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <DateInput
                  label="Start date"
                  required
                  value={retStartDate}
                  onChange={setRetStartDate}
                  placeholder="Select start date"
                  align="left"
                  customPresets={[
                    { label: 'Today', special: 'today' },
                    { label: '1st of next month', monthsOffset: 1 },
                  ]}
                />

                <DateInput
                  label="End date (optional)"
                  min={retStartDate}
                  value={retEndDate}
                  onChange={setRetEndDate}
                  placeholder="No end date"
                  align="right"
                  customPresets={[
                    { label: '+6 months', monthsOffset: 6 },
                    { label: '+1 year', monthsOffset: 12 },
                  ]}
                />
              </div>

              {/* Itemized Retainer Line Items Builder */}
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex justify-between items-center">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Line items ({retItems.length})
                  </label>
                </div>

                {/* Line item inputs */}
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[8.5px] font-bold text-slate-400 uppercase">From catalog</label>
                      <select
                        value={retSelectedCatalogItemId}
                        onChange={(e) => handleRetCatalogSelect(e.target.value)}
                        className="w-full bg-white border border-slate-100 rounded-lg py-1 px-2 text-[10px] mt-0.5"
                      >
                        <option value="">Choose a service</option>
                        <option value="custom">Custom item</option>
                        {data.services.filter(s => s.isActive !== false && (!s.businessId || s.businessId === (retBusinessId || data.activeBusinessId))).map(s => (
                          <option key={s.id} value={s.id}>{s.name} (${s.rate})</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[8.5px] font-bold text-slate-400 uppercase">Description</label>
                      <input
                        type="text"
                        value={retItemName}
                        onChange={(e) => setRetItemName(e.target.value)}
                        placeholder="e.g. 10-hour retainer package"
                        className="w-full bg-white border border-slate-100 rounded-lg py-1 px-2 text-[10px] mt-0.5"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[8.5px] font-bold text-slate-400 uppercase">Quantity</label>
                      <input
                        type="number"
                        min={0.5}
                        step="any"
                        value={retItemQty}
                        onChange={(e) => setRetItemQty(Number(e.target.value))}
                        className="w-full bg-white border border-slate-100 rounded-lg py-1 px-2 text-[10px] mt-0.5"
                      />
                    </div>

                    <div>
                      <label className="block text-[8.5px] font-bold text-slate-400 uppercase">Rate ({data.userProfile.defaultCurrency})</label>
                      <input
                        type="number"
                        step="0.01"
                        inputMode="decimal"
                        min={0}
                        value={retItemRate}
                        onChange={(e) => setRetItemRate(Number(e.target.value))}
                        className="w-full bg-white border border-slate-100 rounded-lg py-1 px-2 text-[10px] mt-0.5"
                      />
                    </div>

                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={handleAddRetItemLine}
                        className="w-full bg-sky-600 hover:bg-sky-700 text-white font-bold py-1.5 rounded-lg text-[10px] transition-all cursor-pointer text-center"
                      >
                        + Add item
                      </button>
                    </div>
                  </div>
                </div>

                {/* Items Added List */}
                <div className="space-y-1.5">
                  {retItems.map((it, idx) => editingLineId !== null && editingLineId === it.id ? (
                    <LineItemEditForm
                      key={it.id}
                      item={it}
                      currency={data.userProfile.defaultCurrency}
                      onDraftChange={setDraftLine}
                      documentTotal={retCalculatedTotals.total}
                      documentTotalLabel="Amount per invoice incl. VAT"
                      onCancel={stopEditingLine}
                      onSave={updated => { setRetItems(retItems.map(x => x.id === it.id ? updated : x)); stopEditingLine(); }}
                    />
                  ) : (
                    <div key={it.id || idx} className="bg-slate-50 p-2 rounded-xl border border-slate-100 flex justify-between items-center text-[10.5px]">
                      <div className="min-w-0 pr-2">
                        <span className="font-bold text-slate-800 block truncate">{it.name}</span>
                        <span className="text-[9px] text-slate-400">
                          {it.quantity} x {formatMoney(Number(it.rate), data.userProfile.defaultCurrency)}
                        </span>
                        {it.description && <span className="text-[9px] text-slate-500 block line-clamp-2">{it.description}</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-800">
                          ${(it.total || it.quantity * it.rate).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        {it.id && (
                          <button
                            type="button"
                            onClick={() => setEditingLineId(it.id)}
                            className="p-1 text-slate-400 hover:text-sky-600 rounded cursor-pointer"
                            aria-label={`Edit ${it.name}`}
                            title="Edit line"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveRetItemLine(it.id)}
                          className="p-1 text-slate-400 hover:text-rose-500 rounded cursor-pointer"
                          aria-label={`Delete ${it.name}`}
                          title="Delete line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Totals Summary */}
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-500 text-[10.5px]">
                    <span>Subtotal</span>
                    <span className="font-mono font-bold">{formatMoney(retCalculatedTotals.subtotal, data.userProfile.defaultCurrency)}</span>
                  </div>
                  <div className="flex justify-between text-slate-500 text-[10.5px]">
                    <span>Fiji {retCalculatedTotals.vatRate}% VAT</span>
                    <span className="font-mono">{formatMoney(retCalculatedTotals.vatAmount, data.userProfile.defaultCurrency)}</span>
                  </div>
                  <div className="flex justify-between font-black text-slate-900 pt-1 border-t border-slate-200">
                    <span>Amount per invoice</span>
                    <span className="font-mono text-sky-700">{formatMoney(retCalculatedTotals.total, data.userProfile.defaultCurrency)}</span>
                  </div>
                </div>
              </div>

              {/* Status and Auto Generate Toggle */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Status</label>
                  <select
                    value={retStatus}
                    onChange={(e) => setRetStatus(e.target.value as 'active' | 'paused')}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs mt-1 font-bold text-slate-800"
                  >
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                  </select>
                </div>

                <div className="flex flex-col justify-center bg-slate-50 p-2 rounded-xl border border-slate-100 mt-1">
                  <span className="text-[9px] font-extrabold text-slate-700">Auto-invoice</span>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-[8.5px] text-slate-400">Create invoices automatically</span>
                    <input
                      type="checkbox"
                      checked={retAutoGenerate}
                      onChange={(e) => setRetAutoGenerate(e.target.checked)}
                      className="w-4 h-4 rounded text-sky-600 border-slate-300 focus:ring-0 cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Payment instructions and notes</label>
                <textarea
                  value={retNotes}
                  onChange={(e) => setRetNotes(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-50 border border-slate-100 rounded-xl py-2 px-3 text-xs mt-1"
                />
              </div>
            </form>

            {/* Fixed Bottom Action Bar */}
            <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-200/80 shrink-0 flex gap-2.5 z-10">
              <button
                type="button"
                onClick={() => setShowRetainerEditor(false)}
                className="flex-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs transition-all text-center cursor-pointer shadow-xs active:scale-95"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="retainer-editor-form"
                className="flex-1 bg-sky-600 hover:bg-sky-700 active:bg-sky-800 text-white font-bold py-2.5 rounded-xl text-xs transition-all text-center shadow-md shadow-sky-600/20 cursor-pointer active:scale-95"
              >
                {editingRetainer ? 'Save' : 'Create retainer'}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Online Document Portal Viewer Modal with Scannable QR Code */}
      {/* Confirmation messages */}
      {shareToast && (
        <div role="status" className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100%-2rem)] bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg">
          {shareToast}
        </div>
      )}

      {/* Cancel invoice */}
      {showCancelModal && docToCancel && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4" onClick={() => setShowCancelModal(false)}>
          <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 text-left" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-slate-900">Cancel invoice #{docToCancel.documentNumber}</h3>
            <p className="text-xs text-slate-500">The invoice is marked cancelled and kept for your records.</p>
            <label className="block text-[11px] font-semibold text-slate-700">
              Reason
              <select
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs"
              >
                <option>Client cancelled the order</option>
                <option>Issued by mistake</option>
                <option>Wrong amount or details</option>
                <option>Replaced by a new invoice</option>
                <option>Other</option>
              </select>
            </label>
            <label className="block text-[11px] font-semibold text-slate-700">
              Notes (optional)
              <textarea
                value={cancelNotes}
                onChange={e => setCancelNotes(e.target.value)}
                rows={2}
                className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs"
              />
            </label>
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input type="checkbox" checked={generateCreditNote} onChange={e => setGenerateCreditNote(e.target.checked)} className="mt-0.5" />
              <span>Issue a credit note for {formatMoney(docToCancel.total, docToCancel.currency || data.userProfile.defaultCurrency || PACK_CURRENCY)}</span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowCancelModal(false)} className="text-xs font-bold px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer">
                Keep invoice
              </button>
              <button type="button" onClick={handleConfirmCancelInvoice} className="text-xs font-bold px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white cursor-pointer">
                Cancel invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {showOnlineDocModal && selectedDoc && (
        <OnlineDocumentModal
          document={selectedDoc}
          business={data.businesses.find(b => b.id === selectedDoc.businessId) || activeBusiness}
          client={data.clients.find(c => c.id === selectedDoc.clientId)}
          userProfile={data.userProfile}
          onClose={() => setShowOnlineDocModal(false)}
          onMarkPaid={(docId, paymentMethod) => {
            // Recorded as a payment of the balance, today, so it has a date, a ledger entry and a receipt.
            const next = applyConfirmedPayment(data, docId, { paymentMethod: paymentMethod || 'M-Paisa', makeReceipt: true });
            if (next === data) return;
            onUpdateData(next);
            const after = next.documents.find(d => d.id === docId);
            setSelectedDoc(prev => prev && after ? after : prev);
          }}
          onAcceptQuote={(docId) => {
            const updatedDocs = data.documents.map(d => 
              d.id === docId ? { ...d, status: 'accepted' as const } : d
            );
            onUpdateData({ ...data, documents: updatedDocs });
            setSelectedDoc(prev => prev ? { ...prev, status: 'accepted' as const } : null);
          }}
        />
      )}

      {managePaymentsId && <InvoicePaymentsModal data={data} docId={managePaymentsId} onUpdateData={(d) => { onUpdateData(d); setSelectedDoc(prev => prev ? (d.documents.find(x => x.id === prev.id) || prev) : null); }} onClose={() => setManagePaymentsId(null)} />}

      {/* Foreign / Local Currency Payment Logging Modal with FX and Deduction Calculator */}
      {depositFor && <SplitDepositModal data={data} startDocId={depositFor} onUpdateData={onUpdateData} onClose={() => setDepositFor(null)} />}
      <RecordPaymentModal
        isOpen={!!paymentModalDoc}
        document={paymentModalDoc}
        data={data}
        onClose={() => setPaymentModalDoc(null)}
        onConfirmPayment={handleConfirmPayment}
      />

      {/* PDF Export & Document Generator Modal */}
      {pdfModalDoc && (
        <PdfExportModal
          isOpen={!!pdfModalDoc}
          onClose={() => setPdfModalDoc(null)}
          document={pdfModalDoc}
          business={data.businesses.find(b => b.id === pdfModalDoc.businessId) || activeBusiness}
          client={data.clients.find(c => c.id === pdfModalDoc.clientId)}
          userProfile={data.userProfile}
          onOpenEmailModal={() => setEmailModalDoc(pdfModalDoc)}
        />
      )}

      {reminderDocId && (() => {
        const o = owedInvoices(data, new Date().toISOString().slice(0, 10), null as any).find(x => x.doc.id === reminderDocId);
        return o ? <ReminderModal owed={o} client={data.clients.find(c => c.id === o.doc.clientId)} businessName={data.businesses.find(b => b.id === o.doc.businessId)?.name || activeBusiness?.name || 'us'} onClose={() => setReminderDocId(null)}
          onReminderSent={doc => { onUpdateData({ ...data, documents: data.documents.map(d => d.id === doc.id ? doc : d) }); if (selectedDoc?.id === doc.id) setSelectedDoc(doc); }} /> : null;
      })()}

      {/* Transactional Email Dispatch Modal */}
      {emailModalDoc && (
        <EmailDocumentModal
          isOpen={!!emailModalDoc}
          onClose={() => setEmailModalDoc(null)}
          document={emailModalDoc}
          business={data.businesses.find(b => b.id === emailModalDoc.businessId) || activeBusiness}
          client={data.clients.find(c => c.id === emailModalDoc.clientId)}
          userProfile={data.userProfile}
          consultantEmail={data.userProfile.email}
          onDocumentUpdated={(updatedDoc) => {
            onUpdateData({
              ...data,
              documents: data.documents.map(d => d.id === updatedDoc.id ? updatedDoc : d)
            });
            if (selectedDoc && selectedDoc.id === updatedDoc.id) {
              setSelectedDoc(updatedDoc);
            }
          }}
        />
      )}

      {/* Exchange Rate Calculator Utility Modal */}
      <ExchangeRateCalculatorModal
        isOpen={showFxCalculator}
        onClose={() => setShowFxCalculator(false)}
        homeCurrency={activeBusiness?.currency || data.userProfile.defaultCurrency || PACK_CURRENCY}
        defaultTargetCurrency={docCurrency !== (activeBusiness?.currency || PACK_CURRENCY) ? docCurrency : (activeBusiness?.workingCurrencies?.find(c => c !== (activeBusiness?.currency || PACK_CURRENCY)) || 'AUD')}
        defaultAmount={1000}
        workingCurrencies={activeBusiness?.workingCurrencies}
        customExchangeRates={activeBusiness?.customExchangeRates}
        data={data}
        onCreateDocumentWithFx={handleCreateDocFromFx}
      />

      {/* Subscription Paywall Modal */}
      {showPaywallModal && (
        <SubscriptionPaywallModal
          currentPlan={data.platformSettings?.activePlan || 'free'}
          reason={paywallReason}
          onClose={() => {
            setShowPaywallModal(false);
            setPaywallReason(undefined);
          }}
          onUpgradePlan={(newPlan, paymentDetails) => {
            const updatedSettings = {
              ...(data.platformSettings || {}),
              activePlan: newPlan
            };
            onUpdateData({ ...data, platformSettings: updatedSettings as any });
          }}
        />
      )}
    </div>
  );
}
