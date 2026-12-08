#!/bin/sh
# Lists every reference in the skills to a section that no longer exists:
# one in another skill ("Checks" in the `project` skill) or in the same
# file (see "Filing issues"). A section is a heading or a bold label with
# that name. Run from the repository root:
#   sh .agents/skills/housekeeping/check-skill-refs.sh
# It prints nothing and exits 0 when every reference holds.
# The backticks in the patterns below are literal: they match `skill` names.
# shellcheck disable=SC2016
problems=$(
  for file in .agents/skills/*/SKILL.md; do
    tr '\n' ' ' <"$file" | tr -s ' ' |
      grep -oE '"[^"]+" in (the )?`[a-z-]+`|(see|as) "[^"]+"( [^i]|\))' |
      sed -E -e 's/^"([^"]+)" in (the )?`([a-z-]+)`$/\3|\1/' \
        -e 's/^(see|as) "([^"]+)".*$/|\2/' |
      while IFS='|' read -r skill section; do
        target=${skill:+.agents/skills/$skill/SKILL.md}
        target=${target:-$file}
        if [ ! -f "$target" ]; then
          echo "$file: no skill named $skill"
        elif ! grep -qF -e "# $section" -e "**$section" "$target"; then
          echo "$file: no \"$section\" in ${skill:-this file}"
        fi
      done
  done
)
[ -z "$problems" ] && exit 0
echo "$problems"
exit 1
