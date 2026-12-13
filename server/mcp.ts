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
import * as bookings from "./bookings";
import * as engine from "./bookingEngineApi";

// MCP server (Streamable HTTP, stateless) so AI assistants such as Claude can work with a
// Frilensa workspace. Authenticated with the same personal API keys as the REST API; tools that
// change data are only offered to keys with draft access, and none of them send anything to clients.

const INSTRUCTIONS = `Frilensa is invoicing and bookkeeping for freelancers and small businesses in Fiji.
Amounts are in the document's currency unless a tool says otherwise; the home currency is usually FJD and
Fiji VAT is usually 12.5%. Look up ids with list_clients / list_documents before using them.
Tools here can read data and create drafts (clients, draft quotes and invoices, expenses). They can't send
anything to clients: tell the user to review and send drafts in Frilensa. Recording a payment received
(record_invoice_payment) is offered only to a key the user gave payments access; it never emails the client.`;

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
    description: "Quotes, invoices, receipts and credit notes, newest first. Filter by type, status, client, business, issue date, or overdue: true for unpaid invoices past their due date.",
    inputSchema: api.listDocumentsInput, annotations: readOnly
  }, args => run(() => api.listDocuments(uid, args)));

  server.registerTool("get_document", {
    title: "Document details",
    description: "One quote, invoice, receipt or credit note by id or number (e.g. INV-2026-1004), with line items (each with the VAT code it counts under), balance due and its online link.",
    inputSchema: { documentId: z.string().min(1).describe("Document id or number") }, annotations: readOnly
  }, ({ documentId }) => run(() => api.getDocument(uid, documentId)));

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

    server.registerTool("add_expense", {
      title: "Add an expense",
      description: "Records a business expense. amount is the total paid including VAT; set vatClaimable for expenses with a valid VAT tax invoice, and billToClientId to bill it back to a client later. For a foreign charge send originalCurrency, originalAmount and exchangeRate (amount stays in the home currency). paidBy: 'owner' when the user paid personally; businessUsePercent for a shared cost such as 50 for a shared internet plan (the full amount stays on the expense). Receipts can only be attached in the Frilensa app.",
      inputSchema: api.addExpenseInput, annotations: write
    }, args => run(() => api.addExpense(uid, key.name, args)));
  }

  if (key.scopes.includes("payments")) {
    server.registerTool("record_invoice_payment", {
      title: "Record a payment received on an invoice",
      description: "Records money the user has already received against a sent invoice: amount (this payment only, not more than balanceDue), date, method, reference. Part payments make the invoice 'partial' until paid in full; each payment gets its own ledger entry and its own receipt, and nothing is emailed to the client. Quotes can't be paid. Send idempotencyKey so a retry doesn't record it twice, and dryRun to check the result first. Only record a payment the user has confirmed was received.",
      inputSchema: api.recordPaymentInput, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    }, args => run(() => api.recordInvoicePayment(uid, key.name, args)));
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
