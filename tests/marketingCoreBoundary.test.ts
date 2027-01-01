// The Marketing Brain's core must stay free of the host app: it may import only its own files, and nothing that needs a
// server, a browser or a database. Run: npm run test:unit
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const dir = "packages/marketing-core/src";
const files = fs.readdirSync(dir).filter(f => f.endsWith(".ts") || f.endsWith(".tsx"));
assert.ok(files.length >= 7, "the core files are there");
const BANNED = /^(firebase|firebase-admin|express|react|react-dom|@google-cloud|node:|fs$|path$|crypto$|http$|https$)/;
for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), "utf8");
  for (const m of src.matchAll(/(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const spec = m[1] || m[2];
    if (spec.startsWith(".")) {
      const target = path.normalize(path.join(dir, spec));
      assert.ok(target.startsWith(dir + path.sep) || target === dir, `${f} imports outside the core: ${spec}`);
      assert.ok(files.some(x => target === path.join(dir, x.replace(/\.tsx?$/, ""))), `${f} imports a missing core file: ${spec}`);
    } else assert.ok(!BANNED.test(spec) && !spec.startsWith("@/") && !spec.startsWith("@marketing-core"), `${f} imports ${spec}, which the core must not depend on`);
  }
}
console.log("marketing core boundary ok");
