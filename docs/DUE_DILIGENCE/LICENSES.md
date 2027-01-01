# Dependency licences

Generated from `package-lock.json` (release 4.57.x): 616 packages, 599 of them shipped (not build-only). Regenerate before any sale: run `npx license-checker --production --summary` or repeat the scan described below.

## Summary (shipped packages)

| Licence | Packages |
| --- | --- |
| MIT | 440 |
| Apache-2.0 | 81 |
| ISC | 40 |
| BSD-3-Clause | 16 |
| MPL-2.0 | 12 |
| BSD-2-Clause | 3 |
| CC-BY-4.0 | 1 |
| (MPL-2.0 OR Apache-2.0) | 1 |
| Unlicense | 1 |
| (MIT AND Zlib) | 1 |
| MIT OR SEE LICENSE IN FEEL-FREE.md | 1 |
| 0BSD | 1 |
| MIT AND ISC | 1 |

**No GPL, AGPL, LGPL or SSPL package, and no package without a licence.** The licences are permissive (MIT, Apache-2.0, ISC, BSD, 0BSD, Unlicense) apart from the notes below.

## Notes a reviewer may ask about

- **MPL-2.0: `lightningcss` (and its per-platform binaries), via Tailwind.** A build tool. MPL is file-level: it only applies to modified copies of those files, and we do not modify them or ship them to users.
- **MPL-2.0 OR Apache-2.0: `dompurify`** (optional, via `jspdf`). We use it under Apache-2.0.
- **CC-BY-4.0: `caniuse-lite`.** Browser-support data used by the build; attribution only, not shipped to users.
- **`rgbcolor` ("MIT OR SEE LICENSE IN FEEL-FREE.md")**, optional, via `jspdf`. Permissive; the alternative text is a "feel free" grant.
- **`pako` (MIT AND Zlib)** and **`fast-sha256` (Unlicense)**, **`tslib` (0BSD)**: permissive.
- Fonts come from Google Fonts at runtime (SIL OFL / Apache) and are not bundled. The logo and marks are the owner's.

## How to repeat the scan

`node` over `package-lock.json`: for each entry read `license` from `node_modules/<pkg>/package.json`, group, and look at anything not MIT, Apache-2.0, ISC or BSD. A new dependency with a copyleft or unknown licence needs a decision before it is merged.

## Frilensa's own licence

The code is proprietary and not published under an open-source licence (`package.json` is `private`). Who owns it is in [OWNER_CHECKLIST.md](OWNER_CHECKLIST.md).

## Added after the list was generated

- `fflate` 0.8.3 (MIT), now a direct dependency: reads the skill zip an admin imports and builds the marketing skill download (`server/marketingAssets.ts`). It was already shipped as a dependency of `jspdf`.
