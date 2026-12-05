import assert from 'node:assert/strict';
import { cleanRegions, cleanCountry, isOpenIn, regionMessage, DEFAULT_REGIONS } from '../src/lib/regions';

assert.deepEqual(cleanRegions(undefined).enabled, ['FJ']);
assert.deepEqual(cleanRegions({ enabled: [] }).enabled, ['FJ'], 'never empty');
assert.deepEqual(cleanRegions({ enabled: ['fj', 'WS', 'XX', 'ZZ', 'WS'] }).enabled, ['FJ', 'WS'], 'known countries only, no duplicates, "somewhere else" never opens');
assert.equal(cleanCountry('ws'), 'WS'); assert.equal(cleanCountry('<b>'), ''); assert.equal(cleanCountry(undefined), '');
assert.ok(isOpenIn(DEFAULT_REGIONS, 'FJ')); assert.ok(!isOpenIn(DEFAULT_REGIONS, 'WS'));
assert.match(regionMessage('WS').title, /Samoa/); assert.match(regionMessage('XX').body, /your region/);
console.log('regions tests passed');
