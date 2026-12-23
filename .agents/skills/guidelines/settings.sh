#!/bin/sh
# Prints the project's settings with every default filled in.
#   sh .agents/skills/guidelines/settings.sh [setting]
# A setting is a path such as involvement.review; a list prints one item a
# line. It exits 1 instead, so that no script goes on with a default the
# maintainer did not choose, when the file is not valid YAML or holds a
# setting or value the skills don't know (check-settings.sh lists them).
# Needs jq, and yq only when the file holds a setting: without a file, or
# with one that is all comments, the defaults below are the settings. Exits
# 1 when one of them is missing (setup.sh) or the setting has no value.
# skills.ref has no default: unset, the sync takes the skills from its own
# commit, which no script here can know.
file=.agents/settings.yml
dir=$(dirname "$0")
# shellcheck source=.agents/skills/guidelines/setup.sh
. "$dir/setup.sh"
setup_need jq
defaults='{
  "skills": {
    "baseline": "ArjanCodes/agent-baseline",
    "use": "all",
    "ignore": [],
    "updates": "review"
  },
  "branch": "main",
  "merge-method": "merge",
  "involvement": {"plan": "never", "review": "on-pr", "merge": "agent"},
  "unattended": {
    "merge-without-review": ["dependencies", "typos", "links", "accessibility", "bug-fixes", "tests", "lessons", "reverts"],
    "prs-per-run": 5,
    "review-queue": 5,
    "max-lines": 300,
    "max-lines-unreviewed": 100
  }
}'

own='{}'
if [ -f "$file" ] && grep -qvE '^[[:space:]]*(#.*)?$' "$file"; then
  setup_need yq
  own=$(yq -o=json '. // {}' "$file" 2>/dev/null) || {
    echo "settings: $file is not valid YAML: fix it first." >&2
    exit 1
  }
  problems=$(sh "$dir/check-settings.sh" "$file" 2>&1) || {
    printf '%s\n' "$problems" | while IFS= read -r line; do
      echo "settings: $line: fix $file first." >&2
    done
    exit 1
  }
  # An empty section (involvement:) keeps its defaults.
  own=$(printf '%s' "$own" |
    jq 'walk(if type == "object" then with_entries(select(.value != null)) else . end)')
fi

merged=$(printf '%s' "$defaults" | jq --argjson own "$own" '. * $own')
if [ $# -eq 0 ]; then
  printf '%s\n' "$merged"
  exit 0
fi
value=$(printf '%s\n' "$merged" |
  jq -r --arg at "$1" 'getpath($at | split(".")) // empty | if type == "array" then .[] else . end')
[ -n "$value" ] || [ "$(printf '%s\n' "$merged" | jq --arg at "$1" 'getpath($at | split(".")) | type')" = '"array"' ] ||
  { echo "settings: $1 is not a setting." >&2; exit 1; }
printf '%s\n' "$value"
