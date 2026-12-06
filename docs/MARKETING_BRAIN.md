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
