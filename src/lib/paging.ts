// Long lists show a page at a time so screens stay quick with thousands of records. Filters and searches run on the
// whole list first; only the rows drawn are limited, and the count says how many there are.
export const PAGE_SIZE = 50;
export function pageOf<T>(list: readonly T[], shown: number): T[] { return list.length <= shown ? (list as T[]) : list.slice(0, shown); }
