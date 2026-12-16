#!/bin/sh
# Starts and ends the worktree of one job.
#   sh .agents/skills/guidelines/worktree.sh new <branch>
#     a worktree in .worktrees/<branch>, on a new branch from the latest
#     origin/<branch setting>; prints its path
#   sh .agents/skills/guidelines/worktree.sh done <branch>
#     after the merge, from outside that worktree: removes the worktree
#     and the branch where the merge left them, pulls the main checkout,
#     and says when the dependencies changed. It keeps both, and exits 1,
#     when the branch has commits that are not on origin/<branch setting>
#     and no merged PR ended at its last commit.
set -e
command=$1
name=$2
case $command in new | done) ;; *)
  echo "usage: worktree.sh new|done <branch>" >&2
  exit 2
  ;;
esac
[ -n "$name" ] || { echo "usage: worktree.sh $command <branch>" >&2; exit 2; }
script=$(cd "$(dirname "$0")" && pwd)/settings.sh
root=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
base=$(cd "$root" && sh "$script" branch)

if [ "$command" = new ]; then
  path=$root/.worktrees/$name
  git -C "$root" fetch -q origin "$base"
  git -C "$root" worktree add -q "$path" -b "$name" "origin/$base"
  echo "$path"
  exit 0
fi

if tip=$(git -C "$root" rev-parse -q --verify "refs/heads/$name"); then
  git -C "$root" fetch -q origin "$base"
  if [ "$(git -C "$root" rev-list --count "origin/$base..$tip")" != 0 ] &&
    ! gh pr list --head "$name" --state merged --json headRefOid --jq '.[].headRefOid' 2>/dev/null |
      grep -qx "$tip"; then
    echo "Branch $name has commits that are not merged: nothing on origin/$base or in a merged PR holds them. Merge its PR first. To drop the work, remove the worktree and the branch yourself." >&2
    exit 1
  fi
fi
path=$(git worktree list --porcelain |
  awk -v ref="refs/heads/$name" '/^worktree /{p=substr($0,10)} $0=="branch " ref {print p}')
if [ -n "$path" ]; then
  case $(pwd -P)/ in
    "$(cd "$path" && pwd -P)"/*)
      echo "Leave the worktree first: cd $root" >&2
      exit 1
      ;;
  esac
  git -C "$root" worktree remove "$path"
fi
[ -z "$tip" ] || git -C "$root" branch -D "$name"
git -C "$root" worktree prune
if [ "$(git -C "$root" branch --show-current)" != "$base" ]; then
  echo "The main checkout is not on $base: switch it and pull." >&2
  exit 0
fi
before=$(git -C "$root" rev-parse HEAD)
git -C "$root" pull -q --ff-only
if git -C "$root" diff --name-only "$before" HEAD |
  grep -qE '(^|/)(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.(toml|lock)|pyproject\.toml|poetry\.lock|uv\.lock|requirements[^/]*\.txt|Pipfile(\.lock)?|Gemfile(\.lock)?|composer\.(json|lock)|go\.(mod|sum))$'; then
  echo "The dependencies changed: install them in $root (\"Setup\" in the project skill)."
fi
