/**
 * Puts the AI's categories onto the rows the person ticked. The date, description and amount always stay
 * as typed or edited; only category, VAT and confidence are taken from the AI. If the AI didn't return
 * exactly one answer per row, nothing is returned (so nothing is imported rather than a different split).
 */
export interface StatementRow { date: string; description: string; amount: number; category?: string; vatAmount?: number; confidence?: number; [k: string]: any }

export function applyAiCategories<T extends StatementRow>(rows: T[], ai: any): T[] | null {
  if (!Array.isArray(ai) || ai.length !== rows.length) return null;
  return rows.map((row, i) => {
    const a = ai[i] || {};
    return {
      ...row,
      category: typeof a.category === 'string' && a.category.trim() ? a.category : row.category,
      vatAmount: typeof a.vatAmount === 'number' ? a.vatAmount : row.vatAmount,
      confidence: typeof a.confidence === 'number' ? a.confidence : row.confidence
    };
  });
}
