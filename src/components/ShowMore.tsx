import { PAGE_SIZE } from '../lib/paging';

/** "Showing 50 of 1,240 · Show 50 more" under a paged list. Renders nothing when everything is shown. */
export default function ShowMore({ shown, total, onMore, colSpan }: { shown: number; total: number; onMore: () => void; colSpan?: number }) {
  if (total <= shown) return null;
  const body = (
    <div className="flex items-center justify-center gap-3 py-3 text-sm text-slate-600">
      <span className="num">Showing {Math.min(shown, total).toLocaleString()} of {total.toLocaleString()}</span>
      <button type="button" onClick={onMore} className="h-9 px-3 rounded-lg border border-slate-300 text-slate-800 hover:bg-slate-50 font-medium cursor-pointer">Show {Math.min(PAGE_SIZE, total - shown)} more</button>
    </div>
  );
  return colSpan ? <tr><td colSpan={colSpan}>{body}</td></tr> : body;
}
