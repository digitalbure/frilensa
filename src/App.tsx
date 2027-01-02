import GlobalSearch from './components/GlobalSearch';
import { showToast } from './lib/toast';
import { cleanLocks, changeProblems } from './lib/periodLocks';
import ViewModeCard from './components/ViewModeCard';
import { stampChanged } from './lib/stampUpdates';
import { openSection } from './components/SectionedLayout';
import type { SearchResult } from './lib/globalSearch';
import QuickCreateButton from './components/QuickCreateButton';
import { type QuickAction } from './lib/quickCreate';
import { tabVisible } from './lib/focusProfile';
import IncomingTransferBanner from './components/IncomingTransferBanner';
import { useState, useEffect, useRef, useCallback } from 'react';
import { setAnalyticsEnabled, trackScreen } from './lib/analytics';
import ModuleGuard from './components/ModuleGuard';
import BookingsView from './components/bookings/BookingsView';
import { motion, AnimatePresence } from 'motion/react';
import { Clock, LogOut, CheckCircle2, CloudOff } from 'lucide-react';
import AuthView from './components/AuthView';
import DashboardView from './components/DashboardView';
import BillingView from './components/BillingView';
import ClientsView from './components/ClientsView';
import BookkeepingView from './components/BookkeepingView';
import CatalogueView from './components/CatalogueView';
import SettingsView from './components/SettingsView';
import ProjectsView from './components/ProjectsView';
import ClientPortalView from './components/ClientPortalView';
import BottomNav from './components/BottomNav';
import DesktopSidebar from './components/DesktopSidebar';
import DesktopHeader from './components/DesktopHeader';
import AdminPanelView from './components/AdminPanelView';
import AiAssistantView from './components/AiAssistantView';
import DirectoryView from './components/DirectoryView';
import OnboardingWizard from './components/OnboardingWizard';
import FocusWalkthrough from './components/FocusWalkthrough';
import { needsWalkthrough, type FocusProfile } from './lib/focusProfile';
import { effectiveViewMode, simpleTabVisible } from './lib/simpleMode';
import { viewModeForSetup } from './lib/simpleMode';
import { getViewOverride, EVENT as VIEW_MODE_EVENT } from './lib/viewModeStore';
import { ViewModeContext } from './components/ViewModeContext';
import { consumeOwnUndo } from './lib/moneyUndo';
import { offerUndo } from './lib/undoSave';
import { reportFocus } from './lib/api';
import PwaInstallPrompt from './components/PwaInstallPrompt';
import PublicDocumentView from './components/PublicDocumentView';
import RateCardPublicView from './components/RateCardPublicView';
import BookingPageView from './components/BookingPageView';
import ReservePageView from './components/ReservePageView';
import ManageBookingView from './components/ManageBookingView';
import { CRMData, UserProfile } from './types';
import { INITIAL_CRM_DATA } from './data/mockData';
import { auth, onAuthStateChanged, signOut, type User } from './lib/firebase';
import {
  saveConsultantData,
  loadConsultantData,
  subscribeToConsultantData,
  mergeCRMData,
  saveLocalBackup,
  loadLocalBackup,
  setLocalCacheOwner,
  setSharedWorkspace,
  type SharedWorkspace
} from './lib/db';
import { acceptInvite, chosenBooks, loadTeam, openBooks, ownBooksChosen, sharedFor, ROLE_NAMES } from './lib/team';
import TeamCard from './components/TeamCard';
import {
  PortalSession,
  loadPortalSession,
  clearPortalSession,
  startPortalSessionWithToken
} from './lib/api';
import { isPlatformAdmin } from './lib/admin';
import { ensureShareTokens } from './lib/documentLinks';
import { normalizeWorkspace } from './lib/normalizeWorkspace';
import ScreenErrorBoundary from './components/ScreenErrorBoundary';
import OAuthConsent from './components/OAuthConsent';
import { inboxDocumentCount } from './lib/inbox';
import AccessGate from './components/AccessGate';
import { DEFAULT_PLATFORM_SETTINGS } from './data/mockData';
import { applyPlatformConfig, publishedPlatformConfig, usePlatformConfig } from './lib/platformConfig';
import { clearBilling, currentBilling, onUpgradeRequest, refreshBilling, useBilling } from './lib/billingClient';
import SubscriptionPaywallModal from './components/SubscriptionPaywallModal';
import type { PlanTier } from './types';
import { registerAccount, AccessDenied } from './lib/api';
import LegalPage from './components/LegalPage';
import MarketplaceView from './components/marketplace/MarketplaceView';
import PublicMarketplace from './components/marketplace/PublicMarketplace';
import { withDeletionMarkers } from './lib/removeBusiness';
import { parseDeepLink, deepLinkPath, canRewriteAddress } from './lib/deepLinks';

type Tab = 'dashboard' | 'directory' | 'billing' | 'clients' | 'services' | 'catalogue' | 'marketplace' | 'settings' | 'projects' | 'assistant' | 'bookings';
const QUICK_TABS = ['billing', 'clients', 'services'];
const TABS: Tab[] = ['dashboard', 'directory', 'marketplace', 'billing', 'clients', 'catalogue', 'services', 'settings', 'projects', 'assistant', 'bookings'];
const LAST_ACTIVE_KEY = 'fiji_crm_last_active_timestamp';
/** What ended a session, kept on this device (never sent anywhere): reason, time, app version. */
function noteSignOut(reason: string) {
  try { localStorage.setItem('frilensa_last_signout', JSON.stringify({ reason, at: new Date().toISOString(), version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '' })); } catch { /* storage blocked */ }
}
import { effectiveInactivityMinutes } from './lib/inactivity';
import { rememberReturn, takeReturn, setPendingDialog } from './lib/returnTo';
export const INACTIVITY_WARNING_SECONDS = 60;
const SAVE_DEBOUNCE_MS = 1200;

/** What to tell the person when a save did not reach the cloud, in plain words. */
function saveFailureMessage(err: any): string {
  const code = String(err?.code || '');
  const text = String(err?.message || '');
  if (code === 'save-timeout' || code === 'resource-exhausted' || /quota|resource.?exhausted/i.test(text)) {
    return 'Your changes are not reaching the cloud: the database is refusing saves (usually its daily limit). They are kept on this device. Tell Frilensa support if this stays for more than a few minutes.';
  }
  if (text.includes('offline') || code === 'unavailable') return 'You are offline. Changes are kept on this device and will sync when you reconnect.';
  if (code === 'permission-denied') return 'The cloud refused this save (permission). Your changes are kept on this device. Try signing out and in again.';
  return 'Your latest changes could not be saved to the cloud. They are kept on this device.';
}

function freshWorkspaceFor(user: User): CRMData {
  return {
    ...INITIAL_CRM_DATA,
    userProfile: {
      ...INITIAL_CRM_DATA.userProfile,
      name: user.displayName || '',
      email: (user.email || '').toLowerCase(),
      emailVerified: user.emailVerified,
      avatarUrl: user.photoURL || undefined
    }
  };
}

export default function App() {
  // Firebase is the only source of truth for who is signed in.
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const isSignedIn = Boolean(authUser && authUser.emailVerified);
  // Connecting an app such as Claude: /oauth/authorize?client_id=… (see server/oauth.ts).
  const isOAuthAuthorize = window.location.pathname === '/oauth/authorize';
  const legalPage = window.location.pathname.replace(/\/$/, '') === '/privacy' ? 'privacy' as const
    : window.location.pathname.replace(/\/$/, '') === '/terms' ? 'terms' as const : null;

  // Client portal session (issued and verified by the server)
  const [portalSession, setPortalSession] = useState<PortalSession | null>(() => loadPortalSession());
  const [portalLinkError, setPortalLinkError] = useState<string | null>(null);
  const [authInitialMode, setAuthInitialMode] = useState<'signin' | 'client'>('signin');

  // "View online" document links: /?doc=<token>. Links from older versions (?viewDoc=…, /docs/…)
  // can't be opened securely, so they get an explanation instead.
  const [publicDocLink, setPublicDocLink] = useState<{ token: string | null } | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('doc');
    if (token) return { token };
    if (params.get('viewDoc') || window.location.pathname.startsWith('/docs/')) return { token: null };
    return null;
  });

  // Hosted booking pages: /book/<slug> (?embed=1 inside the website widget)
  const [bookingPage] = useState(() => {
    const m = window.location.pathname.match(/^\/book\/([a-z0-9-]{3,40})\/?$/);
    if (!m) return null;
    const q = new URLSearchParams(window.location.search);
    return { slug: m[1], embed: q.get('embed') === '1', service: q.get('service'), host: q.get('host'), embedKey: q.get('key') };
  });

  // Bookings module pages: /reserve/<slug> (?embed=1 inside the website widget)
  const [reservePage] = useState(() => {
    const m = window.location.pathname.match(/^\/reserve\/([a-z0-9-]{3,40})\/?$/);
    if (!m) return null;
    const q = new URLSearchParams(window.location.search);
    return { slug: m[1], embed: q.get('embed') === '1', host: q.get('host'), manage: q.get('manage') };
  });

  // Shareable rate cards: /?rates=<token>
  const [rateCardToken] = useState<string | null>(() => new URLSearchParams(window.location.search).get('rates'));

  // CRM workspace for the signed-in user
  const [crmData, setCrmData] = useState<CRMData>(INITIAL_CRM_DATA);
  const crmDataRef = useRef<CRMData>(INITIAL_CRM_DATA);
  // Cloud saves are held until the cloud copy has been loaded, so an empty local state can never overwrite it.
  const [cloudReady, setCloudReady] = useState(false);
  const cloudReadyRef = useRef(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'waiting' | 'saving'>('saved');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeUidRef = useRef<string | null>(null);
  // Someone else's books opened by a team member (lib/team.ts); null for your own.
  const [sharedBooks, setSharedBooks] = useState<SharedWorkspace | null>(null);
  const [, bumpViewMode] = useState(0);
  useEffect(() => { const f = () => bumpViewMode(n => n + 1); window.addEventListener(VIEW_MODE_EVENT, f); return () => window.removeEventListener(VIEW_MODE_EVENT, f); }, []);
  const sharedBooksRef = useRef<SharedWorkspace | null>(null);
  const [teamNotice, setTeamNotice] = useState<string | null>(null);

  // SaaS Super Admin states
  const [showAdminPanel, setShowAdminPanel] = useState<boolean>(false);
  const [impersonationTenant, setImpersonationTenant] = useState<string | null>(null);
  const [originalCrmData, setOriginalCrmData] = useState<CRMData | null>(null);
  const canAdmin = isPlatformAdmin(authUser);

  // Usage stats: which screens are opened (Admin → Analytics).
  const selectedDocIdRef = useRef<string | null>(null);
  const activeTabRef = useRef<string>('dashboard');
  // A direct link (/finance, /invoices/<id>, /?tab=services) opens that screen, also after sign-in and on refresh.
  const initialLink = useRef(parseDeepLink(window.location.pathname, window.location.search)).current;
  const [activeTab, setActiveTab] = useState<Tab>(() => {
    if (window.location.pathname.replace(/\/$/, '') === '/marketplace') return 'marketplace';
    return initialLink?.tab && TABS.includes(initialLink.tab) ? initialLink.tab : 'dashboard';
  });
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  // A form a screen should open as soon as it appears (set by the "+ New" button, cleared by the screen).
  const [launch, setLaunch] = useState<string | null>(initialLink?.financeTab ? `finance:${initialLink.financeTab}` : null);
  const [searchOpen, setSearchOpen] = useState(false);
  // "Review and send in Frilensa" links from other apps: /?tab=billing&open=<documentId> (see documentAppUrl in
  // server/apiService.ts). Opened once the workspace has loaded, for the signed-in owner only.
  const [pendingOpenDoc, setPendingOpenDoc] = useState<string | null>(initialLink?.docId ?? null);
  useEffect(() => {
    if (!pendingOpenDoc || !cloudReady) return;
    setActiveTab('billing');
    if ((crmData.documents || []).some(d => d.id === pendingOpenDoc)) setSelectedDocId(pendingOpenDoc);
    else setTeamNotice("That document isn't in the books open here.");
    setPendingOpenDoc(null);
    const params = new URLSearchParams(window.location.search);
    params.delete('open'); params.delete('tab');
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, [pendingOpenDoc, cloudReady, crmData.documents]);

  // After signing back in following a time-out or expired session: return to the screen, invoice and window the person was on.
  const returnedRef = useRef(false);
  useEffect(() => {
    if (!isSignedIn) { returnedRef.current = false; return; }
    if (!cloudReady || returnedRef.current) return;
    returnedRef.current = true;
    if (pendingOpenDoc) return;
    const back = takeReturn();
    if (!back || !(TABS as string[]).includes(back.tab)) return;
    setActiveTab(back.tab as Tab);
    if (back.docId && (crmData.documents || []).some(d => d.id === back.docId)) setSelectedDocId(back.docId);
    if (back.dialog) setPendingDialog(back.dialog);
  }, [cloudReady, isSignedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Session Inactivity & Auto-Logout Security States
  const [logoutReason, setLogoutReason] = useState<string | null>(null);
  const [showInactivityWarning, setShowInactivityWarning] = useState<boolean>(false);
  const [inactivityCountdown, setInactivityCountdown] = useState<number>(INACTIVITY_WARNING_SECONDS);
  const lastActiveRef = useRef<number>(Date.now());

  const inactivityTimeoutMinutes = effectiveInactivityMinutes(
    crmData.userProfile?.inactivityTimeoutMinutes ?? crmData.platformSettings?.defaultInactivityTimeoutMinutes);

  // Visitors on /marketplace see it without signing in, until they choose to sign in.
  const [showAuthFromMarketplace, setShowAuthFromMarketplace] = useState(false);
  // Set when the server hasn't approved this new account (invite-only or closed sign-ups).
  const [accessGate, setAccessGate] = useState<{ message: string; needsInvite: boolean } | null>(null);

  const applyData = useCallback((incoming: CRMData) => {
    // Repair documents and list items with missing amounts or fields (they crashed screens), then give every
    // document a share token so its "view online" link and QR code work.
    // Plans, taxes and fees come from the platform (set by admins for everyone), not the workspace's own copy.
    let data = ensureShareTokens(normalizeWorkspace(applyPlatformConfig(incoming, publishedPlatformConfig())));
    // The plan comes from the server (paid, early access or lapsed); the workspace's copy is only a fallback.
    const billing = currentBilling();
    if (billing?.loaded && data.platformSettings && data.platformSettings.activePlan !== billing.plan) {
      data = { ...data, platformSettings: { ...data.platformSettings, activePlan: billing.plan } };
    }
    crmDataRef.current = data;
    setCrmData(data);
    return data;
  }, []);

  // When admins publish new plans, taxes or fees (or they first load), show them straight away.
  const platformConfig = usePlatformConfig();
  useEffect(() => {
    if (platformConfig.saved && crmDataRef.current) applyData(crmDataRef.current);
  }, [platformConfig, applyData]);
  // Same when the plan loads or changes (after paying, or an admin changing it).
  const billingState = useBilling();
  useEffect(() => {
    if (billingState?.loaded && crmDataRef.current) applyData(crmDataRef.current);
  }, [billingState, applyData]);
  useEffect(() => { activeTabRef.current = activeTab; trackScreen(activeTab); }, [activeTab]);
  useEffect(() => { selectedDocIdRef.current = selectedDocId; }, [selectedDocId]);
  // Any screen can ask for the plan picker, e.g. on reaching a limit.
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  useEffect(() => onUpgradeRequest(reason => setUpgradeReason(reason)), []);

  // Keep the address bar on the screen being shown, so a refresh or a copied link opens the same place.
  useEffect(() => {
    if (!isSignedIn || !cloudReady) return;
    if (!canRewriteAddress(window.location.pathname)) return;
    const want = deepLinkPath(activeTab as any, selectedDocId);
    const onHome = window.location.pathname === '/' || window.location.pathname === '';
    if (activeTab === 'dashboard' && onHome) return;
    if (`${window.location.pathname}${window.location.search}` !== want) window.history.replaceState({}, '', want);
  }, [activeTab, selectedDocId, isSignedIn, cloudReady]);

  // One save at a time. A save asked for while another is running waits for it, then runs once more with the newest data
  // (so slow or stuck saves never pile up as many copies of the same writes).
  const savingRef = useRef(false);
  const saveAgainRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushCloudSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (retryTimerRef.current) { clearTimeout(retryTimerRef.current); retryTimerRef.current = null; }
    if (!cloudReadyRef.current || !auth.currentUser) return;
    if (savingRef.current) { saveAgainRef.current = true; return; }
    savingRef.current = true;
    setSaveState('saving');
    try {
      await saveConsultantData(crmDataRef.current);
      setSyncError(null);
      if (!saveTimerRef.current) setSaveState('saved');
    } catch (err: any) {
      setSaveState('waiting');
      console.warn('Cloud save failed:', err);
      setSyncError(saveFailureMessage(err));
      // Try again in a minute while the problem lasts; the banner stays until a save works.
      retryTimerRef.current = setTimeout(() => { void flushCloudSave(); }, 60_000);
    } finally {
      savingRef.current = false;
      if (saveAgainRef.current) { saveAgainRef.current = false; if (!retryTimerRef.current) void flushCloudSave(); }
    }
  }, []);

  const scheduleCloudSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveState('waiting');
    saveTimerRef.current = setTimeout(() => { flushCloudSave(); }, SAVE_DEBOUNCE_MS);
  }, [flushCloudSave]);

  // Auth lifecycle: load the signed-in user's workspace, and wipe it from memory on sign-out or user switch.
  useEffect(() => {
    let unsubSnapshot: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubSnapshot) { unsubSnapshot(); unsubSnapshot = null; }
      cloudReadyRef.current = false;
      setCloudReady(false);
      setAuthUser(firebaseUser);
      // An invitation to someone's books waits on this device through sign-up and email verification.
      try {
        const fromLink = new URLSearchParams(window.location.search).get('team-invite');
        if (fromLink) localStorage.setItem('frilensa_team_invite', fromLink);
      } catch {}

      if (!firebaseUser || !firebaseUser.emailVerified) {
        // A session that ended without anyone pressing Sign out or the idle timer: keep a note of when and on which
        // version, and tell the person, so a release that logs people out can be found and fixed.
        if (!firebaseUser && activeUidRef.current && !explicitSignOutRef.current) {
          noteSignOut('session-ended');
          rememberReturn(activeTabRef.current, selectedDocIdRef.current);
          setLogoutReason('Your session ended, so you need to sign in again. Your books are saved.');
        }
        explicitSignOutRef.current = false;
        clearBilling();
        setAnalyticsEnabled(false);
        activeUidRef.current = null;
        setLocalCacheOwner(null);
        applyData(INITIAL_CRM_DATA);
        setAuthReady(true);
        return;
      }

      activeUidRef.current = firebaseUser.uid;
      const email = (firebaseUser.email || '').toLowerCase();
      setLocalCacheOwner(firebaseUser.uid, email);

      // Books shared with this user: accept an invitation link, then check with the server that the books
      // chosen in this tab are still shared, and how. Without that answer, it's their own books.
      let shared: SharedWorkspace | null = null;
      const params = new URLSearchParams(window.location.search);
      let inviteToken: string | null = null;
      try { inviteToken = localStorage.getItem('frilensa_team_invite'); } catch {}
      try {
        if (inviteToken || chosenBooks()) await firebaseUser.getIdToken(true);
        if (inviteToken) {
          try {
            const accepted = await acceptInvite(inviteToken);
            try { sessionStorage.setItem('frilensa_shared_books', accepted.ownerUid); } catch {}
            setTeamNotice(`You can now open ${accepted.ownerName}'s books.`);
          } catch (err: any) {
            setTeamNotice(err?.message || 'This invitation could not be accepted.');
          } finally {
            try { localStorage.removeItem('frilensa_team_invite'); } catch {}
            params.delete('team-invite');
            const qs = params.toString();
            window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
          }
        }
        const chosen = chosenBooks();
        if (chosen) {
          shared = sharedFor(await loadTeam().catch(() => null), chosen);
          if (!shared) {
            try { sessionStorage.removeItem('frilensa_shared_books'); } catch {}
            setTeamNotice('You no longer have access to those books, so your own are open.');
          }
        }
      } catch (err) {
        console.warn('Could not check shared books:', err);
      }
      if (activeUidRef.current !== firebaseUser.uid) return;
      setSharedWorkspace(shared);
      sharedBooksRef.current = shared;
      setSharedBooks(shared);

      const local = loadLocalBackup();
      let working = local || freshWorkspaceFor(firebaseUser);
      applyData(working);
      setAuthReady(true);

      try {
        // Make sure the ID token carries email_verified=true before touching Firestore.
        await firebaseUser.getIdToken(true);
        const remote = await loadConsultantData();
        if (activeUidRef.current !== firebaseUser.uid) return;
        if (shared && !remote) {
          // The owner's books are gone (or access was removed between checks).
          openBooks(null);
          return;
        }
        if (remote && shared) {
          // Someone else's books exactly as they are: nothing of this user's own is mixed in.
          working = remote.data;
          applyData(working);
        } else if (remote) {
          working = local ? mergeCRMData(local, remote.data) : mergeCRMData(freshWorkspaceFor(firebaseUser), remote.data);
          working.userProfile = { ...working.userProfile, email, emailVerified: true };
          applyData(working);
          saveLocalBackup(working);
        }
        // No books of their own yet, but books shared with them (an accountant): open those.
        if (!remote && !shared && !ownBooksChosen()) {
          const team = await loadTeam().catch(() => null);
          if (activeUidRef.current !== firebaseUser.uid) return;
          // (Not while connecting an app: that's for their own account, which may need setting up.)
          if (team?.sharedWithMe.length && window.location.pathname !== '/oauth/authorize') { openBooks(team.sharedWithMe[0].ownerUid); return; }
        }
        // A new account (or one moving over from an older build) needs the server's approval, under
        // the sign-up mode and invites, before its workspace can be saved (firestore.rules).
        if (!remote || remote.migratedFromLegacy) {
          try {
            const { plan } = await registerAccount();
            if (plan && plan !== 'free') {
              working = { ...working, platformSettings: { ...DEFAULT_PLATFORM_SETTINGS, ...(working.platformSettings || {}), activePlan: plan as PlanTier } };
              applyData(working);
            }
          } catch (err: any) {
            if (activeUidRef.current !== firebaseUser.uid) return;
            if (err instanceof AccessDenied) {
              setAccessGate({ message: err.message, needsInvite: err.needsInvite });
              return;
            }
            throw err;
          }
        }
        cloudReadyRef.current = true;
        setCloudReady(true);
        refreshBilling();
        setAnalyticsEnabled(true);
        trackScreen(activeTabRef.current);
        // Documents that just received a share token must be saved so their links keep working.
        const tokensAdded = (remote?.data.documents || []).some(d => d && !d.shareToken);
        if (!remote || remote.migratedFromLegacy || local || tokensAdded) {
          await flushCloudSave();
        }
        unsubSnapshot = subscribeToConsultantData((liveData) => {
          if (activeUidRef.current !== firebaseUser.uid) return;
          const merged = mergeCRMData(crmDataRef.current, liveData);
          applyData(merged);
          saveLocalBackup(merged);
        });
      } catch (err) {
        console.warn('Could not load workspace from the cloud:', err);
        // Saving stays off until a cloud load succeeds, so a stale device copy can never overwrite newer cloud data.
        // Edits made meanwhile are kept on this device and merged in on the next successful sync.
        setSyncError('Could not reach the cloud. Your changes are kept on this device until it reconnects.');
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubSnapshot) unsubSnapshot();
    };
  }, [applyData, flushCloudSave]);

  // Direct client portal links (?token=...) are exchanged with the server for a portal session.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token') || params.get('clientToken') || params.get('portalToken');
    if (!token) return;
    startPortalSessionWithToken(token)
      .then(session => setPortalSession(session))
      .catch(err => setPortalLinkError(err?.message || 'This portal link is invalid or has been revoked.'))
      .finally(() => {
        params.delete('token'); params.delete('clientToken'); params.delete('portalToken'); params.delete('email');
        const qs = params.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
      });
  }, []);

  // Flush pending saves when the tab is hidden or closed.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && saveTimerRef.current) flushCloudSave(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [flushCloudSave]);

  const recordActivity = useCallback(() => {
    const now = Date.now();
    lastActiveRef.current = now;
    const stored = Number(localStorage.getItem(LAST_ACTIVE_KEY) || '0');
    if (now - stored > 3000) {
      localStorage.setItem(LAST_ACTIVE_KEY, String(now));
    }
  }, []);

  const handleStayLoggedIn = () => {
    const now = Date.now();
    lastActiveRef.current = now;
    localStorage.setItem(LAST_ACTIVE_KEY, String(now));
    setShowInactivityWarning(false);
  };

  const handleUpdateData = (newData: CRMData) => {
    const ownUndo = consumeOwnUndo();
    if (sharedBooksRef.current?.role === 'viewer') {
      // An accountant with look-only access: nothing changes.
      setTeamNotice(`You can look at ${sharedBooksRef.current.ownerName}'s books but not change them.`);
      return;
    }
    if (impersonationTenant) {
      // Sandbox edits stay in memory only.
      setCrmData(newData);
      return;
    }
    // A locked period can't be changed (the cloud rules refuse it too, so stop it here with a plain message).
    const locks = cleanLocks(crmDataRef.current?.periodLocks);
    if (Object.keys(locks).length && JSON.stringify(locks) === JSON.stringify(cleanLocks(newData.periodLocks))) {
      const problems = changeProblems(locks, crmDataRef.current, newData, { noHardDeletes: false });
      if (problems.length) { showToast(problems[0]); return; }
    }
    // Anything deleted by this edit is remembered, so a merge with the cloud copy can't bring it back.
    const before = crmDataRef.current;
    saveLocalBackup(applyData(withDeletionMarkers(before, stampChanged(before, newData))));
    scheduleCloudSave();
    // "Saved. Undo": a save that changed money can be reversed for 10 seconds (deleting shows its own Undo).
    offerUndo(before, newData, ownUndo, () => crmDataRef.current, handleUpdateData);
  };

  // Called by AuthView after a successful sign-in/registration with the details the user typed.
  const handleSignIn = async (profile: UserProfile, _isNewRegistration: boolean = false) => {
    setLogoutReason(null);
    setShowInactivityWarning(false);
    const now = Date.now();
    lastActiveRef.current = now;
    localStorage.setItem(LAST_ACTIVE_KEY, String(now));

    const user = auth.currentUser;
    if (!user) return;
    // Email verification may have completed after the auth state was first reported.
    if (user.emailVerified && activeUidRef.current !== user.uid) {
      await user.getIdToken(true);
      setAuthUser(user);
      // Re-run the auth bootstrap by reloading; onAuthStateChanged doesn't fire for verification.
      window.location.reload();
      return;
    }
    if (profile.name && !crmDataRef.current.userProfile?.name) {
      handleUpdateData({
        ...crmDataRef.current,
        userProfile: { ...crmDataRef.current.userProfile, name: profile.name }
      });
    }
  };

  const explicitSignOutRef = useRef(false);
  const handleSignOut = async () => {
    explicitSignOutRef.current = true;
    await flushCloudSave();
    handleExitImpersonation();
    try {
      await signOut(auth);
    } catch (e) {
      console.warn('Error signing out from Firebase:', e);
    }
    setShowInactivityWarning(false);
    setShowAdminPanel(false);
    setActiveTab('dashboard');
  };

  // Inactivity Auto-Logout & Session Security Monitor
  useEffect(() => {
    if (!isSignedIn || inactivityTimeoutMinutes <= 0) {
      setShowInactivityWarning(false);
      return;
    }

    // Initialize activity timestamp
    const now = Date.now();
    lastActiveRef.current = now;
    localStorage.setItem(LAST_ACTIVE_KEY, String(now));

    // Global activity listener
    let lastThrottledTime = 0;
    const handleUserInteraction = () => {
      const current = Date.now();
      if (current - lastThrottledTime > 2000) {
        lastThrottledTime = current;
        recordActivity();
      }
    };

    const monitoredEvents = ['mousedown', 'keydown', 'touchstart', 'scroll', 'click', 'pointerdown'];
    monitoredEvents.forEach(evt => {
      window.addEventListener(evt, handleUserInteraction, { passive: true });
    });

    // Check inactivity countdown every second
    const interval = setInterval(() => {
      const storedLast = Number(localStorage.getItem(LAST_ACTIVE_KEY) || String(lastActiveRef.current));
      const effectiveLastActive = Math.max(lastActiveRef.current, storedLast);
      const idleMs = Date.now() - effectiveLastActive;
      const totalAllowedMs = inactivityTimeoutMinutes * 60 * 1000;
      const remainingMs = totalAllowedMs - idleMs;
      const remainingSec = Math.ceil(remainingMs / 1000);

      if (remainingSec <= 0) {
        // Auto-logout triggered due to idle timeout
        clearInterval(interval);
        rememberReturn(activeTabRef.current, selectedDocIdRef.current);
        noteSignOut(`idle-${inactivityTimeoutMinutes}m`);
        handleSignOut();
        setLogoutReason(
          `You were automatically signed out after ${inactivityTimeoutMinutes} minute${inactivityTimeoutMinutes === 1 ? '' : 's'} of inactivity.`
        );
        setShowInactivityWarning(false);
      } else if (remainingSec <= INACTIVITY_WARNING_SECONDS) {
        // Warn a minute before signing out
        setShowInactivityWarning(true);
        setInactivityCountdown(remainingSec);
      } else {
        setShowInactivityWarning(false);
      }
    }, 1000);

    return () => {
      monitoredEvents.forEach(evt => {
        window.removeEventListener(evt, handleUserInteraction);
      });
      clearInterval(interval);
    };
  }, [isSignedIn, inactivityTimeoutMinutes, recordActivity]);

  const handleStartImpersonating = (tenantName: string, simulatedData: any) => {
    if (!originalCrmData) {
      setOriginalCrmData(crmData);
    }
    setImpersonationTenant(tenantName);
    setCrmData(simulatedData);
    setShowAdminPanel(false);
    setActiveTab('dashboard');
  };

  const handleExitImpersonation = () => {
    if (originalCrmData) {
      setCrmData(originalCrmData);
      setOriginalCrmData(null);
    }
    setImpersonationTenant(null);
  };

  // Safe navigation function with action payloads (e.g., jump from Dashboard click directly to Creator in Billing)
  const handleNavigateWithAction = (
    tab: 'dashboard' | 'directory' | 'billing' | 'clients' | 'services' | 'catalogue' | 'marketplace' | 'settings' | 'projects' | 'assistant' | 'bookings', 
    docActionId?: string
  ) => {
    setActiveTab(tab);
    if (docActionId) {
      setSelectedDocId(docActionId);
    }
  };

  // Ctrl/Cmd+K opens search from anywhere once signed in.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(o => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSearchPick = (r: SearchResult) => {
    if (r.docId) { handleNavigateWithAction(r.tab, r.docId); return; }
    if (r.section) openSection('section', r.section); // read by Settings when it opens
    setLaunch(r.launch || null);
    setActiveTab(r.tab);
  };

  const handleQuickCreate = (a: QuickAction) => {
    if (a.doc) { handleNavigateWithAction(a.tab, a.doc); return; }
    setLaunch(a.launch || null);
    setActiveTab(a.tab);
  };

  const handleManualCloudSync = async () => {
    if (!auth.currentUser) return;
    if (!cloudReadyRef.current) {
      // The workspace never loaded from the cloud: rerun startup (load, merge this device's edits, subscribe).
      window.location.reload();
      return;
    }
    try {
      const remote = await loadConsultantData();
      if (remote) {
        const merged = mergeCRMData(crmDataRef.current, remote.data);
        applyData(merged);
        saveLocalBackup(merged);
      }
      await flushCloudSave();
    } catch (e) {
      console.warn('Manual cloud resync failed:', e);
      setSyncError('Sync failed. Check your connection and try again.');
    }
  };

  const handlePortalSignIn = (session: PortalSession) => {
    setPortalLinkError(null);
    setPortalSession(session);
  };

  if (legalPage) {
    return <LegalPage kind={legalPage} />;
  }

  if (reservePage?.manage) return <ManageBookingView slug={reservePage.slug} token={reservePage.manage} />;
  if (reservePage) {
    return <ReservePageView slug={reservePage.slug} embed={reservePage.embed} host={reservePage.host} />;
  }
  if (bookingPage) {
    return <BookingPageView slug={bookingPage.slug} embed={bookingPage.embed} service={bookingPage.service} host={bookingPage.host} embedKey={bookingPage.embedKey} />;
  }

  if (rateCardToken) {
    return <RateCardPublicView token={rateCardToken} />;
  }

  if (publicDocLink) {
    return (
      <PublicDocumentView
        token={publicDocLink.token}
        onOpenClientSignIn={() => {
          window.history.replaceState({}, '', '/');
          setAuthInitialMode('client');
          setPublicDocLink(null);
        }}
      />
    );
  }

  if (portalSession) {
    return (
      <div className="min-h-screen bg-slate-900 flex justify-center items-start sm:p-4 font-sans antialiased">
        <div className="w-full max-w-md min-h-screen sm:min-h-[850px] bg-slate-50 flex flex-col relative sm:rounded-[2.5rem] sm:shadow-2xl sm:border-[6px] border-slate-800 overflow-hidden">
          <ClientPortalView
            session={portalSession}
            onSignOut={() => {
              clearPortalSession();
              setPortalSession(null);
            }}
          />
        </div>
        <PwaInstallPrompt lowered />
      </div>
    );
  }

  if (!authReady) {
    return <LoadingScreen label="Loading Frilensa…" />;
  }

  if (!isSignedIn && window.location.pathname.replace(/\/$/, '') === '/marketplace' && !showAuthFromMarketplace) {
    return <PublicMarketplace onSignIn={() => setShowAuthFromMarketplace(true)} />;
  }

  if (!isSignedIn) {
    return (
      <>
        {isOAuthAuthorize && (
          <div className="fixed top-3 inset-x-3 z-[999] mx-auto max-w-md rounded-xl bg-slate-900 text-white text-xs font-semibold px-4 py-3 shadow-lg text-center">
            Sign in to Frilensa to finish connecting.
          </div>
        )}
        {new URLSearchParams(window.location.search).get('accountDeleted') && (
          <div className="fixed top-3 inset-x-3 z-[999] mx-auto max-w-md rounded-xl bg-emerald-600 text-white text-xs font-semibold px-4 py-3 shadow-lg">
            Your account and everything in it have been deleted.
          </div>
        )}
        {portalLinkError && (
          <div className="fixed top-3 inset-x-3 z-[999] mx-auto max-w-md rounded-xl bg-rose-600 text-white text-xs font-semibold px-4 py-3 shadow-lg">
            {portalLinkError}
          </div>
        )}
        <AuthView
          onSignIn={handleSignIn}
          onPortalSignIn={handlePortalSignIn}
          platformSettings={crmData.platformSettings}
          logoutReason={logoutReason}
          onClearLogoutReason={() => setLogoutReason(null)}
          initialMode={authInitialMode}
        />
        <PwaInstallPrompt lowered />
      </>
    );
  }

  if (accessGate) {
    return <AccessGate message={accessGate.message} needsInvite={accessGate.needsInvite} onApproved={() => window.location.reload()} onSignOut={() => { setAccessGate(null); handleSignOut(); }} />;
  }

  // Wait for the cloud copy before deciding a returning user on a new device needs onboarding.
  const viewMode = effectiveViewMode({ stored: crmData.userProfile?.viewMode, override: sharedBooks ? getViewOverride() : null, shared: !!sharedBooks });
  const hasWorkspace = Boolean(crmData.onboardingCompleted || crmData.userProfile?.onboardingCompleted || crmData.businesses?.length);

  // Connecting an app. A new account sets up its business on the consent page first, so the app's
  // requests have a workspace to work in. The connection is always for the user's own account.
  if (isOAuthAuthorize) {
    if (!hasWorkspace && !cloudReady && !sharedBooks) return <LoadingScreen label="Loading your workspace…" />;
    return (
      <OAuthConsent
        email={authUser?.email}
        onSignOut={handleSignOut}
        sharedOwnerName={sharedBooks?.ownerName || null}
        onUseOwnBooks={() => openBooks(null)}
        setup={!sharedBooks && !hasWorkspace ? { data: crmData, onSave: handleUpdateData } : null}
      />
    );
  }
  if (!hasWorkspace && !cloudReady) {
    if (syncError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-sm text-center space-y-3">
            <CloudOff className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">{syncError}</p>
            <div className="flex gap-2 justify-center">
              <button type="button" onClick={handleManualCloudSync} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">Try again</button>
              <button type="button" onClick={handleSignOut} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer">Sign out</button>
            </div>
          </div>
        </div>
      );
    }
    return <LoadingScreen label="Loading your workspace…" />;
  }

  const needsOnboarding = !hasWorkspace;

  if (needsOnboarding) {
    return (
      <>
        <OnboardingWizard
          initialData={crmData}
          onCompleteOnboarding={(completedData) => {
            // New accounts are walked through choosing what to see, right after setup.
            // Setup never chooses a mode for a business that already exists: it keeps the one it had.
            const setupMode = viewModeForSetup(crmData);
            const { viewMode: _wizardMode, ...profileNoMode } = completedData.userProfile as any;
            completedData = { ...completedData, userProfile: { ...profileNoMode, ...(setupMode ? { viewMode: setupMode } : {}) } };
            handleUpdateData({ ...completedData, userProfile: { ...completedData.userProfile, focus: completedData.userProfile.focus || { version: 1, status: 'pending', mode: 'full', role: '', goals: [], features: [] } } });
          }}
          onSignOut={handleSignOut}
        />
        <PwaInstallPrompt lowered />
      </>
    );
  }

  return (
    <ViewModeContext.Provider value={viewMode}>
    <div className="min-h-screen bg-slate-100 flex font-sans antialiased text-slate-900">
      
      {/* Desktop & Tablet Navigation Sidebar (hidden on mobile, visible md+) */}
      <DesktopSidebar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        crmData={crmData}
        onUpdateData={handleUpdateData}
        onSignOut={handleSignOut}
        onOpenAdminPanel={canAdmin ? () => setShowAdminPanel(true) : undefined}
        onOpenSearch={() => setSearchOpen(true)}
      />

      {needsWalkthrough(crmData.userProfile?.focus) && !sharedBooks && (
        <FocusWalkthrough mode="first" onDone={(focus: FocusProfile) => { handleUpdateData({ ...crmData, userProfile: { ...crmData.userProfile, focus } }); void reportFocus(focus); }} />
      )}

      {/* Main Content Workspace Container */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen md:h-screen md:overflow-hidden bg-slate-50">
        
        {/* Desktop & Tablet Top Bar Header (hidden on mobile, visible md+) */}
        <DesktopHeader
          activeTab={activeTab}
          crmData={crmData}
          onManualCloudSync={handleManualCloudSync}
        />

        {/* Native Mobile Safe Area Top Spacer */}
        <div 
          className="md:hidden bg-white shrink-0 pointer-events-none" 
          style={{ height: 'env(safe-area-inset-top, 0px)' }} 
        />

        {/* Impersonation Active Warn Banner */}
        {impersonationTenant && (
          <div className="bg-amber-400 text-slate-950 px-4 py-2 text-[10px] font-bold flex items-center justify-between shadow-inner shrink-0 z-20">
            <div className="flex items-center gap-1.5 truncate">
              <span className="h-1.5 w-1.5 bg-slate-950 rounded-full animate-pulse"></span>
              <p className="truncate">Viewing as <span className="underline font-black">{impersonationTenant}</span></p>
            </div>
            <button
              onClick={handleExitImpersonation}
              className="bg-slate-950 hover:bg-slate-900 text-amber-400 font-extrabold px-2.5 py-1 rounded-lg text-[9px] uppercase tracking-widest shrink-0 transition-all active:scale-95 cursor-pointer"
            >
              Stop viewing
            </button>
          </div>
        )}

        {sharedBooks && (
          <div className="bg-sky-700 text-white px-4 py-2 text-[11px] font-semibold flex items-center justify-between gap-2 shrink-0 z-20" data-testid="shared-banner">
            <span className="truncate">{sharedBooks.ownerUid === 'demo-owner' ? 'Demo data: a made-up studio, look only. Nothing here is real or saved.' : `${sharedBooks.ownerName}'s books · ${ROLE_NAMES[sharedBooks.role].name.toLowerCase()}. Sending to clients, online payments, AI and the marketplace stay with the owner.`}</span>
            {sharedBooks.ownerUid === 'demo-owner'
              ? <button type="button" onClick={() => { try { sessionStorage.removeItem('frilensa_shared_books'); } catch {} signOut(auth).finally(() => window.location.assign('/?app=1')); }} className="bg-white text-sky-800 font-bold rounded-lg px-2.5 py-1 shrink-0 cursor-pointer">Leave the demo</button>
              : <button type="button" onClick={() => openBooks(null)} className="bg-white text-sky-800 font-bold rounded-lg px-2.5 py-1 shrink-0 cursor-pointer">My books</button>}
          </div>
        )}
        {teamNotice && (
          <div className="bg-sky-50 text-sky-900 border-b border-sky-200 px-4 py-2 text-[11px] font-semibold flex items-center justify-between gap-2 shrink-0 z-20" role="status">
            <span>{teamNotice}</span>
            <button type="button" onClick={() => setTeamNotice(null)} className="underline font-bold shrink-0 cursor-pointer">OK</button>
          </div>
        )}

        <IncomingTransferBanner enabled={cloudReady && !sharedBooks} />

        {syncError && (
          <div className="bg-amber-100 text-amber-900 border-b border-amber-200 px-4 py-2 text-[11px] font-semibold flex items-center justify-between gap-2 shrink-0 z-20">
            <span className="flex items-center gap-1.5"><CloudOff className="w-3.5 h-3.5 shrink-0" />{syncError}</span>
            <button type="button" onClick={handleManualCloudSync} className="underline font-bold shrink-0 cursor-pointer">Retry</button>
          </div>
        )}

        {saveState !== 'saved' && !syncError && (
          <div role="status" aria-live="polite" className="fixed bottom-20 md:bottom-4 left-4 z-30 rounded-full bg-slate-900/90 text-white text-xs font-medium px-3 py-1.5 shadow-lg" data-testid="save-state">
            {saveState === 'saving' ? 'Saving…' : 'Changes not saved yet'}
          </div>
        )}

        {/* Content Screens Router */}
        <main className="flex-1 md:overflow-y-auto pb-20 md:pb-8 bg-slate-50/70 smooth-scroll">
          <ScreenErrorBoundary key={activeTab} screen={activeTab} onGoHome={() => setActiveTab('dashboard')}>
          {activeTab === 'dashboard' && (
            <DashboardView 
              data={crmData} 
              onUpdateData={handleUpdateData}
              onNavigateToTab={handleNavigateWithAction}
              onManualCloudSync={handleManualCloudSync}
              onQuickCreate={sharedBooks?.role === 'viewer' ? undefined : handleQuickCreate}
            />
          )}

          {activeTab === 'marketplace' && (
            <ModuleGuard id="marketplace">
            <MarketplaceView signedIn businesses={crmData.businesses.map(b => ({ id: b.id, name: b.name }))} onOpenDirectory={() => setActiveTab('directory')} />
            </ModuleGuard>
          )}

          {activeTab === 'directory' && (
            <DirectoryView 
              data={crmData} 
              onUpdateData={handleUpdateData}
              onOpenAdminPanel={canAdmin ? () => setShowAdminPanel(true) : undefined}
              onNavigateToTab={handleNavigateWithAction}
            />
          )}

          {activeTab === 'billing' && (
            <BillingView 
              data={crmData} 
              onUpdateData={handleUpdateData}
              selectedDocId={selectedDocId}
              onClearSelectedDocId={() => setSelectedDocId(null)}
            />
          )}

          {activeTab === 'clients' && (
            <ClientsView 
              data={crmData} 
              onUpdateData={handleUpdateData}
              onNavigateToTab={handleNavigateWithAction}
              launch={launch}
              onLaunchHandled={() => setLaunch(null)}
            />
          )}

          {activeTab === 'catalogue' && (
            <CatalogueView data={crmData} onUpdateData={handleUpdateData} />
          )}

          {activeTab === 'services' && (
            <ModuleGuard id="bookkeeping">
            <BookkeepingView 
              data={crmData} 
              onUpdateData={handleUpdateData}
              onNavigateToTab={handleNavigateWithAction}
              launch={launch}
              onLaunchHandled={() => setLaunch(null)}
            />
            </ModuleGuard>
          )}

          {activeTab === 'bookings' && (
            <ModuleGuard id="bookingEngine">
              <BookingsView />
            </ModuleGuard>
          )}

          {activeTab === 'projects' && (
            <ModuleGuard id="projects">
            <ProjectsView 
              data={crmData} 
              onUpdateData={handleUpdateData}
              onNavigateToTab={handleNavigateWithAction}
              launch={launch}
              onLaunchHandled={() => setLaunch(null)}
            />
            </ModuleGuard>
          )}

          {activeTab === 'assistant' && (
            <ModuleGuard id="assistant">
            <AiAssistantView 
              data={crmData}
              onUpdateData={handleUpdateData}
            />
            </ModuleGuard>
          )}

          {/* In someone else's books, Settings shows only team access (the rest is the owner's). */}
          {activeTab === 'settings' && sharedBooks && <div className="p-3 sm:p-6 pb-0 max-w-5xl mx-auto w-full space-y-4"><ViewModeCard data={crmData} /><TeamCard /></div>}
          {activeTab === 'settings' && !sharedBooks && (
            <SettingsView 
              data={crmData} 
              onUpdateData={handleUpdateData}
              onManualCloudSync={handleManualCloudSync}
              onSignOut={handleSignOut}
              onOpenAdminPanel={canAdmin ? () => setShowAdminPanel(true) : undefined}
            />
          )}
          </ScreenErrorBoundary>
        </main>

        {/* Fixed Mobile Bottom Tab Bar (hidden on md+) */}
        <QuickCreateButton
          activeTab={activeTab}
          visibleTabs={QUICK_TABS.filter(t => tabVisible(crmData.userProfile?.focus, t) && (viewMode !== 'simple' || simpleTabVisible(t)) && !(sharedBooks && ['marketplace', 'directory', 'assistant', 'bookings'].includes(t)))}
          role={sharedBooks ? sharedBooks.role : 'owner'}
          onPick={handleQuickCreate}
        />
        <BottomNav onOpenSearch={() => setSearchOpen(true)} activeTab={activeTab} onChangeTab={setActiveTab} dashboardBadge={inboxDocumentCount(crmData)} focus={crmData.userProfile?.focus} />
      </div>

      {/* Install PWA Prompt Banner & Offline Status */}
      <PwaInstallPrompt />

      <GlobalSearch open={searchOpen} data={crmData} onClose={() => setSearchOpen(false)} onPick={handleSearchPick} />

      {upgradeReason !== null && (
        <SubscriptionPaywallModal
          currentPlan={crmData.platformSettings?.activePlan || 'free'}
          reason={upgradeReason || undefined}
          onClose={() => setUpgradeReason(null)}
          onUpgradePlan={() => {}}
        />
      )}

      {showAdminPanel && canAdmin && (
        <AdminPanelView 
          onClose={() => setShowAdminPanel(false)}
          crmData={crmData}
          onUpdateCrmData={handleUpdateData}
          onImpersonate={handleStartImpersonating}
        />
      )}

      {/* Inactivity Auto-Logout Warning Modal */}
      <AnimatePresence>
        {showInactivityWarning && (
          <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 16 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 16 }}
              className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 text-center space-y-4 relative overflow-hidden"
            >
              <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-600 shadow-xs">
                <Clock className="w-7 h-7 text-amber-600 animate-pulse" />
              </div>
              
              <div>
                <h3 className="text-base font-black text-slate-900 tracking-tight">Are you still there?</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  You've been inactive for a while. Anything you've typed is kept and comes back after you sign in. You'll be signed out in:
                </p>
                <div className="mt-3 flex items-center justify-center gap-1.5 font-mono text-3xl font-black text-amber-600">
                  <span>{Math.floor(inactivityCountdown / 60)}:{String(inactivityCountdown % 60).padStart(2, '0')}</span>
                  <span className="text-xs font-sans text-slate-400 font-semibold uppercase tracking-wider">minutes</span>
                </div>
              </div>

              {/* Visual Countdown Progress Bar */}
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden border border-slate-200/60">
                <div 
                  className="bg-gradient-to-r from-amber-500 to-rose-500 h-full transition-all duration-1000 ease-linear rounded-full"
                  style={{ width: `${Math.max(0, Math.min(100, (inactivityCountdown / INACTIVITY_WARNING_SECONDS) * 100))}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="py-2.5 px-3 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
                <button
                  type="button"
                  onClick={handleStayLoggedIn}
                  className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  Stay signed in
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
    </ViewModeContext.Provider>
  );
}

function LoadingScreen({ label }: { label: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm font-semibold">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 rounded-full border-2 border-slate-300 border-t-sky-600 animate-spin" />
        <span>{label}</span>
      </div>
    </div>
  );
}
