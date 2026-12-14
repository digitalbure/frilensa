// READ ONLY diagnostic: on a "Download everything" file, counts the writes one app load would send to Firestore
// (records that the load itself changes, plus the flat document copies), so heavy write sources can be found.
//   npx tsx scripts/diag-write-load.ts path/to/export.json
import fs from 'node:fs';
import { planListWrite } from '../src/lib/workspaceRecords';
import { normalizeWorkspace } from '../src/lib/normalizeWorkspace';
import { ensureShareTokens } from '../src/lib/documentLinks';
import { mergeCRMData } from '../src/lib/db';
import { SPLIT_LISTS } from '../src/lib/workspaceRecords';

const raw = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const ws = raw.workspace || raw;
const stored: Record<string, Map<string, string>> = {};
for (const list of SPLIT_LISTS) {
  const m = new Map<string, string>();
  const p = planListWrite(ws[list] || [], new Map(), 'all');
  for (const s of p.sets) m.set(s.docId, s.json);
  stored[list] = m;
}
const merged = mergeCRMData(ws, ws);
const loaded: any = ensureShareTokens(normalizeWorkspace(merged));
let total = 0;
for (const list of SPLIT_LISTS) {
  const p = planListWrite(loaded[list] || [], stored[list], 'all');
  total += p.sets.length + p.deletes.length;
  console.log(`${list.padEnd(16)} records ${(ws[list] || []).length}, rewritten by a plain load: ${p.sets.length}, deleted: ${p.deletes.length}`);
}
console.log(`\nDocuments mirrored to the flat copy on the first save of every page load: ${(loaded.documents || []).length}`);
console.log(`Writes from one page load (records changed by the load + head + flat copies): ${total + 1 + (loaded.documents || []).length}`);
