import type { Business, CRMData } from '../types';

// The smallest workspace that works: one business, the user's name and currency. Used when someone signs
// up while connecting an app (OAuth consent, e.g. "Connect billing" in Packer Tools). It's an ordinary
// workspace, the same shape the full onboarding makes, so moving to the full suite later needs nothing.

export interface StarterInput { name: string; businessName: string; email: string; currency: string; vatRegistered: boolean; vatRate: number }

export function starterWorkspace(base: CRMData, input: StarterInput, now = Date.now()): CRMData | string {
  const name = input.name.trim().slice(0, 120);
  const businessName = input.businessName.trim().slice(0, 140) || name;
  if (!name) return 'Enter your name.';
  if (!businessName) return 'Enter your business name.';
  const currency = /^[A-Z]{3}$/.test(input.currency) ? input.currency : 'FJD';
  const vatRate = input.vatRegistered ? Math.max(0, Math.min(50, Number(input.vatRate) || 0)) : 0;
  const id = `biz-${now}`;
  const business: Business = {
    id, name: businessName, tin: '', address: '', email: input.email.trim().toLowerCase(), phone: '',
    colorTheme: '#0f172a', logoType: 'text', logoText: businessName.slice(0, 3).toUpperCase(), headerStyle: 'modern', type: 'studio',
    docNumberMode: 'auto', invoicePrefix: 'INV', invoiceStartNumber: 1001, quotePrefix: 'QT', quoteStartNumber: 1001,
    receiptPrefix: 'REC', receiptStartNumber: 1001, isPrimary: true, ...(currency !== 'FJD' ? { currency } : {})
  } as Business;
  return {
    ...base,
    activeBusinessId: id,
    onboardingCompleted: true,
    userProfile: {
      ...base.userProfile, name, email: input.email.trim().toLowerCase(), tin: '', defaultCurrency: currency,
      defaultVatRate: vatRate, enableTax: input.vatRegistered, accountType: input.vatRegistered ? 'business' : 'free', onboardingCompleted: true
    },
    businesses: [business]
  };
}
