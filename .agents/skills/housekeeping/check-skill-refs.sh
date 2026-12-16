#!/bin/sh
# Lists every reference in the skills to a section that no longer exists:
# one in another skill ("Checks" in the `project` skill) or in the same
# skill (see "Filing issues"). A section is a heading or a bold label with
# that name, in the skill's SKILL.md or its references/. Run from the
# repository root:
#   sh .agents/skills/housekeeping/check-skill-refs.sh [--references]
# It reads the references in each SKILL.md. With --references, it also
# reads those in references/*.md, and lists in both a path in backticks
# under .agents/skills/ that does not exist, and a references/ or
# templates/ path that does not start at the repository root.
# It prints nothing and exits 0 when every reference holds.

# A shared skill may name a skill this project doesn't use ("Settings" in
# the guidelines skill): the second line of .agents/skills/.baseline
# lists the shared ones.
shared=" $(sed -n 2p .agents/skills/.baseline 2>/dev/null) "
sources='.agents/skills/*/SKILL.md'
[ "$1" = --references ] && sources="$sources .agents/skills/*/references/*.md"

# The backticks in the patterns below are literal: they match `skill` names.
# shellcheck disable=SC2016
problems=$(
  # shellcheck disable=SC2086
  for file in $sources; do
    [ -f "$file" ] || continue
    from=${file#.agents/skills/}
    from=${from%%/*}
    tr '\n' ' ' <"$file" | tr -s ' ' |
      grep -oE '"[^"]+" in (the )?`[a-z-]+`|(see|as) "[^"]+"( [^i]|\))' |
      sed -E -e 's/^"([^"]+)" in (the )?`([a-z-]+)`$/\3|\1/' \
        -e 's/^(see|as) "([^"]+)".*$/|\2/' |
      while IFS='|' read -r skill section; do
        target=.agents/skills/${skill:-$from}/SKILL.md
        if [ ! -f "$target" ]; then
          case $shared in
            (*" $from "*) continue ;;
          esac
          echo "$file: no skill named $skill"
        elif ! cat "$target" "${target%/SKILL.md}"/references/*.md 2>/dev/null |
          grep -qF -e "# $section" -e "**$section"; then
          echo "$file: no \"$section\" in ${skill:-this file}"
        fi
      done
  done
  [ "$1" = --references ] || exit 0
  for file in .agents/skills/*/SKILL.md .agents/skills/*/references/*.md; do
    [ -f "$file" ] || continue
    from=${file#.agents/skills/}
    from=${from%%/*}
    grep -nE '(^|[^/A-Za-z0-9_.-])(references|templates)/[A-Za-z0-9_.-]' "$file" |
      sed -E "s|^([0-9]+):.*|$file:\1: a path that does not start at the repository root|"
    for path in $(tr '\n' ' ' <"$file" | grep -oE '`[^`]*`' |
      grep -oE '\.agents/skills/[A-Za-z0-9_./-]*' | sed 's/[.]*$//' | sort -u); do
      [ -e "$path" ] || [ "$path" = .agents/skills/.baseline ] && continue
      skill=${path#.agents/skills/}
      if [ ! -d ".agents/skills/${skill%%/*}" ]; then
        case $shared in
          (*" $from "*) continue ;;
        esac
      fi
      echo "$file: no $path"
    done
  done
)
[ -z "$problems" ] && exit 0
echo "$problems"
exit 1
