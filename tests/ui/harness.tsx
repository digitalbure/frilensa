// Mounts single screens with sample books for the Playwright tests (tests/ui/phase1.ui.mjs). Not part of the app build.
// The scene comes from ?scene=. The current books are exposed on window.__data so the test can see what was saved.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { registerConfirmHost } from '../../src/lib/appConfirm';
// No dialog is drawn here: every question is answered yes, so editor flows that ask first can be tested.
registerConfirmHost(req => req.resolve(true));
import BooksHealthCard from '../../src/components/BooksHealthCard';
import InvoicePaymentsModal from '../../src/components/InvoicePaymentsModal';
import LedgerEditModal from '../../src/components/LedgerEditModal';
import TypedDateInput from '../../src/components/TypedDateInput';
import BillingView from '../../src/components/BillingView';
import DesktopSidebar from '../../src/components/DesktopSidebar';
import DashboardView from '../../src/components/DashboardView';
import BookkeepingView from '../../src/components/BookkeepingView';
import CatalogueView from '../../src/components/CatalogueView';
import ClientsView from '../../src/components/ClientsView';
import { ViewModeContext } from '../../src/components/ViewModeContext';
import ToastHost from '../../src/components/ToastHost';
import AccountsView from '../../src/components/AccountsView';
import ServicesView from '../../src/components/ServicesView';
import DeclineQuoteButton from '../../src/components/DeclineQuoteButton';
import BudgetsCard from '../../src/components/BudgetsCard';
import WhoOwesCard from '../../src/components/WhoOwesCard';
import AdminMarketingView from '../../src/components/AdminMarketingView';
import ScheduleBox from '../../src/components/MarketingScheduleBox';
import MarketingImages from '../../src/components/MarketingImages';
import { offerUndo } from '../../src/lib/undoSave';
import { consumeOwnUndo } from '../../src/lib/moneyUndo';
import { rememberReturn, takeReturn, setPendingDialog, setOpenDialog } from '../../src/lib/returnTo';

const base = (): any => ({
  activeBusinessId: 'b1', clients: [{ id: 'c1', name: 'Big Pictures' }], projects: [], services: [], expenses: [], recurringInvoices: [],
  userProfile: { defaultCurrency: 'FJD', defaultVatRate: 12.5, name: 'Test', email: 't@example.com' }, businesses: [{ id: 'b1', name: 'Test biz', address: '1 Road', tin: '123' }],
  bankAccounts: [{ id: 'acct1', name: 'BSP', kind: 'bank', businessId: 'b1', openingBalance: 0, matchWords: ['bank'], isMain: true }], transactions: [],
  documents: [{ id: 'i1', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-T1', issueDate: '2026-09-01', dueDate: '2026-09-30', currency: 'FJD', items: [], subtotal: 1000, total: 1000, vatAmount: 0,
    payments: [{ id: 'p1', date: '2026-09-10', amount: 1000, amountHome: 1000, method: 'Bank Transfer' }] }],
});

function Stateful({ children }: { children: (d: any, set: (d: any) => void) => React.ReactNode }) {
  const [data, setData] = useState<any>(() => base());
  (window as any).__data = data;
  return <>{children(data, setData)}</>;
}

const scene = new URLSearchParams(location.search).get('scene');
const root = createRoot(document.getElementById('root')!);

if (scene === 'books-health') {
  root.render(<Stateful>{(d, set) => <BooksHealthCard data={d} today="2026-12-01" onUpdateData={set} onNavigateToTab={() => {}} />}</Stateful>);
} else if (scene === 'payments') {
  root.render(<Stateful>{(d, set) => <InvoicePaymentsModal data={d} docId="i1" onUpdateData={set} onClose={() => {}} />}</Stateful>);
} else if (scene === 'billing-restore') {
  // What App does after signing back in: it asks for the window the person was in, and Billing opens it.
  setPendingDialog(new URLSearchParams(location.search).get('dialog'));
  root.render(<Stateful>{(d, set) => <BillingView data={d} onUpdateData={set} selectedDocId={null} onClearSelectedDocId={() => {}} {...({} as any)} />}</Stateful>);
} else if (scene === 'expired-quote') {
  // A quote still marked sent whose valid-until date has passed: the owner can extend, decline or cancel it.
  root.render(<Stateful>{(d, set) => {
    if (!d.__prepared) {
      const b = base();
      b.__prepared = true;
      b.documents = [...b.documents, { id: 'qx', type: 'quote', status: 'sent', businessId: 'b1', clientId: 'c1', documentNumber: 'QT-T1', issueDate: '2026-01-05', dueDate: '2026-01-20', currency: 'FJD', items: [], subtotal: 100, total: 100, vatAmount: 0 }];
      set(b);
      return null;
    }
    return <BillingView data={d} onUpdateData={set} selectedDocId="qx" onClearSelectedDocId={() => {}} />;
  }}</Stateful>);
} else if (scene === 'invoice-sheet') {
  // An unpaid invoice past its due date, opened in the preview sheet (phone layout).
  const status = new URLSearchParams(location.search).get('status') || 'sent';
  root.render(<Stateful>{(d, set) => {
    if (!d.__prepared) {
      const b = base();
      b.__prepared = true;
      b.documents = [...b.documents, { id: 'sx', type: 'invoice', status, businessId: 'b1', clientId: 'c1', documentNumber: 'INV-SHEET', issueDate: '2026-01-05', dueDate: '2026-01-20', currency: 'FJD', items: [{ id: 'l1', description: 'Day 3: Harbour shoot', quantity: 1, rate: 1683 }], subtotal: 1683, total: 1893.38, vatAmount: 210.38, vatRate: 12.5, paymentAttachments: [] }];
      set(b);
      return null;
    }
    return <BillingView data={d} onUpdateData={set} selectedDocId="sx" onClearSelectedDocId={() => {}} />;
  }}</Stateful>);
} else if (scene === 'receipt-other-income') {
  root.render(<Stateful>{(d, set) => {
    if (!d.__prepared) {
      const b = base();
      b.__prepared = true;
      b.documents = [...b.documents, { id: 'rx', type: 'receipt', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'REC-T1', issueDate: '2026-10-30', currency: 'FJD', items: [], subtotal: 5600, total: 5600, vatAmount: 0 }];
      set(b);
      return null;
    }
    return <BillingView data={d} onUpdateData={set} selectedDocId="rx" onClearSelectedDocId={() => {}} />;
  }}</Stateful>);
} else if (scene === 'budgets') {
  root.render(<Stateful>{(d, set) => {
    if (!d.__prepared) {
      const b = base();
      b.__prepared = true;
      b.expenses = [{ id: 'e1', vendor: 'Vodafone', category: 'Internet & Utilities', amount: 90, date: '2026-12-03', businessId: 'b1' }];
      set(b);
      return null;
    }
    return <BudgetsCard data={d} today="2026-12-14" onUpdateData={set} />;
  }}</Stateful>);
} else if (scene === 'reminder') {
  root.render(<Stateful>{(d, set) => {
    if (!d.__prepared) {
      const b = base();
      b.__prepared = true;
      b.clients = [{ id: 'c1', name: 'Big Pictures', email: 'pay@bigpictures.example', phone: '9991234' }];
      b.documents = [{ id: 'o1', type: 'invoice', status: 'sent', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-OWED', issueDate: '2026-11-01', dueDate: '2026-11-20', currency: 'FJD', items: [], subtotal: 500, vatAmount: 0, total: 500 }];
      set(b);
      return null;
    }
    return <WhoOwesCard data={d} onUpdateData={set} />;
  }}</Stateful>);
} else if (scene === 'return') {
  (window as any).__returnTo = { rememberReturn, takeReturn, setOpenDialog };
  root.render(<p>return-to ready</p>);
}

if (scene === 'marketing-brand') {
  root.render(<AdminMarketingView showToast={m => { (window as any).__toast = m; }} />);
}

if (scene === 'marketing-images') {
  const post = (n: number, ratio: string) => ({ n, date: `2027-06-0${n}`, channel: 'facebook', format: { label: 'Feed image', ratio }, angle: `Idea ${n}`, angleBrief: '', feature: 'Invoices', visualPrompt: 'A calm feed image of a market stall owner.' });
  root.render(<MarketingImages campaign={{ slug: 'pic-1', posts: [post(1, '4:5'), post(2, '9:16')] } as any} showToast={m => { (window as any).__toast = m; }} />);
}

if (scene === 'marketing-schedule') {
  const planned = { n: 1, date: '2027-06-01', channel: 'facebook', format: { label: 'Feed image', ratio: '4:5' }, angle: 'Idea', angleBrief: '', feature: 'Invoices', visualPrompt: '', link: 'https://frilensa.example/?utm=1' };
  const draft = { n: 1, copy: 'Hello', hashtags: [], status: 'approved', updatedAt: '2027-01-01T00:00:00Z' };
  root.render(<ScheduleBox slug="pic-1" draft={draft as any} planned={planned as any} postingOn onItem={i => { (window as any).__item = i; }} showToast={m => { (window as any).__toast = m; }} />);
}

if (scene === 'ledger-edit') {
  const withLine = () => { const b = base(); b.transactions = [{ id: 't1', date: '2026-10-01', amount: -112.5, category: 'Office Supplies', description: 'Paper', status: 'reconciled', bankName: 'Cash', businessId: 'b1', vatAmount: 12.5, vatTreatment: 'standard' }]; return b; };
  root.render(<Stateful>{(d, set) => {
    if (!d.transactions.length) set(withLine());
    const tx = d.transactions[0];
    return tx ? <LedgerEditModal data={d} tx={tx} categories={['Office Supplies', 'Software']} onClose={() => {}} onSave={(next, changes) => { (window as any).__saved = changes; set(next); }} /> : null;
  }}</Stateful>);
} else if (scene === 'receipts') {
  root.render(<Stateful>{(d, set) => {
    if (!d.__prepared) {
      const b = base();
      b.__prepared = true;
      b.documents = [{ ...b.documents[0], payments: [{ ...b.documents[0].payments[0], receiptId: 'r1' }] }, { id: 'r1', type: 'receipt', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'REC-T1', issueDate: '2026-09-10', currency: 'FJD', total: 900, subtotal: 900, vatAmount: 0, items: [], originalInvoiceId: 'i1' }];
      b.transactions = [{ id: 't1', date: '2026-09-10', amount: 1000, category: 'Consulting Revenue', description: 'Payment', status: 'reconciled', bankName: 'BSP', businessId: 'b1', documentId: 'i1', paymentId: 'p1' }];
      b.documents[0].payments[0].transactionId = 't1';
      set(b);
      return null;
    }
    return <BooksHealthCard data={d} today="2026-12-01" onUpdateData={set} onNavigateToTab={() => {}} />;
  }}</Stateful>);
} else if (scene === 'date') {
  root.render(<Stateful>{(d, set) => <div><TypedDateInput value={d.picked || ''} onChange={e => set({ ...d, picked: e.target.value })} aria-label="Date" className="border p-1" /><button type="button">elsewhere</button></div>}</Stateful>);
}

if (scene === 'simple-app') {
  // A brand new business in Simple mode: no invoices yet, one client, one service, VAT on, AUD as a second currency.
  const fresh = () => { const b = base(); b.documents = []; b.transactions = []; b.bankAccounts = [{ id: 'acct1', name: 'BSP', kind: 'bank', businessId: 'b1', openingBalance: 0, matchWords: ['bank'], isMain: true }]; b.userProfile = { ...b.userProfile, viewMode: 'simple', enableTax: true, otherCurrencies: ['AUD'], onboardingCompleted: true };
    b.businesses = [{ id: 'b1', name: 'Test biz', address: '1 Road', tin: '123', type: 'studio', invoicePrefix: 'INV', quotePrefix: 'QT', receiptPrefix: 'REC', invoiceStartNumber: 1001, quoteStartNumber: 1001, receiptStartNumber: 1001, docNumberMode: 'auto', isPrimary: true }];
    b.services = [{ id: 's1', name: 'Edit day', description: 'One day of editing', rate: 1000, unit: 'Day', type: 'service', businessId: 'b1' }]; return b; };
  function SimpleApp() {
    const [data, setData] = useState<any>(fresh);
    const [tab, setTab] = useState<string>('dashboard');
    (window as any).__data = data;
    const nav = (t: any) => setTab(t);
    return (
      <ViewModeContext.Provider value={new URLSearchParams(location.search).get('mode') === 'accountant' ? 'accountant' : 'simple'}>
        <div style={{ display: 'flex' }}>
          <DesktopSidebar activeTab={tab as any} onChangeTab={nav} crmData={data} onUpdateData={setData} onSignOut={() => {}} />
          <main style={{ flex: 1 }}>
            {tab === 'dashboard' && <DashboardView data={data} onUpdateData={setData} onNavigateToTab={nav as any} />}
            {tab === 'billing' && <BillingView data={data} onUpdateData={setData} />}
            {tab === 'clients' && <ClientsView data={data} onUpdateData={setData} onNavigateToTab={nav as any} />}
            {tab === 'catalogue' && <CatalogueView data={data} onUpdateData={setData} />}
            {tab === 'services' && <BookkeepingView data={data} onUpdateData={setData} onNavigateToTab={nav as any} />}
          </main>
        </div>
      </ViewModeContext.Provider>
    );
  }
  root.render(<SimpleApp />);
}

if (scene === 'undo') {
  // What App does on every save: offer "Saved. Undo" when money changed.
  function UndoApp() {
    const [data, setData] = useState<any>(() => { const b = base(); b.documents = [{ ...b.documents[0], status: 'sent', payments: [], total: 1000 }]; return b; });
    const ref = React.useRef(data); ref.current = data;
    (window as any).__data = data;
    const save = (next: any) => { const own = consumeOwnUndo(); const before = ref.current; ref.current = next; setData(next); offerUndo(before, next, own, () => ref.current, save); };
    return <><BillingView data={data} onUpdateData={save} /><ToastHost /></>;
  }
  root.render(<UndoApp />);
}

if (scene === 'decline') {
  function DeclineApp() {
    const [done, setDone] = useState<string | null>(null);
    return <div className="p-6"><DeclineQuoteButton onDecline={async r => { (window as any).__declined = r; setDone(r || '(no reason)'); }} />{done !== null && <p data-testid="declined-done">Declined: {done}</p>}</div>;
  }
  root.render(<DeclineApp />);
}

if (scene === 'statement') {
  function StatementApp() {
    const [data, setData] = useState<any>(() => {
      const b = base();
      b.documents = [];
      b.bankAccounts = [{ id: 'acct1', name: 'BSP', kind: 'bank', businessId: 'b1', openingBalance: 1000, openingDate: '2026-01-01', matchWords: ['bank'], isDefault: true }];
      b.transactions = [
        { id: 't1', date: '2026-09-10', description: 'Payment received for INVOICE #INV-1', amount: 500, category: 'Consulting Revenue', status: 'pending', bankName: 'BSP', businessId: 'b1', accountId: 'acct1' },
        { id: 't2', date: '2026-09-12', description: 'Office rent', amount: -200, category: 'Rent', status: 'pending', bankName: 'BSP', businessId: 'b1', accountId: 'acct1' }
      ];
      return b;
    });
    (window as any).__data = data;
    return <><AccountsView data={data} onUpdateData={setData} /><ToastHost /></>;
  }
  root.render(<StatementApp />);
}

if (scene === 'preview-aud') {
  function PreviewApp() {
    const [data, setData] = useState<any>(() => { const b = base(); b.documents = [{ id: 'i2', type: 'invoice', status: 'sent', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-T2', issueDate: '2026-11-01', dueDate: '2026-12-01', currency: 'AUD', items: [{ id: 'l1', name: 'Sound day', quantity: 2, rate: 500, total: 1000, unit: 'Day' }], subtotal: 1000, vatRate: 12.5, vatAmount: 125, total: 1125, payments: [] }]; return b; });
    (window as any).__data = data;
    return <BillingView data={data} onUpdateData={setData} selectedDocId={null} onClearSelectedDocId={() => {}} {...({} as any)} />;
  }
  root.render(<PreviewApp />);
}

if (scene === 'package-doc') {
  function PackageApp() {
    const [data, setData] = useState<any>(() => {
      const b = base();
      const mk = (id: string, name: string, extra: any = {}) => ({ id, name, description: '', rate: 100, unit: 'Day', businessId: 'b1', isActive: true, ...extra });
      b.services = [mk('s1', 'Sound day', { itemType: 'labor', category: 'Crew', rate: 500 }), mk('s2', 'Boom pole', { itemType: 'equipment_rental', category: 'Audio kit', rate: 50 }),
        mk('pk', 'Documentary Sound Day', { kind: 'package', packageItems: [{ serviceId: 's1', quantity: 1 }, { serviceId: 's2', quantity: 2 }] })];
      b.documents = [{ id: 'i9', type: 'invoice', status: 'sent', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-PK', issueDate: '2026-11-01', dueDate: '2026-12-01', currency: 'FJD',
        items: [{ id: 'l1', name: 'Sound day', quantity: 1, rate: 500, total: 500, groupName: 'Documentary Sound Day' }, { id: 'l2', name: 'Boom pole', quantity: 2, rate: 50, total: 100, groupName: 'Documentary Sound Day' }, { id: 'l3', name: 'Taxi', quantity: 1, rate: 30, total: 30 }],
        subtotal: 630, vatRate: 12.5, vatAmount: 78.75, total: 708.75, payments: [] }];
      return b;
    });
    (window as any).__data = data;
    return <BillingView data={data} onUpdateData={setData} selectedDocId={null} onClearSelectedDocId={() => {}} {...({} as any)} />;
  }
  root.render(<PackageApp />);
}

if (scene === 'record-payment') {
  function RecordApp() {
    const [data, setData] = useState<any>(() => { const b = base(); b.documents = [{ id: 'i3', type: 'invoice', status: 'sent', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-T3', issueDate: '2026-11-01', dueDate: '2026-12-01', currency: 'AUD', items: [{ id: 'l1', name: 'Sound day', quantity: 1, rate: 1000, total: 1000 }], subtotal: 1000, vatRate: 12.5, vatAmount: 125, total: 1125, payments: [] }]; return b; });
    (window as any).__data = data;
    return <BillingView data={data} onUpdateData={setData} selectedDocId={null} onClearSelectedDocId={() => {}} {...({} as any)} />;
  }
  root.render(<RecordApp />);
}

if (scene === 'starter') {
  function StarterApp() {
    const [data, setData] = useState<any>(() => {
      const b = base(); b.documents = [];
      b.businesses = [{ ...b.businesses[0], rateConditions: [{ id: 'intl', name: 'International production in Fiji', description: '', currency: 'AUD' }] }];
      const mk = (id: string, name: string, extra: any = {}) => ({ id, name, description: '', rate: 100, unit: 'Day', businessId: 'b1', isActive: true, ...extra });
      b.services = [
        mk('rec', 'Location Sound Recordist (Documentary and Factual)', { itemType: 'labor', rate: 600, conditionRates: [{ conditionId: 'intl', rate: 700 }] }),
        mk('kit', 'Documentary Sound Package (per shoot day)', { itemType: 'equipment_rental', rate: 300, conditionRates: [{ conditionId: 'intl', rate: 300 }] }),
        mk('trv', 'Travel Day', { itemType: 'service', rate: 450, conditionRates: [{ conditionId: 'intl', rate: 500 }] }),
        mk('exp', 'Export edit', { rate: 800, isTaxable: false })
      ];
      return b;
    });
    (window as any).__data = data;
    return <ServicesView data={data} onUpdateData={setData} />;
  }
  root.render(<StarterApp />);
}

// VAT code review and the editor's filed-period lock. A local and an overseas sale made with tax off are offered; one in a filed month and one from 2025 are not.
const vatDocs = (): any[] => {
  const mk = (id: string, num: string, date: string, extra: any = {}) => ({ id, type: 'invoice', status: 'sent', businessId: 'b1', clientId: 'c1', documentNumber: num, issueDate: date, dueDate: '2027-01-30', currency: 'FJD',
    items: [{ id: `l-${id}`, name: 'Sound day', quantity: 1, rate: 1000, total: 1000 }], subtotal: 1000, vatRate: 12.5, vatAmount: 0, total: 1000, isTaxExempt: true, payments: [], ...extra });
  return [mk('local', 'INV-LOCAL', '2026-11-05'), mk('over', 'INV-OVER', '2026-11-12', { currency: 'AUD' }), mk('filed', 'INV-FILED', '2026-10-08'), mk('old', 'INV-2025', '2025-09-01'),
    mk('mix', 'INV-MIX', '2026-11-20', { isTaxExempt: false, vatAmount: 125, total: 1625, subtotal: 1500, appliedTaxes: [{ id: 'ptax-1', name: 'Fiji VAT (12.5%)', type: 'tax', rate: 12.5, rateType: 'percentage', amount: 125 }], taxTotal: 125,
      items: [{ id: 'm1', name: 'Crew day', quantity: 1, rate: 1000, total: 1000 }, { id: 'm2', name: 'Overseas pass-through', quantity: 1, rate: 500, total: 500, vatCode: 'zero_rated' }] })];
};
if (scene === 'vat-review') {
  function VatReviewApp() {
    const [data, setData] = useState<any>(() => {
      const b = base(); b.documents = vatDocs(); b.vatFilings = [{ id: 'vf1', businessId: 'b1', from: '2026-10-01', to: '2026-10-31', filedAt: '2026-11-20T00:00:00Z' }];
      b.services = [{ id: 'x', name: 'Local mix', isTaxable: false, description: '', rate: 100, unit: 'Day', businessId: 'b1', isActive: true }];
      return b;
    });
    (window as any).__data = data;
    return <ServicesView data={data} onUpdateData={setData} />;
  }
  root.render(<VatReviewApp />);
}
if (scene === 'vat-filed-doc') {
  function VatFiledApp() {
    const [data, setData] = useState<any>(() => {
      const b = base(); b.documents = vatDocs(); b.vatFilings = [{ id: 'vf1', businessId: 'b1', from: '2026-10-01', to: '2026-10-31', filedAt: '2026-11-20T00:00:00Z' }];
      return b;
    });
    (window as any).__data = data;
    return <BillingView data={data} onUpdateData={setData} selectedDocId={null} onClearSelectedDocId={() => {}} {...({} as any)} />;
  }
  root.render(<VatFiledApp />);
}

if (scene === 'catalogue') {
  function CatalogueApp() {
    const [data, setData] = useState<any>(() => {
      const b = base(); b.documents = [];
      const mk = (id: string, name: string, extra: any = {}) => ({ id, name, description: '', rate: 100, unit: 'Day', businessId: 'b1', ...extra });
      b.services = [
        mk('s1', 'Sound day', { itemType: 'labor', category: 'Crew' }),
        mk('s2', 'Boom pole', { itemType: 'equipment_rental', category: 'Audio kit', serialNumber: 'SN-44' }),
        mk('s3', 'Radio mic kit', { itemType: 'equipment_rental', category: 'Audio kit' }),
        mk('s4', 'Cable', { itemType: 'parts', category: 'Audio kit' }),
        mk('s5', 'Old rate', { isActive: false, category: 'Crew' })
      ];
      // ?aud=1 adds a fixed-price package priced in AUD (the home currency stays FJD)
      if (new URLSearchParams(location.search).get('aud')) b.services.push(mk('pk1', 'PKG-DAY International', { kind: 'package', rate: 1000, currency: 'AUD', packagePricing: 'fixed', packageItems: [{ serviceId: 's1', quantity: 1 }], category: 'Packages' }));
      return b;
    });
    (window as any).__data = data;
    return <ServicesView data={data} onUpdateData={setData} />;
  }
  root.render(<CatalogueApp />);
}
