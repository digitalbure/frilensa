# Backups and your data

Three layers, from the person's own copy to the platform's.

## 1. A person's own copy ("Download everything")

Settings → Backups → **Download everything** (`GET /api/account/export`). One JSON file with the workspace (businesses, clients, services, projects, documents, expenses, transactions, suppliers, pay runs and so on) plus the records the server keeps for that person: booking requests, the bookings module (things, bookings, waitlist), marketplace listings, bookings and requests, rate cards, support messages and plan payments. The list is `EXPORT_COLLECTIONS` in `src/lib/dataExport.ts`.

- Anything that looks like a secret (tokens, hashes, keys, PINs, passwords, feed addresses) is removed at any depth, and other people's sign-in details are not included. API keys, OAuth grants, PayPal credentials, portal PINs, calendar feed tokens and team lists are never exported.
- The file says `format: "frilensa-export"` and a `version`; a file from a newer version is refused rather than half-read.
- Limited to 6 downloads an hour. The time of the last download is kept on the person's `account_access` record (removed with the account). Settings shows a reminder when it has been 30 days or never.
- Adding a new collection that holds a person's data: add it to `EXPORT_COLLECTIONS` (unless it holds secrets or other people's data) as well as to account deletion.

## 2. Restoring from a file

Settings → Backups → **Import backup** (or paste it). It accepts a new export or an older plain backup, and **merges** it into the current workspace (`mergeCRMData`): it adds what is missing and does not wipe anything. Only the workspace is restored from a file. Records the server keeps (bookings module, marketplace, rate cards) are in the file for the person's own safekeeping and are not re-created from it; to move those, ask for support.

## 3. The platform's backups (operator)

- `scripts/deploy.sh` exports the whole Firestore database to `gs://<project>-backups/<timestamp>` before every deploy and prints the restore command.
- Between deploys, switch on a scheduled export or point-in-time recovery in Google Cloud so there is a recent copy even when nothing is deployed:
  - Console → Firestore → Disaster recovery → enable **Point-in-time recovery** (keeps seven days, restore to any minute), and/or
  - a daily `gcloud firestore export gs://<project>-backups/daily/$(date +%F)` from Cloud Scheduler, with a lifecycle rule on the bucket to delete copies after 30 or 90 days.
- Once in a while, restore a backup into a scratch project and open it, so you know the copies work.
- Firebase Auth users (sign-ins) are not part of a Firestore export. `firebase auth:export users.json --project <project>` saves them.
