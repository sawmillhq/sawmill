#!/bin/sh
# Merges a PR once every check passed, the way the settings say.
#   sh .agents/skills/guidelines/merge.sh <PR number>
# Waits up to MERGE_WAIT seconds (60) for checks to start. gh pr checks
# also shows the commit statuses that outside CI reports. Without checks,
# it merges only when no workflow in .github/workflows/ runs on
# pull_request*, or on a push to the PR's branch: a push run also reports
# on the PR's commit. A push trigger counts unless it names only tags, or
# only other branches by their exact name. It does not read path filters:
# a PR that a filter skips gets no check, and the maintainer merges it.
# Exits 1 when a check fails or is missing, or the checks, the settings or
# a workflow can't be read, and 2 when involvement.merge is maintainer:
# then the maintainer merges.
# shellcheck source=.agents/skills/guidelines/setup.sh
. "$(dirname "$0")/../guidelines/setup.sh"
dir=$(dirname "$0")
pr=$1
[ -n "$pr" ] || { echo "usage: merge.sh <PR number>" >&2; exit 2; }
who=$(sh "$dir/settings.sh" involvement.merge) || exit 1
method=$(sh "$dir/settings.sh" merge-method) || exit 1
if [ "$who" = maintainer ]; then
  echo "involvement.merge is maintainer: tell the maintainer PR #$pr is ready."
  exit 2
fi

checks=yes
waited=0
until [ -n "$(gh pr checks "$pr" 2>/dev/null)" ]; do
  if [ "$waited" -ge "${MERGE_WAIT:-60}" ]; then
    head=$(gh pr view "$pr" --json headRefName --jq .headRefName 2>/dev/null)
    for file in .github/workflows/*.yml .github/workflows/*.yaml; do
      [ -f "$file" ] || continue
      setup_need jq yq
      triggers=$(yq -o=json '.on' "$file" 2>/dev/null) || {
        echo "$file is not valid YAML, so its triggers are unknown: PR #$pr is not merged without checks." >&2
        exit 1
      }
      runs=$(printf '%s\n' "$triggers" | jq --arg head "$head" '
        def names: if type == "array" then . elif type == "string" then [.] else [] end;
        def push_runs:
          if type != "object" or $head == "" or has("branches-ignore") then true
          elif has("branches") then
            (.branches | names) | any(.[]; test("[*?+!\\[\\]]") or . == $head)
          else (has("tags") or has("tags-ignore")) | not end;
        (if type == "string" then {(.): null} elif type == "array" then map({(.): null}) | add // {}
          elif type == "object" then . else {} end)
        | to_entries | any(.key as $name | .value
          | ($name | startswith("pull_request")) or ($name == "push" and push_runs))' 2>/dev/null)
      if [ "$runs" != false ]; then
        echo "No check started on PR #$pr in ${MERGE_WAIT:-60}s, though $file runs on PRs or on pushes to its branch: run this again later. When a paths or branches filter in $file skips this PR, no check will come: tell the maintainer, who merges it by hand." >&2
        exit 1
      fi
    done
    echo "No workflow runs on PRs or on pushes to this PR's branch: merging PR #$pr without checks."
    checks=no
    break
  fi
  sleep 5
  waited=$((waited + 5))
done
if [ "$checks" = yes ] && ! gh pr checks "$pr" --watch --fail-fast >/dev/null; then
  gh pr checks "$pr" >&2
  echo "A check failed on PR #$pr, or the checks could not be read: fix it, then run this again." >&2
  exit 1
fi
gh pr merge "$pr" "--$method" --delete-branch
