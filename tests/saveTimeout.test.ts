import assert from 'node:assert/strict';
import { withSaveTimeout, SaveTimeout } from '../src/lib/db';

(async () => {
  // A save that finishes in time passes its result through.
  assert.equal(await withSaveTimeout(Promise.resolve(7), 200), 7);
  // A save the database never answers (it keeps retrying a refused write) is reported, not waited on forever.
  const never = new Promise<number>(() => {});
  await assert.rejects(() => withSaveTimeout(never, 30), (e: any) => e instanceof SaveTimeout && e.code === 'save-timeout');
  // A real failure still comes through as it is.
  await assert.rejects(() => withSaveTimeout(Promise.reject(Object.assign(new Error('no'), { code: 'permission-denied' })), 200), (e: any) => e.code === 'permission-denied');
  console.log('saveTimeout ok');
})();
