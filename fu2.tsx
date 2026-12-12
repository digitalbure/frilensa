import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './src/index.css';
import BooksHealthCard from './src/components/BooksHealthCard';
import LedgerReviewModal from './src/components/LedgerReviewModal';
import PaymentVatFixModal from './src/components/PaymentVatFixModal';
import OwnerAccountCard from './src/components/OwnerAccountCard';
import InvoicePaymentsModal from './src/components/InvoicePaymentsModal';
import ConfirmHost from './src/components/ConfirmHost';

const mk = (): any => ({
  activeBusinessId: 'b1', clients: [{ id: 'c1', name: 'Client One' }], projects: [], services: [],
  userProfile: { defaultCurrency: 'FJD', defaultVatRate: 12.5 }, businesses: [{ id: 'b1', name: 'SLEDIEN (fixture)', address: 'Suva', tin: '1' }],
  bankAccounts: [{ id: 'bank', businessId: 'b1', name: 'Business bank', kind: 'bank', openingBalance: 0, openingDate: '2026-01-01', matchWords: [], isDefault: true },
    { id: 'me', businessId: 'b1', name: 'Paid or received by Jone personally', kind: 'cash', openingBalance: 0, openingDate: '2026-01-01', matchWords: [], personal: true }],
  expenses: [{ id: 'e1', businessId: 'b1', vendor: 'Starlink', description: 'x', amount: 8000, date: '2026-03-01', category: 'Internet & Utilities', paymentMethod: 'Cash', accountId: 'me', isVatClaimable: false, isTaxDeductible: true },
    { id: 'e2', businessId: 'b1', vendor: 'Courts', description: 'y', amount: 713.68, date: '2026-04-01', category: 'Office Supplies', paymentMethod: 'Cash', accountId: 'me', isVatClaimable: false, isTaxDeductible: true }],
  documents: [
    { id: 'inv1009', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1009', issueDate: '2026-09-01', currency: 'FJD', items: [], total: 8437.5, vatAmount: 0, amountPaid: 8437.5, balanceDue: 0,
      payments: [{ id: 'p1', date: '2026-09-24', amount: 4218.75, method: 'Bank Transfer' }, { id: 'p2', date: '2026-10-06', amount: 4218.75, method: 'Bank Transfer' }] },
    { id: 'inv1006', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1006', issueDate: '2026-08-01', currency: 'FJD', items: [], total: 5600, vatAmount: 0, amountPaid: 5600, balanceDue: 0, payments: [{ id: 'q1', date: '2026-08-10', amount: 5600, transactionId: 'x1' }] },
    { id: 'ivv', type: 'invoice', status: 'paid', businessId: 'b1', clientId: 'c1', documentNumber: 'INV-2026-1010', issueDate: '2026-08-01', currency: 'FJD', items: [], total: 1125, vatAmount: 125, amountPaid: 1125, balanceDue: 0, payments: [] }],
  transactions: [
    { id: 't-sep', date: '2026-09-24', amount: 4218.75, category: 'Other Income', description: 'Client One transfer', documentId: 'inv1009', businessId: 'b1', clientId: 'c1', status: 'reconciled', confidence: 100 },
    { id: 't-oct', date: '2026-10-06', amount: 4218.75, category: 'Consulting Revenue', description: 'Transfer from Client One', businessId: 'b1', clientId: 'c1', status: 'reconciled', confidence: 100 },
    { id: 'x1', date: '2026-08-10', amount: 5791.78, category: 'Consulting Revenue', description: 'Payment', documentId: 'inv1006', businessId: 'b1', status: 'reconciled', confidence: 100 },
    { id: 'a', date: '2026-08-02', amount: 562.5, documentId: 'ivv', vatAmount: 125, category: 'Consulting Revenue', businessId: 'b1', description: 'half payment', status: 'reconciled', confidence: 100 },
    { id: 'b', date: '2026-08-09', amount: 562.5, documentId: 'ivv', vatAmount: 125, category: 'Consulting Revenue', businessId: 'b1', description: 'half payment', status: 'reconciled', confidence: 100 }],
});
function App() {
  const [d, setD] = useState<any>(mk());
  const v = new URLSearchParams(location.search).get('v');
  const close = () => {};
  return <div className="max-w-2xl mx-auto"><ConfirmHost />
    {v === 'health' && <BooksHealthCard data={d} today="2026-12-12" onUpdateData={setD} onNavigateToTab={() => {}} />}
    {v === 'review' && <LedgerReviewModal data={d} businessId="b1" onUpdateData={setD} onClose={close} />}
    {v === 'vat' && <PaymentVatFixModal data={d} onUpdateData={setD} onClose={close} />}
    {v === 'owner' && <OwnerAccountCard data={d} onUpdateData={setD} />}
    {v === 'pay' && <InvoicePaymentsModal data={d} docId="inv1009" onUpdateData={setD} onClose={close} />}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
