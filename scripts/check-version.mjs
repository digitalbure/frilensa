// Checks the version label is honest: package.json (what the app and /api/health show) must equal the newest
// released heading in CHANGELOG.md, and for a deploy nothing may sit under [Unreleased], because changes that
// are not in a release would go live under the old number.
// Usage: node scripts/check-version.mjs [--for-deploy]
import { readFileSync } from 'node:fs';

export function checkVersion(changelog, version, { forDeploy = false } = {}) {
  const problems = [];
  const lines = changelog.split('\n');
  const heads = lines.map((l, i) => ({ m: l.match(/^## \[(.+?)\]/), i })).filter(h => h.m);
  const released = heads.find(h => h.m[1].toLowerCase() !== 'unreleased');
  if (!released) problems.push('CHANGELOG.md has no released version.');
  else if (released.m[1] !== version) problems.push(`package.json says ${version} but the newest release in CHANGELOG.md is ${released.m[1]}. Set them the same (npm version <major|minor|patch> --no-git-tag-version).`);
  if (forDeploy) {
    const un = heads.find(h => h.m[1].toLowerCase() === 'unreleased');
    if (un) {
      const next = heads.find(h => h.i > un.i);
      const body = lines.slice(un.i + 1, next ? next.i : lines.length).filter(l => /^\s*[-*]\s+\S/.test(l));
      if (body.length) problems.push(`${body.length} change${body.length === 1 ? ' is' : 's are'} still under [Unreleased]. Release them first so the live version number changes: move them under a new version, bump package.json, commit as "Release vX.Y.Z".`);
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
  const problems = checkVersion(readFileSync('CHANGELOG.md', 'utf8'), version, { forDeploy: process.argv.includes('--for-deploy') });
  if (problems.length) { console.error(problems.map(p => `- ${p}`).join('\n')); process.exit(1); }
  console.log(`Version ${version} matches CHANGELOG.md.`);
}
