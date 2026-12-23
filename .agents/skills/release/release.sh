#!/bin/sh
# The mechanical steps of a release. Run from the repository root.
#   sh .agents/skills/release/release.sh prs
#     checks the main checkout, then lists the PRs merged since the last tag
#   sh .agents/skills/release/release.sh tag <X.Y.Z> <release workflow file>
#     checks CHANGELOG.md and main, tags, waits for the run of the release
#     workflow on that commit that started after the push (30 s of clock
#     difference allowed), and checks the release is no draft and shows the
#     notes
#   sh .agents/skills/release/release.sh undo <X.Y.Z>
#     deletes the release and the tag
# RELEASE_WAIT is how many more times it looks for a CI run, 5 s apart (12),
# and for the release workflow's run, 2 s apart (30).
# shellcheck source=.agents/skills/guidelines/setup.sh
. "$(dirname "$0")/../guidelines/setup.sh"
setup_need jq
set -e
base=$(sh "$(dirname "$0")/../guidelines/settings.sh" branch) || exit 1

ready() {
  if [ -n "$(git status --porcelain)" ]; then
    echo "The checkout has uncommitted changes." >&2
    exit 1
  fi
  git switch -q "$base"
  git pull -q --ff-only
  sha=$(git rev-parse HEAD)
  tries=0
  until runs=$(gh run list --branch "$base" --commit "$sha" --json databaseId --jq '.[].databaseId') &&
    [ -n "$runs" ] || [ "$tries" -ge "${RELEASE_WAIT:-12}" ]; do
    sleep 5
    tries=$((tries + 1))
  done
  if [ -z "$runs" ]; then
    echo "No CI run on $base at ${sha%"${sha#???????}"}: the last run on $base counts." >&2
    runs=$(gh run list --branch "$base" --limit 1 --json databaseId --jq '.[].databaseId')
  fi
  [ -n "$runs" ] || echo "No CI run on $base: nothing to wait for." >&2
  for run in $runs; do
    gh run watch "$run" --exit-status >/dev/null ||
      { echo "CI run $run on $base failed: fix it before you release." >&2; exit 1; }
  done
}

version_ok() {
  printf '%s\n' "$1" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' ||
    { echo "The version is X.Y.Z, without a v: $1" >&2; exit 2; }
}

case $1 in
prs)
  ready
  last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)
  if [ -z "$last" ]; then
    echo "No release yet. Every merged PR:"
    gh pr list --state merged --base "$base" --limit 500 --json number,title,body
    exit 0
  fi
  echo "Last release: $last"
  since=$(git log -1 --format=%cI "$last")
  at=$(git rev-list -n 1 "$last")
  gh pr list --state merged --base "$base" --limit 500 --search "merged:>$since" \
    --json number,title,body,mergeCommit |
    jq --arg at "$at" '[.[] | select(.mergeCommit.oid != $at) | del(.mergeCommit)]'
  ;;
tag)
  version=$2
  workflow=$3
  version_ok "$version"
  [ -n "$workflow" ] || { echo "usage: release.sh tag <X.Y.Z> <release workflow file>" >&2; exit 2; }
  ready
  top=$(grep -m 1 '^## ' CHANGELOG.md || true)
  if ! printf '%s\n' "$top" | grep -qE "^## $(printf '%s' "$version" | sed 's/\./\\./g') — [0-9]{1,2} [A-Z][a-z]+ [0-9]{4}$"; then
    echo "The top section of CHANGELOG.md must be \"## $version — <day> <Month> <year>\", not: $top" >&2
    exit 1
  fi
  git tag "v$version"
  pushed=$(($(date -u +%s) - 30))
  git push -q origin "v$version"
  sha=$(git rev-parse HEAD)
  tries=0
  until run=$(gh run list --workflow "$workflow" --limit 5 --json databaseId,headSha,createdAt \
    --jq ".[] | select(.headSha == \"$sha\" and (.createdAt | fromdateiso8601) >= $pushed) | .databaseId" |
    head -n 1) && [ -n "$run" ] || [ "$tries" -ge "${RELEASE_WAIT:-30}" ]; do
    sleep 2
    tries=$((tries + 1))
  done
  [ -n "$run" ] || { echo "$workflow did not start for v$version." >&2; exit 1; }
  gh run watch "$run" --exit-status >/dev/null || { echo "$workflow failed: see run $run." >&2; exit 1; }
  if [ "$(gh release view "v$version" --json isDraft --jq .isDraft)" = true ]; then
    echo "The release v$version is a draft." >&2
    exit 1
  fi
  first=$(sed -n '/^## /,$p' CHANGELOG.md | sed -n '2,$p' | grep -m 1 -v '^[[:space:]]*$')
  if ! gh release view "v$version" --json body --jq .body | grep -qF -- "$first"; then
    echo "The release v$version does not show the notes of CHANGELOG.md: $first" >&2
    exit 1
  fi
  echo "Released v$version. Files:"
  gh release view "v$version" --json assets --jq '.assets[].name'
  ;;
undo)
  version_ok "$2"
  if gh release view "v$2" >/dev/null 2>&1; then
    gh release delete "v$2" --yes
  fi
  git push -q origin ":refs/tags/v$2"
  git tag -d "v$2"
  ;;
*)
  echo "usage: release.sh prs | tag <X.Y.Z> <workflow> | undo <X.Y.Z>" >&2
  exit 2
  ;;
esac
