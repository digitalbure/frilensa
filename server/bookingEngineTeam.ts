import type { NextFunction, Response } from "express";
import { getAdminDb, type AuthedRequest } from "./security";
import { MEMBERS, memberId } from "./team";

// Team access to the Bookings calendar. Someone the owner added in Settings → Team (viewer or editor) sends the
// owner's uid in `X-Books-Owner`; after their membership is checked here, the request is handled as the owner's, but
// only for the routes below. Everything else (setup, things to book, booking page, calendar sync, gear, marketplace
// link) stays with the owner. Members never see the secret calendar feed address or linked calendar addresses.

const VIEW: [string, RegExp][] = [["GET", /^\/(state|waitlist|report)$/]];
const EDIT: [string, RegExp][] = [
  ["POST", /^\/(bookings|blocks)$/], ["PATCH", /^\/bookings\/[\w-]+$/], ["PATCH", /^\/bookings\/[\w-]+\/change$/], ["DELETE", /^\/bookings\/[\w-]+$/], ["POST", /^\/bookings\/[\w-]+\/invoice$/],
  ["POST", /^\/waitlist\/[\w-]+\/notify$/], ["DELETE", /^\/waitlist\/[\w-]+$/]
];
const allowed = (rules: [string, RegExp][], method: string, path: string) => rules.some(([m, re]) => m === method && re.test(path));

export async function actAsOwner(req: AuthedRequest, res: Response, next: NextFunction) {
  const owner = String(req.headers["x-books-owner"] || "");
  if (!owner || owner === req.user!.uid) return next();
  try {
    if (!/^[A-Za-z0-9]{6,128}$/.test(owner)) return res.status(403).json({ error: "These books aren't shared with you." });
    const m = (await getAdminDb().collection(MEMBERS).doc(memberId(owner, req.user!.uid)).get()).data();
    if (!m || m.ownerUid !== owner || m.memberUid !== req.user!.uid) return res.status(403).json({ error: "These books aren't shared with you." });
    const rules = m.role === "editor" ? [...VIEW, ...EDIT] : VIEW;
    if (!allowed(rules, req.method, req.path)) return res.status(403).json({ error: m.role === "editor" ? "Only the owner can change that." : "You have view-only access to these books." });
    req.user = { ...req.user!, uid: owner };
    // Secrets stay with the owner.
    if (req.path === "/state") {
      const json = res.json.bind(res);
      res.json = (body: any) => {
        if (body?.profile) body = { ...body, profile: { ...body.profile, icalToken: undefined, imports: (body.profile.imports || []).map((i: any) => ({ ...i, url: "" })) }, memberRole: m.role };
        else if (body && typeof body === "object") body = { ...body, memberRole: m.role };
        return json(body);
      };
    }
    next();
  } catch (err) { next(err); }
}
