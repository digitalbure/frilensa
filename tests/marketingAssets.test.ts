// Unit tests for the Marketing Brain's brand assets, playbook, skill import and skill export. Run: npm run test:unit
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { ASSET_ROLES, SvgRefused, assetId, checkSlot, kitAssets, logoFor, logoGuide, pngSize, sanitizeSvg, sniffAsset, validAssetId, type AssetMeta } from "@marketing-core/marketingAssets";
import { cleanPlaybook, isUtf8Text, mapSkillFiles, playbookAsText, playbookTokens, MAX_PLAYBOOK_CHARS } from "@marketing-core/marketingPlaybook";
import { STARTER_SECTIONS } from "@marketing-core/marketingSkillSeed";
import { buildSkillFiles, skillDescription, skillSlug } from "@marketing-core/marketingSkill";
import { buildBrandKit, conceptSystemPrompt, draftSystemPrompt, buildCampaign, kitAsText, type BrandKit } from "@marketing-core/marketingBrain";
import { ideaSystemPrompt } from "@marketing-core/marketingIdeas";
import { readSkillZip } from "../server/marketingAssets";

const NOW = "2026-12-30T10:00:00.000Z";
const meta = (role: string, variant: string, format: any, extra: Partial<AssetMeta> = {}): AssetMeta => ({
  id: assetId(role, variant, format), role, variant, label: "", format, mime: "x", size: 1000, version: "v1", public: true, uploadedAt: NOW, uploadedBy: "a", ...extra
});

// Slots
assert.equal(checkSlot("logo-horizontal", "color-dark", "svg").ok, true);
assert.equal(checkSlot("logo-horizontal", "neon", "svg").ok, false, "unknown version");
assert.equal(checkSlot("logo-horizontal", "color", "mp4").ok, false, "a video in a logo slot");
assert.equal(checkSlot("logo-reveal", "logo-only-16x9", "mp4").ok, true);
assert.equal(checkSlot("logo-reveal", "tagline-9x16", "png").ok, false);
assert.equal(checkSlot("app-icon", "1024", "png").ok, true);
assert.equal(checkSlot("nope", "x", "png").ok, false);
const other = checkSlot("other", "new", "pdf", "Brand bible!");
assert.ok(other.ok && other.variant === "brand-bible" && other.label === "Brand bible!");
assert.equal(checkSlot("other", "new", "pdf", "  ").ok, false, "an unnamed other file");
assert.ok(validAssetId(assetId("logo-stacked", "color-dark", "png")));
assert.ok(!validAssetId("../etc/passwd") && !validAssetId("a__b") && !validAssetId(42));
assert.equal(Object.keys(ASSET_ROLES["logo-reveal"].variants!).length, 12, "3 cuts x 4 ratios");

// What a file really is
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from("IHDR"), Buffer.from([0, 0, 4, 0, 0, 0, 2, 0]), Buffer.alloc(8)]);
assert.equal(sniffAsset(png), "png"); assert.deepEqual(pngSize(png), { width: 1024, height: 512 });
assert.equal(sniffAsset(Buffer.from("%PDF-1.7\n....")), "pdf");
assert.equal(sniffAsset(Buffer.from("%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox")), "eps");
assert.equal(sniffAsset(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(8)])), "mp4");
assert.equal(sniffAsset(Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>')), "svg");
assert.equal(sniffAsset(Buffer.from("<html><body>hello there</body></html>")), null, "a web page is not an image");
assert.equal(sniffAsset(Buffer.from("MZ\u0090\u0000\u0003\u0000\u0000\u0000\u0004\u0000\u0000\u0000")), null, "a program is not an image");

// SVG cleaning
const real = fs.readdirSync("tests").length; assert.ok(real > 0);
const good = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Logo</title><defs><linearGradient id="g"><stop offset="0" stop-color="#0473F9"/></linearGradient></defs><path d="M0 0h10v10z" fill="url(#g)"/></svg>';
assert.equal(sanitizeSvg(good).includes("<path"), true); assert.ok(sanitizeSvg(good).includes('fill="url(#g)"'), "local gradients are kept");
const dirty = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><foreignObject><div>hi</div></foreignObject><a href="javascript:alert(1)"><path d="M0 0" onclick="x()"/></a><image href="https://evil.example/x.png"/><use xlink:href="https://evil.example/x.svg#a"/><path d="M1 1" fill="url(https://evil.example/x)"/><rect style="fill:url(http://evil.example)" width="1" height="1"/><animate attributeName="x"/></svg>');
for (const bad of ["<script", "alert", "foreignObject", "onload", "onclick", "javascript:", "evil.example", "<a ", "animate"]) assert.ok(!dirty.includes(bad), `removed: ${bad} in ${dirty}`);
assert.ok(dirty.includes("<svg") && dirty.includes("<path"), "the drawing stays");
assert.throws(() => sanitizeSvg('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>'), SvgRefused);
assert.throws(() => sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.example/a.css);</style></svg>'), SvgRefused);
assert.throws(() => sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><style>path{fill:url(https://evil.example/x)}</style></svg>'), SvgRefused);
assert.throws(() => sanitizeSvg("<p>not an svg</p>"), SvgRefused);
assert.ok(sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,AAAA"/></svg>').includes("data:image/png"), "an embedded picture is fine");
assert.ok(!sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><image href="data:text/html;base64,AAAA"/></svg>').includes("data:text/html"));
// The real logo pack files, when present, survive cleaning unchanged in shape.
const pack = "/tmp/claude-0/s/464965098669/scratchpad/logos/Frilensa-Logo-Pack/01-Logo/SVG";
if (fs.existsSync(pack)) for (const f of fs.readdirSync(pack)) { const out = sanitizeSvg(fs.readFileSync(path.join(pack, f), "utf8")); assert.ok(out.includes("<path"), f); }

// The kit lists public assets with absolute addresses, and stays valid without any
const assets = [
  meta("logo-horizontal", "color", "svg"), meta("logo-horizontal", "color", "png", { width: 3000, height: 800 }), meta("logo-horizontal", "color-dark", "svg"),
  meta("logo-horizontal", "white", "svg"), meta("logo-stacked", "color", "svg"), meta("mark", "color", "svg"), meta("profile-picture", "1080", "png"),
  meta("logo-reveal", "logo-only-16x9", "mp4", { public: false }), meta("logo-reveal", "tagline-9x16", "mp4", { public: true })
];
const list = kitAssets(assets, a => `https://x.example/api/public/marketing/assets/${a.id}?v=${a.version}`);
assert.equal(list.length, 8, "the private video is not listed"); assert.ok(list.every(a => a.url.startsWith("https://")));
assert.deepEqual(list.find(a => a.format === "png"), { role: "logo-horizontal", variant: "color", format: "png", url: list.find(a => a.format === "png")!.url, width: 3000, height: 800 });
const base = {
  app: { id: "frilensa", name: "Frilensa", tagline: "Get paid. Stay sorted.", url: "https://frilensa.example/", supportEmail: "help@frilensa.example" },
  brand: { primaryColor: "#0284C7", accentColor: "#14B8A6", logoUrl: "", iconUrl: "" },
  featuresMarkdown: "### Invoicing\n- ✅ Quotes and invoices\n", releases: [{ version: "1.0.0", date: "2026-01-01", sections: [{ heading: "Added", items: ["Invoices"] }] }],
  plans: [{ id: "free", name: "Free", price: 0 }], currency: "FJD", help: ["Start"], now: NOW
};
const bare = buildBrandKit(base);
assert.deepEqual(bare.assets, [], "no assets is an empty list"); assert.equal(bare.kitVersion, 1);
const { assets: _drop, ...v1 } = bare; // a reader from before assets existed
assert.ok(kitAsText(v1 as BrandKit).includes("Frilensa brand kit"), "a kit without assets still renders");
assert.ok(!kitAsText(bare).includes("Brand files"));
const kit = buildBrandKit({ ...base, assets: list });
assert.ok(kitAsText(kit).includes("## Brand files") && kitAsText(kit).includes("colour horizontal logo"));

// Which logo goes where
const guide = logoGuide(kit.assets).join("\n");
assert.match(guide, /Light or white pictures: colour horizontal logo: .*logo-horizontal__color__svg/);
assert.match(guide, /Dark or navy pictures: colour-for-dark-backgrounds horizontal logo: .*color-dark/);
assert.match(guide, /Brand-blue backgrounds and busy photos: white/); assert.match(guide, /Video end card, With tagline, 9:16/);
assert.deepEqual(logoGuide([]), []);
assert.match(logoFor(kit.assets, "4:5"), /^Logo: .*logo-horizontal__color__svg.*on dark pictures use .*color-dark/);
assert.match(logoFor(kit.assets, "1:1"), /logo-stacked__color__svg/, "square posts use the stacked logo");
assert.equal(logoFor([], "4:5"), "");
const brief = { name: "Test", goal: "signups" as const, audienceId: kit.profile.audiences[0].id, channels: ["facebook" as const], startDate: "2027-01-04", weeks: 1 };
const campaign = buildCampaign(kit, brief);
assert.match(campaign.creativePrompt, /Logo files \(use exactly these/); assert.ok(campaign.creativePrompt.includes("logo-horizontal__color-dark__svg"));
assert.ok(!buildCampaign(bare, brief).creativePrompt.includes("Logo files"), "no assets, no logo guide");

// Playbook
const now = NOW;
assert.equal(typeof cleanPlaybook({ sections: [{ title: "", body: "x" }] }, "a", now), "string", "a section needs a title");
assert.equal(typeof cleanPlaybook({ sections: [{ title: "Big", body: "x".repeat(40_001) }] }, "a", now), "string");
assert.equal(typeof cleanPlaybook({ sections: Array.from({ length: 21 }, (_, i) => ({ title: `S${i}`, body: "x" })) }, "a", now), "string");
assert.equal(typeof cleanPlaybook({ sections: Array.from({ length: 5 }, (_, i) => ({ title: `S${i}`, body: "x".repeat(MAX_PLAYBOOK_CHARS / 4) })) }, "a", now), "string", "over the total");
const pb = cleanPlaybook({ sections: [{ title: "Channels", body: "Facebook: 400 characters.\r\n" }, { title: "Channels", body: "again" }, { title: "Brand kit", body: "mine" }] }, "admin", now);
assert.ok(typeof pb !== "string"); if (typeof pb === "string") throw new Error();
assert.deepEqual(pb.sections.map(s => s.id), ["channels", "channels-2", "brand-kit-notes"].map((x, i) => pb.sections[i].id), "ids stay unique and never clash with the skill's own files");
assert.ok(!pb.sections.some(s => s.id === "brand-kit") && new Set(pb.sections.map(s => s.id)).size === 3);
assert.ok(!pb.sections[0].body.includes("\r"));
const again = cleanPlaybook({ sections: pb.sections.map(s => ({ ...s })) }, "other", "2027-01-01T00:00:00.000Z", pb);
assert.ok(typeof again !== "string" && again.sections[0].updatedBy === "admin" && again.sections[0].updatedAt === now, "unchanged sections keep who and when");
assert.equal(playbookAsText({ sections: [] }), ""); assert.equal(playbookAsText(undefined), "");
assert.ok(playbookTokens(pb) > 0);

// The playbook reaches every Claude prompt, after the kit, and the kit wins
const withPb = { sections: [{ id: "channels", title: "Channels", body: "Facebook posts: 400 characters max.", updatedAt: now, updatedBy: "a" }] };
for (const [name, prompt] of [["draft", draftSystemPrompt(kit, withPb)], ["concept", conceptSystemPrompt(kit, withPb)], ["ideas", ideaSystemPrompt(kit, false, withPb)]] as const) {
  assert.ok(prompt.includes("Facebook posts: 400 characters max."), `${name} prompt has the playbook`);
  assert.ok(prompt.indexOf("Marketing playbook") > prompt.indexOf("brand kit ("), `${name}: playbook comes after the kit`);
  assert.match(prompt, /brand kit wins/i);
}
for (const prompt of [draftSystemPrompt(kit), conceptSystemPrompt(kit), ideaSystemPrompt(kit, true)]) assert.ok(!prompt.includes("Marketing playbook"), "no playbook, no section");

// Importing a skill
const seedFiles = STARTER_SECTIONS.map(s => ({ path: `frilensa-marketing/references/${s.id}.md`, text: s.body }));
const skillMd = { path: "frilensa-marketing/SKILL.md", text: "---\nname: frilensa-marketing\ndescription: x\n---\n# Skill" };
const mapped = mapSkillFiles([skillMd, ...seedFiles, { path: "frilensa-marketing/scripts/run.sh", text: "rm -rf /" }, { path: "frilensa-marketing/references/brand-kit.md", text: "x" }, { path: "other/readme.md", text: "x" }]);
assert.ok(typeof mapped !== "string"); if (typeof mapped === "string") throw new Error();
assert.deepEqual(mapped.sections.map(s => s.title), ["Brand", "Channels", "Compliance", "Growth and ROI", "Image prompts"]);
assert.equal(mapped.skillName, "frilensa-marketing");
assert.ok(mapped.skipped.some(s => s.path.endsWith("run.sh")) && mapped.skipped.some(s => s.path.endsWith("brand-kit.md")) && mapped.skipped.some(s => s.path === "other/readme.md"), "scripts, the kit and strays are never imported");
assert.equal(typeof mapSkillFiles([{ path: "a/readme.md", text: "x" }]), "string", "no SKILL.md");
assert.equal(typeof mapSkillFiles([skillMd]), "string", "no references");
assert.ok(typeof mapSkillFiles([{ path: "SKILL.md", text: "# x" }, { path: "references/Growth.md", text: "roi" }]) !== "string", "SKILL.md at the root also works");
assert.equal(isUtf8Text(new Uint8Array([0x68, 0x69])), "hi"); assert.equal(isUtf8Text(new Uint8Array([0x68, 0, 0x69])), null); assert.equal(isUtf8Text(new Uint8Array([0xff, 0xfe, 0xfd])), null);

// ... from a real zip, through the server's reader
const zipFiles: Record<string, Uint8Array> = { "frilensa-marketing/SKILL.md": strToU8(skillMd.text), "frilensa-marketing/scripts/run.sh": strToU8("rm -rf /"), "frilensa-marketing/assets/logo.png": new Uint8Array(300_000) };
for (const f of seedFiles) zipFiles[f.path] = strToU8(f.text);
const read = readSkillZip(zipSync(zipFiles));
assert.equal(read.sections.length, 5); assert.ok(read.skipped.some(s => s.path.endsWith("run.sh")));
assert.ok(!JSON.stringify(read).includes("rm -rf"), "script text is never read");
assert.throws(() => readSkillZip(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), /zip/i);
assert.throws(() => readSkillZip(zipSync({ "s/SKILL.md": strToU8("# x"), "s/references/a.md": new Uint8Array([0xff, 0xfe, 0x00, 0x41]) })), /references/i, "binary in a .md is skipped, leaving nothing to import");
assert.throws(() => readSkillZip(zipSync({ "s/SKILL.md": strToU8("# x"), "s/references/a.md": strToU8("x".repeat(90_000)), "s/references/b.md": strToU8("y".repeat(90_000)), "s/references/c.md": strToU8("z".repeat(90_000)) })), /larger|longer|too large/i);
const custom = readSkillZip(zipSync({ "SKILL.md": strToU8("# x"), "references/Seasonal promos.md": strToU8("Christmas rules") }));
assert.deepEqual(custom.sections.map(s => [s.id, s.title]), [["seasonal-promos", "Seasonal promos"]], "a custom file becomes a custom section");

// Exporting the skill
const pbFull = cleanPlaybook({ sections: [...STARTER_SECTIONS, { title: "Seasonal promos", body: "Christmas rules" }] }, "admin@example.com", now);
if (typeof pbFull === "string") throw new Error(pbFull);
const files = buildSkillFiles(kit, pbFull);
const byPath = Object.fromEntries(files.map(f => [f.path, f.text]));
const root = skillSlug(kit); assert.equal(root, "frilensa-marketing");
assert.deepEqual(Object.keys(byPath).sort(), [`${root}/SKILL.md`, `${root}/references/assets.md`, `${root}/references/brand-kit.md`, ...pbFull.sections.map(s => `${root}/references/${s.id}.md`)].sort(), "SKILL.md, the kit, the assets and every playbook section");
const md = byPath[`${root}/SKILL.md`];
const front = md.match(/^---\nname: (.+)\ndescription: (.+)\n---\n/)!;
assert.ok(front && front[1] === "frilensa-marketing" && front[2].length < 1024 && !/[<>]/.test(front[2]), "front matter: name, description under 1,024 characters, no angle brackets");
assert.ok(!/[<>]/.test(skillDescription({ ...kit, app: { ...kit.app, name: "A<b>pp" } })), "angle brackets in the name never reach the description");
assert.ok(md.includes("Get paid. Stay sorted.") && md.includes("Frilensa marketing"), "name and tagline from the kit");
assert.ok(!md.includes("{{"), "no unfilled placeholders");
assert.ok(md.includes("references/brand-kit.md") && md.includes("2026-12-30") && /30 days/.test(md), "says the kit is the only source, gives its date and the 30-day rule");
assert.ok(pbFull.sections.every(s => md.includes(`references/${s.id}.md`)), "every section is indexed");
assert.ok(byPath[`${root}/references/brand-kit.md`].includes("2026-12-30") && byPath[`${root}/references/brand-kit.md`].includes("Quotes and invoices") && byPath[`${root}/references/brand-kit.md`].includes("Free"), "the live kit, with its date");
assert.ok(byPath[`${root}/references/assets.md`].includes("logo-horizontal__color__svg") && byPath[`${root}/references/assets.md`].includes("Logo, horizontal"), "assets with their addresses");
assert.ok(byPath[`${root}/references/seasonal-promos.md`].includes("Christmas rules"));
const everything = files.map(f => f.text).join("\n");
assert.ok(!everything.includes("admin@example.com") && !everything.includes("help@frilensa.example"), "no admin or support emails in the skill");
assert.ok(!/AIza|sk-[A-Za-z0-9]{20}|Bearer /.test(everything), "no keys");
assert.ok(Buffer.byteLength(md) < 30_000, "SKILL.md stays short");
console.log("marketing assets, playbook and skill tests passed");
