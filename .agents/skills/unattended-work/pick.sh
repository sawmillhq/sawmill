#!/bin/sh
# Lists the issues an unattended run may take, oldest first, and how much
# room the run has. Run from the repository root.
#   sh .agents/skills/unattended-work/pick.sh
# An issue qualifies when it is open, opened by a collaborator, assigned to
# nobody, has none of the labels question, too-big or wontfix, and no open
# PR closes it: none links it, and none names it after a closing keyword
# (closes #N, fixes #N, resolves #N). A PR that only names an issue, such
# as a follow-up, leaves it free.
# shellcheck source=.agents/skills/guidelines/setup.sh
. "$(dirname "$0")/../guidelines/setup.sh"
setup_need jq
settings=$(dirname "$0")/../guidelines/settings.sh
per_run=$(sh "$settings" unattended.prs-per-run) || exit 1
queue_max=$(sh "$settings" unattended.review-queue) || exit 1

queue=$(gh pr list --state open --limit 500 --search '"Unattended: needs review" in:body' \
  --json number --jq 'length')
taken=$(gh pr list --state open --limit 500 --json closingIssuesReferences,title,body \
  --jq '[.[] | (.closingIssuesReferences[].number),
    ((.title + " " + (.body // "")) | scan("(?i)\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\\s+#([0-9]+)")
      | .[0] | tonumber)] | unique')

echo "PRs this run: at most $per_run"
if [ "$queue" -ge "$queue_max" ]; then
  echo "Review queue: $queue of $queue_max, full: open no PR for review, only ones that merge without review"
else
  echo "Review queue: $queue of $queue_max"
fi
echo "Issues:"
gh api --paginate 'repos/{owner}/{repo}/issues?state=open&sort=created&direction=asc&per_page=100' |
  jq -r --argjson taken "$taken" '.[]
    | select(has("pull_request") | not)
    | select(.author_association | IN("OWNER", "MEMBER", "COLLABORATOR"))
    | select((.assignees | length) == 0)
    | select([.labels[].name] | any(IN("question", "too-big", "wontfix")) | not)
    | select(.number | IN($taken[]) | not)
    | "#\(.number)\t\(.title)\t\([.labels[].name] | join(","))"'
