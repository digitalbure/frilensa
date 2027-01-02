# Secrets and configuration

Names and purpose only; values live in Secret Manager or the Cloud Run service's settings, never in the repository. Set by `scripts/deploy.sh` unless noted.

## Secrets (treat as confidential)

| Name | Used for | Replace by |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` (secret `anthropic-api-key`) | Claude | New key in Secret Manager, redeploy |
| `OPENAI_API_KEY` (optional, secret `openai-api-key`; `OPENAI_BASE_URL` optional, for an OpenAI-compatible server) | Marketing writing through a ChatGPT-style service (off until an admin enters a model in Marketing → AI and a price in AI usage) | New key in Secret Manager, redeploy |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY` | Gemini | New key, redeploy |
| `FRILENSA_PAYPAL_CLIENT_ID`, `FRILENSA_PAYPAL_SECRET` (secrets `frilensa-paypal-*`) | Plan payments | New PayPal REST app, `deploy.sh` asks |
| `RESEND_API_KEY` (secret `frilensa-resend-api-key`) or `SENDGRID_API_KEY` | Email | `SETUP_EMAIL=1 bash scripts/deploy.sh` |
| `JOBS_SECRET` | Scheduler → `/api/jobs/*` | Kept by the deploy; changing it needs the scheduler jobs re-created (deploy does this) |
| `PORTAL_SESSION_SECRET` | Client portal sessions | Changing it signs portal users out |
| `PAYMENT_SECRETS_KEY` | Encrypts each business's PayPal credentials and the Facebook Page token | **Never change** without re-entering every stored credential |
| `TURNSTILE_SECRET` | Bot check | Cloudflare dashboard |
| `ANALYTICS_SALT` | Anonymous ids in analytics exports | Changing it breaks continuity of exported ids only |

## Settings (not secret)

`APP_URL`, `ADMIN_EMAILS`, `FILES_BUCKET`, `FIREBASE_PROJECT_ID`, `FIRESTORE_DATABASE_ID`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `SENDGRID_FROM_EMAIL`, `SENDGRID_FROM_NAME`, `FRILENSA_PAYPAL_ENV` (sandbox or live), `TURNSTILE_SITE_KEY`, `PORT`, `NODE_ENV`.

Tuning and test overrides (all optional): `BOOKING_PAGE_IP_LIMIT`, `BOOKING_PAGE_DAILY_CAP`, `BOOKING_MIN_FILL_MS`, `EMBED_POLICY_TTL_MS` (how long a booking page's framing decision is kept, default 60000), `BETA_IP_LIMIT`, `BETA_MIN_FILL_MS`, `UPDATES_IP_LIMIT`, `UPDATES_MIN_FILL_MS`, `SIGN_IN_LINK_IP_LIMIT`, `SIGN_IN_LINK_COOLDOWN_MS`, `ADMIN_MARKETING_LIMIT`, `GEMINI_IMAGE_MODEL` (the picture model for marketing, default `gemini-2.5-flash-image`), `GEMINI_BASE_URL` (tests only: points the picture calls at a fake), `ADMIN_CONCIERGE_LIMIT`, `ANTHROPIC_MODEL`, `ANTHROPIC_MARKETING_MODEL`, `ANTHROPIC_MEMORY_MODEL`, `GEMINI_TEXT_MODELS`, `GEMINI_VISION_MODELS`, `PAYPAL_API_BASE`, `SENDGRID_API_URL`, `RESEND_API_URL`, `TURNSTILE_VERIFY_URL`, `FACEBOOK_GRAPH_URL`, `WEBHOOK_ALLOW_PRIVATE`, `DISABLE_HMR`.

## In the repository on purpose

`firebase-applet-config.json` holds the Firebase **web** config (project id, public API key). It is meant to be public; access is controlled by `firestore.rules` and Auth, not by hiding it. Anything starting `VITE_` is baked into the browser bundle and is public.

## Platform settings in the database (editable in Admin)

`platform/*`: branding, plans, taxes and fees, modules, sign-up mode and regions, AI limits and prices, beta, marketing (voice, playbook and its history, brand file records). Brand files themselves are in the files bucket under `marketing/brand/`; back them up with the bucket. Back these up with the Firestore export.

## Rotation drill

Rotate one secret at a time: create the new value, redeploy, confirm `/api/health` and one real action using it (a test email, a sandbox payment), then disable the old key at the provider.
