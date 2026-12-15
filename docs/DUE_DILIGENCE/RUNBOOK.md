# Runbook

## Deploy (from Cloud Shell)

```bash
cd ~/frilensa && git pull && SERVICE=fiji-freelancer-crm REGION=asia-east1 ADMIN_EMAILS=<admin emails> bash scripts/deploy.sh
```

The script backs up Firestore to `gs://<project>-backups/<timestamp>` first, builds the image, updates the Cloud Run service, sets the scheduler jobs, and asks before deploying rules. Check `/api/health` and Settings → Release Notes for the new version. Pre-deploy gate: `npm run lint`, `npm run build`, `npm run test:unit`; `npm run test:e2e` before releases that touch sign-up, billing or rules; `npm run test:rules` if `firestore.rules` changed (needs Java).

## Roll back

Cloud Run keeps earlier revisions: Cloud Console → Cloud Run → the service → Revisions → send 100% of traffic to the previous one (or `gcloud run services update-traffic fiji-freelancer-crm --to-revisions=<rev>=100 --region asia-east1`). Data is not rolled back by this. If a rules change was the problem, redeploy the previous `firestore.rules`.

## Restore data

See `docs/BACKUPS.md`. Whole database: `gcloud firestore import gs://<project>-backups/<timestamp>` into the database (or a scratch project first). Sign-ins: `firebase auth:import users.json`. One person's own data: they restore their downloaded file in Settings → Backups. Practise a restore into a scratch project at least once.

## Scheduled jobs (Cloud Scheduler, time zone Pacific/Fiji)

| Job | When | Does |
| --- | --- | --- |
| `frilensa-daily` | 08:00 daily | Reminders and recurring documents, analytics totals, bookings calendar sync, AI budget sweep, backup reminders, removal of assistant-uploaded files nobody attached after 14 days |
| `frilensa-marketing` | every 5 minutes | Sends due scheduled posts (only if posting is switched on), ends expired Concierge access |

Both call `POST /api/jobs/*` with `X-Job-Secret`. If jobs stop, check the scheduler job's last run and that the secret matches the service's `JOBS_SECRET`; re-running `deploy.sh` re-creates them.

## Something is wrong

| Symptom | First look |
| --- | --- |
| Site down or 5xx | Cloud Run → Logs; `/api/health`; roll back to the last revision |
| Nobody can sign in | Firebase Auth status; authorised domains in Firebase Console |
| Emails not arriving | Admin → Branding/email test; provider dashboard; sending domain DNS (`explainEmailError` gives the reason) |
| Plan payments fail | PayPal dashboard and `FRILENSA_PAYPAL_ENV`; Admin → Billing |
| AI features stopped | Admin → AI usage (budget pause or a person's allowance); provider key and credit |
| A customer reports lost data | Check Firestore backup times first, then ask them for their downloaded backup; do not edit `consultants/{{uid}}` by hand |
| Sign-ups unexpectedly open or closed | Admin → Access (mode, regions, invites) |

## Routine

Weekly: look at Admin → AI usage and error reports. Monthly: restore test, review admin accounts and API keys, review dependency alerts. Before a sale: [THIRD_PARTY_SERVICES.md](THIRD_PARTY_SERVICES.md) "Before any hand-over".
