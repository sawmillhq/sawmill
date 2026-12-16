#!/bin/sh
# Creates the labels the skills use, where the repository lacks them.
#   sh .agents/skills/guidelines/labels.sh
have=$(gh label list --limit 500 --json name --jq '.[].name')
for label in bug enhancement chore documentation question wontfix housekeeping too-big automerge; do
  printf '%s\n' "$have" | grep -qx "$label" || gh label create "$label"
done
