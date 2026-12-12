import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkVersion } from '../scripts/check-version.mjs';

const cl = (un: string, top = '4.64.0') => `# Changelog\n\n## [Unreleased]\n${un}\n## [${top}] - 2026-12-12\n### Added\n- x\n\n## [4.63.0] - 2026-12-01\n- y\n`;
assert.deepEqual(checkVersion(cl(''), '4.64.0'), []);
assert.equal(checkVersion(cl(''), '4.63.0').length, 1, 'package.json behind the changelog');
assert.equal(checkVersion(cl('### Added\n- new thing\n'), '4.64.0').length, 0, 'unreleased is fine while developing');
assert.equal(checkVersion(cl('### Added\n- new thing\n'), '4.64.0', { forDeploy: true }).length, 1, 'but not for a deploy');
assert.deepEqual(checkVersion(cl(''), '4.64.0', { forDeploy: true }), []);
// The real files agree.
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
assert.deepEqual(checkVersion(readFileSync('CHANGELOG.md', 'utf8'), version), []);
console.log('version tests passed');
