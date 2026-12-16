import { effectiveStatus } from "../src/lib/quoteStatus";
import { serverFeatureProblem, serverLimitDetails } from "./billing";
import { usageOf } from "../src/lib/billing";
import crypto from "crypto";
import { z } from "zod";
import { readWorkspace, updateWorkspace, WorkspaceMissing } from "./workspace";
import { appUrl } from "./notify";
import { suggestDocumentNumber } from "../src/lib/documentNumbers";
import { generateShareToken } from "../src/lib/documentLinks";
import { getDocumentHomeValues } from "../src/lib/currencies";
import { todayIn, addDays, daysBetween } from "../src/lib/retainers";
import { computeVatReturn, vatPeriod } from "../src/lib/vatReturn";
import { lineTotals, reimbursementLines, linkBilledExpenses, isReimbursement } from "../src/lib/invoiceTotals";
import { documentDefaults } from "../src/lib/documentTerms";
import type { ActivityLog, Client, CRMData, CRMDocument, ExpenseRecord, ProductService } from "../src/types";
import { gearLink } from "../src/lib/gearSync";
import { docVatCode, lineVatCode } from "../src/lib/vatCodes";
import { withPaymentTotals, balanceDueOf, amountPaidOf } from "../src/lib/documentPayments";
import { recordPayment } from "../src/lib/payments";
import { accountBalances } from "../src/lib/journal";
import { ownerAccountOf } from "../src/lib/expenseUse";
import { buildAssistantExpense, type AssistantExpenseInput } from "../src/lib/expenseAdd";
import { proposeChange, actorOf, ChangeError, audit } from "./pendingChanges";
import { paymentDuplicate } from "../src/lib/pendingChanges";
import { linkPaymentToLedger } from "../src/lib/ledgerGaps";
import { changeProblems, cleanLocks } from "../src/lib/periodLocks";
import { ownFile, markAttached, parseUpload, storeFile, FileError, UNATTACHED_DAYS } from "./files";
import { applyVendorDefault, withBusinessUse, claimableOf, businessUseOf, paidByOf } from "../src/lib/expenseUse";
import { PACK_CURRENCY, PACK_VAT_RATE } from "../src/lib/countryPack";

// Operations behind the public API (/api/v1) and the MCP server (/mcp). Both call these, so they
// behave the same. Reads return trimmed public shapes, never portal tokens, PINs or attachments.
// Writes are limited to things that don't reach a client: new clients, draft quotes and invoices,
// and expenses. Nothing here sends email or marks anything paid.

export class ApiError extends Error {
  /** Extra fields for the JSON error body (e.g. a plan limit's details on 402). */
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

/** The JSON body for an ApiError: { error, ...details }. */
export const errorBody = (err: ApiError) => ({ error: err.message, ...(err.extra || {}) });

async function load(uid: string): Promise<CRMData> {
  const ws = await readWorkspace(uid);
  if (!ws) throw new ApiError(404, new WorkspaceMissing().message);
  return ws.data;
}

const homeCurrency = (data: CRMData) => data.userProfile.defaultCurrency || PACK_CURRENCY;
const round2 = (n: number) => Math.round(n * 100) / 100;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;

// ---------- Public shapes ----------

/** The signed-in, in-app link to a document (App.tsx opens it from ?tab=billing&open=<id>). */
export const documentAppUrl = (docId: string) => appUrl(`/?tab=billing&open=${encodeURIComponent(docId)}`);

function businessView(b: any) {
  return { id: b.id, name: b.name, legalName: b.legalName || null, tradingAs: b.legalName ? `${b.legalName} trading as ${b.name}` : null, currency: b.currency || null, tin: b.tin || null, isPrimary: Boolean(b.isPrimary) };
}

function clientView(c: Client) {
  return {
    id: c.id, name: c.name, contactPerson: c.contactPerson || c.contactName || null, email: c.email || null,
    phone: c.phone || null, address: c.address || null, tin: c.tin || null, currency: c.currency || null
  };
}

export function documentView(d: CRMDocument, data: CRMData, today: string) {
  const withTotals = d.type === "invoice" ? withPaymentTotals(d) : d;
  const paid = d.type === "invoice" ? amountPaidOf(withTotals) : 0;
  const balanceDue = d.type === "invoice" && d.status !== "cancelled" && d.status !== "draft" ? Math.max(0, balanceDueOf(withTotals)) : 0;
  const daysOverdue = d.type === "invoice" && balanceDue > 0 && d.dueDate ? daysBetween(d.dueDate.slice(0, 10), today) : 0;
  const shareable = d.status !== "draft" && /^[A-Za-z0-9_-]{16,64}$/.test(d.shareToken || "");
  return {
    id: d.id,
    type: d.type,
    number: d.documentNumber,
    status: d.status,
    ...(d.type === "quote" ? { expired: effectiveStatus(d, today) === "expired", validUntil: d.dueDate ? d.dueDate.slice(0, 10) : null } : {}),
    clientId: d.clientId,
    clientName: data.clients.find(c => c.id === d.clientId)?.name || null,
    businessId: d.businessId,
    projectId: d.projectId || null,
    issueDate: d.issueDate,
    dueDate: d.dueDate || null,
    currency: d.currency || homeCurrency(data),
    // The code each line counts under (its own, otherwise the document's) and the document's code; VAT is charged on Standard lines only.
    vatCode: docVatCode(d),
    vatMissed: d.vatMissed ? true : false,
    items: d.items.map(it => ({ name: it.name, description: it.description || null, quantity: it.quantity, rate: it.rate, total: it.total,
      vatCode: lineVatCode(d, it),
      ...(it.itemId ? { serviceId: it.itemId, gear: gearLink((data.services || []).find(x => x.id === it.itemId)) } : {}),
      ...(isReimbursement(it) ? { reimbursable: true, vatCharged: it.taxable === true, hasReceipt: Boolean(it.receiptFileId) } : {}) })),
    subtotal: d.subtotal,
    vatRate: d.vatRate,
    vatAmount: d.vatAmount,
    total: d.total,
    amountPaid: round2(paid),
    balanceDue,
    payments: d.type === "invoice"
      ? (withTotals.payments || []).map(p => ({ id: p.id, date: p.date, amount: p.amount, method: p.method || null, reference: p.reference || null, receiptId: p.receiptId || null }))
      : [],
    overdue: daysOverdue > 0,
    daysOverdue: Math.max(0, daysOverdue),
    notes: d.notes || null,
    onlineUrl: shareable ? appUrl(`/?doc=${encodeURIComponent(d.shareToken!)}`) : null,
    // Opens the document in Frilensa for the signed-in owner (to review and send a draft). Not a client link.
    appUrl: documentAppUrl(d.id),
    source: d.source ? { app: d.source.app, reference: d.source.reference || null, url: d.source.url || null } : null,
    clientReportedPayment: d.clientPaymentReport
      ? { method: d.clientPaymentReport.method, reference: d.clientPaymentReport.reference, status: d.clientPaymentReport.status || "pending" }
      : null
  };
}

function expenseView(e: ExpenseRecord, data?: CRMData) {
  return {
    billToClientId: e.billToClientId || null,
    billedOn: e.billedDocumentId ? data?.documents.find(d => d.id === e.billedDocumentId)?.documentNumber || e.billedDocumentId : null,
    hasReceipt: Boolean(e.receiptFile || e.receiptImage),
    receiptFileId: e.receiptFile?.id || null,
    accountId: e.accountId || null,
    id: e.id, date: e.date, vendor: e.vendor, description: e.description || null, amount: e.amount,
    currency: e.currency || null, category: e.category, paymentMethod: e.paymentMethod || null,
    vatAmount: e.vatAmount || 0, vatClaimable: Boolean(e.isVatClaimable), businessId: e.businessId || null,
    projectId: e.projectId || null, notes: e.notes || null,
    originalCurrency: e.originalCurrency || null, originalAmount: e.originalAmount ?? null, exchangeRate: e.exchangeRate ?? null,
    paidBy: paidByOf(e), businessUsePercent: businessUseOf(e), claimableAmount: claimableOf(e)
  };
}

function projectView(p: any) {
  return {
    id: p.id, name: p.name, status: p.status, clientId: p.clientId || null, businessId: p.businessId,
    startDate: p.startDate || null, endDate: p.endDate || null, budget: p.cost ?? null, currency: p.currency || null,
    openTasks: (p.tasks || []).filter((t: any) => t.status !== "done").length
  };
}

function taskView(t: any, p: any) {
  return {
    id: t.id, projectId: p.id, projectName: p.name, title: t.title, description: t.description || null,
    status: t.status || "todo", dueDate: t.dueDate || null, priority: t.priority || null,
    trackedHours: t.trackedHours || 0
  };
}

// ---------- Input schemas (shared by REST validation and MCP tool definitions) ----------

const id = z.string().min(1).max(200);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const text = (max: number) => z.string().trim().max(max);
const money = z.number().finite().min(0).max(1_000_000_000);
const limit = z.number().int().min(1).max(200).default(50);

export const listDocumentsInput = {
  type: z.enum(["invoice", "quote", "receipt", "credit_note"]).optional().describe("Document type"),
  sourceApp: z.string().trim().max(60).optional().describe("Only documents created by this app (source.app)"),
  sourceReference: z.string().trim().max(120).optional().describe("Only documents with this source.reference"),
  status: z.enum(["draft", "sent", "partial", "paid", "cancelled", "accepted", "declined", "expired"]).optional().describe("'expired' is worked out for quotes still marked sent whose valid-until date has passed (Fiji time); it is never stored"),
  clientId: id.optional(),
  businessId: id.optional(),
  overdue: z.boolean().optional().describe("Only unpaid invoices past their due date"),
  from: date.optional().describe("Issue date on or after (YYYY-MM-DD)"),
  to: date.optional().describe("Issue date on or before (YYYY-MM-DD)"),
  limit
};

export const listClientsInput = {
  search: text(100).optional().describe("Match name, contact or email"),
  limit
};

export const listExpensesInput = {
  from: date.optional(), to: date.optional(), category: text(100).optional(), businessId: id.optional(),
  unbilledForClientId: id.optional().describe("Only expenses marked to bill to this client that aren't on an invoice yet"),
  missingReceipt: z.boolean().optional().describe("Only expenses with no receipt or photo attached (attach one with upload_file then propose_attach_file)"),
  limit
};

export const summaryInput = {
  from: date.optional().describe("Start of period (YYYY-MM-DD). Default: 1 January this year"),
  to: date.optional().describe("End of period (YYYY-MM-DD). Default: today"),
  businessId: id.optional()
};

export const vatReturnInput = {
  period: z.enum(["this_month", "last_month", "this_quarter", "last_quarter", "this_half", "last_half", "this_year", "last_year"]).optional()
    .describe("A standard period. Default: last_month. Ignored when from and to are given"),
  from: date.optional().describe("Start of a custom period (YYYY-MM-DD)"),
  to: date.optional().describe("End of a custom period (YYYY-MM-DD)"),
  basis: z.enum(["invoice", "payments"]).default("invoice").describe("Invoice basis (when invoiced) or payments basis (when paid)"),
  businessId: id.optional().describe("Default: all businesses"),
  includeLines: z.boolean().default(false).describe("Include the invoices, credit notes and expenses behind the figures")
};

export const createClientInput = {
  name: text(160).min(1),
  email: z.string().trim().email().max(254).optional(),
  phone: text(40).optional(),
  address: text(300).optional(),
  tin: text(40).optional(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/).optional(),
  contactPerson: text(120).optional()
};

const gearRef = z.object({ source: z.string().trim().min(1).max(40), externalId: z.string().trim().min(1).max(120) }).strict();

const item = z.object({
  name: text(200).min(1).optional().describe("Default: the service's name"),
  description: text(1000).optional(),
  quantity: z.number().finite().positive().max(1_000_000),
  rate: money.optional().describe("Default: the service's rate. Required for a line without serviceId or gear"),
  serviceId: id.optional().describe("A service on your rate card; the line is linked to it"),
  vatCode: z.enum(["standard", "zero_rated", "exempt", "out_of_scope"]).optional().describe("This line's VAT code. Default: Standard. Only Standard lines carry VAT; the others sit on their own line of the VAT return. Drafts only: a document's codes can't be changed here once it exists"),
  gear: gearRef.optional().describe("Synced gear ({ source, externalId }); the line is linked to its day-rate service")
}).strict();

/** Same rules as on booking requests: your app's name, its own reference, and an optional https link back. */
export const sourceInput = z.object({
  app: text(60).min(1),
  reference: text(120).min(1),
  url: z.string().max(2000).url().refine(u => u.startsWith("https://"), "Must be an https URL").optional()
}).strict();

export const createDraftInput = {
  type: z.enum(["invoice", "quote"]),
  clientId: id,
  items: z.array(item).max(100).default([]).describe("Service lines. May be empty if expenseIds are given"),
  expenseIds: z.array(id).max(100).optional().describe("Expenses marked to bill to this client, added as reimbursable lines"),
  markupPercent: z.number().min(0).max(100).optional().describe("Markup on reimbursable expenses. Default 0"),
  chargeVatOnExpenses: z.boolean().optional().describe("Charge VAT on reimbursable expenses. Default false (passed on at cost)"),
  businessId: id.optional().describe("Defaults to the active business"),
  issueDate: date.optional().describe("Default: today"),
  dueInDays: z.number().int().min(0).max(365).optional().describe("Default: the business's payment terms (invoices) or quote validity (quotes)"),
  currency: z.string().trim().regex(/^[A-Z]{3}$/).optional().describe("Default: the client's or your currency"),
  vatRate: z.number().min(0).max(50).optional().describe("Percent. Default: your VAT setting"),
  projectId: id.optional(),
  notes: text(2000).optional().describe("Default: the business's terms for this document type"),
  source: sourceInput.optional().describe("Your app's name and its own reference (e.g. a rental id). Sending the same app + reference + type again returns the existing document instead of making another")
};

export const recordPaymentInput = {
  documentId: id.describe("Invoice id or number"),
  amount: z.number().finite().positive().max(1_000_000_000).describe("This payment's amount in the invoice's currency. Not more than the balance due"),
  date: date.optional().describe("Day the money was received. Default: today"),
  method: text(60).min(1).describe("e.g. Bank Transfer, Cash, M-PAiSA"),
  reference: text(200).optional().describe("Bank or transaction reference"),
  notes: text(500).optional(),
  accountId: text(80).optional().describe("Money account the payment went into (see list_accounts). Default: the account for the payment method, or the main account"),
  fjdReceived: z.number().finite().positive().max(1_000_000_000).optional().describe("Foreign-currency invoices only (required for them): how much home currency reached the account. The difference goes to bank fees and exchange differences"),
  linkTransactionId: text(120).optional().describe("Link an existing Ledger line (for example from a bank import) instead of adding a new one"),
  confirmDuplicate: z.boolean().optional().describe("Send true only after the owner says a payment that looks like a duplicate is not one"),
  idempotencyKey: text(100).min(8).optional().describe("Send the same key to retry safely: a second call with it returns the payment already recorded"),
  dryRun: z.boolean().optional().describe("Check the payment and show the result without saving anything")
};

export const addExpenseInput = {
  date,
  vendor: text(160).min(1),
  amount: money.describe("Total paid, including any VAT"),
  description: text(500).optional(),
  category: text(100).optional().describe("Default: Other Expense"),
  paymentMethod: text(60).optional(),
  vatClaimable: z.boolean().optional().describe("Whether input VAT can be claimed. Default: false"),
  vatAmount: money.optional().describe("VAT included in the amount. Worked out from your VAT rate if claimable and left out"),
  billToClientId: id.optional().describe("Mark it to bill back to this client as a reimbursable expense"),
  currency: z.string().trim().regex(/^[A-Z]{3}$/).optional(),
  originalCurrency: z.string().trim().regex(/^[A-Z]{3}$/).optional().describe("Foreign currency the charge was made in (e.g. USD). Send with originalAmount and exchangeRate; amount stays in the home currency"),
  originalAmount: money.optional().describe("The charge in originalCurrency"),
  exchangeRate: z.number().finite().positive().max(1_000_000).optional().describe("Home currency per 1 unit of originalCurrency, as applied"),
  paidBy: z.enum(["business", "owner"]).optional().describe("owner: the user paid personally, so the business owes them (their owner's account). Default: the vendor's saved default, else business"),
  businessUsePercent: z.number().finite().min(0).max(100).optional().describe("Share for the business (e.g. 50 for a shared internet plan). The full amount stays on the expense; reports and VAT use the share. Default: the vendor's saved default, else 100"),
  businessId: id.optional(),
  projectId: id.optional(),
  notes: text(1000).optional(),
  accountId: text(80).optional().describe("Money account it was paid from (see list_accounts)"),
  confirmDuplicate: z.boolean().optional().describe("Send true only after the owner says an expense that looks like a duplicate is not one"),
  idempotencyKey: text(100).min(8).optional().describe("Send the same key to retry safely: a second call with it returns the expense already added"),
  receiptFileId: text(64).optional().describe("A file made with upload_file, to keep as this expense's receipt")
};

export const listTasksInput = {
  projectId: id.optional(),
  status: z.enum(["todo", "in_progress", "done", "open"]).optional().describe("'open' means not done"),
  dueBefore: date.optional().describe("Only tasks due on or before this date"),
  limit
};

export const createTaskInput = {
  projectId: id.describe("Project to add the task to (see list_projects)"),
  title: text(200).min(1),
  description: text(2000).optional(),
  dueDate: date.optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  status: z.enum(["todo", "in_progress"]).default("todo")
};

export function parse<T extends z.ZodRawShape>(shape: T, input: unknown): z.infer<z.ZodObject<T>> {
  const result = z.object(shape).strict().safeParse(input ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, `${issue.path.join(".") || "input"}: ${issue.message}`);
  }
  return result.data;
}

// ---------- Reads ----------

export async function getAccount(uid: string) {
  const data = await load(uid);
  return {
    name: data.userProfile.name || null,
    email: data.userProfile.email || null,
    homeCurrency: homeCurrency(data),
    vatRate: data.userProfile.enableTax === false ? 0 : (data.userProfile.defaultVatRate ?? PACK_VAT_RATE),
    activeBusinessId: data.activeBusinessId || null,
    businesses: data.businesses.map(businessView)
  };
}

export async function listClients(uid: string, input: unknown) {
  const q = parse(listClientsInput, input);
  const data = await load(uid);
  const needle = q.search?.toLowerCase();
  const clients = data.clients
    .filter(c => !needle || [c.name, c.contactPerson, c.contactName, c.email].some(v => (v || "").toLowerCase().includes(needle)))
    .slice(0, q.limit)
    .map(clientView);
  return { clients };
}

export async function getClient(uid: string, clientId: string) {
  const data = await load(uid);
  const client = data.clients.find(c => c.id === clientId);
  if (!client) throw new ApiError(404, "Client not found.");
  const today = todayIn();
  const documents = data.documents.filter(d => d.clientId === clientId).map(d => documentView(d, data, today));
  const outstanding = documents.reduce((sum, d) => sum + d.balanceDue, 0);
  return { client: clientView(client), outstanding: round2(outstanding), documents: documents.slice(0, 50) };
}

export async function listDocuments(uid: string, input: unknown) {
  const q = parse(listDocumentsInput, input);
  const data = await load(uid);
  const today = todayIn();
  const documents = data.documents
    .filter(d => !q.type || d.type === q.type)
    .filter(d => !q.status || (q.status === "expired" ? effectiveStatus(d, today) === "expired" : d.status === q.status))
    .filter(d => !q.clientId || d.clientId === q.clientId)
    .filter(d => !q.businessId || d.businessId === q.businessId)
    .filter(d => !q.sourceApp || d.source?.app === q.sourceApp)
    .filter(d => !q.sourceReference || d.source?.reference === q.sourceReference)
    .filter(d => !q.from || (d.issueDate || "") >= q.from)
    .filter(d => !q.to || (d.issueDate || "") <= q.to)
    .map(d => documentView(d, data, today))
    .filter(d => !q.overdue || d.overdue)
    .sort((a, b) => (b.issueDate || "").localeCompare(a.issueDate || ""));
  return { total: documents.length, documents: documents.slice(0, q.limit) };
}

export async function getDocument(uid: string, documentId: string) {
  const data = await load(uid);
  const doc = data.documents.find(d => d.id === documentId || d.documentNumber === documentId);
  if (!doc) throw new ApiError(404, "Document not found.");
  return { document: documentView(doc, data, todayIn()) };
}

export async function listExpenses(uid: string, input: unknown) {
  const q = parse(listExpensesInput, input);
  const data = await load(uid);
  const expenses = (data.expenses || [])
    .filter(e => !q.from || e.date >= q.from)
    .filter(e => !q.to || e.date <= q.to)
    .filter(e => !q.category || e.category === q.category)
    .filter(e => !q.businessId || e.businessId === q.businessId)
    .filter(e => !q.unbilledForClientId || (e.billToClientId === q.unbilledForClientId && !e.billedDocumentId))
    .filter(e => !q.missingReceipt || (!e.receiptFile && !e.receiptImage))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(e => expenseView(e, data));
  return { total: expenses.length, expenses: expenses.slice(0, q.limit) };
}

export async function listProjects(uid: string) {
  const data = await load(uid);
  return { projects: (data.projects || []).map(projectView) };
}

export async function listTasks(uid: string, input: unknown) {
  const q = parse(listTasksInput, input);
  const data = await load(uid);
  const tasks = (data.projects || [])
    .filter(p => !q.projectId || p.id === q.projectId)
    .flatMap(p => (p.tasks || []).map(t => taskView(t, p)))
    .filter(t => !q.status || (q.status === "open" ? t.status !== "done" : t.status === q.status))
    .filter(t => !q.dueBefore || (t.dueDate !== null && t.dueDate <= q.dueBefore))
    .sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
  return { total: tasks.length, tasks: tasks.slice(0, q.limit) };
}

/**
 * Cash-basis summary for a period, in the home currency: payments received, expenses, profit,
 * and VAT collected on paid invoices against VAT claimable on expenses. Outstanding is as of today.
 */
export async function getSummary(uid: string, input: unknown) {
  const q = parse(summaryInput, input);
  const data = await load(uid);
  const today = todayIn();
  const from = q.from || `${today.slice(0, 4)}-01-01`;
  const to = q.to || today;
  const home = homeCurrency(data);
  const inBusiness = (bid?: string) => !q.businessId || bid === q.businessId;
  const rates = (bid?: string) => data.businesses.find(b => b.id === bid)?.customExchangeRates;

  let received = 0, outputVat = 0, invoiced = 0, outstanding = 0, overdue = 0, paidCount = 0;
  for (const d of data.documents) {
    if (d.type !== "invoice" || !inBusiness(d.businessId) || d.status === "draft" || d.status === "cancelled") continue;
    const conv = getDocumentHomeValues(d, home, rates(d.businessId), data.transactions);
    if ((d.issueDate || "") >= from && (d.issueDate || "") <= to) invoiced += conv.homeTotal;
    if (d.status === "paid") {
      const paidOn = (d.paymentDate || d.issueDate || "").slice(0, 10);
      if (paidOn >= from && paidOn <= to) {
        received += conv.homeTotal;
        outputVat += conv.vatHome;
        paidCount++;
      }
    } else {
      const ratio = d.total > 0 ? conv.homeTotal / d.total : 1;
      const balance = Math.max(0, d.total - (d.partiallyPaidAmount || 0)) * ratio;
      outstanding += balance;
      if (d.dueDate && d.dueDate.slice(0, 10) < today) overdue += balance;
    }
  }

  let expenses = 0, inputVat = 0;
  for (const e of data.expenses || []) {
    if (!inBusiness(e.businessId) || e.date < from || e.date > to) continue;
    expenses += e.amount || 0;
    if (e.isVatClaimable) inputVat += e.vatAmount || 0;
  }

  // Money received that is not a sale (reimbursements, compensation): no VAT, never in `received`.
  let reimbursements = 0, otherIncome = 0;
  for (const t of data.transactions || []) {
    if (!t.otherIncomeType || t.amount <= 0 || !inBusiness(t.businessId) || t.date < from || t.date > to) continue;
    if (t.otherIncomeType === "reimbursement") reimbursements += t.amount; else otherIncome += t.amount;
  }

  return {
    period: { from, to },
    currency: home,
    basis: "cash: invoices count when paid; amounts include VAT. reimbursements and otherIncome are money received that is not a sale (no VAT); profit includes them",
    invoiced: round2(invoiced),
    received: round2(received),
    paidInvoices: paidCount,
    expenses: round2(expenses),
    reimbursements: round2(reimbursements),
    otherIncome: round2(otherIncome),
    profit: round2(received + reimbursements + otherIncome - expenses),
    outstanding: round2(outstanding),
    overdue: round2(overdue),
    vat: { collected: round2(outputVat), claimable: round2(inputVat), net: round2(outputVat - inputVat) }
  };
}

/** VAT return figures for a period (same calculation as Bookkeeping → VAT return). */
export async function getVatReturn(uid: string, input: unknown) {
  const q = parse(vatReturnInput, input);
  if ((q.from && !q.to) || (!q.from && q.to)) throw new ApiError(400, "Give both from and to, or a period.");
  const range = q.from && q.to ? { from: q.from, to: q.to } : vatPeriod(q.period || "last_month", todayIn());
  if (range.from > range.to) throw new ApiError(400, "from must be on or before to.");
  const data = await load(uid);
  if (q.businessId && !data.businesses.some(b => b.id === q.businessId)) throw new ApiError(404, "Business not found.");
  const { lines, ...vat } = computeVatReturn(data, { ...range, basis: q.basis, businessId: q.businessId || null });
  return {
    ...vat,
    note: "Prepared from the records in Frilensa. Check the figures before filing with FRCS; Frilensa doesn't file returns.",
    ...(q.includeLines ? { lines: lines.slice(0, 500), lineCount: lines.length } : { lineCount: lines.length })
  };
}

// ---------- Writes (drafts and records only) ----------

/** Pass as `keyName` for writes the user confirmed in the in-app assistant. */
export const ASSISTANT_SOURCE = "\u0000assistant";

function activity(type: ActivityLog["type"], title: string, description: string, keyName: string, extra: Partial<ActivityLog> = {}): ActivityLog {
  const via = keyName === ASSISTANT_SOURCE ? "via the assistant" : `via API key "${keyName}"`;
  return { id: newId("log"), type, title, description: `${description} (${via})`, timestamp: new Date().toISOString(), ...extra };
}

/** Refuses a new client or invoice when the plan's limit is reached (once paid plans are on). */
async function checkLimit(uid: string, kind: "clients" | "invoices") {
  const ws = await readWorkspace(uid);
  if (!ws) return;
  const used = usageOf(ws.data, todayIn().slice(0, 7))[kind];
  const problem = await serverLimitDetails(uid, kind, used);
  if (problem) { const { message, ...details } = problem; throw new ApiError(402, message, details); }
}

export async function createClient(uid: string, keyName: string, input: unknown) {
  const q = parse(createClientInput, input);
  await checkLimit(uid, "clients");
  return updateWorkspace(uid, (raw, data) => {
    if (q.email && data.clients.some(c => (c.email || "").trim().toLowerCase() === q.email!.toLowerCase())) {
      throw new ApiError(409, "A client with this email already exists.");
    }
    const client: Client = {
      id: newId("client"), name: q.name, email: q.email || "", phone: q.phone || "", address: q.address || "",
      tin: q.tin, currency: q.currency, contactPerson: q.contactPerson
    };
    (client as any).updatedAt = new Date().toISOString();
    return {
      set: {
        clients: [...(raw.clients || []), client],
        activityLogs: [activity("client_created", "Client added", `Added ${client.name}`, keyName, { entityType: "client", entityId: client.id, clientName: client.name }), ...(raw.activityLogs || [])].slice(0, 500)
      },
      result: { client: clientView(client) }
    };
  });
}

/** A document this app already created with this reference and type (source is unique per app + reference + type). */
const sameSource = (documents: CRMDocument[], type: string, src?: { app?: string; reference?: string }) =>
  src?.app && src.reference ? documents.find(d => d.type === type && d.source?.app === src.app && d.source?.reference === src.reference) : undefined;

/** A service for a draft line: by id, or by the synced gear it was made from (its day-rate service). */
function serviceForLine(services: ProductService[], line: { serviceId?: string; gear?: { source?: string; externalId?: string } }) {
  if (line.serviceId) {
    const svc = services.find(x => x.id === line.serviceId);
    if (!svc) throw new ApiError(404, `Service ${line.serviceId} not found.`);
    return svc;
  }
  if (line.gear) {
    const svc = services.find(x => x.gear?.source === line.gear!.source && x.gear.externalId === line.gear!.externalId && (x.gear.period || "day") === "day");
    if (!svc) throw new ApiError(404, `No service for gear ${line.gear.source}/${line.gear.externalId}. Sync the gear first (with services on), or send name and rate instead.`);
    return svc;
  }
  return undefined;
}

/** Creates a draft quote or invoice. With `source`, a repeat returns the existing one: { created: false }. */
export async function createDraftDocument(uid: string, keyName: string, input: unknown): Promise<{ created: boolean; document: any; note: string }> {
  const q = parse(createDraftInput, input);
  if (q.source) {
    const ws = await readWorkspace(uid);
    const prev = ws && sameSource(ws.data.documents, q.type, q.source);
    if (prev) return { created: false, document: documentView(prev, ws!.data, todayIn()), note: "Already created for this reference. Review and send it from Frilensa." };
  }
  if (q.type === "invoice") await checkLimit(uid, "invoices");
  // A document in another currency is a plan feature (once paid plans are on).
  if (q.currency) {
    const home = (await readWorkspace(uid))?.data.userProfile.defaultCurrency || PACK_CURRENCY;
    const problem = q.currency !== home ? await serverFeatureProblem(uid, "allowMultiCurrency") : null;
    if (problem) throw new ApiError(402, problem);
  }
  return updateWorkspace<{ created: boolean; document: any; note: string }>(uid, (raw, data) => {
    // Checked again inside the transaction, so two identical requests at once make one document.
    const prev = sameSource(data.documents, q.type, q.source);
    if (prev) return { set: {}, result: { created: false, document: documentView(prev, data, todayIn()), note: "Already created for this reference. Review and send it from Frilensa." } };
    const client = data.clients.find(c => c.id === q.clientId);
    if (!client) throw new ApiError(404, "Client not found. Create the client first or check the id.");
    const business = data.businesses.find(b => b.id === (q.businessId || data.activeBusinessId)) || data.businesses[0];
    if (!business) throw new ApiError(400, "Add a business in Frilensa first.");
    if (q.projectId && !(data.projects || []).some(p => p.id === q.projectId)) throw new ApiError(404, "Project not found.");

    const issueDate = q.issueDate || todayIn();
    const expenseIds = Array.from(new Set(q.expenseIds || []));
    if (expenseIds.length && q.type !== "invoice") throw new ApiError(400, "Expenses can only be added to invoices.");
    const billable = expenseIds.map(eid => {
      const e = (data.expenses || []).find(x => x.id === eid);
      if (!e) throw new ApiError(404, `Expense ${eid} not found.`);
      if (e.billToClientId !== client.id) throw new ApiError(400, `Expense ${eid} isn't marked to bill to ${client.name}.`);
      if (e.billedDocumentId) throw new ApiError(409, `Expense ${eid} is already on an invoice.`);
      return e;
    });
    if (q.items.length === 0 && billable.length === 0) throw new ApiError(400, "Add at least one item or expense.");
    const items = [
      ...q.items.map((it, i) => {
        const svc = serviceForLine(data.services || [], it);
        const name = it.name || svc?.name;
        const rate = it.rate ?? svc?.rate;
        if (!name) throw new ApiError(400, `items.${i}.name: Required (or give serviceId or gear).`);
        if (rate === undefined) throw new ApiError(400, `items.${i}.rate: Required (or give serviceId or gear).`);
        return {
          id: `item-${i}-${crypto.randomBytes(3).toString("hex")}`,
          name, description: it.description ?? (svc?.description || undefined), quantity: it.quantity, rate, total: round2(it.quantity * rate),
          ...(svc ? { itemId: svc.id, unit: svc.unit, itemType: svc.itemType } : {}),
          ...(it.vatCode ? { vatCode: it.vatCode } : {})
        };
      }),
      ...reimbursementLines(billable, { markupPercent: q.markupPercent || 0, chargeVat: Boolean(q.chargeVatOnExpenses) })
    ];
    const { subtotal, vatBase } = lineTotals(items);
    const vatRate = q.vatRate ?? (data.userProfile.enableTax === false ? 0 : (data.userProfile.defaultVatRate ?? PACK_VAT_RATE));
    const vatAmount = round2(vatBase * vatRate / 100);
    const now = new Date().toISOString();
    const defaults = documentDefaults(business, q.type, issueDate);
    const doc: CRMDocument = {
      id: newId("doc"),
      type: q.type,
      documentNumber: suggestDocumentNumber(data, q.type, business.id) || `${q.type === "quote" ? "QT" : "INV"}-DRAFT-${Date.now().toString(36).toUpperCase()}`,
      businessId: business.id,
      clientId: client.id,
      projectId: q.projectId,
      currency: q.currency || client.currency || business.currency || homeCurrency(data),
      issueDate,
      dueDate: q.dueInDays !== undefined ? addDays(issueDate, q.dueInDays) : defaults.dueDate,
      items,
      subtotal,
      vatRate,
      vatAmount,
      total: round2(subtotal + vatAmount),
      status: "draft",
      notes: q.notes ?? defaults.notes,
      ...(q.source ? { source: { app: q.source.app, reference: q.source.reference, ...(q.source.url ? { url: q.source.url } : {}) } } : {}),
      shareToken: generateShareToken(),
      updatedAt: now
    };
    const label = q.type === "quote" ? "Quote" : "Invoice";
    return {
      set: {
        documents: [doc, ...(raw.documents || [])],
        ...(billable.length ? { expenses: linkBilledExpenses(raw.expenses || [], doc.id, doc.items) } : {}),
        activityLogs: [activity(q.type === "quote" ? "quote_created" : "invoice_created", `Draft ${label.toLowerCase()} created`,
          `Draft ${label.toLowerCase()} ${doc.documentNumber} for ${client.name}`, keyName,
          { entityType: q.type, entityId: doc.id, amount: doc.total, currency: doc.currency, clientName: client.name }), ...(raw.activityLogs || [])].slice(0, 500)
      },
      newDocuments: [doc],
      result: { created: true, document: documentView(doc, { ...data, documents: [doc, ...data.documents] }, todayIn()), note: "Saved as a draft. Review and send it from Frilensa (appUrl)." }
    };
  });
}

export async function createTask(uid: string, keyName: string, input: unknown) {
  const q = parse(createTaskInput, input);
  return updateWorkspace(uid, (raw) => {
    const projects: any[] = raw.projects || [];
    const project = projects.find(p => p.id === q.projectId);
    if (!project) throw new ApiError(404, "Project not found.");
    if ((project.tasks || []).length >= 500) throw new ApiError(409, "This project already has 500 tasks.");
    const now = new Date().toISOString();
    const task = {
      id: newId("task"), projectId: project.id, title: q.title, status: q.status,
      ...(q.description ? { description: q.description } : {}),
      ...(q.dueDate ? { dueDate: q.dueDate } : {}),
      ...(q.priority ? { priority: q.priority } : {})
    };
    const updated = { ...project, tasks: [...(project.tasks || []), task], updatedAt: now };
    return {
      set: {
        projects: projects.map(p => p.id === project.id ? updated : p),
        activityLogs: [activity("general", "Task added", `${task.title} in ${project.name}`, keyName), ...(raw.activityLogs || [])].slice(0, 500)
      },
      result: { task: taskView(task, project) }
    };
  });
}

/** `key` is set for the API and MCP (they honour the owner's "ask me first" setting); the in-app assistant has already been confirmed by the owner, so it passes none. */
export async function addExpense(uid: string, keyName: string, input: unknown, key?: { id: string; name: string }) {
  const q = parse(addExpenseInput, input);
  const file = q.receiptFileId ? await ownFile(uid, q.receiptFileId) : null;
  if (q.receiptFileId && !file) throw new ApiError(404, "That file was not found. Make it with upload_file first.");
  const { receiptFileId: _f, idempotencyKey, ...fields } = q;
  // "Ask me first": the owner can make assistants' expenses wait for approval (Settings → Connect an AI assistant).
  if (key && (await load(uid)).userProfile.assistantExpenses === "approval") {
    const sent = await proposeChange(uid, actorOf(key), {
      kind: "expense_add", args: { ...fields, ...(q.receiptFileId ? { receiptFileId: q.receiptFileId } : {}) },
      idempotencyKey: `addexp-${key.id.slice(0, 20)}-${idempotencyKey ? crypto.createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 32) : crypto.createHash("sha256").update(JSON.stringify(fields)).digest("hex").slice(0, 32)}`,
      reason: "An assistant added this expense. Your setting asks you to approve expenses first."
    }).catch(err => { if (err instanceof ChangeError) throw new ApiError(err.status, [err.message, ...err.problems.slice(1, 4)].join(" ")); throw err; });
    return { pendingApproval: true, id: sent.id, approveUrl: appUrl(`/?tab=dashboard&pending=${encodeURIComponent(sent.id)}`), note: "Not added yet: you have asked to approve assistants' expenses first. The user approves it in Frilensa under Waiting for your approval (open approveUrl on a phone)." };
  }
  let auditLine = "";
  const out = await updateWorkspace<Record<string, any>>(uid, (raw, data) => {
    auditLine = "";
    if (idempotencyKey) {
      const prev = (data.expenses || []).find(e => e.viaApi?.idempotencyKey === idempotencyKey);
      if (prev) return { set: {}, result: { expense: expenseView(prev, data), duplicate: true, note: "This idempotencyKey was already used: nothing new was added." } };
    }
    // 2025 is filed with FRCS: a key never adds into it (as a waiting change the owner can approve it with an extra tick).
    if (fields.date < "2026-01-01") throw new ApiError(400, "That date is in 2025, which is filed with FRCS. Ask for it as a waiting change so the owner can approve it, or set \"Ask me before an assistant adds an expense\".");
    const built = buildAssistantExpense(data, fields as AssistantExpenseInput, { id: newId("exp"), createdAt: new Date().toISOString(), ...(file ? { receiptFile: { id: file.id, name: file.name, type: file.type, size: file.size } } : {}) });
    if ("error" in built) throw new ApiError(built.status, built.error);
    const expense = { ...built.expense, viaApi: { keyName, ...(idempotencyKey ? { idempotencyKey } : {}) } };
    const lockProblems = changeProblems(cleanLocks(data.periodLocks), data, { ...data, expenses: [expense, ...(data.expenses || [])] });
    if (lockProblems.length) throw new ApiError(409, lockProblems[0]);
    auditLine = `Added expense ${expense.vendor}, ${expense.currency} ${expense.amount.toFixed(2)} on ${expense.date}`;
    return {
      set: {
        expenses: [expense, ...(raw.expenses || [])],
        activityLogs: [activity("expense_logged", "Expense added", `${expense.vendor}: ${expense.currency} ${expense.amount.toFixed(2)}`, keyName,
          { entityType: "expense", entityId: expense.id, amount: expense.amount, currency: expense.currency }), ...(raw.activityLogs || [])].slice(0, 500)
      },
      result: { expense: expenseView(expense, data) }
    };
  });
  if (auditLine) await audit(uid, key ? actorOf(key) : { kind: "key", id: keyName.slice(0, 20), name: keyName }, { action: "expense_added", summary: auditLine }).catch(() => {});
  if (file && auditLine) await markAttached(uid, file.id, { kind: "expense", id: (out as any).expense.id });
  return out;
}

export const uploadFileInput = {
  name: text(120).min(1).describe("File name, e.g. taxi-receipt.jpg"),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"]),
  data: z.string().min(4).max(11_500_000).describe("The file's bytes, base64 (no data: prefix). Up to 8 MB")
};
/** Keeps a receipt or photo for later (same types and limit as the app). It is not on any record until propose_attach_file is approved, and is removed after 14 days if never attached. */
export async function uploadFile(uid: string, keyName: string, input: unknown) {
  const q = parse(uploadFileInput, input);
  try {
    const saved = await storeFile(uid, parseUpload(q.name, q.mimeType, q.data), { via: keyName });
    return {
      fileId: saved.id, name: saved.name, mimeType: saved.type, size: saved.size, status: saved.status, duplicate: saved.duplicate,
      note: saved.duplicate ? "This exact file was already uploaded: the existing id is returned." : `Stored, not attached to anything yet. Use propose_attach_file (or receiptFileId on add_expense / propose_payment); it is removed after ${UNATTACHED_DAYS} days if left unattached.`
    };
  } catch (err) {
    if (err instanceof FileError) throw new ApiError(err.status, err.message);
    throw err;
  }
}

export const getFileInput = { fileId: text(64).min(10) };
/** A file's name, type, size, status and what it is attached to. Never its contents. */
export async function getFile(uid: string, input: unknown) {
  const q = parse(getFileInput, input);
  const f = await ownFile(uid, q.fileId);
  if (!f) throw new ApiError(404, "That file was not found.");
  const data = await load(uid);
  const on: { kind: string; id: string; label: string }[] = [];
  for (const e of data.expenses || []) if (e.receiptFile?.id === f.id) on.push({ kind: e.bill ? "bill" : "expense", id: e.id, label: `${e.vendor} ${e.date}` });
  for (const d of data.documents || []) {
    if ((d.paymentAttachments || []).some(a => a.fileId === f.id)) on.push({ kind: "payment", id: d.id, label: d.documentNumber });
    if ((d.items || []).some(i => i.receiptFileId === f.id)) on.push({ kind: "document line", id: d.id, label: d.documentNumber });
  }
  for (const t of data.transactions || []) if ((t.paymentAttachments || []).some(a => a.fileId === f.id)) on.push({ kind: "ledger", id: t.id, label: `${t.description} ${t.date}` });
  return { fileId: f.id, name: f.name, mimeType: f.type, size: f.size, status: on.length ? "attached" : f.status || "attached", uploadedAt: f.createdAt, uploadedVia: f.via || "the app", attachedTo: on, note: "File contents are never returned." };
}


/**
 * Records one payment received against an invoice (key needs "payments" access). Same rules as the app: invoices
 * only, never more than the balance, own ledger entry and own receipt (not emailed or shared by this call).
 * `idempotencyKey` makes a retry return the payment already recorded; `dryRun` saves nothing.
 */
export async function recordInvoicePayment(uid: string, keyName: string, input: unknown, key?: { id: string; name: string }) {
  const q = parse(recordPaymentInput, input);
  let auditLine = "";
  const out = await updateWorkspace<Record<string, unknown>>(uid, (raw, data) => {
    auditLine = "";
    const doc = data.documents.find(d => d.id === q.documentId || d.documentNumber === q.documentId);
    if (!doc) throw new ApiError(404, "Document not found.");
    if (doc.type !== "invoice") throw new ApiError(400, "Only an invoice can be paid. Convert a quote to an invoice first.");
    if (doc.status === "draft") throw new ApiError(400, "This invoice is still a draft. Send it from Frilensa first.");
    if (q.idempotencyKey) {
      const prev = (withPaymentTotals(doc).payments || []).find(p => p.viaApi?.idempotencyKey === q.idempotencyKey);
      if (prev) {
        return { set: {}, result: { recorded: false, duplicate: true, payment: paymentView(prev), document: documentView(doc, data, todayIn()), note: "This idempotencyKey was already used: nothing new was recorded." } };
      }
    }
    const home = homeCurrency(data);
    const foreign = (doc.currency || home) !== home;
    if (foreign && q.fjdReceived === undefined) throw new ApiError(400, `This invoice is in ${doc.currency}. Say how much ${home} reached the account (fjdReceived); the difference goes to bank fees and exchange differences.`);
    const account = q.accountId ? (data.bankAccounts || []).find(a => a.id === q.accountId) : undefined;
    if (q.accountId && !account) throw new ApiError(400, "accountId must be one of your money accounts (see list_accounts).");
    if (q.linkTransactionId && !(data.transactions || []).some(t => t.id === q.linkTransactionId)) throw new ApiError(400, "That Ledger line was not found.");
    const date = q.date || todayIn();
    // 2025 is filed with FRCS: a key never records into it (the app asks the owner for an extra tick; a key can't).
    if (date < "2026-01-01") throw new ApiError(400, "That date is in 2025, which is filed with FRCS. Ask for it as a waiting change (propose_payment) so the owner can approve it.");
    const dup = paymentDuplicate(data, doc, q.amount, date, q.reference || "");
    if (dup && q.confirmDuplicate !== true) throw new ApiError(409, `This looks like a duplicate of ${dup}. If it is not, send it again with confirmDuplicate: true.`);
    const result = recordPayment(data, doc.id, {
      amount: q.amount, date: q.date, method: q.method, reference: q.reference, notes: q.notes, makeReceipt: true,
      ...(account ? { accountId: account.id } : {}), ...(q.linkTransactionId ? { autoLogTransaction: false } : {}),
      ...(foreign ? { paidAmountHome: q.fjdReceived, netReceivedHome: q.fjdReceived, exchangeRate: q.fjdReceived! / q.amount } : {})
    });
    if (result.error || !result.payment) throw new ApiError(400, result.error || "Couldn't record the payment.");
    const paymentId = result.payment.id;
    const stamp = { keyName, ...(q.idempotencyKey ? { idempotencyKey: q.idempotencyKey } : {}) };
    const documents = result.data.documents.map(d => d.id === doc.id
      ? { ...d, payments: (d.payments || []).map(p => p.id === paymentId ? { ...p, viaApi: stamp } : p) }
      : d);
    let next: CRMData = { ...result.data, documents };
    if (q.linkTransactionId) {
      const l = linkPaymentToLedger(next, doc.id, paymentId, q.linkTransactionId);
      if (l.error) throw new ApiError(400, l.error);
      next = l.data;
    }
    const lockProblems = changeProblems(cleanLocks(data.periodLocks), data, next);
    if (lockProblems.length) throw new ApiError(409, lockProblems[0]);
    const updated = next.documents.find(d => d.id === doc.id)!;
    const payment = (updated.payments || []).find(p => p.id === paymentId)!;
    const view = {
      recorded: !q.dryRun, dryRun: Boolean(q.dryRun), payment: paymentView(payment), document: documentView(updated, next, todayIn()),
      receiptNumber: result.receipt?.documentNumber || null,
      note: q.dryRun ? "Dry run: nothing was saved." : "Payment recorded. No email was sent to the client."
    };
    if (q.dryRun) return { set: {}, result: view };
    auditLine = `Recorded ${updated.currency || homeCurrency(data)} ${q.amount.toFixed(2)} paid on ${doc.documentNumber}${dup ? " (confirmed not a duplicate)" : ""}`;
    return {
      newDocuments: [updated, ...(result.receipt ? [next.documents.find(d => d.id === result.receipt!.id) || result.receipt] : [])],
      set: {
        documents: next.documents, transactions: next.transactions,
        activityLogs: [activity("payment_received", "Payment recorded", `${doc.documentNumber}: ${updated.currency || homeCurrency(data)} ${q.amount.toFixed(2)} (${q.method})`, keyName,
          { entityType: "invoice", entityId: doc.id, amount: q.amount, currency: updated.currency || homeCurrency(data) }), ...(raw.activityLogs || [])].slice(0, 500)
      },
      result: view
    };
  });
  if (auditLine) await audit(uid, key ? actorOf(key) : { kind: "key", id: keyName.slice(0, 20), name: keyName }, { action: "payment_recorded", summary: auditLine }).catch(() => {});
  return out;
}

function paymentView(p: { id: string; date: string; amount: number; method?: string; reference?: string; receiptId?: string }) {
  return { id: p.id, date: p.date, amount: p.amount, method: p.method || null, reference: p.reference || null, receiptId: p.receiptId || null };
}


// ---------- Reading accounts and the Ledger, so an assistant can propose correctly ----------
const businessNote = (data: CRMData, businessId?: string) => {
  const b = data.businesses.find(x => x.id === (businessId || data.activeBusinessId)) || data.businesses[0];
  return b ? { id: b.id, name: b.name } : null;
};
export const listAccountsInput = { businessId: id.optional() };
export async function listAccounts(uid: string, input: unknown) {
  const q = parse(listAccountsInput, input);
  const data = await load(uid);
  const bal = accountBalances(data, q.businessId || null);
  return {
    business: q.businessId ? businessNote(data, q.businessId) : "all businesses", currency: homeCurrency(data),
    accounts: bal.accounts.map(a => ({ id: a.account.id, name: a.account.name, kind: a.account.kind, businessId: a.account.businessId || null, isDefault: !!a.account.isDefault, balance: round2(a.balance) })),
    unassigned: round2(bal.unassigned)
  };
}
export const listLedgerInput = {
  from: date.optional(), to: date.optional(), accountId: id.optional(), minAmount: z.number().finite().optional(), maxAmount: z.number().finite().optional(),
  unlinked: z.boolean().optional().describe("Only lines not linked to an invoice payment or an expense"), noReceipt: z.boolean().optional().describe("Only lines with no receipt or attachment"),
  businessId: id.optional(), limit: z.number().int().min(1).max(200).optional()
};
export async function listLedger(uid: string, input: unknown) {
  const q = parse(listLedgerInput, input);
  const data = await load(uid);
  const rows = (data.transactions || [])
    .filter(t => (!q.businessId || !t.businessId || t.businessId === q.businessId) && (!q.from || t.date >= q.from) && (!q.to || t.date <= q.to) && (!q.accountId || t.accountId === q.accountId)
      && (q.minAmount === undefined || t.amount >= q.minAmount) && (q.maxAmount === undefined || t.amount <= q.maxAmount)
      && (!q.unlinked || (!t.documentId && !t.expenseId)) && (!q.noReceipt || (!t.receiptImage && !(t.paymentAttachments || []).length)))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, q.limit || 100);
  return {
    business: q.businessId ? businessNote(data, q.businessId) : "all businesses", count: rows.length, note: "Newest first, up to the limit.",
    lines: rows.map(t => ({ id: t.id, date: t.date, description: t.description, amount: t.amount, category: t.category, accountId: t.accountId || null, documentId: t.documentId || null, expenseId: t.expenseId || null, reference: t.referenceNumber || null, vatAmount: t.vatAmount || 0, hasReceipt: !!(t.receiptImage || (t.paymentAttachments || []).length), otherIncomeType: t.otherIncomeType || null, transferId: t.transferId || null }))
  };
}
export const getOwnerAccountInput = { businessId: id.optional() };
export async function getOwnerAccount(uid: string, input: unknown) {
  const q = parse(getOwnerAccountInput, input);
  const data = await load(uid);
  const o = ownerAccountOf(data as any, q.businessId || null);
  return { business: q.businessId ? businessNote(data, q.businessId) : "all businesses", currency: homeCurrency(data), balance: round2(o.balance), meaning: "Positive: the business owes the owner. Negative: the owner has taken out more than they put in.", paidPersonally: round2(o.paidPersonally), receivedPersonally: round2(o.receivedPersonally), funded: round2(o.funded), repaid: round2(o.repaid), drawings: round2(o.drawings), entries: o.lines.slice(-100) };
}
