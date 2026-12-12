// Mounts single screens with sample books for the Playwright tests (tests/ui/phase1.ui.mjs). Not part of the app build.
// The scene comes from ?scene=. The current books are exposed on window.__data so the test can see what was saved.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import BooksHealthCard from '../../src/components/BooksHealthCard';
import InvoicePaymentsModal from '../../src/components/InvoicePaymentsModal';
import LedgerEditModal from '../../src/components/LedgerEditModal';
import TypedDateInput from '../../src/components/TypedDateInput';
import BillingView from '../../src/components/BillingView';
import { rememberReturn, takeReturn, setPendingDialog, setOpenDialog } from '../../src/lib/returnTo';

const base = (): any => ({
  activeBusinessId: 'b1', clients: [{ id: 'c1', name: 'Big Pictures' }], projects: [], services: [], expenses: [], recurringInvoices: [],
  userProfile: { defaultCurrency: 'FJD', defaultVatRate: 12.5, name: 'Test', email: 't@example.com' }, businesses: [{ id: 'b1', name: 'Test biz', address: '1 Road', tin: '123' }],
  bankAccounts: [{ id: 'acct1', name: 'BSP', kind: 'bank', businessId: 'b1', openingBalance: 0 }], transactions: [],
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
} else if (scene === 'return') {
  (window as any).__returnTo = { rememberReturn, takeReturn, setOpenDialog };
  root.render(<p>return-to ready</p>);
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
