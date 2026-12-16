import { 
  auth,
  db,
  doc, 
  setDoc, 
  getDoc, 
  updateDoc,
  collection, 
  query, 
  where, 
  getDocs, 
  writeBatch,
  deleteDoc,
  onSnapshot
} from './firebase';
import { cleanLocks } from './periodLocks';
import { cleanBudgets } from './budgets';
import { CRMData, CRMDocument, SupportMessage } from '../types';
import { sanitizeForFirestore, flatDocumentId, buildFlatDocumentRow, FLAT_ROW_META_KEYS } from './flatDocuments';
import { documentsSaved } from './documentEvents';
import { applyDeletedIds, mergeDeletedIds } from './removeBusiness';
import { SPLIT_LISTS, SHARED_LISTS, ORDER_FIELD, assembleWorkspace, planListWrite, recordIds, stableJson, type SplitList } from './workspaceRecords';

export { sanitizeForFirestore, flatDocumentId };

const BACKUP_STORAGE_PREFIX = 'fiji_freelancer_crm_backup';
const LEGACY_STORAGE_KEYS = ['fiji_freelancer_crm_backup', 'fiji_freelancer_crm_data', 'fiji_freelancer_auth_session', 'fiji_crm_support_messages', 'client_auth_session'];

// The on-device cache belongs to exactly one signed-in user; App sets it on auth changes.
let cacheOwnerUid: string | null = null;

// Someone else's books opened by a team member (server/team.ts). Reads and writes then go to the owner's
// workspace, limited to the lists members may see; firestore.rules decide what's allowed. Nothing from
// shared books is kept on this device, and a viewer never saves.
export interface SharedWorkspace { ownerUid: string; ownerEmail: string; ownerName: string; role: 'viewer' | 'editor' }
let shared: SharedWorkspace | null = null;
export function setSharedWorkspace(s: SharedWorkspace | null) { shared = s; sync = null; }
export const sharedWorkspace = () => shared;
const listsInUse = (): readonly SplitList[] => shared ? SHARED_LISTS : SPLIT_LISTS;

export function setLocalCacheOwner(uid: string | null, email?: string | null) {
  cacheOwnerUid = uid;
  // Older builds kept one shared, unscoped cache that leaked between accounts on a device.
  // Hand it to its owner once (matched by email), then drop it.
  try {
    if (uid && email) {
      const scopedKey = `${BACKUP_STORAGE_PREFIX}:${uid}`;
      if (!localStorage.getItem(scopedKey)) {
        for (const legacyKey of ['fiji_freelancer_crm_data', 'fiji_freelancer_crm_backup']) {
          const raw = localStorage.getItem(legacyKey);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          const legacyEmail = (parsed?.userProfile?.email || '').trim().toLowerCase();
          if (legacyEmail && legacyEmail === email.trim().toLowerCase() && parsed.businesses?.length) {
            localStorage.setItem(scopedKey, raw);
            break;
          }
        }
      }
    }
    if (uid) LEGACY_STORAGE_KEYS.forEach(k => localStorage.removeItem(k));
  } catch (_) {}
}

/** Removes a user's on-device copy (after their account is deleted). */
export function clearLocalBackup(uid: string) {
  try { localStorage.removeItem(`${BACKUP_STORAGE_PREFIX}:${uid}`); } catch (_) {}
}

function backupKey(): string | null {
  return cacheOwnerUid && !shared ? `${BACKUP_STORAGE_PREFIX}:${cacheOwnerUid}` : null;
}

/**
 * Saves an on-device copy of the signed-in user's workspace for offline use and recovery.
 */
export function saveLocalBackup(data: CRMData) {
  const key = backupKey();
  if (!key) return;
  try {
    if (!data || !data.businesses || data.businesses.length === 0) return;
    localStorage.setItem(key, JSON.stringify({
      ...data,
      backupTimestamp: new Date().toISOString()
    }));
  } catch (e) {
    console.warn('Unable to write local backup:', e);
  }
}

/**
 * Loads the signed-in user's on-device workspace copy, if any.
 */
export function loadLocalBackup(): CRMData | null {
  const key = backupKey();
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.businesses) && parsed.businesses.length > 0) {
        return parsed as CRMData;
      }
    }
  } catch (e) {
    console.warn('Unable to parse local backup:', e);
  }
  return null;
}

/**
 * Helper to union two arrays of objects by their `id` property.
 * When an entity exists in both, the remote version takes precedence unless
 * the local version has a strictly newer updatedAt timestamp.
 * Offline-added entries that do not exist remotely are preserved.
 */
export function mergeEntityList<T extends { id: string; updatedAt?: string }>(localList: T[] = [], remoteList: T[] = []): T[] {
  const map = new Map<string, T>();
  
  // 1. Add all remote items first (remote cloud is authoritative)
  (remoteList || []).forEach(item => {
    if (item && item.id) {
      map.set(item.id, item);
    }
  });

  // 2. Add local items: preserve offline items, and only overwrite remote if local has a strictly newer timestamp
  (localList || []).forEach(item => {
    if (item && item.id) {
      const remoteItem = map.get(item.id);
      if (!remoteItem) {
        map.set(item.id, item);
      } else {
        const localTime = item.updatedAt ? new Date(item.updatedAt).getTime() : 0;
        const remoteTime = remoteItem.updatedAt ? new Date(remoteItem.updatedAt).getTime() : 0;
        if (localTime > remoteTime && !isNaN(localTime)) {
          const cleanLocalItem = Object.fromEntries(
            Object.entries(item).filter(([_, v]) => v !== undefined)
          );
          map.set(item.id, { ...remoteItem, ...cleanLocalItem } as T);
        }
      }
    }
  });

  return Array.from(map.values());
}

/**
 * Performs a comprehensive, non-destructive merge between local workspace state and remote cloud data.
 */
export function mergeCRMData(localData: CRMData, remoteData: Partial<CRMData>): CRMData {
  if (!remoteData) return localData;

  const mergedBusinesses = mergeEntityList(localData.businesses, remoteData.businesses);
  const mergedClients = mergeEntityList(localData.clients, remoteData.clients);
  const mergedServices = mergeEntityList(localData.services, remoteData.services);
  const mergedDocuments = mergeEntityList(localData.documents, remoteData.documents);
  const mergedProjects = mergeEntityList(localData.projects, remoteData.projects);
  const mergedExpenses = mergeEntityList(localData.expenses, remoteData.expenses);
  const mergedTransactions = mergeEntityList(localData.transactions, remoteData.transactions);
  const mergedRecurringInvoices = mergeEntityList(localData.recurringInvoices, remoteData.recurringInvoices);
  const mergedRateRules = mergeEntityList(localData.rateRules, remoteData.rateRules);
  const mergedBusinessTaxes = mergeEntityList(localData.businessTaxes, remoteData.businessTaxes);
  const mergedBusinessFees = mergeEntityList(localData.businessFees, remoteData.businessFees);
  const mergedEscrowContracts = mergeEntityList(localData.escrowContracts, remoteData.escrowContracts);
  const mergedDirectoryBusinesses = mergeEntityList(localData.directoryBusinesses, remoteData.directoryBusinesses);
  const mergedDirectoryBookings = mergeEntityList(localData.directoryBookings, remoteData.directoryBookings);
  const mergedSupportMessages = mergeEntityList(localData.supportMessages, remoteData.supportMessages);
  const mergedAiConversations = mergeEntityList(localData.aiConversations, remoteData.aiConversations);
  const mergedAiMemories = mergeEntityList(localData.aiMemories, remoteData.aiMemories);
  const mergedContractors = mergeEntityList(localData.contractors, remoteData.contractors);
  const mergedEmployees = mergeEntityList(localData.employees, remoteData.employees);
  const mergedPayRuns = mergeEntityList(localData.payRuns, remoteData.payRuns);
  const mergedSuppliers = mergeEntityList(localData.suppliers, remoteData.suppliers);
  const mergedBankAccounts = mergeEntityList(localData.bankAccounts, remoteData.bankAccounts);
  const mergedPayrollPayments = mergeEntityList(localData.payrollPayments, remoteData.payrollPayments);
  const mergedPtRemittances = mergeEntityList(localData.ptRemittances, remoteData.ptRemittances);
  const mergedStatementMatches = mergeEntityList(localData.statementMatches, remoteData.statementMatches);
  const mergedVatFilings = mergeEntityList(localData.vatFilings, remoteData.vatFilings);

  // Determine activeBusinessId safely
  let activeBizId = remoteData.activeBusinessId || localData.activeBusinessId;
  if (!mergedBusinesses.some(b => b.id === activeBizId) && mergedBusinesses.length > 0) {
    activeBizId = mergedBusinesses[0].id;
  }

  const merged: CRMData = {
    ...localData,
    ...remoteData,
    userProfile: {
      ...localData.userProfile,
      ...(remoteData.userProfile || {}),
      name: remoteData.userProfile?.name || localData.userProfile?.name || '',
      email: remoteData.userProfile?.email || localData.userProfile?.email || '',
      tin: (remoteData.userProfile?.tin || localData.userProfile?.tin || mergedBusinesses[0]?.tin || '').trim(),
      phone: (remoteData.userProfile?.phone || localData.userProfile?.phone || mergedBusinesses[0]?.phone || '').trim(),
      bankDetails: (remoteData.userProfile?.bankDetails || localData.userProfile?.bankDetails || mergedBusinesses[0]?.bankDetails || '').trim(),
      onboardingCompleted: true
    },
    businesses: mergedBusinesses.length > 0 ? mergedBusinesses : localData.businesses,
    clients: mergedClients,
    services: mergedServices,
    documents: mergedDocuments,
    projects: mergedProjects,
    expenses: mergedExpenses,
    transactions: mergedTransactions,
    recurringInvoices: mergedRecurringInvoices,
    rateRules: mergedRateRules,
    platformTaxes: remoteData.platformTaxes || localData.platformTaxes,
    platformFees: remoteData.platformFees || localData.platformFees,
    businessTaxes: mergedBusinessTaxes,
    businessFees: mergedBusinessFees,
    platformSettings: remoteData.platformSettings || localData.platformSettings,
    escrowContracts: mergedEscrowContracts,
    wallet: remoteData.wallet || localData.wallet,
    directoryBusinesses: mergedDirectoryBusinesses,
    directoryBookings: mergedDirectoryBookings,
    supportMessages: mergedSupportMessages,
    aiConversations: mergedAiConversations,
    aiMemories: mergedAiMemories,
    contractors: mergedContractors,
    employees: mergedEmployees,
    payRuns: mergedPayRuns,
    suppliers: mergedSuppliers,
    bankAccounts: mergedBankAccounts,
    periodLocks: remoteData.periodLocks || localData.periodLocks || {},
    budgets: remoteData.budgets || localData.budgets || [],
    payrollPayments: mergedPayrollPayments,
    ptRemittances: mergedPtRemittances,
    statementMatches: mergedStatementMatches,
    vatFilings: mergedVatFilings,
    activeBusinessId: activeBizId,
    onboardingCompleted: true
  };

  // Anything deleted on either side stays deleted (an older copy on another device can't revive it).
  const deletedIds = mergeDeletedIds((localData as any).deletedIds, (remoteData as any).deletedIds);
  const result = applyDeletedIds(merged, deletedIds);
  if (!result.businesses.length) result.businesses = merged.businesses;
  if (!result.businesses.some(b => b.id === result.activeBusinessId)) result.activeBusinessId = result.businesses[0]?.id || '';
  return Object.keys(deletedIds).length ? { ...result, deletedIds } : result;
}

function currentIdentity(): { uid: string; email: string } | null {
  const user = auth.currentUser;
  if (!user) return null;
  if (shared) return { uid: shared.ownerUid, email: shared.ownerEmail };
  return { uid: user.uid, email: (user.email || '').trim().toLowerCase() };
}



function stripFlatDocMeta(raw: Record<string, any>): CRMDocument {
  const copy = { ...raw };
  FLAT_ROW_META_KEYS.forEach(k => delete copy[k]);
  return copy as CRMDocument;
}

function toCRMData(raw: any): CRMData {
  return {
    userProfile: raw.userProfile || {},
    businesses: raw.businesses || [],
    clients: raw.clients || [],
    services: raw.services || [],
    projects: raw.projects || [],
    documents: raw.documents || [],
    expenses: raw.expenses || [],
    transactions: raw.transactions || [],
    recurringInvoices: raw.recurringInvoices || [],
    rateRules: raw.rateRules || [],
    platformTaxes: raw.platformTaxes || [],
    platformFees: raw.platformFees || [],
    businessTaxes: raw.businessTaxes || [],
    businessFees: raw.businessFees || [],
    platformSettings: raw.platformSettings || undefined,
    escrowContracts: raw.escrowContracts || [],
    wallet: raw.wallet || undefined,
    directoryBusinesses: raw.directoryBusinesses || [],
    directoryBookings: raw.directoryBookings || [],
    supportMessages: raw.supportMessages || [],
    aiConversations: raw.aiConversations || [],
    aiMemories: raw.aiMemories || [],
    contractors: raw.contractors || [],
    employees: raw.employees || [],
    payRuns: raw.payRuns || [],
    suppliers: raw.suppliers || [],
    bankAccounts: raw.bankAccounts || [],
    periodLocks: cleanLocks(raw.periodLocks),
    budgets: cleanBudgets(raw.budgets),
    payrollPayments: raw.payrollPayments || [],
    ptRemittances: raw.ptRemittances || [],
    statementMatches: raw.statementMatches || [],
    vatFilings: raw.vatFilings || [],
    deletedIds: raw.deletedIds || undefined,
    activityLogs: raw.activityLogs || [],
    clientWallets: raw.clientWallets || undefined,
    activeBusinessId: raw.activeBusinessId || '',
    onboardingCompleted: raw.onboardingCompleted ?? true
  } as CRMData;
}

// What this device knows is stored for the signed-in user: record doc id → stableJson per list,
// the record ids its own copy held at the last load or save (only those may be deleted when they
// go missing locally), and the flat 'documents' rows it last wrote.
interface SyncState {
  uid: string;
  /** The head's record order when last read, for lists this session doesn't load (shared books). */
  headOrder?: Record<string, string[]>;
  stored: Record<SplitList, Map<string, string>>;
  localIds: Record<SplitList, Set<string>>;
  flat: Map<string, string>;
  /** The head as last written or read (without its timestamp), so an unchanged head is not written again. */
  headJson?: string;
  /** Whether the existing flat document rows have been read this session (they seed `flat`, so a page load rewrites none of them). */
  flatSeeded?: boolean;
  /** Rows of this owner that cleanup looked at and left alone (older copies), so they don't trigger a listing on every save. */
  flatLeft: Set<string>;
}
let sync: SyncState | null = null;

function syncFor(uid: string): SyncState {
  if (!sync || sync.uid !== uid) {
    const empty = <T,>(make: () => T) => Object.fromEntries(SPLIT_LISTS.map(l => [l, make()])) as Record<SplitList, T>;
    sync = { uid, stored: empty(() => new Map()), localIds: empty(() => new Set()), flat: new Map(), flatLeft: new Set() };
  }
  return sync;
}

function rememberStored(state: SyncState, list: SplitList, docs: { id: string; data: () => any }[]) {
  state.stored[list] = new Map(docs.map(d => [d.id, stableJson(d.data())]));
}

/** How long a save may take before it is reported as not saved. */
export const SAVE_TIMEOUT_MS = 25_000;
export class SaveTimeout extends Error {
  code = 'save-timeout';
  constructor() { super('The save did not finish.'); }
}
/**
 * The database client keeps retrying a write the server refuses for quota or load ("resource exhausted"), so a commit can wait
 * forever without ever failing. Give up waiting after a while so the app can say the save did not reach the cloud.
 */
export function withSaveTimeout<T>(p: Promise<T>, ms = SAVE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SaveTimeout()), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** Firestore's commit cap is 500 writes; stay well under it. */
async function commitInBatches(ops: ((batch: ReturnType<typeof writeBatch>) => void)[], after?: (from: number, to: number) => void) {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    ops.slice(i, i + 400).forEach(op => op(batch));
    await withSaveTimeout(batch.commit());
    after?.(i, Math.min(i + 400, ops.length));
  }
}

/**
 * Saves the signed-in consultant's workspace: the items that changed go to their own records
 * (consultants/{uid}/{list}/{id}), then the head document (consultants/{uid}) is replaced, which
 * also drops the arrays older builds kept there. Documents are mirrored into the flat 'documents'
 * collection (used by the client portal). Throws on failure so callers can surface "not saved".
 */
export async function saveConsultantData(data: CRMData) {
  const identity = currentIdentity();
  if (!identity || !data || shared?.role === 'viewer') return;
  const { uid, email } = identity;
  const state = syncFor(uid);

  saveLocalBackup(data);

  // Large binaries live elsewhere (receipt files, the flat copy's PDF).
  const expenses = (data.expenses || []).map(exp => {
    if (exp?.receiptImage && typeof exp.receiptImage === 'string' && exp.receiptImage.length > 80_000) {
      return { ...exp, receiptImage: undefined, hasAttachedReceipt: true };
    }
    return exp;
  });
  const documents = data.documents || [];
  const embeddedDocuments = documents.map(crmDoc => {
    const copy = { ...crmDoc } as any;
    if (typeof copy.pdfDataUrl === 'string' && copy.pdfDataUrl.length > 60_000) delete copy.pdfDataUrl;
    return copy;
  });

  const lists: Record<SplitList, any[]> = {
    businesses: data.businesses || [],
    clients: data.clients || [],
    services: data.services || [],
    projects: data.projects || [],
    documents: embeddedDocuments,
    expenses,
    transactions: data.transactions || [],
    activityLogs: (data.activityLogs || []).slice(0, 500),
    aiConversations: data.aiConversations || [],
    aiMemories: data.aiMemories || [],
    payRuns: data.payRuns || [],
    suppliers: data.suppliers || []
  };

  const consultantRef = doc(db, 'consultants', uid);
  const recordOps: ((batch: ReturnType<typeof writeBatch>) => void)[] = [];
  const applied: (() => void)[] = [];
  const order: Record<string, string[]> = {};
  // Lists this session can't see (the owner's AI chats, in shared books) keep their order untouched.
  for (const list of SPLIT_LISTS) if (!listsInUse().includes(list)) order[list] = state.headOrder?.[list] || [];
  for (const list of listsInUse()) {
    const plan = planListWrite(lists[list], state.stored[list], state.localIds[list],
      id => console.warn(`${list} item ${id} is too large to save to the cloud; it stays on this device.`));
    order[list] = plan.order;
    plan.sets.forEach(w => {
      recordOps.push(batch => batch.set(doc(db, 'consultants', uid, list, w.docId), w.data));
      applied.push(() => state.stored[list].set(w.docId, w.json));
    });
    plan.deletes.forEach(docId => {
      recordOps.push(batch => batch.delete(doc(db, 'consultants', uid, list, docId)));
      applied.push(() => state.stored[list].delete(docId));
    });
  }
  // Records first: if the head write then fails, reads still combine both forms correctly.
  let recordsSaved = true;
  try {
    await commitInBatches(recordOps, (from, to) => applied.slice(from, to).forEach(fn => fn()));
  } catch (err: any) {
    // Rules that don't allow records yet (the app went live a moment before its rules, or the rules
    // were rolled back): save the old single-document way until they do.
    // In someone else's books a refusal is real (access changed): never fall back to rewriting their head.
    if (err?.code !== 'permission-denied' || shared) throw err;
    console.warn('Saving the workspace as one document: the database rules do not allow item records yet.');
    recordsSaved = false;
  }

  const head: Record<string, any> = sanitizeForFirestore({
    userProfile: data.userProfile || {},
    recurringInvoices: data.recurringInvoices || [],
    rateRules: data.rateRules || [],
    platformTaxes: data.platformTaxes || [],
    platformFees: data.platformFees || [],
    businessTaxes: data.businessTaxes || [],
    businessFees: data.businessFees || [],
    platformSettings: data.platformSettings || null,
    escrowContracts: data.escrowContracts || [],
    wallet: data.wallet || null,
    directoryBusinesses: data.directoryBusinesses || [],
    directoryBookings: data.directoryBookings || [],
    clientWallets: data.clientWallets || null,
    contractors: data.contractors || [],
    employees: data.employees || [],
    payrollPayments: data.payrollPayments || [],
    bankAccounts: data.bankAccounts || [],
    periodLocks: data.periodLocks || {},
    budgets: cleanBudgets(data.budgets),
    ptRemittances: data.ptRemittances || [],
    statementMatches: data.statementMatches || [],
    vatFilings: data.vatFilings || [],
    deletedIds: data.deletedIds || {},
    ...(recordsSaved ? { [ORDER_FIELD]: order } : lists),
    activeBusinessId: data.activeBusinessId || '',
    onboardingCompleted: data.onboardingCompleted ?? true,
    updatedAt: new Date().toISOString(),
    consultantEmail: email
  });
  // The head carries a timestamp, so compare without it: nothing changed means nothing to write.
  const { updatedAt: _stamp, ...headBody } = head;
  const headJson = stableJson(headBody);
  if (state.headJson !== headJson) {
    await withSaveTimeout(setDoc(consultantRef, head));
    state.headJson = headJson;
  }
  if (recordsSaved) listsInUse().forEach(list => { state.localIds[list] = recordIds(lists[list]); });

  documentsSaved(documents);

  // Mirror documents to the flat collection (ids are namespaced by owner so tenants can't collide)
  // and remove ones that were deleted locally, including un-namespaced copies from older builds.
  // Only rows that changed since this device last wrote them are sent.
  const keepIds = new Set(documents.filter(d => d?.id).map(d => flatDocumentId(uid, d.id)));
  const businessesById = new Map((data.businesses || []).map(b => [b.id, b]));
  const clientsById = new Map((data.clients || []).map(c => [c.id, c]));
  const ops: ((batch: ReturnType<typeof writeBatch>) => void)[] = [];
  const flatApplied: (() => void)[] = [];

  // Read the rows already there once per session: a row that is already exactly right is not written again. (Without this,
  // every page load rewrote every document's row.)
  let existing: Awaited<ReturnType<typeof getDocs>> | null = null;
  // After that, list them again only when a document was deleted here (a row the app knows about is no longer in the list).
  const needList = !state.flatSeeded || [...state.flat.keys()].some(id => !keepIds.has(id) && !state.flatLeft.has(id));
  try {
    if (needList) existing = await withSaveTimeout(getDocs(query(collection(db, 'documents'), where('consultantId', '==', uid))));
    if (existing && !state.flatSeeded) {
      existing.forEach(snap => state.flat.set(snap.id, stableJson(snap.data())));
      state.flatSeeded = true;
    }
  } catch (err) {
    console.warn('Could not list flat documents for cleanup:', err);
  }

  documents.forEach(crmDoc => {
    if (!crmDoc?.id) return;
    const flatId = flatDocumentId(uid, crmDoc.id);
    const row = buildFlatDocumentRow(uid, email, crmDoc, businessesById.get(crmDoc.businessId), clientsById.get(crmDoc.clientId));
    const json = stableJson(row);
    if (state.flat.get(flatId) === json) return;
    ops.push(batch => batch.set(doc(db, 'documents', flatId), row));
    flatApplied.push(() => state.flat.set(flatId, json));
  });

  try {
    const liveDocIds = new Set(documents.filter(d => d?.id).map(d => d.id));
    existing?.forEach(snap => {
      if (keepIds.has(snap.id)) return;
      const docId = (snap.data() as any).id || snap.id;
      const isNamespaced = snap.id === flatDocumentId(uid, docId);
      // Remove a namespaced copy only when the user deleted that document. Remove an older
      // un-namespaced copy only once it has been rewritten under the new id in this same batch.
      // Anything else is left untouched.
      if (isNamespaced ? !liveDocIds.has(docId) : liveDocIds.has(docId)) {
        ops.push(batch => batch.delete(snap.ref));
        flatApplied.push(() => state.flat.delete(snap.id));
      } else {
        state.flatLeft.add(snap.id); // looked at and deliberately left: not a reason to list again
      }
    });
  } catch (err) {
    console.warn('Could not list flat documents for cleanup:', err);
  }

  await commitInBatches(ops, (from, to) => flatApplied.slice(from, to).forEach(fn => fn()));
}

/** Reads every split list's records for a workspace. */
async function loadRecords(uid: string, state: SyncState) {
  const lists = listsInUse();
  const snaps = await Promise.all(lists.map(list => getDocs(collection(db, 'consultants', uid, list))));
  const records: Partial<Record<SplitList, any[]>> = {};
  lists.forEach((list, i) => {
    records[list] = snaps[i].docs.map(d => d.data());
    rememberStored(state, list, snaps[i].docs);
  });
  return records;
}

/**
 * Loads the signed-in consultant's workspace. If nothing exists under their uid yet,
 * falls back to the email-keyed copies written by older builds (read-only, verified email only)
 * and reports `migratedFromLegacy` so the caller saves it under the uid.
 */
export async function loadConsultantData(): Promise<{ data: CRMData; migratedFromLegacy: boolean } | null> {
  const identity = currentIdentity();
  if (!identity) return null;
  const { uid, email } = identity;

  let raw: any = null;
  let migratedFromLegacy = false;

  const state = syncFor(uid);
  const snap = await getDoc(doc(db, 'consultants', uid));
  if (snap.exists()) {
    state.headOrder = snap.data()?.[ORDER_FIELD];
    // What is stored now, without its timestamp: a save that would write exactly this changes nothing and is skipped.
    const { updatedAt: _t, ...storedBody } = snap.data() as Record<string, any>;
    state.headJson = stableJson(storedBody);
    raw = assembleWorkspace(snap.data(), await loadRecords(uid, state));
  } else if (email && auth.currentUser?.emailVerified && !shared) {
    for (const path of ['consultants', 'consultants_by_email']) {
      try {
        const legacy = await getDoc(doc(db, path, email));
        if (legacy.exists()) {
          raw = legacy.data();
          migratedFromLegacy = true;
          break;
        }
      } catch (err) {
        console.warn(`Legacy workspace lookup in ${path} failed:`, err);
      }
    }
  }

  if (!raw) return null;
  const data = toCRMData(raw);
  listsInUse().forEach(list => { state.localIds[list] = recordIds((data as any)[list]); });

  // The workspace document is authoritative for which documents exist; the flat copies carry
  // full PDFs and any status changes made from the client portal.
  const flatById = new Map<string, CRMDocument>();
  const flatQueries = [where('consultantId', '==', uid)];
  if (migratedFromLegacy) flatQueries.push(where('consultantId', '==', email));
  for (const constraint of flatQueries) {
    try {
      const flatSnap = await getDocs(query(collection(db, 'documents'), constraint));
      flatSnap.forEach(s => {
        const row = s.data();
        // Remember what is stored, so the first save of this session doesn't rewrite rows that are already right.
        if (constraint === flatQueries[0] && !shared) state.flat.set(s.id, stableJson(row));
        const id = row.id || s.id;
        // Prefer the namespaced copy when both an old and a new one exist.
        if (!flatById.has(id) || s.id === flatDocumentId(uid, id)) flatById.set(id, stripFlatDocMeta(row));
      });
      if (constraint === flatQueries[0] && !shared) state.flatSeeded = true;
    } catch (err) {
      console.warn('Could not load flat documents:', err);
    }
  }
  data.documents = data.documents.map(d => {
    const flat = flatById.get(d.id);
    if (!flat) return d;
    const flatTime = new Date(flat.updatedAt || 0).getTime();
    const embeddedTime = new Date(d.updatedAt || 0).getTime();
    return flatTime >= embeddedTime ? { ...d, ...flat } : { ...flat, ...d };
  });

  return { data, migratedFromLegacy };
}

/**
 * Real-time listener for the signed-in consultant's workspace (head document and records).
 * Calls back once everything has loaded and after each change made elsewhere.
 */
export function subscribeToConsultantData(onUpdate: (data: CRMData) => void) {
  const identity = currentIdentity();
  if (!identity) return () => {};
  const { uid } = identity;
  const state = syncFor(uid);
  let head: Record<string, any> | null = null;
  let headReady = false;
  const records: Partial<Record<SplitList, any[]>> = {};
  const lists = listsInUse();
  const emit = () => {
    if (!headReady || !head || lists.some(l => !records[l])) return;
    onUpdate(toCRMData(assembleWorkspace(head, records)));
  };
  const onError = (error: any) => console.warn('Workspace listener error:', error?.message || error);
  const unsubs = [
    onSnapshot(doc(db, 'consultants', uid), snap => {
      if (snap.metadata.hasPendingWrites) return;
      head = snap.exists() ? snap.data() : null;
      if (head) state.headOrder = head[ORDER_FIELD];
      headReady = true;
      emit();
    }, onError),
    ...lists.map(list => onSnapshot(collection(db, 'consultants', uid, list), snap => {
      if (snap.metadata.hasPendingWrites) return;
      records[list] = snap.docs.map(d => d.data());
      rememberStored(state, list, snap.docs);
      emit();
    }, onError))
  ];
  return () => unsubs.forEach(u => u());
}

/**
 * Saves a consultant-authored support message. Client-authored messages go through
 * the server portal API (see lib/api.ts).
 */
export async function sendSupportMessage(msg: SupportMessage): Promise<void> {
  const identity = currentIdentity();
  if (!identity) throw new Error('Sign in to send messages.');
  await setDoc(doc(db, 'support_messages', msg.id), sanitizeForFirestore({
    ...msg,
    consultantId: identity.uid,
    sender: 'consultant',
    updatedAt: new Date().toISOString()
  }));
}

/**
 * Loads the signed-in consultant's message thread with one client.
 */
export async function loadSupportMessagesForClient(clientEmail: string): Promise<SupportMessage[]> {
  const identity = currentIdentity();
  if (!identity) return [];
  const normalizedEmail = clientEmail.trim().toLowerCase();
  const snap = await getDocs(query(
    collection(db, 'support_messages'),
    where('consultantId', '==', identity.uid),
    where('clientEmail', '==', normalizedEmail)
  ));
  const messages = snap.docs.map(d => d.data() as SupportMessage);
  messages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return messages;
}

/**
 * Loads every support message addressed to the signed-in consultant, newest first.
 */
export async function loadSupportMessagesForConsultant(): Promise<SupportMessage[]> {
  const identity = currentIdentity();
  if (!identity) return [];
  const snap = await getDocs(query(collection(db, 'support_messages'), where('consultantId', '==', identity.uid)));
  const messages = snap.docs.map(d => d.data() as SupportMessage);
  messages.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return messages;
}

/**
 * Updates status of a support message (e.g., mark as read or resolved).
 */
export async function updateSupportMessageStatus(
  messageId: string,
  status: 'unread' | 'read' | 'in_progress' | 'resolved'
): Promise<void> {
  await updateDoc(doc(db, 'support_messages', messageId), {
    status,
    updatedAt: new Date().toISOString()
  });
}
