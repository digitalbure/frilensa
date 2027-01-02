# Third-party services

"Account" is whose login owns it. Fill the **Owner** column before sharing; a buyer will ask. Names only: no keys here.

| Service | What it does here | Where configured | Owner (fill in) | To hand over |
| --- | --- | --- | --- | --- |
| Google Cloud: Cloud Run | Runs the app (service `fiji-freelancer-crm`, `asia-east1`) | `scripts/deploy.sh` | | Add the buyer as Owner, then remove yourself; or move the project to their organisation |
| Firebase (project `frilensa-f530d`): Auth, Firestore, Storage | Sign-in, all data, files | `firebase-applet-config.json` (public web config), rules files | | Same project transfer. Take a Firestore export and `firebase auth:export` first |
| Google Secret Manager | Anthropic, PayPal and Resend keys | Secrets `anthropic-api-key`, `frilensa-paypal-*`, `frilensa-resend-api-key` | | Re-create the secrets in the buyer's project with their own keys |
| Google Cloud Scheduler | Daily job and 5-minute marketing job | Created by `deploy.sh` | | Re-run `deploy.sh` in the new project |
| Anthropic (Claude) | Assistant, marketing drafts and ideas | `ANTHROPIC_API_KEY` | | Buyer's own API key; usage and budget are in Admin → AI usage |
| Google (Gemini) | Document and receipt reading, some AI features, and (marketing, when switched on) pictures for campaign posts | `GEMINI_API_KEY` | | Buyer's own key |
| OpenAI-compatible service (optional, marketing) | Campaign drafts, concept suggestions and post pictures when an admin switches it on in Marketing → AI and enters a model name; only the brand kit and post briefs are sent, never a person's or business's data | `OPENAI_API_KEY`, optional `OPENAI_BASE_URL` | | Buyer's own key |
| Resend (or SendGrid) | All transactional email | `RESEND_API_KEY` / `SENDGRID_API_KEY`, `EMAIL_FROM` | | Buyer's account; the sending domain must be verified with the provider (DNS) |
| PayPal | Plan payments (Frilensa's own app) and each business's own Pay now | `FRILENSA_PAYPAL_*` | | Buyer's PayPal REST app. Customers' own keys stay in their records, encrypted with `PAYMENT_SECRETS_KEY` which must be carried over unchanged |
| Cloudflare Turnstile | Bot check on public forms (optional) | `TURNSTILE_SECRET`, `TURNSTILE_SITE_KEY` | | Buyer's site key |
| Facebook / Instagram | Scheduled marketing posts; brand links | Admin → Marketing; Page token encrypted in `platform/marketing_social` | | Buyer connects their own Page |
| Domain `frilensa.com` and DNS | Public address, email DNS records | Registrar | | Transfer the domain; keep DNS records for email and the Cloud Run mapping |
| YouTube (nocookie embed), Google Fonts | Listing videos, fonts | In the browser only | none | Nothing to hand over |
| GitHub (`digitalbure/frilensa`) | Source code and history | | | Transfer the repository; rotate any tokens used for pushing |
| Apple / Google developer accounts | Only if native apps are built later | | | Register under the company, not a person |

## Before any hand-over

1. Take a full Firestore export, a Storage copy and an Auth export.
2. Rotate every secret in [SECRETS_AND_CONFIG.md](SECRETS_AND_CONFIG.md) except `PAYMENT_SECRETS_KEY` (changing it makes stored PayPal credentials unreadable).
3. Remove the old owner from every account above only after the new owner has confirmed they can deploy.
