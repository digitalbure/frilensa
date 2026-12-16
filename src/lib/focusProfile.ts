// "Set up Frilensa for how you work": the first-login walkthrough. A person says what they do, what they want
// to get done and which parts of Frilensa they need, then chooses to see only those ("focused") or everything
// their plan allows ("full"). This is a view preference only: it hides screens and dashboard cards, it never
// grants or removes access. Plans, limits and module switches stay enforced on the server.
// Choices are names from the lists below (never typed text), so they can be counted for analytics.

export type FocusMode = 'focused' | 'full';
export type FocusStatus = 'pending' | 'done' | 'skipped';

export interface FocusProfile {
  version: 1;
  status: FocusStatus;
  mode: FocusMode;
  role: string;
  goals: string[];
  features: string[];
  heardFrom?: string;
  completedAt?: string;
}

export interface FocusOption { id: string; label: string; hint: string }

/** What they do (step 1). */
export const USE_CASES: FocusOption[] = [
  { id: 'freelancer', label: 'Freelancer', hint: 'Photography, design, writing, trades and other solo work' },
  { id: 'consultant', label: 'Consultant', hint: 'Advice, training and professional services' },
  { id: 'small_business', label: 'Small business', hint: 'A shop, café, studio or a small team' },
  { id: 'rentals', label: 'Hire and rentals', hint: 'Renting out gear, vehicles, boats or equipment' },
  { id: 'agency', label: 'Agency or team', hint: 'Several people working for clients' },
  { id: 'bookkeeper', label: 'Bookkeeper or accountant', hint: 'Keeping books for other people' },
  { id: 'other', label: 'Something else', hint: 'I will explore' }
];

/** What they want to get done (step 2). */
export const GOALS: FocusOption[] = [
  { id: 'get_paid', label: 'Send invoices and get paid', hint: 'Invoices, receipts, reminders, Pay now' },
  { id: 'quotes', label: 'Send quotes', hint: 'Quotes that become invoices' },
  { id: 'clients', label: 'Keep track of clients', hint: 'Contacts, history and statements' },
  { id: 'expenses', label: 'Track what I spend', hint: 'Expenses, receipts and bills' },
  { id: 'tax', label: 'Stay on top of VAT and tax', hint: 'VAT returns and provisional tax' },
  { id: 'payroll', label: 'Pay staff or contractors', hint: 'Pay runs, PAYE and FNPF' },
  { id: 'projects', label: 'Manage projects and tasks', hint: 'Jobs, tasks and deadlines' },
  { id: 'bookings', label: 'Take bookings online', hint: 'A booking page and rate card' },
  { id: 'rent_out', label: 'List things for hire or sale', hint: 'The marketplace' },
  { id: 'find_work', label: 'Get found by new clients', hint: 'The directory' },
  { id: 'ai_help', label: 'Get help from the assistant', hint: 'Ask questions about my business' }
];

export interface FocusFeature extends FocusOption {
  /** Navigation screens this feature needs. */
  tabs: string[];
  /** Home cards this feature needs. */
  widgets: string[];
}

/** The parts of Frilensa they can pick (step 3). */
export const FEATURES: FocusFeature[] = [
  { id: 'invoices', label: 'Invoices and quotes', hint: 'Billing, payments and who owes me', tabs: ['billing'], widgets: ['inbox', 'whoOwes', 'metrics', 'quickActions'] },
  { id: 'clients', label: 'Clients', hint: 'Contacts, notes and statements', tabs: ['clients'], widgets: [] },
  { id: 'services', label: 'Services and rates', hint: 'My price list, rate card and booking page', tabs: ['catalogue'], widgets: [] },
  { id: 'finance', label: 'Money and tax', hint: 'Expenses, bills, VAT, payroll and reports', tabs: ['services'], widgets: ['takings', 'metrics', 'budgets'] },
  { id: 'projects', label: 'Projects and tasks', hint: 'Jobs, tasks and deadlines', tabs: ['projects'], widgets: ['projects'] },
  { id: 'bookings', label: 'Bookings calendar', hint: 'Equipment, vehicles, rides, stays and venues people book', tabs: ['bookings'], widgets: [] },
  { id: 'marketplace', label: 'Marketplace', hint: 'List things for hire or sale', tabs: ['marketplace'], widgets: [] },
  { id: 'directory', label: 'Directory', hint: 'Get found and booked by new clients', tabs: ['directory'], widgets: ['directory'] },
  { id: 'assistant', label: 'Assistant', hint: 'Ask questions about my business', tabs: ['assistant'], widgets: [] }
];

/** Where they heard about Frilensa (optional, step 1). */
export const HEARD_FROM: FocusOption[] = [
  { id: 'facebook', label: 'Facebook', hint: '' },
  { id: 'instagram', label: 'Instagram', hint: '' },
  { id: 'friend', label: 'A friend or colleague', hint: '' },
  { id: 'accountant', label: 'My accountant', hint: '' },
  { id: 'search', label: 'Searching online', hint: '' },
  { id: 'other', label: 'Somewhere else', hint: '' }
];

/** Screens and cards that are always there. */
export const ALWAYS_TABS = ['dashboard', 'settings'];
const ALL_WIDGETS = new Set(FEATURES.flatMap(f => f.widgets));

const GOAL_FEATURES: Record<string, string[]> = {
  get_paid: ['invoices', 'clients'],
  quotes: ['invoices', 'clients', 'services'],
  clients: ['clients'],
  expenses: ['finance'],
  tax: ['finance', 'invoices'],
  payroll: ['finance'],
  projects: ['projects', 'clients'],
  bookings: ['services', 'invoices', 'clients', 'bookings'],
  rent_out: ['marketplace', 'services'],
  find_work: ['directory', 'services'],
  ai_help: ['assistant']
};

/** What a person who does X usually needs, so the checklist starts sensible. */
const ROLE_FEATURES: Record<string, string[]> = {
  freelancer: ['invoices', 'clients'],
  consultant: ['invoices', 'clients', 'projects'],
  small_business: ['invoices', 'clients', 'services', 'finance'],
  rentals: ['invoices', 'clients', 'services', 'marketplace', 'bookings'],
  agency: ['invoices', 'clients', 'projects', 'finance'],
  bookkeeper: ['invoices', 'clients', 'finance']
};

const ids = (list: FocusOption[]) => new Set(list.map(o => o.id));
const USE_CASE_IDS = ids(USE_CASES), GOAL_IDS = ids(GOALS), FEATURE_IDS = ids(FEATURES), HEARD_IDS = ids(HEARD_FROM);
export const FEATURE_LABELS = Object.fromEntries(FEATURES.map(f => [f.id, f.label])) as Record<string, string>;

const pickIds = (v: unknown, valid: Set<string>, max = 30) => Array.isArray(v) ? [...new Set(v.map(String).filter(x => valid.has(x)))].slice(0, max) : [];

/** The features suggested for a role and goals (in catalogue order). */
export function suggestFeatures(role: string, goals: string[]): string[] {
  const want = new Set<string>([...(ROLE_FEATURES[role] || []), ...goals.flatMap(g => GOAL_FEATURES[g] || [])]);
  return FEATURES.map(f => f.id).filter(id => want.has(id));
}

/** A stored or submitted focus, with anything unknown dropped. Returns undefined when there is none. */
export function cleanFocus(raw: unknown): FocusProfile | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const status: FocusStatus = r.status === 'done' || r.status === 'skipped' ? r.status : 'pending';
  const features = pickIds(r.features, FEATURE_IDS);
  // Focused mode with nothing chosen would hide everything, so it counts as full.
  const mode: FocusMode = r.mode === 'focused' && features.length ? 'focused' : 'full';
  const role = typeof r.role === 'string' && USE_CASE_IDS.has(r.role) ? r.role : '';
  const heardFrom = typeof r.heardFrom === 'string' && HEARD_IDS.has(r.heardFrom) ? r.heardFrom : undefined;
  const completedAt = typeof r.completedAt === 'string' && !Number.isNaN(Date.parse(r.completedAt)) ? new Date(r.completedAt).toISOString() : undefined;
  return { version: 1, status, mode: status === 'pending' ? 'full' : mode, role, goals: pickIds(r.goals, GOAL_IDS), features, ...(heardFrom ? { heardFrom } : {}), ...(completedAt ? { completedAt } : {}) };
}

/** True when the view is limited to the chosen features. */
export const focusActive = (focus?: FocusProfile | null) => !!focus && focus.status === 'done' && focus.mode === 'focused' && focus.features.length > 0;

/** Whether a navigation screen shows. In full mode, everything does (the plan and modules decide the rest). */
export function tabVisible(focus: FocusProfile | null | undefined, tab: string): boolean {
  if (!focusActive(focus) || ALWAYS_TABS.includes(tab)) return true;
  return FEATURES.some(f => focus!.features.includes(f.id) && f.tabs.includes(tab));
}

/** Whether a Home card shows. Cards no feature claims (like activity) always show. */
export function widgetVisible(focus: FocusProfile | null | undefined, widget: string): boolean {
  if (!focusActive(focus) || !ALL_WIDGETS.has(widget)) return true;
  return FEATURES.some(f => focus!.features.includes(f.id) && f.widgets.includes(widget));
}

/** Whether the walkthrough should open now. */
export const needsWalkthrough = (focus?: FocusProfile | null) => focus?.status === 'pending';

/** A finished walkthrough, ready to store. */
export function finishFocus(input: { role: string; goals: string[]; features: string[]; mode: FocusMode; heardFrom?: string }, now = new Date()): FocusProfile {
  return cleanFocus({ ...input, status: 'done', completedAt: now.toISOString() })!;
}

/** A skipped walkthrough: everything shows. */
export const skippedFocus = (now = new Date()): FocusProfile => ({ version: 1, status: 'skipped', mode: 'full', role: '', goals: [], features: [], completedAt: now.toISOString() });
