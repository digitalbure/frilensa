import express, { type NextFunction, type Response } from "express";
import { rateLimit } from "./security";
import { requireApiKey, apiRateLimit, type ApiRequest } from "./apiKeys";
import { WorkspaceMissing } from "./workspace";
import * as api from "./apiService";
import * as bookings from "./bookings";
import * as engine from "./bookingEngineApi";
import { addGearApiRoutes } from "./gearSync";

// Public REST API, authenticated with a personal API key. See docs/API.md.

type Handler = (req: ApiRequest) => Promise<unknown>;

/** Runs a handler and maps errors to JSON responses. */
export function handle(fn: Handler) {
  return async (req: ApiRequest, res: Response, next: NextFunction) => {
    try {
      res.json(await fn(req));
    } catch (err: any) {
      if (err instanceof api.ApiError) return res.status(err.status).json(api.errorBody(err));
      if (err instanceof WorkspaceMissing) return res.status(404).json({ error: err.message });
      next(err);
    }
  };
}

/** Query-string values arrive as strings; convert the ones the schemas expect as numbers/booleans. */
function query(req: ApiRequest) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.query)) {
    if (typeof v !== "string") continue;
    out[k] = k === "limit" ? Number(v) : k === "overdue" || k === "includeLines" ? v === "true" : v;
  }
  return out;
}

export const ipLimit = rateLimit({ name: "api-ip", max: 300, windowMs: 60_000, key: r => r.ip || "anon" });

export function createApiV1Router() {
  const router = express.Router();
  const read = [ipLimit, requireApiKey("read"), apiRateLimit];
  const draft = [ipLimit, requireApiKey("draft"), apiRateLimit];
  const payments = [ipLimit, requireApiKey("payments"), apiRateLimit];
  const uid = (req: ApiRequest) => req.apiKey!.uid;
  addGearApiRoutes(router, read, draft);

  router.get("/me", ...read, handle(req => api.getAccount(uid(req))));
  router.get("/clients", ...read, handle(req => api.listClients(uid(req), query(req))));
  router.get("/clients/:id", ...read, handle(req => api.getClient(uid(req), String(req.params.id))));
  // Needs a key with "payments" access (never given by default or through OAuth). Sends nothing to the client.
  router.post("/documents/:id/payments", ...payments, handle(req => api.recordInvoicePayment(uid(req), req.apiKey!.name, { ...req.body, documentId: String(req.params.id) }, req.apiKey!)));
  router.post("/clients", ...draft, handle(req => api.createClient(uid(req), req.apiKey!.name, req.body)));
  router.get("/documents", ...read, handle(req => api.listDocuments(uid(req), query(req))));
  router.get("/documents/:id", ...read, handle(req => api.getDocument(uid(req), String(req.params.id))));
  // With source: 201 when created, 200 with the existing document when this app + reference + type was sent before.
  // Without source: 200, as before.
  router.post("/documents", ...draft, async (req: ApiRequest, res: Response, next: NextFunction) => {
    try {
      const r = await api.createDraftDocument(uid(req), req.apiKey!.name, req.body);
      res.status(req.body?.source && r.created ? 201 : 200).json(r);
    } catch (err: any) {
      if (err instanceof api.ApiError) return res.status(err.status).json(api.errorBody(err));
      if (err instanceof WorkspaceMissing) return res.status(404).json({ error: err.message });
      next(err);
    }
  });
  router.get("/expenses", ...read, handle(req => api.listExpenses(uid(req), query(req))));
  router.post("/expenses", ...draft, handle(req => api.addExpense(uid(req), req.apiKey!.name, req.body, req.apiKey!)));
  router.get("/projects", ...read, handle(req => api.listProjects(uid(req))));
  router.get("/tasks", ...read, handle(req => api.listTasks(uid(req), query(req))));
  router.post("/tasks", ...draft, handle(req => api.createTask(uid(req), req.apiKey!.name, req.body)));
  router.get("/summary", ...read, handle(req => api.getSummary(uid(req), query(req))));
  router.get("/vat-return", ...read, handle(req => api.getVatReturn(uid(req), query(req))));

  // Bookings: the form an app shows, booking requests it sends, and how far each has got.
  const bookingsPerDay = rateLimit({ name: "api-bookings-day", max: 500, windowMs: 24 * 60 * 60_000, key: r => (r as ApiRequest).apiKey?.id || r.ip || "anon" });
  router.get("/booking-form", ...read, handle(req => bookings.getBookingForm(uid(req), query(req))));
  router.post("/booking-requests", ...draft, bookingsPerDay, async (req: ApiRequest, res: Response, next: NextFunction) => {
    try {
      const r = await bookings.createBookingRequest(uid(req), req.apiKey!, req.body);
      res.status(r.created ? 201 : 200).json(r.body);
    } catch (err: any) {
      if (err instanceof api.ApiError) return res.status(err.status).json(api.errorBody(err));
      if (err instanceof WorkspaceMissing) return res.status(404).json({ error: err.message });
      next(err);
    }
  });
  router.get("/booking-requests", ...read, handle(req => bookings.listBookingRequests(uid(req), query(req))));
  // The Bookings module (calendar and resources): read only.
  router.get("/bookables", ...read, handle(req => engine.listBookables(uid(req))));
  router.get("/bookables/:id/availability", ...read, handle(req => engine.bookableAvailability(uid(req), { ...query(req), resourceId: String(req.params.id) })));
  router.get("/engine-bookings", ...read, handle(req => engine.listEngineBookings(uid(req), query(req))));
  router.get("/booking-requests/:id", ...read, handle(req => bookings.getBookingRequest(uid(req), String(req.params.id))));

  return router;
}
