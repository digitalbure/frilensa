# Marketing Brain

A module any of our apps (Frilensa, Packer Tools, …) can carry, so its admins can plan social media
campaigns and get on-brand prompts for Claude and for image and video tools (Higgsfield, Adobe Express,
Canva). Stage 1 (this) plans and writes prompts; it never posts anything. A person reviews and publishes
every post.

In Frilensa: **Admin → Marketing** (`src/components/AdminMarketingView.tsx`), logic in
`src/lib/marketingBrain.ts`, server in `server/marketing.ts`.

## The rule that makes it work

The app's knowledge is **assembled from the app itself every time**, never written by hand, so it can't go
stale. Each app reads its own sources of truth:

| Kit part | Frilensa reads it from |
| --- | --- |
| `app`, `brand` | Admin → Branding (name, tagline, colours, logo, support email) |
| `features` | `docs/FEATURES.md`, **done (✅) items only**, under their headings |
| `releases` | `CHANGELOG.md`, the last six releases |
| `plans` | `platform/config` plans, prices and limits |
| `help` | Help article titles |
| `proof` | Platform totals counted by the database, rounded down ("1,200+"), left out under 100. Never anything about a person or business |
| `profile` | The only hand-written part: voice, audiences, words to use and avoid, hashtags, visual style, extra rules (Admin → Marketing → Brand kit, stored in `platform/marketing`) |
| `rules` | Built-in claim rules plus the profile's extra rules |
| `assets` | The public brand files an admin stored (Admin → Marketing → Brand kit → Assets), with absolute addresses |

## The brand kit format (version 1)

Every app that carries the module returns this shape from an **admin-only** route (Frilensa:
`GET /api/admin/marketing/kit`). Keep the field names identical so prompts and tools work across apps.

```ts
interface BrandKit {
  kitVersion: 1;
  generatedAt: string;                       // ISO time
  app: { id: string; name: string; tagline: string; url: string; supportEmail: string };
  brand: { primaryColor: string; accentColor: string; logoUrl: string; iconUrl: string }; // absolute URLs
  profile: {
    voice: string;
    audiences: { id: string; name: string; who: string; pain: string; promise: string }[];
    wordsToUse: string[]; wordsToAvoid: string[]; hashtags: string[];
    visualStyle: string; languageNotes: string; extraRules: string[];
  };
  features: { area: string; items: string[] }[];       // promoted features only, in customer wording
  featureIndex?: { id: string; area: string; text: string; audiences?: string[]; tags?: string[]; minPlan?: string; core?: number }[]; // optional: the same features with ids (same order)
  billing?: { paidPlansOn: boolean };                  // optional: missing means "no restriction"; false means do not advertise paid plans
  releases: { version: string; date: string; highlights: string[] }[];
  plans: { id: string; name: string; price: number; currency: string; description: string; highlights: string[]; limits?: Record<string, number>; features?: Record<string, boolean> }[];
  help: string[];
  proof: { label: string; value: string }[];           // e.g. { label: "businesses using it", value: "1,200+" }
  rules: string[];
  assets?: { role: string; variant: string; format: string; url: string; width?: number; height?: number }[]; // optional; absolute URLs; [] or missing is fine
}
```

`assets`, `featureIndex`, `billing` and the plans' `limits` and `features` were added without changing `kitVersion` (still 1): readers that don't know them ignore them, and an older kit without them still works (no feature ids: ids are worked out from the text; no `billing`: nothing is restricted). An app with no brand files returns an empty list (or leaves `assets` out).

## The Marketing Brain as a module (4.99.1)

The host-independent part lives in `packages/marketing-core/src` (kit format and builder, campaign planner, feature curation and relevance picking, plan and billing rules, ideas cleaning, playbook and skill export, the concept, draft and idea checks, brand-file roles). It is imported as `@marketing-core/<file>` (alias in `tsconfig.json`, `vite.config.ts`; esbuild and tsx read the tsconfig). It has no Firebase, Express, React, storage or network access, and `tests/marketingCoreBoundary.test.ts` fails if a core file imports anything outside the folder or a server or browser library. Everything that knows about Frilensa stays outside it: storage and routes (`server/marketing*.ts`), the posting schedule (`src/lib/marketingSchedule.ts`, which needs the country pack), and the screens (`src/components/Marketing*.tsx`). A platform plugs in by giving `buildBrandKit` its sources (`KitSources`: branding, feature list, releases, plans and billing state, help, proof totals), not by changing the core. The folder moves to its own repository once a second platform uses it; nothing else in Frilensa needs to change when it does (only the alias target).

## Pictures (4.107.0)
`packages/marketing-core/src/marketingImages.ts` holds the rules; `server/marketingImages.ts` makes, keeps and lists the pictures. Admin → Marketing → a campaign → **Pictures**: a "Make a picture" button per post.
- **Made from the post's own brief.** The prompt is the post's picture brief (after any edit under Concept) with links and "headline text" lines removed, then fixed rules: no words, letters, numbers, logos, watermarks or readable screens; no recognisable real people or children; no other brands; a calm corner for the logo. A person adds the logo and headline afterwards. The ratio follows the channel's format (for example 4:5 for a Facebook feed image).
- **Through the same controls as writing.** A picture runs `assertAiBudget()` then `gate("image")`: Gemini must be switched on in Marketing → AI (it is off until then) and the estimate (about US$0.045) must fit the per-job and monthly limits. It is metered as `marketing_images` with its own price row (`flash-image`, priced by output tokens), and the audit holds names and numbers only.
- **Kept private, decided by a person.** Files are in the files bucket under `marketing/images/`, served only to admins (type checked by its first bytes, served `nosniff`). Each is a draft until approved or marked not used; up to 4 per post that are not rejected. Approving posts nothing: pictures are not yet attached to scheduled posts. Download them and add the logo and headline.
- **On a scheduled post (4.108.0).** When scheduling an approved Facebook post, a person can choose one of that post's approved pictures instead of typing a picture address (not both). The server checks the picture belongs to that post and is approved, and remembers when it was approved. At send time the picture must still be approved exactly as it was: marking it not used, approving it again, or deleting it holds the post with the reason, like an edited post. The file is read from the private bucket and uploaded to Facebook as the photo itself (`/photos`, with the caption), so no public address is needed.
- **Logo copy (4.110.0, saved 4.111.0).** "+ Logo" on a picture draws one of the brand's public PNG logos (`logoPlacement`: 16% of the width, 4% margin, fully inside the picture, any of four corners) onto a copy in the browser and sends it to `POST /images/:id/with-logo` (admin-only, rate limited, PNG only by its first bytes, 10 MB). It becomes a new draft of the same post (`provider: "logo"`, `fromId`), counts toward the four pictures per post, calls no AI and costs nothing, and is approved and scheduled like any picture; the original is unchanged.
- **Not yet:** other image providers (Higgsfield), and video.
- Config: `GEMINI_IMAGE_MODEL` (default `gemini-2.5-flash-image`); uses the Gemini key already on the server.

## OpenAI pictures (4.112.0)
`makeOpenAiPicture` in `server/marketingImages.ts` calls `POST {OPENAI_BASE_URL}/images/generations` with the post's prompt, `size` from `openAiSizeFor(aspect)` (core; every size obeys the model's rules, tested), `quality: medium`, `complexity: medium`, PNG, `n: 1`; the reply is base64 only and is checked with `sniffImage` like any picture. Metered as `marketing_images` from the usage block (`fromOpenAiUsage`; price rows `flare` and `sunburst` in `src/lib/aiCost.ts`). The route tries the planned provider then the others in the plan. Built-in ids: text `gpt-6.1-terra`, picture `gpt-image-2.6-flare` (both editable in Marketing → AI). Photorealistic AI pictures on an organic Facebook post need Meta's AI disclosure (Meta's transparency page, updated 2 December 2026); there is no `/photos` parameter for it, so it goes in the caption.

## Writing providers (4.109.0)
`server/marketingText.ts` (`generateText`) writes drafts and concept suggestions through `gate("text")`: it tries the planned provider, then the fallbacks, auditing each attempt. Claude uses its schema output; a ChatGPT-style provider (`openai`, any OpenAI-compatible `/chat/completions`, `OPENAI_API_KEY`, optional `OPENAI_BASE_URL`) is asked for one JSON object matching the schema, and the reply goes through the same `cleanDraft` / `cleanConceptEdit` / `checkDraft` code. A provider's model id and cost per job are settings (`platform/marketing_ai.providers.{id}.models|costMicro`, cleaned by `cleanProviderSettings`, merged over the built-in entry by `effectiveSpecs`), so a new model needs no release; `openai` has no built-in model and can't be used until one is entered. A callable provider is healthy only with its key on the server AND a price row for every model it would use (Admin → AI usage → prices, matched by part of the model id, e.g. `astra`), so its spend is always metered. Idea suggestions stay Claude-only (`gate("text", 1, { only: "claude" })`) because they use its web search.

## The AI orchestrator (4.105.0, logic only)
`packages/marketing-core/src/marketingOrchestrator.ts` decides which provider makes which kind of thing (writing, images, voice, video) and what it may cost; it never calls a provider itself. The host supplies the call (for Frilensa that will be `metered()` in `server/aiMeter.ts`, so keys, budgets and per-person allowances stay where they are).
- A provider is used only if switched on, healthy, and able to make that kind (it needs a model and a unit cost for it). Providers are plain entries (`ProviderSpec`: id, kinds, model per kind, cost per unit), so adding ChatGPT, Gemini, ElevenLabs, Higgsfield or Seedance is a config entry plus a host call, not a change to the logic.
- Every job is priced first. A job over the per-job limit, or one that would pass the monthly limit, is refused before anything is called. Costs are in micro-dollars.
- If a call fails the next switched-on provider of the same kind is tried, never one that would break a limit. The audit trail holds names and numbers only (kind, provider, model, estimate, outcome), never the prompt or the result.
- It makes drafts only. Nothing here can publish; a person still approves every post.
**Wired into Frilensa (4.106.0):** `server/marketingAi.ts` holds the provider list (Claude is the only one with a call; ChatGPT, Gemini, ElevenLabs, Higgsfield and Seedance are listed as "not connected yet" and can't be switched on), the switches and limits (`platform/marketing_ai`; defaults: Claude on, US$2 per job, US$50 per month) and the record of jobs (`marketing_ai_audit`: kind, provider, model, estimate, outcome, a short note such as "drafts", never the prompt, the result or a person's email). Draft writing, concept improvement and idea suggestions call `gate("text")` after the AI budget check and before Claude; a refused job (provider off, over the per-job limit, over the month) never reaches Claude. The month's spend is the estimated cost of the marketing features in the AI usage totals (`ai_meter`). These limits sit next to, not instead of, the platform AI budget. Marketing → AI shows it all. Next: add one provider at a time by giving it a host call and a cost, starting with images.

## The host contract (4.103.0)
The Brain works with whatever platform it is plugged into through one small contract, `packages/marketing-core/src/marketingHost.ts`: a **kit** (what is true about the product), **results** (what a campaign brought in, counts by channel only), a **store** (get, list, put, remove for campaigns, folders, drafts, ideas and schedule) and **channels** (which are connected, and send). `hostProblems()` and `kitProblems()` check an implementation's shape and that a kit holds no stray email addresses; `memoryStore()` is a store for tests and a second platform's first day. Frilensa's implementation is `server/marketingHost.ts` (`frilensaHost`); it sends nothing itself, because posts go out only through the approved schedule. The screens and routes still call Frilensa's code directly; moving them onto the contract happens when the module gets its own repository.

## Organising campaigns (4.102.0)
Admin → Marketing → Campaigns keeps campaigns in folders (`marketing_folders`, one level of sub-folders), with a working status (idea, planned, in progress, live, done), up to 8 tags, and reversible archiving. The logic that decides what a folder, tag or filter means is `packages/marketing-core/src/marketingOrganise.ts` (host-independent, tested in `tests/marketingOrganise.test.ts`); storage and routes are `server/marketingOrganise.ts`, the screen is `src/components/MarketingCampaigns.tsx`.
- Search matches the name, notes, offer, focus, goal, channels, tags and folder path. Filters: folder (with its sub-folders), status, channel, tag, archived.
- Archiving hides a campaign from the main list and is refused while any post is still scheduled, paused or held (cancel or send it first). Restoring puts it back. Deleting a campaign stays a separate, confirmed action.
- "Use as template" (duplicate) makes a new campaign from an old plan: same audience, channels, length, features and notes, a new start date and name, status Planned, the same folder and tags. Copy, edits and schedule start fresh.
- Bulk changes (up to 50): move, status, add a tag, archive, restore. Each campaign is reported, so one that can't change doesn't stop the others. Bulk never deletes.
- Nothing here changes a plan, its copy, its approval or its schedule.

## Marketable features (4.99.0)

`docs/FEATURES.md` stays the source of what exists. The brand kit carries only **promoted** features, in customer wording; the list an admin reviews (including held-back items) is served by `GET /api/admin/marketing/features` and is never in the kit, a prompt or a skill.

- **Choices** are kept in `platform/marketing`, field `features` (`reviews` by feature id with the text the choice was made on, `core` order, `seen` ids, `reviewedAt`). `PUT /features` replaces the whole map (`mergeFields`); `PUT /profile` merges and leaves it alone. Customer wording may not contain developer wording (file paths, env vars like `RESEND_API_KEY`, `/api` routes, `firestore`, `Admin →`).
- **Defaults** for a feature nobody has reviewed (`classifyFeature`, judged on the raw line): held back when under the Platform or Settings areas, when the line has developer wording, or when it is about sign-in methods, security controls (auto-logout, sign-up control, invite codes), Admin, API keys, OAuth or MCP. Everything else is promoted. A small seed list (`SEEDS` in `src/lib/marketingFeatures.ts`) gives customer wording to customer features the rule would hold back (Pay now, expense capture, email to clients, rate card, booking page, backups and download-everything) and holds back two notices. A review always wins over a default.
- **Ids** are a hash of the heading and the words. When a line is reworded the choice follows it (same heading, mostly the same words, one to one) and the feature keeps its stored id, so campaigns that chose it still find it. Choices whose feature is gone are shown as no longer matching and dropped on the next save. Saving records every current feature, so features added later show as new.
- **Plans**: each feature's smallest plan is the admin's `minPlan`, else worked out from the live plan flags and limits (the workspace switcher needs a plan with more than one business; the client portal, recurring invoices, bank reconciliation and so on need their plan flag).

## Picking features for a campaign

Posts are numbered first (by date and channel) and then given features, so post numbers never depend on features. The brief's optional `features` (ids of promoted features, "Features to show") restricts the pool; unknown ids are refused when a campaign is saved or changed but ignored when one is opened. Without it, promoted features are ranked (`relevance`): words shared with the campaign name, focus, notes (minus an idea's "Check" and "Source" lines), offer, the audience's `audiences` match, and tags the campaign's words point at. Each angle likes tags (Made for here: local, payments, tax; See it work: receipts, payments, clients, reports, tax; Quick how-to: setup, receipts, reports). Ties go to core features, then FEATURES.md order. A feature isn't repeated until the set that fits is used, and never twice on one day. Goal `feature` and `release` keep their behaviour; a release's feature field skips highlights with developer or admin wording (falling back to the tagline). The ask names a plan (`plan` on the post): while `billing.paidPlansOn` is false it is the free plan and only features that plan includes; otherwise the smallest plan that includes the feature. Rebuilding a saved campaign re-picks features each time it opens; hand edits to a concept win. Drafts record the feature they were written for (`feature`); when it no longer matches, or a draft never recorded one, the post shows "Copy out of date" (`draftNeedsRewrite`).

For Packer Tools: the existing `get_marketing_messaging_kit` MCP tool is the natural place to return this
shape (admin only), built from its own branding, feature list, changelog and plans.

## Brand assets, playbook and the downloadable skill (4.96.0)

`server/marketingAssets.ts`, `src/lib/marketingAssets.ts`, `src/lib/marketingPlaybook.ts`, `src/lib/marketingSkill.ts`, Admin → Marketing → Brand kit → **Assets** and **Playbook**, and **Download skill**. All admin-only.

- **Assets.** Labelled slots: horizontal and stacked logo (colour, colour for dark backgrounds, white, navy), mark (colour, white, navy), wordmark (navy, white), app icon (1024), profile picture (1080), logo reveal videos (cut × ratio, 12 slots) and up to 20 free "other" files with a label. A slot holds one file per format (SVG, PNG, PDF, EPS; MP4 for videos). Logos up to 10 MB, videos 25 MB (Cloud Run's request limit is 32 MB). The server checks what a file really is by its bytes, not its name, and cleans every SVG (`sanitizeSvg`: scripts, event handlers, `foreignObject`, outside addresses and entities are removed; what can't be made safe is refused). Files are in `FILES_BUCKET` under `marketing/brand/<id>/<version>.<format>`; records are the server-only `platform/marketing_assets` document. Routes: `GET /api/admin/marketing/assets`, `PUT /assets/:role/:variant/:format` (raw body; for "other", variant `new` and `?label=`), `PATCH /assets/:id` (`{ public }`), `DELETE /assets/:id`, `GET /assets/:id/file`. Each checks sign-in and the admin before reading the body.
- **Public or not.** Logos, icon and profile picture are public brand assets (like `/api/public/branding/logo`): `GET /api/public/marketing/assets/:id?v=<version>`, immutable cache when the version matches, `nosniff` and a sandbox CSP. Reveal videos and "other" files are admin-only until marked public. The kit's `assets` lists public files only. The app's own logo, wordmark and icon stay in Admin → Branding (shown read-only in Assets, one copy only).
- **Using them.** The creative prompt and the kit text carry a logo guide (colour logo on light pictures, colour-for-dark on dark, white on brand blue, mark for small corners, reveal videos for end cards), and "Copy approved posts" adds the logo file for each post.
- **Playbook.** Named Markdown sections (starter: Brand, Channels, Compliance, Growth and ROI, Image prompts; any custom ones) in `platform/marketing` (`playbook`), the last three versions in `platform/marketing_playbook_history`, restorable. Up to 20 sections, 150,000 characters in all. **Import skill** reads a skill zip (`SKILL.md` and `references/*.md|txt` only, UTF-8 text, at most 400 KB zipped and 200 KB of text, never runs anything), shows which sections it maps to and saves only when the admin confirms. The playbook is added to the cached system prompt after the brand kit for drafts, ideas and "Improve with Claude", with the rule that the kit wins on features, plans, prices and proof. Only length limits stay machine-checked (`checkDraft`); the rest is guidance. Its size is shown in the tab as an estimated token count; it adds to the cached prompt, so keep it short.
- **Download skill.** `GET /api/admin/marketing/skill.zip` builds a zip on demand: `frilensa-marketing/SKILL.md` (from the seed skill with the name, tagline and web address from the kit, saying `references/brand-kit.md` is the only source of facts, with its date, and to ask for a fresh download after 30 days), `references/brand-kit.md` (the live kit), `references/assets.md` (public files and addresses) and one file per playbook section. Front matter is `name: frilensa-marketing` and a description under 1,024 characters with no angle brackets. No user data, keys or admin emails go in it.

## Campaigns

A brief (`name`, `goal`: signups | launch | feature | release | seasonal, `audienceId`, `channels`:
facebook | instagram | tiktok | linkedin | x, `startDate`, `weeks` 1–12, and `focus`, `releaseVersion`,
`offer`, `notes` where they apply) becomes:

- a **posting plan**: each channel's usual number of posts a week, spread over the weeks, cycling six angles (features are picked by fit, see "Picking features for a campaign")
  (the problem, see it work, quick how-to, made for here, proof, the ask), each with a format and ratio
  (9:16 for reels and TikTok);
- a **copy prompt** for Claude: audience, voice, words, hashtags, the rules, and every post to write, with the
  brand kit appended;
- a **creative prompt** for Claude with design or video tools: one visual brief per post with the brand
  colours, logo, style and format;
- **campaign links** per channel: `?utm_source=<channel>&utm_medium=social&utm_campaign=<slug>`.

The slug is `<name>-<yymmdd of the start>`. Saved campaigns are rebuilt from their brief with today's kit when
opened, so prompts always reflect the current app.

### Editing a campaign and its post ideas (4.56.0)

- **Details** (`PATCH /campaigns/:slug`): name, audience, feature or version, offer and notes. A rename keeps the
  campaign's slug, so links and sign-up credit never change. The start date, channels and length decide the posts,
  their numbers and the links, so they cannot be edited: plan a new campaign for those.
- **Post ideas** (`PUT /campaigns/:slug/concepts/:n`): per post, the date, idea (angle), notes, feature, picture or
  video brief and video idea. Edits are kept by post number (`marketing_campaigns.concepts`) and applied on top of the
  rebuilt plan, so the copy and creative prompts follow them. If the picture brief wasn't written by hand it is rebuilt
  from the edited idea. `{ reset: true }` puts a post back to the plan. Edited ideas are checked in code
  (`checkConcept`: avoided words, claims, numbers not in the kit) and only warn.
- **Improve with Claude** (`POST /campaigns/:slug/concepts/:n/enhance`, feature `marketing_concepts`): Claude returns a better
  idea, feature and briefs (structured output, brand kit in the cached system prompt, an optional note from the
  admin). It is a suggestion: nothing is saved until the admin presses "Use this", then Save. No one's data is sent.
- Concept edits never change what was written or approved: a post's copy, its approval and its schedule stay as they are,
  and the editor tells the admin when a post's copy is older than its idea so they can rewrite it.

## Counting results

The app remembers `utm_campaign` and `utm_source` on the first visit (30 days, first link wins) and sends them
when the account registers. Frilensa stores them on `account_access/{uid}` (`campaign`, `campaignSource`, a
slug only) and counts sign-ups per campaign and channel with database count queries.

## Rules built into every prompt

- Only claim features in the kit; only real prices and plans; no "free" or discounts unless the kit or an
  approved offer says so.
- Never invent customers, testimonials, reviews, ratings or statistics; proof points only as given.
- Never claim approval or endorsement by a government body or bank (FRCS included) unless true.
- No one's real name, face, business or data without permission.
- Follow each platform's ad rules and Fiji's fair-trading rules.
- A person approves every post before it's published.

## Stage 2: drafts written by Claude, approved by a person

On a saved campaign, **Draft the posts** asks Claude to write each planned post (server-side; the API key
never reaches the browser):

- `POST /api/admin/marketing/campaigns/{slug}/drafts` writes the next batch of up to 20 posts without a draft
  (the app repeats it until all are written, showing progress), or `{ redo: [n], note }` rewrites listed
  posts with an optional instruction. Admin only, 30 requests an hour.
- One request per batch with the official SDK: model `claude-opus-5-5` (override with
  `ANTHROPIC_MARKETING_MODEL`), effort `medium`, structured JSON output (`DRAFT_SCHEMA`), the server-side
  refusal fallback (`fallbacks: "default"`), and the brand kit and rules in a cached system prompt, so later
  batches reuse it.
- Every draft is checked in code (`checkDraft`), not trusted: over the channel's length, words to avoid,
  guarantee or endorsement claims, what looks like a quote from a person, links in the copy, and any number
  that isn't in the brand kit or the approved offer. Flags are shown on the post.
- `PATCH …/drafts/{n}` edits the copy or hashtags (re-checked; back to review), approves, rejects or
  unapproves. **A flagged post can be approved only with `checked: true`** ("I've checked it" in the app).
  Approval records who and when.
- The server adds the campaign link to each finished post (`postText`); "Copy approved posts" gives every
  approved post with its date, channel, link, hashtags and alt text. Nothing is posted from the app.

Drafts are stored on the campaign (`marketing_campaigns/{slug}.drafts`). No one's data is sent to Claude: only
the brand kit and the campaign brief.

## Ideas: the Brain suggests campaigns

Admin → Marketing → Ideas (`server/marketingIdeas.ts`, `src/lib/marketingIdeas.ts`, collection `marketing_ideas`).

- **AI recommend**: "Recommend ideas" asks Claude (`claude-opus-5-5`, structured output, refusal fallback, the brand kit in a cached
  system prompt) for six ideas, spread across the calendar, app features and experience, industry and service content,
  rules and compliance, and news and trends. The calendar (`upcomingOccasions`) lists dates that are fixed or can be
  worked out (New Year, Easter, Fiji Day, Christmas, Black Friday, MSME Day, cyclone season, year-end); anything else
  is Claude's own judgement and is flagged. Ideas already suggested are sent back so rounds don't repeat.
- **Check current news**: when on, Claude gets the web search tool (needs web search enabled for the Anthropic
  organisation; if it isn't, the round runs without news and says so). A source link is kept only if it is one the
  search returned.
- **Auto-suggest**: when on, the daily job (`runAutoSuggest`) asks for a round once every 7 days. The "keep in mind"
  note applies to every round.
- **Checks in code** (`cleanIdea`, `checkIdea`): bad enums and audiences fall back safely; invented links are removed
  and flagged; rule, tax or deadline claims with no source, sensitive topics (hardship, disasters, politics, religion),
  guarantee claims, numbers not in the kit, "out of the box" ideas, and news ideas made without a search are all flagged.
- **Nothing is made or posted by an idea.** "Plan campaign" fills in New campaign (`briefFromIdea`) for an admin to
  review and save. No one's data is sent to Claude.
- Posting by hand: copy an approved post, post it, then **Mark as posted** (`PATCH …/drafts/{n}` with `posted`), which
  doesn't change the approved text.

Ideas also carry `features` (up to 4 promoted features Claude names in the kit's wording; anything that doesn't match a promoted feature is dropped, and ids are stored), which "Plan campaign" passes to the brief's `features`. Claude is told to choose the audience whose problem the idea is about and to say why in one clause of `why`. `checkIdea` compares the idea's title, why and hook with the audience it chose (`audienceFlags`: farmers, vendors, exporters, drivers, tourism, trades, retailers, cafés, salons, teachers, accountants, creatives, consultants) and flags "Check the audience" when the idea names a group its audience doesn't speak to. Plan campaign shows the audience, highlighted, and asks the admin to confirm it.

## Stage 3: scheduling and posting to Facebook

Parked for now: hidden unless "Show auto-posting to Facebook" is ticked at the bottom of Admin → Marketing.

Approved Facebook posts can be scheduled in Admin → Marketing → (campaign) → each approved draft, and sent to the
business's own Facebook Page by Frilensa itself (no third-party scheduler). Other channels keep "Copy post".

- **Connect** (Posting tab): the Page id and a Page access token. The server checks them with Facebook, then keeps
  the token encrypted (`PAYMENT_SECRETS_KEY`, as for Pay now) in `platform/marketing_social`. The browser never
  sees it again. Disconnecting deletes it.
- **Schedule**: a Fiji date and time, and an optional picture address (public https). The server stores the exact
  text that was approved (copy, hashtags, campaign link) in `marketing_schedule/{slug}__{n}`. A post can be
  rescheduled, paused, resumed, cancelled or posted now (with a confirmation).
- **Safe by design**: posting is off until an admin turns it on; a daily limit per channel (default 3); a post is
  sent only if it is still approved exactly as scheduled (an edit, unapproval or deleted campaign holds it); a post
  more than 12 hours late is held, never sent late; each post is claimed in a transaction first so it can't go out
  twice; Facebook errors that are temporary are retried (3 tries in all, 5 minutes apart) but a timeout is not,
  because the post may have gone out. It is marked failed with a note to check the Page.
- **The job**: Cloud Scheduler's `frilensa-marketing` calls `POST /api/jobs/marketing` (X-Job-Secret) every 5
  minutes. `scripts/deploy.sh` creates it.
- A text post uses the Page feed with the campaign link; a post with a picture uses the Page photos with the link in
  the caption.

### Getting a Page token (once)

1. At developers.facebook.com create an app (type Business) and add the **Facebook Login for Business** or **Pages
   API** use case. You do not need App Review to post to a Page you manage while the app is in development mode and
   you are its admin.
2. In the Graph API Explorer pick your app, then **Get Page Access Token**, tick `pages_manage_posts`,
   `pages_read_engagement` and `pages_show_list`, and choose your Page.
3. Make it long-lived: exchange the user token for a long-lived one, then call `GET /{page-id}?fields=access_token`
   with it. A Page token made from a long-lived user token does not expire.
4. Paste the Page id (Page → About → Page transparency) and that Page token into Posting, then **Check and connect**.

Instagram needs the same Meta app with App Review and a linked business account, so it is a later step. X and
TikTok remain copy-and-post.
