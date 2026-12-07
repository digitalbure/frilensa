# Due-diligence pack

What a buyer, investor or their technical adviser will ask for, in one place. Written so the owner can hand a reviewer the folder and say "start here".

| File | What it answers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the app is built, where data lives, who can reach it |
| [THIRD_PARTY_SERVICES.md](THIRD_PARTY_SERVICES.md) | Every outside service: what for, whose account, how to hand it over |
| [LICENSES.md](LICENSES.md) | Licence of every dependency, and the few that need a note |
| [SECRETS_AND_CONFIG.md](SECRETS_AND_CONFIG.md) | Every setting and secret (names only), where it is kept, how to replace it |
| [RUNBOOK.md](RUNBOOK.md) | Deploy, roll back, restore, scheduled jobs, what to do when something breaks |
| [OWNER_CHECKLIST.md](OWNER_CHECKLIST.md) | What only the owner can provide: company, rights, legal documents, accounts |

Keep these current: when you add a collection, a service, a secret or a scheduled job, update the matching file in the same change (the rule is in `CLAUDE.md`).
Nothing here contains a secret value, a customer's data or a personal email.
