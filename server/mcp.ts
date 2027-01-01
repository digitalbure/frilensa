import express, { type Response } from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import pkg from "../package.json";
import { requireApiKey, apiRateLimit, type ApiRequest } from "./apiKeys";
import { ipLimit } from "./apiV1";
import { cors } from "./oauth";
import { WorkspaceMissing } from "./workspace";
import * as api from "./apiService";
import { appUrl } from "./notify";
import * as bookings from "./bookings";
import * as engine from "./bookingEngineApi";
import * as pc from "./pendingChanges";
import { readWorkspace } from "./workspace";
import { suggestMatches, unmatched, reconciliationStatus } from "../src/lib/reconciliation";
import { booksHealth } from "../src/lib/booksHealth";
import { parseBankStatement } from "../src/lib/bankStatementParser";
import { cleanLocks } from "../src/lib/periodLocks";

// MCP server (Streamable HTTP, stateless) so AI assistants such as Claude can work with a
// Frilensa workspace. Authenticated with the same personal API keys as the REST API; tools that
// change data are only offered to keys with draft access, and none of them send anything to clients.

const INSTRUCTIONS = `Frilensa is invoicing and bookkeeping for freelancers and small businesses in Fiji.
Amounts are in the document's currency unless a tool says otherwise; the home currency is usually FJD and
Fiji VAT is usually 12.5%. Look up ids with list_clients / list_documents before using them.
Tools here can read data and create drafts (clients, draft quotes and invoices, expenses). They can't send
anything to clients: tell the user to review and send drafts in Frilensa. Recording a payment received
(record_invoice_payment) works only for a personal key the user gave payments access; it never emails the client.
A connection needs the permission "Propose changes to the books" for the propose_* tools; without it they answer with how to turn it on.
Changes to the books (Ledger, payments, owner's account, bank statements) are never made directly: the propose_* tools
work out the change and keep it as pending with a before and after. The user approves it in Frilensa ("Waiting for
your approval"). Always send a fresh idempotencyKey per change and reuse it only to retry. Nothing is deleted:
mistakes are reversed or voided (propose_edit, propose_void). Locked periods refuse changes. The owner approves only inside Frilensa. Never email clients, pay out money or file with FRCS.`;

function ok(result: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
}

async function run(fn: () => Promise<unknown>) {
  try {
    return ok(await fn());
  } catch (err: any) {
    const message = err instanceof api.ApiError || err instanceof WorkspaceMissing ? err.message : "Something went wrong. Try again.";
    if (!(err instanceof api.ApiError || err instanceof WorkspaceMissing)) console.error("[mcp] Tool failed:", err?.message || err);
    return { isError: true, content: [{ type: "text" as const, text: message }] };
  }
}

function buildServer(key: NonNullable<ApiRequest["apiKey"]>) {
  const server = new McpServer({ name: "frilensa", version: pkg.version }, { instructions: INSTRUCTIONS });
  const uid = key.uid;
  const readOnly = { readOnlyHint: true, openWorldHint: false };

  server.registerTool("get_account", {
    title: "Account and businesses",
    description: "Your name, home currency, VAT rate and the businesses (ventures) in this workspace.",
    inputSchema: {}, annotations: readOnly
  }, () => run(() => api.getAccount(uid)));

  server.registerTool("list_clients", {
    title: "List clients",
    description: "Clients in the workspace, optionally filtered by a search term (name, contact or email).",
    inputSchema: api.listClientsInput, annotations: readOnly
  }, args => run(() => api.listClients(uid, args)));

  server.registerTool("get_client", {
    title: "Client details",
    description: "One client with their quotes, invoices and receipts and the amount they owe.",
    inputSchema: { clientId: z.string().min(1) }, annotations: readOnly
  }, ({ clientId }) => run(() => api.getClient(uid, clientId)));

  server.registerTool("list_documents", {
    title: "List quotes and invoices",
    description: "Quotes, invoices, receipts and credit notes, newest first. Filter by type, status, client, business, issue date, or overdue: true for unpaid invoices past their due date. Quotes still marked sent whose valid-until date has passed show expired: true, and status \"expired\" lists them (never stored; it is worked out in Fiji time).",
    inputSchema: api.listDocumentsInput, annotations: readOnly
  }, args => run(() => api.listDocuments(uid, args)));

  server.registerTool("get_document", {
    title: "Document details",
    description: "One quote, invoice, receipt or credit note by id or number (e.g. INV-2026-1004), with line items (each with the VAT code it counts under), balance due and its online link.",
    inputSchema: { documentId: z.string().min(1).describe("Document id or number") }, annotations: readOnly
  }, ({ documentId }) => run(() => api.getDocument(uid, documentId)));

  server.registerTool("list_accounts", {
    title: "List money accounts", description: "Bank, cash, mobile money, card and owner's accounts with id, name, currency and balance. Use the id as accountId when proposing a payment or expense.",
    inputSchema: api.listAccountsInput, annotations: readOnly
  }, args => run(() => api.listAccounts(uid, args)));
  server.registerTool("list_ledger", {
    title: "List Ledger lines", description: "Ledger lines, newest first, filtered by date range, account, amount, unlinked (not tied to an invoice or expense) or noReceipt. The answer names the business it covers.",
    inputSchema: api.listLedgerInput, annotations: readOnly
  }, args => run(() => api.listLedger(uid, args)));
  server.registerTool("get_file", {
    title: "Look up an uploaded file",
    description: "A file's name, type, size, status (unattached or attached) and what it is attached to. Never returns the file's contents.",
    inputSchema: api.getFileInput, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, args => run(() => api.getFile(uid, args)));

  server.registerTool("get_owner_account", {
    title: "Get the owner's account", description: "What the business owes the owner (positive) and the entries behind it: expenses paid personally, money funded or repaid, drawings.",
    inputSchema: api.getOwnerAccountInput, annotations: readOnly
  }, args => run(() => api.getOwnerAccount(uid, args)));
  server.registerTool("list_expenses", {
    title: "List expenses",
    description: "Expenses, newest first, optionally filtered by date range, category or business. Use unbilledForClientId to find expenses waiting to be billed to a client.",
    inputSchema: api.listExpensesInput, annotations: readOnly
  }, args => run(() => api.listExpenses(uid, args)));

  server.registerTool("list_projects", {
    title: "List projects",
    description: "Projects with status, client, dates, budget and number of open tasks.",
    inputSchema: {}, annotations: readOnly
  }, () => run(() => api.listProjects(uid)));

  server.registerTool("list_tasks", {
    title: "List tasks",
    description: "Tasks across projects (or one project), soonest due first. Filter by status ('open' = not done) or dueBefore.",
    inputSchema: api.listTasksInput, annotations: readOnly
  }, args => run(() => api.listTasks(uid, args)));

  server.registerTool("get_booking_form", {
    title: "Booking form",
    description: "What a business lets customers book: bookable services (with prices, units and quantity limits), its booking questions, terms, intro and after-booking message.",
    inputSchema: bookings.bookingFormInput, annotations: readOnly
  }, args => run(() => bookings.getBookingForm(uid, args)));

  server.registerTool("list_booking_requests", {
    title: "List booking requests",
    description: "Booking requests from every channel (rate card, directory, apps, booking page, website widget), most recently changed first, each with its stage (new, quoted, quote_accepted, invoiced, part_paid, paid, dismissed, cancelled). Filter by since, app, channel or businessId.",
    inputSchema: bookings.listBookingsInput, annotations: readOnly
  }, args => run(() => bookings.listBookingRequests(uid, args)));

  server.registerTool("list_bookables", {
    title: "List bookable things",
    description: "What the business takes calendar bookings for in Frilensa Bookings (equipment, vehicles, rooms, rides, venues…): id, kind, price, units and whether it follows synced gear.",
    inputSchema: engine.listBookablesInput, annotations: readOnly
  }, () => run(() => engine.listBookables(uid)));

  server.registerTool("get_bookable_availability", {
    title: "Availability of a bookable thing",
    description: "Free units for each day of a window (up to 62 days) for one bookable thing, or the start times and seats left on one day for a time-slot thing. Counts only, no customer details.",
    inputSchema: engine.bookableAvailabilityInput, annotations: readOnly
  }, args => run(() => engine.bookableAvailability(uid, args)));

  server.registerTool("list_calendar_bookings", {
    title: "List calendar bookings",
    description: "Bookings in Frilensa Bookings (not service booking requests), by date, with their status, customer and price. Filter by from, to, resourceId or status. Blocks are left out.",
    inputSchema: engine.listEngineBookingsInput, annotations: readOnly
  }, args => run(() => engine.listEngineBookings(uid, args)));

  server.registerTool("get_booking_request", {
    title: "Get a booking request",
    description: "One booking request with the customer's answers, its quote and invoices, and its stage.",
    inputSchema: { id: z.string().min(1).max(200) }, annotations: readOnly
  }, args => run(() => bookings.getBookingRequest(uid, args.id)));

  server.registerTool("get_summary", {
    title: "Profit and VAT summary",
    description: "Cash-basis summary for a period in the home currency: money received, expenses, profit, outstanding and overdue amounts, and VAT collected vs claimable. Defaults to this year to date.",
    inputSchema: api.summaryInput, annotations: readOnly
  }, args => run(() => api.getSummary(uid, args)));

  server.registerTool("get_vat_return", {
    title: "VAT return",
    description: "Figures for a VAT return in the home currency: standard-rated sales, zero-rated, exempt and out-of-scope sales (out of scope is a memo, left off the return) and sales not yet given a code (uncoded), output VAT, credit notes, purchases with claimable VAT, input VAT and net VAT payable or refundable, with warnings to check before filing. Choose a standard period (default last month) or from/to dates, and invoice or payments basis.",
    inputSchema: api.vatReturnInput, annotations: readOnly
  }, args => run(() => api.getVatReturn(uid, args)));


  // ---- Read tools for bookkeeping (read scope) ----
  server.registerTool("get_period_locks", {
    title: "Locked periods", description: "Periods the owner has locked: nothing dated on or before the date can be added, changed or removed.",
    inputSchema: {}, annotations: readOnly
  }, () => run(async () => ({ locks: cleanLocks((await readWorkspace(uid))?.data.periodLocks), note: "Key '*' means every business." })));

  server.registerTool("list_audit_log", {
    title: "Audit log", description: "Who changed what and when (newest first), including changes made through pending changes, with before and after. Read-only.",
    inputSchema: { limit: z.number().int().min(1).max(200).optional() }, annotations: readOnly
  }, ({ limit }) => run(async () => ({ entries: await pc.listAudit(uid, limit || 50) })));

  server.registerTool("list_pending_changes", {
    title: "Pending changes", description: "Changes assistants have asked for that are waiting for the user's approval (status pending), or already decided.",
    inputSchema: { status: z.enum(["pending", "approved", "rejected", "expired", "failed"]).optional() }, annotations: readOnly
  }, ({ status }) => run(async () => ({ changes: await pc.listChanges(uid, status) })));

  server.registerTool("get_pending_change", {
    title: "One pending change", description: "A pending change with the records before and after and the totals it moves.",
    inputSchema: { id: z.string().min(1) }, annotations: readOnly
  }, ({ id }) => run(() => pc.getChange(uid, id)));

  server.registerTool("get_reconciliation", {
    title: "Reconciliation status", description: "How much of the Ledger is reconciled, payments with no Ledger line, and the oldest line waiting. Optionally for one money account (accountId).",
    inputSchema: { accountId: z.string().optional() }, annotations: readOnly
  }, ({ accountId }) => run(async () => reconciliationStatus((await readWorkspace(uid))!.data, accountId)));

  server.registerTool("get_books_health", {
    title: "Books health findings", description: "The gaps in a business's books (paid invoices missing from the Ledger, payments not linked, VAT too high, Ledger not matching payments, unfiled VAT…), each with the propose_* tool that would fix it where one exists.",
    inputSchema: { businessId: z.string().optional() }, annotations: readOnly
  }, ({ businessId }) => run(async () => {
    const data = (await readWorkspace(uid))!.data;
    const biz = businessId || data.activeBusinessId;
    const FIX: Record<string, string> = { paymentLinks: "propose_payment_link", ledgerMatch: "propose_payment_link", mismatch: "propose_ledger_edit or propose_ledger_reversal" };
    return { businessId: biz, findings: booksHealth(data, biz, new Date().toISOString().slice(0, 10)).map(g => ({ id: g.id, title: g.title, detail: g.detail, count: g.count, items: g.items || [], suggestedTool: FIX[g.id] || null, needsPerson: !FIX[g.id] })) };
  }));

  const statementLines = z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), description: z.string().max(300), amount: z.number() })).min(1).max(500);
  server.registerTool("suggest_statement_matches", {
    title: "Match bank statement lines", description: "For each statement line (date YYYY-MM-DD, description, amount: money in positive), suggests a Ledger line, a recorded invoice payment or an open invoice it may be. Read-only; nothing is changed.",
    inputSchema: { lines: statementLines, accountId: z.string().optional() }, annotations: readOnly
  }, ({ lines, accountId }) => run(async () => {
    const m = suggestMatches((await readWorkspace(uid))!.data, lines as any, accountId);
    return { matches: m, unmatched: unmatched(m).map(x => x.line) };
  }));

  server.registerTool("parse_bank_statement", {
    title: "Read a bank statement", description: "Reads the text of a BSP, ANZ, Westpac or M-PAiSA statement (CSV or pasted rows) into lines. Read-only. Pass the result to suggest_statement_matches or import_bank_statement.",
    inputSchema: { text: z.string().min(1).max(500_000) }, annotations: readOnly
  }, ({ text }) => run(async () => {
    const r = parseBankStatement(text);
    return { format: r.detectedFormat, bank: r.bankIdentified, lines: r.transactions.map(t => ({ date: t.date, description: t.description, amount: t.amount, category: t.category, vatAmount: t.vatAmount })), totalCredits: r.totalCredits, totalDebits: r.totalDebits };
  }));

  if (key.scopes.includes("draft")) {
    const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

    server.registerTool("create_client", {
      title: "Add a client",
      description: "Adds a client to the workspace. Refuses if a client with the same email exists.",
      inputSchema: api.createClientInput, annotations: write
    }, args => run(() => api.createClient(uid, key.name, args)));

    server.registerTool("create_draft_document", {
      title: "Create a draft quote or invoice",
      description: "Creates a DRAFT quote or invoice for an existing client, numbered in the business's series, with VAT worked out from your VAT setting unless vatRate is given. Invoices can include expenses marked to bill to that client (expenseIds) as reimbursable lines, passed on without VAT unless chargeVatOnExpenses is set; their receipts are shown to the client. Each line may carry its own vatCode (standard, zero_rated, exempt or out_of_scope; default standard): VAT is charged on Standard lines only, and codes can be set on drafts only. Lines can name a service (serviceId) or synced gear (gear: { source, externalId }) to use its name and rate. With source { app, reference }, the same app + reference + type returns the existing document instead of a new one. Drafts aren't visible to the client until the user sends them from Frilensa (appUrl opens it there).",
      inputSchema: api.createDraftInput, annotations: write
    }, args => run(() => api.createDraftDocument(uid, key.name, args)));

    server.registerTool("create_task", {
      title: "Add a task to a project",
      description: "Adds a to-do task to one of the user's projects (find projectId with list_projects).",
      inputSchema: api.createTaskInput, annotations: write
    }, args => run(() => api.createTask(uid, key.name, args)));

    server.registerTool("upload_file", {
      title: "Upload a receipt or photo",
      description: "Keeps a receipt, photo or PDF (JPG, PNG, WebP, HEIC or PDF, up to 8 MB; send the bytes as base64 in data) and returns a fileId. It is not on any record yet: use propose_attach_file, or receiptFileId on add_expense or propose_payment. Uploading the same file again returns the same id. Files nobody attaches are removed after 14 days. Never shown to clients.",
      inputSchema: api.uploadFileInput, annotations: write
    }, args => run(() => api.uploadFile(uid, key.name, args)));

    server.registerTool("add_expense", {
      title: "Add an expense",
      description: "Records a business expense. amount is the total paid including VAT; set vatClaimable for expenses with a valid VAT tax invoice, and billToClientId to bill it back to a client later. For a foreign charge send originalCurrency, originalAmount and exchangeRate (amount stays in the home currency). paidBy: 'owner' when the user paid personally; businessUsePercent for a shared cost such as 50 for a shared internet plan (the full amount stays on the expense). Receipts can only be attached in the Frilensa app.",
      inputSchema: api.addExpenseInput, annotations: write
    }, args => run(() => api.addExpense(uid, key.name, args, key)));
  }


  // The propose_* tools are listed for every connection, so an assistant can always see them; without the permission each
  // one answers with what to turn on and where, instead of being missing from the list.
  {
    const hasBook = key.scopes.includes("bookkeeping");
    const viaOAuth = key.id.startsWith("grant:");
    const needBook = () => new api.ApiError(403, viaOAuth
      ? `This connection doesn't have the permission "Propose changes to the books". Ask the owner to disconnect ${key.name} in Frilensa (Settings, API keys and AI assistants), connect it again, and tick "Propose changes to the books" on the Frilensa consent screen. Nothing was changed. (If their plan doesn't include changes through assistants, Frilensa will say so there.)`
      : `This key doesn't have the permission "Propose changes to the books". The owner can make a new key with "Read, drafts and propose changes to the books" in Frilensa (Settings, API keys and AI assistants). Nothing was changed.`);
    const actor = pc.actorOf(key);
    const idem = z.string().min(8).max(100).describe("Unique per change; reuse the same value only to retry the same change");
    const why = z.string().max(500).optional().describe("Why, in the user's words, shown with the change");
    const propose = (kind: string, title: string, description: string, shape: z.ZodRawShape) => server.registerTool(`propose_${title}`, {
      title: description.split(".")[0], description: `${description} Does NOT change the books: it is kept as pending (with before and after) until the user approves it in Frilensa.`,
      inputSchema: { ...shape, idempotencyKey: idem, reason: why }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, ({ idempotencyKey, reason, ...args }: any) => run(async () => {
      if (!hasBook) throw needBook();
      try {
        const out = await pc.proposeChange(uid, actor, { kind, args, idempotencyKey, reason });
        return { ...out, approveUrl: appUrl(`/?tab=dashboard&pending=${encodeURIComponent(out.id)}`), note: "Pending: the user approves it in Frilensa under Waiting for your approval (open approveUrl on a phone). Nothing has changed yet." };
      } catch (err) {
        if (err instanceof pc.ChangeError) throw new api.ApiError(err.status, [err.message, ...err.problems.slice(1, 4)].join(" "));
        throw err;
      }
    }));
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    propose("ledger_edit", "ledger_edit", "Change a Ledger line's date, description, category, account, VAT or amount (not lines tied to an invoice payment)", { transactionId: z.string(), date: date.optional(), description: z.string().max(300).optional(), category: z.string().max(80).optional(), accountId: z.string().max(80).optional(), vatAmount: z.number().optional(), amount: z.number().optional() });
    propose("ledger_reversal", "ledger_reversal", "Reverse a Ledger line with an opposite line (nothing is deleted)", { transactionId: z.string(), date: date.optional() });
    propose("owner_entry", "owner_entry", "Add an owner's account entry. type is owner_funding (the owner put money in), repayment_to_owner (the business repays what it owes the owner; refused if more than is owed), advance_to_owner (the business lends the owner money; the owner's account may go below zero, meaning the owner owes the business) or drawings. None of these is ever income or an expense, and profit does not change. A likely duplicate (same account, amount and a date within 3 days, including one already waiting) is refused and named; resend with confirmDuplicate: true only after the owner says it is not one", { type: z.enum(["owner_funding", "repayment_to_owner", "advance_to_owner", "drawings"]).optional(), kind: z.enum(["funding", "repayment", "drawing"]).optional().describe("Older names; use type"), amount: z.number().positive(), date, note: z.string().max(300).optional(), accountId: z.string().max(80).optional().describe("The money account the money moved through (list_accounts)"), bankReference: z.string().max(120).optional(), businessId: z.string().max(80).optional(), confirmDuplicate: z.boolean().optional() });
    propose("payment_link", "payment_link", "Link a recorded invoice payment to its existing Ledger line (links only, no amounts change)", { documentId: z.string(), paymentId: z.string(), transactionId: z.string() });
    propose("payment_edit", "payment_edit", "Change a recorded payment's date, amount, method, reference or account", { documentId: z.string(), paymentId: z.string(), date: date.optional(), amount: z.number().positive().optional(), method: z.string().max(60).optional(), reference: z.string().max(120).optional(), accountId: z.string().max(80).optional() });
    propose("payment_void", "payment_void", "Void a recorded payment (the invoice goes back to unpaid for that amount; the history keeps it)", { documentId: z.string(), paymentId: z.string() });
    propose("payment_split", "payment_split", "Record one invoice's money as several payments (2 to 10 parts)", { documentId: z.string(), parts: z.array(z.object({ amount: z.number().positive(), date })).min(2).max(10), method: z.string().max(60).optional(), reference: z.string().max(120).optional(), makeReceipts: z.boolean().optional() });
    propose("expense_paid_by", "expense_paid_by", "Mark personal-card expenses as paid by the owner (paidBy: owner), up to 200 at once. Only expenses dated 2026 or later whose payment method names a personal card are changed; any already in the Ledger as their own card payment are left out. Money in, expenses and VAT do not change", { expenseIds: z.array(z.string().max(120)).min(1).max(200), paidBy: z.literal("owner"), businessId: z.string().max(80).optional() });
    propose("quote_status", "quote_status", "Decline or cancel a quote, or send an expired quote again with a new valid-until date. Quotes only (never invoices, receipts or credit notes), not accepted or converted quotes, not quotes issued before 2026. Nothing is emailed to the client", { documentId: z.string().max(120), status: z.enum(["declined", "cancelled", "sent"]), validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), reason: z.string().max(500).optional() });
    propose("service_add", "services", "Add items to the rate card (up to 50 at once): name, category, price before VAT, unit, optional description, currency and VAT code. Nothing is added until the owner approves, and they can approve all, some, or change a price first. An item whose name is already in the same category is refused and its id is returned: send it again with serviceId and expectedRate to propose a change to it instead", { businessId: z.string().max(80).optional(), services: z.array(z.object({ name: z.string().max(120), category: z.string().max(80), rate: z.number().min(0), unit: z.string().max(40), description: z.string().max(1000).optional(), currency: z.string().length(3).optional(), vatCode: z.enum(["standard", "zero_rated", "exempt", "out_of_scope"]).optional(), serviceId: z.string().max(120).optional(), expectedRate: z.number().optional() })).min(1).max(50) });
    propose("income_add", "other_income", "Record money received that is not a sale: a reimbursement (type reimbursement) or other income such as compensation (type other_income). Each line becomes a Ledger entry with no VAT that stays off the VAT return sales, and is listed on the receipt when receiptId is given. A line already recorded (same client, date, amount and description) is refused; dates before 2026 are refused", { receiptId: z.string().max(120).optional(), businessId: z.string().max(80).optional(), clientId: z.string().max(120).optional(), accountId: z.string().max(80).optional(), lines: z.array(z.object({ type: z.enum(["reimbursement", "other_income"]), description: z.string().max(300), amount: z.number().positive(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })).min(1).max(20) });
    propose("records_edit", "edits", "Edit existing records in one batch (up to 200): expenses (vendor, date, amount, category, description, paidBy, paymentMethod, vatAmount, isVatClaimable, businessUsePercent, billToClientId, projectId, notes), clients (name, contactPerson, email, phone, address, tin, currency) and DRAFT quotes or invoices (notes, dueDate, issueDate, clientId, projectId, paymentMethod). Name each record id and, for every field, the value you saw (expected) and the new value; a record that has changed since is refused. A delete (expense or draft only) says what you saw in expect. Records dated before 2026, filed VAT periods, locked periods and sent, paid or void documents are refused. Nothing changes until the owner approves", { edits: z.array(z.object({ record: z.enum(["expense", "client", "document"]), id: z.string().max(120), changes: z.array(z.object({ field: z.string().max(40), expected: z.any(), value: z.any() })).max(20).optional(), delete: z.boolean().optional(), expect: z.record(z.string(), z.any()).optional() })).min(1).max(200) });
    propose("payment_record", "payment", "Record money received on a sent invoice (not a quote, draft or overpayment), into a named money account. For a foreign-currency invoice, fjdReceived is how much home currency reached the account; the difference goes to bank fees and exchange differences. linkTransactionId links an existing Ledger line (for example from a bank import) instead of adding a new one. A receipt is saved (never sent) unless makeReceipt is false. A likely duplicate is refused and named; resend with confirmDuplicate: true only after the owner says it is not one. A date in 2025 needs an extra tick from the owner", { documentId: z.string().max(120), amount: z.number().positive(), date, method: z.string().max(60), accountId: z.string().max(80), reference: z.string().max(120).optional(), fjdReceived: z.number().positive().optional(), linkTransactionId: z.string().max(120).optional(), makeReceipt: z.boolean().optional(), notes: z.string().max(500).optional(), receiptFileId: z.string().max(64).optional(), confirmDuplicate: z.boolean().optional() });
    propose("attach_file", "attach_file", "Attach an uploaded file (fileId from upload_file) to an expense (targetKind expense), a supplier bill (bill), the invoice a payment was for (payment: proof of payment on that invoice) or a Ledger line (ledger). targetId is that record's id (an invoice number works for payment). Replacing an expense's receipt keeps the old one in its history; nothing is deleted. The approval card shows the file. Files are never shown to clients", { fileId: z.string().max(64), targetKind: z.enum(["expense", "bill", "payment", "ledger"]), targetId: z.string().max(120), caption: z.string().max(120).optional() });
    propose("transfer", "transfer", "Record money moved between two of the owner's own money accounts (for example BSP to HFC): one line out of fromAccountId and one into toAccountId, on the same date. It is never income, a cost or VAT, so money in, expenses, VAT and the owner's account do not change; only the two account balances move. The two accounts must differ and belong to the same business; the owner's own (personal) account is not allowed here (use propose_owner_entry). Money to or from the owner is not a transfer", { fromAccountId: z.string().max(80), toAccountId: z.string().max(80), amount: z.number().positive(), date, description: z.string().max(200).optional(), reference: z.string().max(120).optional(), confirmDuplicate: z.boolean().optional() });
    propose("payment_deposit", "deposit", "Record one bank deposit that paid several invoices (at least two, in one business; foreign ones in one currency). receivedHome is what reached the account; it is shared at the bank's actual rate, with the rounding on the last invoice, one payment and one Ledger line each", { receivedHome: z.number().positive(), date, method: z.string().max(60).optional(), accountId: z.string().max(80), reference: z.string().max(120).optional(), items: z.array(z.object({ documentId: z.string().max(120), amount: z.number().positive() })).min(2).max(20), confirmDuplicate: z.boolean().optional() });
    propose("bill_payment", "bill_payment", "Record a payment already made on a supplier bill, in full or in part, from a money account. Shows the bill's balance before and after. Nothing is paid out by Frilensa", { billId: z.string().max(120), amount: z.number().positive(), date, method: z.string().max(60).optional(), accountId: z.string().max(80), reference: z.string().max(120).optional(), confirmDuplicate: z.boolean().optional() });
    propose("statement_match", "statement_match", "Match a bank statement line to an invoice payment already in the Ledger", { documentId: z.string(), paymentId: z.string(), transactionId: z.string() });
    propose("statement_import", "bank_statement_import", "Add bank statement lines to the Ledger (lines already there are skipped; they wait to be categorised and reconciled)", { rows: statementLines, accountId: z.string().max(80).optional(), bankName: z.string().max(60).optional(), businessId: z.string().max(80).optional() });

    // Two short names for the most common corrections. They only pick the right existing change and add nothing of their own.
    const editKind: Record<string, string> = { ledger_line: "ledger_edit", payment: "payment_edit" };
    const voidKind: Record<string, string> = { ledger_line: "ledger_reversal", payment: "payment_void" };
    server.registerTool("propose_edit", {
      title: "Correct a Ledger line or a payment", description: "Correct an existing entry. target ledger_line (transactionId; date, description, category, accountId, vatAmount or amount; not lines tied to an invoice payment) or payment (documentId and paymentId; date, amount, method, reference or accountId). Does NOT change the books: it is kept as pending (with before and after; the original stays in the history) until the user approves it in Frilensa.",
      inputSchema: { target: z.enum(["ledger_line", "payment"]), transactionId: z.string().optional(), documentId: z.string().optional(), paymentId: z.string().optional(), date: date.optional(), description: z.string().max(300).optional(), category: z.string().max(80).optional(), accountId: z.string().max(80).optional(), vatAmount: z.number().optional(), amount: z.number().optional(), method: z.string().max(60).optional(), reference: z.string().max(120).optional(), idempotencyKey: idem, reason: why },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, ({ idempotencyKey, reason, target, ...args }: any) => run(async () => {
      if (!hasBook) throw needBook();
      try {
        const out = await pc.proposeChange(uid, actor, { kind: editKind[target], args, idempotencyKey, reason });
        return { ...out, approveUrl: appUrl(`/?tab=dashboard&pending=${encodeURIComponent(out.id)}`), note: "Pending: the user approves it in Frilensa under Waiting for your approval (open approveUrl on a phone). Nothing has changed yet." };
      } catch (err) {
        if (err instanceof pc.ChangeError) throw new api.ApiError(err.status, [err.message, ...err.problems.slice(1, 4)].join(" "));
        throw err;
      }
    }));
    server.registerTool("propose_void", {
      title: "Void a payment or reverse a Ledger line", description: "Void an existing entry; nothing is deleted. target payment (documentId and paymentId: the invoice goes back to unpaid for that amount) or ledger_line (transactionId, optional date: an opposite line is added and the original is marked). Does NOT change the books: it is kept as pending until the user approves it in Frilensa, and the original stays in the history.",
      inputSchema: { target: z.enum(["ledger_line", "payment"]), transactionId: z.string().optional(), documentId: z.string().optional(), paymentId: z.string().optional(), date: date.optional(), idempotencyKey: idem, reason: why },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, ({ idempotencyKey, reason, target, ...args }: any) => run(async () => {
      if (!hasBook) throw needBook();
      try {
        const out = await pc.proposeChange(uid, actor, { kind: voidKind[target], args, idempotencyKey, reason });
        return { ...out, approveUrl: appUrl(`/?tab=dashboard&pending=${encodeURIComponent(out.id)}`), note: "Pending: the user approves it in Frilensa under Waiting for your approval (open approveUrl on a phone). Nothing has changed yet." };
      } catch (err) {
        if (err instanceof pc.ChangeError) throw new api.ApiError(err.status, [err.message, ...err.problems.slice(1, 4)].join(" "));
        throw err;
      }
    }));

    server.registerTool("reject_pending_change", {
      title: "Withdraw a pending change", description: "Rejects a pending change so it is never applied.",
      inputSchema: { id: z.string().min(1) }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, ({ id }) => run(async () => { if (!hasBook) throw needBook(); try { return await pc.rejectChange(uid, id, actor); } catch (e) { if (e instanceof pc.ChangeError) throw new api.ApiError(e.status, e.message); throw e; } }));

    // Confirming is for a personal key only. An OAuth connection (e.g. claude.ai) can ask, never approve.
    if (!viaOAuth && hasBook) {
      server.registerTool("confirm_pending_change", {
        title: "Confirm a pending change", description: "Applies a pending change to the books after the user has said yes to it in this conversation. Re-checks the books and locked periods first. Only offered to personal API keys with bookkeeping access.",
        inputSchema: { id: z.string().min(1), acknowledge2025: z.boolean().optional().describe("Needed only when the change is dated in 2025, which is filed with FRCS: the user must have said yes to that specifically") }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
      }, ({ id, acknowledge2025 }) => run(async () => { try { return await pc.approveChange(uid, id, actor, undefined, acknowledge2025 === true); } catch (e) { if (e instanceof pc.ChangeError) throw new api.ApiError(e.status, [e.message, ...e.problems.slice(0, 3)].join(" ")); throw e; } }));
    }
  }

  {
    const hasPay = key.scopes.includes("payments");
    server.registerTool("record_invoice_payment", {
      title: "Record a payment received on an invoice",
      description: "Records money the user has already received against a sent invoice: amount (this payment only, not more than balanceDue), date, method, reference. Part payments make the invoice 'partial' until paid in full; each payment gets its own ledger entry and its own receipt, and nothing is emailed to the client. Quotes can't be paid. Send idempotencyKey so a retry doesn't record it twice, and dryRun to check the result first. Only record a payment the user has confirmed was received.",
      inputSchema: api.recordPaymentInput, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    }, args => run(async () => {
      if (!hasPay) throw new api.ApiError(403, "This connection doesn't have \"payments access\", which lets a tool write a payment straight into the books. Only a personal key can have it (Frilensa, Settings, API keys and AI assistants: choose \"Read, drafts and payments\"); a connected assistant such as Claude or ChatGPT never can. To record a payment with the owner's approval instead, use propose_payment, which needs \"Propose changes to the books\". Nothing was changed.");
      return api.recordInvoicePayment(uid, key.name, args, key);
    }));
  }

  return server;
}

export function createMcpRouter() {
  const router = express.Router();
  router.use(cors);

  router.post("/", ipLimit, requireApiKey("read"), apiRateLimit, async (req: ApiRequest, res: Response) => {
    const server = buildServer(req.apiKey!);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err: any) {
      console.error("[mcp] Request failed:", err?.message || err);
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    }
  });

  // Stateless server: no server-initiated streams or sessions to end.
  router.all("/", (_req, res) => {
    res.set("Allow", "POST").status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. Use POST." }, id: null });
  });

  return router;
}
