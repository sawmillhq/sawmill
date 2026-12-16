#!/bin/sh
# Lists what the upkeep part of a full housekeeping pass checks by hand
# next. Changes nothing. Run from the repository root.
#   sh .agents/skills/housekeeping/upkeep.sh
# shellcheck source=.agents/skills/guidelines/setup.sh
. "$(dirname "$0")/../guidelines/setup.sh"
setup_need jq
dir=$(dirname "$0")
base=$(sh "$dir/../guidelines/settings.sh" branch) || exit 1
git fetch -q --prune origin

echo "== Open Dependabot alerts"
gh api --paginate 'repos/{owner}/{repo}/dependabot/alerts?state=open' --jq '.[] |
  "\(.security_advisory.severity)  \(.dependency.package.name)  \(.dependency.manifest_path)  \(.security_advisory.summary)"' 2>&1

echo "== Suppressions: take each out in a throwaway worktree and run the checks"
git grep -nE 'eslint-disable|@ts-(ignore|expect-error|nocheck)|# *noqa|# *type: *ignore|# *pragma: *no cover|pylint: *disable|nolint|rubocop:disable|#\[allow\(|@SuppressWarnings|biome-ignore|prettier-ignore|(^|[^A-Za-z0-9_$.])(it|test|describe)\.skip\(|(^|[^A-Za-z0-9_$.])x(it|describe)\(|pytest\.mark\.(skip|xfail)|@unittest\.skip|#\[ignore\]|t\.Skip\(' -- ':!.agents/'

echo "== Section references in the skills that no longer hold"
sh "$dir/check-skill-refs.sh" --references

if [ -f docs/architecture.md ]; then
  commit=$(grep -m 1 'as of' docs/architecture.md | grep -oE '\b[0-9a-f]{7,40}\b' | head -n 1)
  if [ -n "$commit" ] && git cat-file -e "$commit^{commit}" 2>/dev/null; then
    echo "== Commits that changed code since docs/architecture.md: $(git rev-list --count "$commit..origin/$base" -- . ':!docs' ':!*.md')"
  else
    echo "== docs/architecture.md names no commit of this repo"
  fi
fi

echo "== Open issues a merged PR closes or names: they may be done, check each"
merged=$(gh pr list --state merged --limit 300 --json closingIssuesReferences,title,body \
  --jq '[.[] | (.closingIssuesReferences[].number),
    ((.title + " " + (.body // "")) | scan("#([0-9]+)") | .[0] | tonumber)] | unique')
gh issue list --state open --limit 500 --json number,title |
  jq -r --argjson merged "$merged" '.[] | select(.number | IN($merged[])) | "#\(.number) \(.title)"'

echo "== Branches of merged PRs still on origin"
gh pr list --state merged --limit 300 --json headRefName --jq '.[].headRefName' | sort -u |
  while IFS= read -r branch; do
    [ "$branch" = "$base" ] || ! git rev-parse -q --verify "refs/remotes/origin/$branch" >/dev/null || echo "origin/$branch"
  done
exit 0
