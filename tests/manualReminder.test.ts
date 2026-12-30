import assert from "node:assert/strict";
import { planManualReminder, planReminders, REMINDER_COOLDOWN_HOURS } from "../src/lib/reminders";

// "Send reminder" by hand: the checks that decide whether, and with what tone, one invoice gets a reminder.
const now = new Date("2026-12-30T10:00:00Z");
const client = { id: "c1", name: "Pacific Crew", email: "accounts@example.fj", phone: "9991234" };
const inv = (over: any = {}) => ({ id: "i1", type: "invoice", status: "sent", businessId: "b1", clientId: "c1", documentNumber: "INV-1", total: 500, currency: "FJD", dueDate: "2026-12-20", ...over });
const data = (docs: any[], clients: any[] = [client]): any => ({ documents: docs, clients, businesses: [{ id: "b1", name: "Test Biz" }] });
const ok = (r: any) => r.plan;
const err = (r: any) => ("error" in r ? r.error : "");

let r: any = planManualReminder(data([inv()]), "i1", now);
assert.ok(r.plan, "an overdue sent invoice can be reminded"); assert.equal(r.plan.stage.level, 2, "10 days overdue is the second stage"); assert.equal(r.plan.daysOverdue, 10); assert.equal(r.plan.balance, 500);
assert.equal(ok(planManualReminder(data([inv({ dueDate: "2026-12-28" })]), "i1", now)).stage.level, 1, "2 days overdue still gets the gentle tone");
assert.equal(ok(planManualReminder(data([inv({ dueDate: "2026-12-01" })]), "i1", now)).stage.level, 3, "late invoices get the final tone");
assert.match(err(planManualReminder(data([inv({ dueDate: "2026-12-30" })]), "i1", now)), /not overdue/);
assert.match(err(planManualReminder(data([inv({ dueDate: "2027-01-10" })]), "i1", now)), /not overdue/);
assert.match(err(planManualReminder(data([inv({ status: "paid" })]), "i1", now)), /Only a sent invoice/);
assert.match(err(planManualReminder(data([inv({ status: "draft" })]), "i1", now)), /Only a sent invoice/);
assert.match(err(planManualReminder(data([inv({ type: "quote" })]), "i1", now)), /not found/);
assert.match(err(planManualReminder(data([inv()]), "nope", now)), /not found/);
assert.match(err(planManualReminder(data([inv({ status: "partial", partiallyPaidAmount: 500 })]), "i1", now)), /Nothing is owed/);
assert.equal(ok(planManualReminder(data([inv({ status: "partial", partiallyPaidAmount: 200 })]), "i1", now)).balance, 300, "only the balance is chased");
assert.match(err(planManualReminder(data([inv()], [{ ...client, email: "" }]), "i1", now)), /valid email/);
assert.match(err(planManualReminder(data([inv()], [{ ...client, email: "not an email" }]), "i1", now)), /valid email/);

// One reminder a day, whoever sent the last one; after that a second is allowed
const recent = new Date(now.getTime() - (REMINDER_COOLDOWN_HOURS - 1) * 3_600_000).toISOString();
const old = new Date(now.getTime() - (REMINDER_COOLDOWN_HOURS + 1) * 3_600_000).toISOString();
assert.match(err(planManualReminder(data([inv({ remindersSent: [{ level: 1, sentAt: recent, to: client.email }] })]), "i1", now)), /less than 24 hours/);
assert.ok((planManualReminder(data([inv({ remindersSent: [{ level: 1, sentAt: old, to: client.email }] })]), "i1", now) as any).plan, "after the cooldown another can go");

// A manual reminder is recorded like the automatic ones, so the daily job doesn't repeat the stage
const sent = inv({ remindersSent: [{ level: 2, sentAt: old, to: client.email, by: "owner" }] });
assert.equal(planReminders(data([sent]), "2026-12-30").length, 0, "the daily job skips a stage already reminded by hand");

console.log("manual reminder tests passed");
