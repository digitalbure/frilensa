import type { CRMData, CRMDocument, ExpenseRecord, Transaction } from '../types';

// Undo for deletes. Each helper puts back exactly what the delete removed, on top of the latest data, so changes made
// in the meantime are kept. The deletion markers (see removeBusiness.withDeletionMarkers) clear themselves when the
// records are back.

/** Puts a deleted document back, and re-links the expenses that had been billed on it. */
export function restoreDocument(current: CRMData, doc: CRMDocument, before: CRMData): CRMData {
  if (current.documents.some(d => d.id === doc.id)) return current;
  const wasBilled = new Set((before.expenses || []).filter(e => e.billedDocumentId === doc.id).map(e => e.id));
  return {
    ...current,
    documents: [doc, ...current.documents],
    expenses: (current.expenses || []).map(e => wasBilled.has(e.id) ? { ...e, billedDocumentId: doc.id } : e)
  };
}

/** Puts a deleted expense or bill back with the ledger lines that went with it. */
export function restoreExpense(current: CRMData, expense: ExpenseRecord, transactions: Transaction[]): CRMData {
  const haveExpense = (current.expenses || []).some(e => e.id === expense.id);
  const haveTx = new Set((current.transactions || []).map(t => t.id));
  return {
    ...current,
    expenses: haveExpense ? current.expenses : [expense, ...(current.expenses || [])],
    transactions: [...transactions.filter(t => !haveTx.has(t.id)), ...(current.transactions || [])]
  };
}

/** A short name for a document in messages: "invoice INV-1 (FJD 1,125.00)". */
export function describeDocument(d: CRMDocument, fallbackCurrency = 'FJD'): string {
  const amount = (Number(d.total) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${d.type.replace('_', ' ')} ${d.documentNumber} (${d.currency || fallbackCurrency} ${amount})`;
}

/** A short name for an expense: "Hardware, FJD 1,125.00". */
export function describeExpense(e: ExpenseRecord, currency = 'FJD'): string {
  const amount = Math.abs(Number(e.amount) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${e.vendor || e.description || 'Expense'} (${currency} ${amount})`;
}
