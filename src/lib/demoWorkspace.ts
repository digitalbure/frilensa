import { INITIAL_CRM_DATA } from '../data/mockData';
import type { Client, CRMData, CRMDocument, ExpenseRecord, ProductService, Transaction } from '../types';

// The demo workspace (server/demo.ts): a made-up Suva design studio with clients, a price list, quotes, invoices (paid,
// part-paid, sent and overdue), payments and expenses. Everything here is invented. Nothing comes from a real
// person or business, and no date is earlier than 2026. Dates are counted back from `today`, so the demo always
// looks current. Pure: the same `today` always gives the same workspace.

export const DEMO_BUSINESS_ID = 'demo-biz';
export const DEMO_NAME = 'Bula Creative Studio (demo)';
const VAT = 12.5;

const day = (today: string, back: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - back);
  const iso = d.toISOString().slice(0, 10);
  return iso < '2026-01-01' ? '2026-01-01' : iso;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

const CLIENTS: Client[] = [
  { id: 'demo-c1', name: 'Coral Coast Resort', contactPerson: 'Mere Tuilagi', email: 'accounts@coral-coast.example', phone: '+679 555 0101', address: 'Coral Coast, Viti Levu', currency: 'FJD' },
  { id: 'demo-c2', name: 'Suva Harbour Café', contactPerson: 'Ravi Prasad', email: 'hello@suva-harbour.example', phone: '+679 555 0102', address: 'Victoria Parade, Suva', currency: 'FJD' },
  { id: 'demo-c3', name: 'Pacific Kava Co.', contactPerson: 'Sala Vuki', email: 'office@pacific-kava.example', phone: '+679 555 0103', address: 'Labasa', currency: 'FJD' },
  { id: 'demo-c4', name: 'Island Fitness Club', contactPerson: 'Anita Singh', email: 'club@island-fitness.example', phone: '+679 555 0104', address: 'Nadi', currency: 'FJD' },
  { id: 'demo-c5', name: 'Tui Wedding Planners', contactPerson: 'Losana Ravu', email: 'team@tui-weddings.example', phone: '+679 555 0105', address: 'Denarau, Nadi', currency: 'FJD' },
  { id: 'demo-c6', name: 'Lau Schools Trust', contactPerson: 'Josefa Naidu', email: 'trust@lau-schools.example', phone: '+679 555 0106', address: 'Levuka', currency: 'FJD' }
];

const SERVICES: ProductService[] = [
  { id: 'demo-s1', name: 'Logo and brand kit', description: 'Logo, colours, fonts and a one-page guide', rate: 1800, unit: 'Project', category: 'Branding', itemType: 'service', businessId: DEMO_BUSINESS_ID, isTaxable: true, vatCode: 'standard' },
  { id: 'demo-s2', name: 'Website design (5 pages)', description: 'Design and build, mobile friendly', rate: 3500, unit: 'Project', category: 'Web', itemType: 'service', businessId: DEMO_BUSINESS_ID, isTaxable: true, vatCode: 'standard' },
  { id: 'demo-s3', name: 'Social media pack', description: 'Twelve posts with captions', rate: 650, unit: 'Pack', category: 'Social', itemType: 'service', businessId: DEMO_BUSINESS_ID, isTaxable: true, vatCode: 'standard' },
  { id: 'demo-s4', name: 'Photo shoot day', description: 'Half-day shoot and edited gallery', rate: 900, unit: 'Day', category: 'Photography', itemType: 'service', businessId: DEMO_BUSINESS_ID, isTaxable: true, vatCode: 'standard' },
  { id: 'demo-s5', name: 'Menu and print design', description: 'Menus, flyers and banners', rate: 450, unit: 'Item', category: 'Print', itemType: 'service', businessId: DEMO_BUSINESS_ID, isTaxable: true, vatCode: 'standard' },
  { id: 'demo-s6', name: 'Monthly social retainer', description: 'Planning, posting and a monthly report', rate: 480, unit: 'Month', category: 'Social', itemType: 'retainer', businessId: DEMO_BUSINESS_ID, isTaxable: true, vatCode: 'standard' }
];

interface Sale { n: number; type: 'invoice' | 'quote'; client: string; back: number; lines: [string, number, number][]; status: CRMDocument['status']; paidShare?: number }

// `back` is days before today; lines are [service id, quantity, rate].
const SALES: Sale[] = [
  { n: 1, type: 'invoice', client: 'demo-c1', back: 150, lines: [['demo-s2', 1, 3500]], status: 'paid', paidShare: 1 },
  { n: 2, type: 'invoice', client: 'demo-c2', back: 120, lines: [['demo-s5', 3, 450], ['demo-s1', 1, 1800]], status: 'paid', paidShare: 1 },
  { n: 3, type: 'invoice', client: 'demo-c3', back: 95, lines: [['demo-s4', 2, 900]], status: 'paid', paidShare: 1 },
  { n: 4, type: 'invoice', client: 'demo-c5', back: 80, lines: [['demo-s3', 2, 650], ['demo-s4', 1, 900]], status: 'paid', paidShare: 1 },
  { n: 5, type: 'invoice', client: 'demo-c4', back: 62, lines: [['demo-s6', 3, 480]], status: 'paid', paidShare: 1 },
  { n: 6, type: 'invoice', client: 'demo-c1', back: 48, lines: [['demo-s3', 1, 650], ['demo-s5', 2, 450]], status: 'paid', paidShare: 1 },
  { n: 7, type: 'invoice', client: 'demo-c6', back: 40, lines: [['demo-s1', 1, 1800], ['demo-s5', 2, 450]], status: 'partial', paidShare: 0.5 },
  { n: 8, type: 'invoice', client: 'demo-c2', back: 33, lines: [['demo-s6', 2, 480]], status: 'paid', paidShare: 1 },
  { n: 9, type: 'invoice', client: 'demo-c3', back: 45, lines: [['demo-s2', 1, 3500]], status: 'sent' },
  { n: 10, type: 'invoice', client: 'demo-c5', back: 20, lines: [['demo-s4', 2, 900], ['demo-s3', 1, 650]], status: 'sent' },
  { n: 11, type: 'invoice', client: 'demo-c4', back: 8, lines: [['demo-s6', 1, 480]], status: 'sent' },
  { n: 12, type: 'invoice', client: 'demo-c1', back: 4, lines: [['demo-s3', 2, 650]], status: 'draft' },
  { n: 1, type: 'quote', client: 'demo-c6', back: 14, lines: [['demo-s2', 1, 3500], ['demo-s1', 1, 1800]], status: 'sent' },
  { n: 2, type: 'quote', client: 'demo-c2', back: 27, lines: [['demo-s5', 6, 450]], status: 'accepted' },
  { n: 3, type: 'quote', client: 'demo-c4', back: 60, lines: [['demo-s1', 1, 1800]], status: 'declined' }
];

const EXPENSES: [back: number, vendor: string, description: string, amount: number, category: string, method: string][] = [
  [140, 'Vodafone Fiji', 'Internet, monthly', 189, 'Internet & Utilities', 'BSP Fiji'],
  [110, 'Vodafone Fiji', 'Internet, monthly', 189, 'Internet & Utilities', 'BSP Fiji'],
  [105, 'Adobe', 'Creative software subscription', 112.5, 'Software & SaaS', 'Credit Card'],
  [85, 'Vodafone Fiji', 'Internet, monthly', 189, 'Internet & Utilities', 'BSP Fiji'],
  [75, 'Suva Print House', 'Proofs and print tests', 135, 'Office Supplies', 'Cash'],
  [70, 'Tappoo', 'Colour calibration tool', 562.5, 'Equipment', 'BSP Fiji'],
  [55, 'Vodafone Fiji', 'Internet, monthly', 189, 'Internet & Utilities', 'BSP Fiji'],
  [50, 'Adobe', 'Creative software subscription', 112.5, 'Software & SaaS', 'Credit Card'],
  [42, 'Pacific Transport', 'Travel to Coral Coast shoot', 96, 'Travel & Transport', 'Cash'],
  [30, 'Vodafone Fiji', 'Internet, monthly', 189, 'Internet & Utilities', 'BSP Fiji'],
  [22, 'Harbour Café', 'Client meeting', 54, 'Meals & Entertainment', 'M-PAiSA'],
  [15, 'Adobe', 'Creative software subscription', 112.5, 'Software & SaaS', 'Credit Card']
];

export function buildDemoWorkspace(today: string): Partial<CRMData> & Record<string, unknown> {
  const documents: CRMDocument[] = [];
  const transactions: Transaction[] = [];
  const svc = new Map(SERVICES.map(s => [s.id, s]));

  for (const s of SALES) {
    const items = s.lines.map(([id, quantity, rate], i) => ({ id: `demo-${s.type}${s.n}-l${i + 1}`, itemId: id, name: svc.get(id)!.name, description: svc.get(id)!.description, quantity, rate, total: r2(quantity * rate), unit: svc.get(id)!.unit }));
    const subtotal = r2(items.reduce((a, l) => a + l.total, 0));
    const vatAmount = r2(subtotal * VAT / 100);
    const total = r2(subtotal + vatAmount);
    const issueDate = day(today, s.back);
    const doc: CRMDocument = {
      id: `demo-${s.type}${s.n}`, type: s.type, documentNumber: `${s.type === 'invoice' ? 'INV' : 'QT'}-${String(s.n).padStart(4, '0')}`,
      businessId: DEMO_BUSINESS_ID, clientId: s.client, currency: 'FJD', issueDate, dueDate: day(today, s.back - (s.type === 'invoice' ? 14 : 30)),
      items, subtotal, vatRate: VAT, vatAmount, vatCode: 'standard', total, status: s.status, notes: 'Demo data. Nothing here is real.'
    };
    if (s.type === 'invoice' && s.paidShare) {
      const amount = r2(total * s.paidShare);
      const date = day(today, Math.max(s.back - 10, 1));
      const txId = `demo-tx-${s.n}`;
      doc.payments = [{ id: `demo-pay-${s.n}`, date, amount, method: 'Bank Transfer', transactionId: txId, ledgered: true }];
      doc.amountPaid = amount; doc.balanceDue = r2(total - amount); doc.paymentDate = date; doc.paymentMethod = 'Bank Transfer';
      transactions.push({ id: txId, date, description: `Payment ${doc.documentNumber}`, amount, category: 'Consulting Revenue', status: 'reconciled', bankName: 'BSP Fiji', documentId: doc.id, paymentId: `demo-pay-${s.n}` });
    } else if (s.type === 'invoice') { doc.amountPaid = 0; doc.balanceDue = total; }
    if (s.type === 'quote' && s.status === 'declined') doc.declinedAt = day(today, s.back - 5);
    documents.push(doc);
  }

  const expenses: ExpenseRecord[] = EXPENSES.map(([back, vendor, description, amount, category, paymentMethod], i) => ({
    id: `demo-exp-${i + 1}`, date: day(today, back), vendor, description, amount, category, paymentMethod,
    vatAmount: r2(amount * VAT / (100 + VAT)), isTaxDeductible: true, isVatClaimable: true, businessId: DEMO_BUSINESS_ID, currency: 'FJD'
  }));

  return {
    ...INITIAL_CRM_DATA,
    demo: true,
    userProfile: { ...INITIAL_CRM_DATA.userProfile, name: 'Demo Owner', email: 'demo@example.com', emailVerified: true, tin: '', defaultCurrency: 'FJD', defaultVatRate: VAT, onboardingCompleted: true },
    businesses: [{
      id: DEMO_BUSINESS_ID, name: DEMO_NAME, tin: '', address: 'Suva, Fiji', email: 'studio@example.com', phone: '+679 555 0100', colorTheme: '#0f766e',
      invoicePrefix: 'INV-', quotePrefix: 'QT-', isPrimary: true, paymentTermsDays: 14, quoteValidDays: 30, category: 'Design studio',
      bankDetails: 'Demo Bank, Acc: 00000000 (not a real account)'
    } as any],
    activeBusinessId: DEMO_BUSINESS_ID,
    onboardingCompleted: true,
    clients: CLIENTS,
    services: SERVICES,
    documents,
    transactions,
    expenses,
    projects: []
  };
}
