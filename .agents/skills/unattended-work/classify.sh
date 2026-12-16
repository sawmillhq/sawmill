#!/bin/sh
# Checks whether the branch's committed changes may merge without review by
# size and by path. The category is still the agent's call. Run from the
# repository root, on the branch, with everything committed.
#   sh .agents/skills/unattended-work/classify.sh [base]
# Exits 0 when size and paths allow it, 1 when the PR goes to review, and
# 2 when it can't tell. Lockfiles and tests don't count towards the size.
# A test is a file under tests/, __tests__/ or __snapshots__/, or code that
# is under test/ or spec/ or is named as a test (a.test.ts, a_test.go,
# a_spec.rb, test_a.py). Other files with test or spec in their path
# count: an API spec, the configuration of a test environment.
# Always for review, beside the rules: an agent tool's configuration
# (.claude/) and every file in a skill that is not Markdown, as agents run
# those.
settings=$(dirname "$0")/../guidelines/settings.sh
branch=$(sh "$settings" branch) || exit 2
limit=$(sh "$settings" unattended.max-lines-unreviewed) || exit 2
base=${1:-origin/$branch}
git rev-parse -q --verify "$base^{commit}" >/dev/null || { echo "No commit $base." >&2; exit 2; }
[ -z "$(git status --porcelain)" ] || { echo "Commit the changes first." >&2; exit 2; }

code='(js|jsx|ts|tsx|mjs|cjs|mts|cts|vue|svelte|py|rb|go|rs|java|kt|kts|scala|groovy|cs|fs|swift|m|php|ex|exs|erl|clj|cljs|c|h|cc|cpp|hpp|dart|lua|sh|bats)'
uncounted='^(.*/)?(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock|go\.sum|flake\.lock)$|(^|/)(tests|__tests__|__snapshots__)/|(^|/)(test|spec)/.*\.'$code'$|(^|/)test_[^/]*\.py$|[._-](test|spec)\.'$code'$'
review='^(\.github/|\.claude/|\.agents/settings\.yml$|\.agents/skills/(unattended-work|guidelines|release)/|AGENTS\.md$|CLAUDE\.md$)'

lines=$(git diff --no-renames --numstat "$base...HEAD" |
  UNCOUNTED=$uncounted awk -F '\t' '$3 !~ ENVIRON["UNCOUNTED"] { n += ($1 == "-" ? 0 : $1) + ($2 == "-" ? 0 : $2) } END { print n + 0 }')
changed=$(git diff --no-renames --name-only "$base...HEAD")
paths=$({
  printf '%s\n' "$changed" | grep -E "$review"
  printf '%s\n' "$changed" | grep -E '^\.agents/skills/' | grep -vE '\.md$'
} | sort -u)
deleted=$(git diff --no-renames --name-only --diff-filter=D "$base...HEAD")

status=0
echo "Changed lines, without lockfiles and tests: $lines (limit $limit)"
if [ "$lines" -gt "$limit" ]; then
  echo "Review: more than $limit lines (an automerge issue has no size limit)"
  status=1
fi
if [ -n "$paths" ]; then
  echo "Review: always for review:"
  printf '%s\n' "$paths" | sed 's/^/  /'
  status=1
fi
if [ -n "$deleted" ]; then
  echo "Deleted files: review when they remove content, data or a feature:"
  printf '%s\n' "$deleted" | sed 's/^/  /'
fi
[ "$status" = 0 ] && echo "Size and paths allow a merge without review."
exit "$status"
