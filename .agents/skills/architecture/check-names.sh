#!/bin/sh
# Checks that the names in the architecture document exist in the repo,
# and that its Mermaid diagrams parse. Run from the repository root.
#   sh .agents/skills/architecture/check-names.sh [document]
# A path or glob in backticks must match a tracked file. Any other
# name in backticks must occur as a word in the tracked files. Exits 1
# and lists what it could not find. A file the app writes at runtime is
# expected in that list.
doc=${1:-docs/architecture.md}
[ -f "$doc" ] || { echo "No $doc." >&2; exit 1; }
files=$(git ls-files)
status=0
set -f

# shellcheck disable=SC2016
for name in $(grep -oE '`[^` <>]+`' "$doc" | tr -d '`' | sort -u); do
  case $name in
  */*)
    re=$(printf '%s' "${name%/}" | sed 's/[.]/\\./g; s/\*/[^\/]*/g')
    printf '%s\n' "$files" | grep -q -- "$re" || { echo "missing path: $name"; status=1; }
    ;;
  *)
    word=$(printf '%s' "$name" | sed -E 's/\(.*$//; s/^[^A-Za-z0-9_]+//; s/[^A-Za-z0-9_]+$//')
    [ -n "$word" ] || continue
    git grep -qwF -- "$word" -- ":!$doc" || { echo "missing name: $name"; status=1; }
    ;;
  esac
done

if grep -q '^```mermaid' "$doc" && ! command -v npx >/dev/null; then
  echo "No npx to check the Mermaid diagrams: keep to plain syntax (no HTML in labels, quote labels with brackets or parentheses)."
elif grep -q '^```mermaid' "$doc"; then
  out=$(mktemp -d)
  if ! npx -y @mermaid-js/mermaid-cli -i "$doc" -o "$out/out.md" </dev/null >"$out/log" 2>&1; then
    cat "$out/log"
    echo "A Mermaid diagram does not parse, or mermaid-cli could not run."
    status=1
  fi
  rm -rf "$out"
fi
exit "$status"
