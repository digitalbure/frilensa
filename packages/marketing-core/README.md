# marketing-core

The host-independent part of the Marketing Brain: the brand kit format, the campaign planner, feature curation and
relevance picking, plan and billing rules, idea cleaning, the playbook and skill export, and the checks that flag a
claim the kit can't back. Pure TypeScript: no Firebase, Express, React, network, storage or environment access (the
only clock read is a fallback for `generatedAt` when the caller gives no time), so it runs in a server, a browser or a test the same way.

It lives inside Frilensa for now and is imported as `@marketing-core/<file>` (alias in `tsconfig.json` and
`vite.config.ts`). It is meant to move to its own repository once a second platform uses it, so:

- Import only from files in this folder (`tests/marketingCoreBoundary.test.ts` enforces it).
- Anything that knows about Frilensa (its storage, routes, countries, screens) stays outside, in `server/marketing*.ts`
  and `src/components/Marketing*.tsx`. A platform plugs in by giving the kit its sources (`KitSources`), not by
  changing this code.

See `docs/MARKETING_BRAIN.md` ("The Marketing Brain as a module").
