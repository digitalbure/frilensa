import type { CampaignResults, MarketingHost, StoredRecord, StoreKind } from "@marketing-core/marketingHost";
import { getAdminDb } from "./security";
import { ACCESS } from "./access";
import { currentBrandKit } from "./marketing";
import { FOLDERS } from "./marketingOrganise";
import { SCHEDULE } from "./marketingPosting";
import { IDEAS } from "./marketingIdeas";

// Frilensa as a host of the Marketing Brain (packages/marketing-core/src/marketingHost.ts). The admin routes in
// server/marketing.ts are the screens and the schedule job is the sender; this adapter is the same data seen through
// the contract, so a second platform can implement these five things and get the same Brain.

const COLLECTIONS: Record<StoreKind, string> = { campaigns: "marketing_campaigns", folders: FOLDERS, drafts: "marketing_campaigns", ideas: IDEAS, schedule: SCHEDULE };

export function frilensaHost(actor = "system"): MarketingHost {
  const col = (kind: StoreKind) => getAdminDb().collection(COLLECTIONS[kind]);
  return {
    identity: () => ({ id: "frilensa", actor }),
    kit: () => currentBrandKit(),
    async results(slug, channels): Promise<CampaignResults> {
      const c = getAdminDb().collection(ACCESS);
      const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;
      const [total, ...each] = await Promise.all([count(c.where("campaign", "==", slug)), ...channels.map(ch => count(c.where("campaign", "==", slug).where("campaignSource", "==", ch)))]);
      return { total, byChannel: Object.fromEntries(channels.map((ch, i) => [ch, each[i]])) };
    },
    store: {
      async get(kind, id) { const s = await col(kind).doc(id).get(); return s.exists ? { id, ...(s.data() as object) } as StoredRecord : null; },
      async list(kind, limit = 200) { return (await col(kind).limit(Math.min(limit, 500)).get()).docs.map(d => ({ id: d.id, ...(d.data() as object) }) as StoredRecord); },
      async put(kind, { id, ...rest }) { await col(kind).doc(id).set(rest, { merge: true }); },
      async remove(kind, id) { await col(kind).doc(id).delete(); }
    },
    // Sending stays with the scheduler (server/marketingPosting.ts), which posts only approved, still-scheduled posts.
    async channels() { return []; },
    async send() { return { ok: false, error: "Posts go out through the schedule, not directly." }; }
  };
}
