#!/usr/bin/env bash
# Creates the GitHub milestones listed in docs/MILESTONES.md ("Next" section). Run once from Cloud Shell:
#   gh auth login   (once)
#   bash scripts/create-milestones.sh
set -euo pipefail
repo="${1:-digitalbure/frilensa}"
make() { gh api "repos/$repo/milestones" -f title="$1" -f description="$2" -f state="${3:-open}" >/dev/null && echo "created: $1"; }
make "M8 Private beta" "Work through docs/LAUNCH_CHECKLIST.md, set Cloud Run, invite the first testers"
make "M9 Your data" "Data export and backup for users (#26); transfer a business to another account (#25)"
make "M10 Marketing control" "Edit campaigns and concepts by hand, then AI enhance (#19)"
make "M11 Concierge Mode" "Done-for-you service layer on top of the app"
make "M12 Native apps" "Android and iOS plan (#20), then the iOS build (#21)"
make "M13 Wider launch" "Open sign-up beyond invites, publish plans and prices"
