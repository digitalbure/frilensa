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
  features: { area: string; items: string[] }[];       // claimable features only
  releases: { version: string; date: string; highlights: string[] }[];
  plans: { id: string; name: string; price: number; currency: string; description: string; highlights: string[] }[];
  help: string[];
  proof: { label: string; value: string }[];           // e.g. { label: "businesses using it", value: "1,200+" }
  rules: string[];
}
```

For Packer Tools: the existing `get_marketing_messaging_kit` MCP tool is the natural place to return this
shape (admin only), built from its own branding, feature list, changelog and plans.

## Campaigns

A brief (`name`, `goal`: signups | launch | feature | release | seasonal, `audienceId`, `channels`:
facebook | instagram | tiktok | linkedin | x, `startDate`, `weeks` 1–12, and `focus`, `releaseVersion`,
`offer`, `notes` where they apply) becomes:

- a **posting plan**: each channel's usual number of posts a week, spread over the weeks, cycling six angles
  (the problem, see it work, quick how-to, made for here, proof, the ask), each with a format and ratio
  (9:16 for reels and TikTok);
- a **copy prompt** for Claude: audience, voice, words, hashtags, the rules, and every post to write, with the
  brand kit appended;
- a **creative prompt** for Claude with design or video tools: one visual brief per post with the brand
  colours, logo, style and format;
- **campaign links** per channel: `?utm_source=<channel>&utm_medium=social&utm_campaign=<slug>`.

The slug is `<name>-<yymmdd of the start>`. Saved campaigns are rebuilt from their brief with today's kit when
opened, so prompts always reflect the current app.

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

## Next stage

3. Schedule approved posts (for example through Postiz), with approval before anything goes out.
