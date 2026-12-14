# Moving Frilensa to a database that is not free-tier

Frilensa's data is in a named Firestore database whose id is `ai-studio-fijifreelancercr-…` (`firebase-applet-config.json`, `firebase.json`, and `FIRESTORE_DATABASE_ID` on the server). A database made by AI Studio is a **free-tier database**: its daily limits (for example 20,000 writes a day) stay in force, and turning billing on for the project does not lift them. The fix is a **new database** in the same project, then a copy of the data into it. Nothing is lost if the steps below are followed in order; the old database stays untouched until you are sure.

You run these steps (they need your Google Cloud login). Nothing here is run by the app or by Claude.

## Before you start
1. Billing is linked to the project (Console → Billing). Without it a new database cannot be made.
2. Pick a quiet time. People can keep reading, but saves made between the export (step 3) and the switch (step 7) are not in the copy, so keep the gap short (about 10 minutes) and announce it, or do step 8 afterwards.
3. Settings → Backups → **Download everything** from your own account, as a second safety copy.

## Steps (Cloud Shell)
```
PROJECT=frilensa-f530d
OLD=ai-studio-fijifreelancercr-488dac79-8760-4f11-adaa-51019cc03ebb
NEW=frilensa-prod
LOCATION=<same location as the old database: Console → Firestore → Databases>
BUCKET=gs://$PROJECT-firestore-move
```
1. **Make the new database** (Standard edition, same location, billing on):
   `gcloud firestore databases create --project=$PROJECT --database=$NEW --location=$LOCATION --edition=standard`
   (Console: Firestore → Create database → named database `frilensa-prod`. It must not show "free tier".)
2. **Make a bucket** for the copy, in the same location: `gcloud storage buckets create $BUCKET --project=$PROJECT --location=$LOCATION`
3. **Export the old database** (this reads it; it writes nothing to it):
   `gcloud firestore export $BUCKET/move1 --project=$PROJECT --database=$OLD`
   If the daily limit stops the export, wait for the quota to reset (midnight Pacific) and run it again; exports are reads and are not blocked by the write limit.
4. **Import into the new database**:
   `gcloud firestore import $BUCKET/move1/<the folder the export made>.overall_export_metadata --project=$PROJECT --database=$NEW`
5. **Put the rules and indexes on the new database**: in `firebase.json` change `"database"` to `frilensa-prod`, then `firebase deploy --only firestore:rules --project $PROJECT`. (The rules file is the same; only the database changes.)
6. **Check the copy** before switching: Console → Firestore → `frilensa-prod`: collections `consultants`, `documents`, `subscriptions`, `quote_requests` and the rest are there; open your own `consultants/<your uid>` and compare a few records and counts with the old database.
7. **Switch the app**: set `firestoreDatabaseId` to `frilensa-prod` in `firebase-applet-config.json`, and set `FIRESTORE_DATABASE_ID=frilensa-prod` on the Cloud Run service (deploy.sh keeps it), then deploy. Open the app, sign in, press Home → check the totals match (money in 46,232.99, money out 3,175.89, VAT 1,759.73, BSP 29,112.38).
8. **Catch up anything written in between** (only if people saved after step 3): repeat steps 3–4 for a short gap with the app switched over, or ask those people to save again; the app keeps unsaved work on their device and sends it once saves work.
9. **Keep the old database for a week** (rollback = set both ids back and redeploy). When sure, delete it: `gcloud firestore databases delete --database=$OLD --project=$PROJECT`.

## After the move
- Scheduler jobs (`/api/jobs/*`) need no change.
- Update `docs/DUE_DILIGENCE/SECRETS_AND_CONFIG.md` with the new database id.
- Watch the daily writes (Cloud Monitoring → metric `firestore.googleapis.com/document/write_count`, group by `database_id` and `op`); a normal day for one busy business should be a few hundred.

## Finding out what is writing
Cloud Monitoring → Metrics Explorer → `Firestore Database → Document → Write operations` (`firestore.googleapis.com/document/write_count`) filtered to the old database, grouped by `op` and by time. A flat steady line (every few seconds, all day) means a loop; spikes at the same time as your sessions mean saves. The server logs the request path per call (Cloud Run → Logs): `POST /api/analytics/events`, `POST /api/public/landing/event` and the 5-minute job are the ones that write on their own.
