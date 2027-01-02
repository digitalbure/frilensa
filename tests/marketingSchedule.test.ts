// Unit tests for the Marketing Brain schedule rules. Run: npm run test:unit
import assert from "node:assert/strict";
import { afterFailure, cleanImageUrl, dueNow, facebookMessage, facebookRequest, fijiParts, fijiToIso, readFacebookReply, scheduleProblem, sentOnDay, staleClaims, type ScheduledPost } from "../src/lib/marketingSchedule";

// Fiji time (UTC+12, no daylight saving now)
assert.equal(fijiToIso("2027-03-01", "12:00"), "2027-03-01T00:00:00.000Z");
assert.equal(fijiToIso("2027-03-01", "00:30"), "2027-02-28T12:30:00.000Z");
assert.deepEqual(fijiParts(new Date("2027-02-28T12:30:00Z")), { date: "2027-03-01", time: "00:30" });
assert.equal(fijiToIso("2027-02-30", "12:00"), null); assert.equal(fijiToIso("2027-03-01", "25:00"), null); assert.equal(fijiToIso("", ""), null);

// Message and picture
assert.equal(facebookMessage({ copy: " Bula! ", hashtags: ["#Fiji", "#Freelance"] }), "Bula!\n\n#Fiji #Freelance");
assert.equal(facebookMessage({ copy: "Hi", hashtags: [] }), "Hi");
assert.equal(cleanImageUrl(""), ""); assert.equal(cleanImageUrl("https://cdn.example.com/a.png"), "https://cdn.example.com/a.png");
assert.equal(cleanImageUrl("http://cdn.example.com/a.png"), null); assert.equal(cleanImageUrl("https://user:pw@x.com/a.png"), null); assert.equal(cleanImageUrl("javascript:alert(1)"), null); assert.equal(cleanImageUrl("https://localhost/a"), null);

// Who may be scheduled
const now = new Date("2027-03-01T00:00:00Z");
const ok = (status: any, channel: any, iso: string | null) => scheduleProblem({ status }, { channel }, iso, now);
assert.equal(ok("approved", "facebook", "2027-03-02T00:00:00Z"), null);
assert.match(ok("draft", "facebook", "2027-03-02T00:00:00Z")!, /Approve/);
assert.match(ok("approved", "instagram", "2027-03-02T00:00:00Z")!, /can't post to this channel/);
assert.match(ok("approved", "facebook", null)!, /date and time/);
assert.match(ok("approved", "facebook", "2027-03-01T00:00:30Z")!, /minute/);
assert.match(ok("approved", "facebook", "2029-01-01T00:00:00Z")!, /next year/);
assert.match(scheduleProblem(undefined, undefined, "2027-03-02T00:00:00Z", now)!, /no draft/);

// Due, late, lost and counted
const item = (over: Partial<ScheduledPost>): ScheduledPost => ({ id: "a__1", slug: "a", n: 1, channel: "facebook", campaignName: "A", message: "m", link: "https://x", draftUpdatedAt: "t", scheduledFor: "2027-03-01T00:00:00Z", scheduledBy: "me", scheduledAt: "t", status: "scheduled", attempts: 0, ...over });
const t = new Date("2027-03-01T01:00:00Z");
const r = dueNow([item({ id: "due" }), item({ id: "future", scheduledFor: "2027-03-01T02:00:00Z" }), item({ id: "paused", status: "paused" }), item({ id: "late", scheduledFor: "2027-02-28T10:00:00Z" }), item({ id: "wait", nextTryAt: "2027-03-01T01:05:00Z" }), item({ id: "posted", status: "posted" })], t);
assert.deepEqual(r.due.map(i => i.id), ["due"]); assert.deepEqual(r.late.map(i => i.id), ["late"]);
assert.deepEqual(staleClaims([item({ id: "s", status: "posting", postingAt: "2027-03-01T00:30:00Z" }), item({ id: "fresh", status: "posting", postingAt: "2027-03-01T00:55:00Z" })], t).map(i => i.id), ["s"]);
assert.equal(sentOnDay([item({ claimDay: "2027-03-01", status: "posted" }), item({ claimDay: "2027-03-01", status: "failed" }), item({ claimDay: "2027-03-02", status: "posted" }), item({ claimDay: "2027-03-01", status: "posting", channel: "x" })], "facebook", "2027-03-01"), 1);

// Failure: retry only when Facebook says to, three tries in all
assert.deepEqual(afterFailure({ attempts: 0 }, { message: "busy", retry: true }, t), { status: "scheduled", attempts: 1, lastError: "busy", nextTryAt: "2027-03-01T01:05:00.000Z" });
assert.equal(afterFailure({ attempts: 2 }, { message: "busy", retry: true }, t).status, "failed");
assert.equal(afterFailure({ attempts: 0 }, { message: "no", retry: false }, t).status, "failed");

// The Facebook request and its reply
assert.deepEqual(facebookRequest("123", { message: "Hi", link: "https://x/?a=1" }), { path: "/123/feed", params: { message: "Hi", link: "https://x/?a=1" } });
assert.deepEqual(facebookRequest("123", { message: "Hi", link: "https://x", imageUrl: "https://i/p.png" }), { path: "/123/photos", params: { url: "https://i/p.png", caption: "Hi\n\nhttps://x", published: "true" } });
assert.deepEqual(facebookRequest("123", { message: "Hi", link: "https://x", pictureId: "img_0123456789abcdef" }), { path: "/123/photos", params: { caption: "Hi\n\nhttps://x", published: "true" }, file: true }, "a picture from Frilensa goes up as a file, not an address");
assert.deepEqual(readFacebookReply(200, { id: "123_456" }), { id: "123_456" });
assert.deepEqual(readFacebookReply(200, { id: "p1", post_id: "123_9" }), { id: "123_9" });
const bad = readFacebookReply(400, { error: { code: 190, message: "Token expired" } }) as any;
assert.equal(bad.retry, false); assert.match(bad.message, /Reconnect/);
assert.equal((readFacebookReply(500, { error: { code: 2, message: "try later" } }) as any).retry, true);
assert.equal((readFacebookReply(400, { error: { code: 100, message: "bad param" } }) as any).retry, false);
assert.equal((readFacebookReply(200, {}) as any).retry, false);
console.log("marketingSchedule tests passed");
