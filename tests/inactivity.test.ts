import assert from 'node:assert/strict';
import { effectiveInactivityMinutes } from '../src/lib/inactivity';
assert.equal(effectiveInactivityMinutes(undefined), 60);
assert.equal(effectiveInactivityMinutes(5), 60, 'old 5-minute setting is replaced');
assert.equal(effectiveInactivityMinutes(15), 15);
assert.equal(effectiveInactivityMinutes(480), 480);
assert.equal(effectiveInactivityMinutes(0), 0, 'off stays off');
console.log('inactivity tests passed');
