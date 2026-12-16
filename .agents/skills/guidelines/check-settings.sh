#!/bin/sh
# Lists every setting in .agents/settings.yml that the skills don't know,
# and every value they don't know ("Settings" in the guidelines skill).
# Needs yq (https://github.com/mikefarah/yq) and jq, which GitHub's runners
# have. Run from the repository root:
#   sh .agents/skills/guidelines/check-settings.sh [file]
# It prints nothing and exits 0 when the file is fine, or isn't there.
file=${1:-.agents/settings.yml}
[ -f "$file" ] || exit 0

# The categories in .agents/skills/unattended-work/references/categories.md.
categories='dependencies typos links accessibility bug-fixes tests lessons reverts docs seo new-tests unused-code refactors performance ui-fixes wording features major-updates new-dependencies'

json=$(yq -o=json '.' "$file") || exit 1
problems=$(
  printf '%s\n' "$json" | jq -r --arg categories "$categories" '
    def settings($at; $known):
      if . == null then empty
      elif type != "object" then "\($at) holds settings, not a value"
      else keys_unsorted[] | select(IN($known[]) | not)
        | "\($at).\(.) is not a setting" end;
    def one_of($at; $values):
      if . == null or IN($values[]) then empty
      else "\($at) is \(tojson), not one of: \($values | join(", "))" end;
    def text($at; $pattern; $what):
      if . == null or ((type == "string" or type == "number") and (tostring | test($pattern)))
      then empty else "\($at) is \(tojson), not \($what)" end;
    def names($at; $known):
      if type != "array" then "\($at) is \(tojson), not a list"
      else .[] | select(IN($known[]) | not)
        | "\($at) has \(tojson), not one of: \($known | join(", "))" end;
    def skill_names($at):
      if type != "array" then "\($at) is \(tojson), not a list"
      else .[] | select((type == "string" and test("^[a-z0-9][a-z0-9-]*$")) | not)
        | "\($at) has \(tojson), not the name of a skill" end;
    def count($at):
      if . == null or (type == "number" and . >= 0 and . == floor) then empty
      else "\($at) is \(tojson), not a whole number" end;

    (if . == null then {} else . end) as $all
    | if ($all | type) != "object" then "the file holds settings, not a value" else
      ($all | keys_unsorted[]
        | select(IN("skills", "branch", "merge-method", "involvement",
          "unattended") | not)
        | "\(.) is not a setting"),
      ($all.skills | settings("skills"; ["baseline", "ref", "use", "ignore", "updates"])),
      ($all.involvement | settings("involvement"; ["plan", "review", "merge"])),
      ($all.unattended | settings("unattended"; ["merge-without-review",
        "prs-per-run", "review-queue", "max-lines", "max-lines-unreviewed"])),
      ($all.branch | text("branch"; "^[A-Za-z0-9_./-]+$"; "the name of a branch")),
      ($all."merge-method" | one_of("merge-method"; ["merge", "squash", "rebase"])),
      (($all.skills | objects) as $skills
        | ($skills.baseline | text("skills.baseline";
            "^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$"; "a repository (owner/name)")),
          ($skills.ref | text("skills.ref"; "^[A-Za-z0-9_./-]+$";
            "a branch, tag or commit")),
          ($skills.updates | one_of("skills.updates"; ["review", "merge"])),
          ($skills.use | select(. != null and . != "all")
            | skill_names("skills.use"),
              (arrays | if IN(.[]; "project") then
                "skills.use has \"project\", which is never shared" else empty end,
                if IN(.[]; "guidelines") then empty else
                "skills.use leaves out \"guidelines\", which the other skills need" end)),
          ($skills.ignore | select(. != null) | skill_names("skills.ignore"),
            (arrays | if IN(.[]; "guidelines") then
              "skills.ignore has \"guidelines\", which the other skills need"
              else empty end))),
      (($all.involvement | objects) as $involvement
        | ($involvement.plan | one_of("involvement.plan"; ["never", "larger", "always"])),
          ($involvement.review | one_of("involvement.review";
            ["on-pr", "before-pr", "all-but-low-risk"])),
          ($involvement.merge | one_of("involvement.merge"; ["agent", "maintainer"]))),
      (($all.unattended | objects) as $unattended
        | ($unattended."merge-without-review"
            | select(. != null and . != "all" and . != "none")
            | names("unattended.merge-without-review"; $categories | split(" "))),
          ($unattended."prs-per-run" | count("unattended.prs-per-run")),
          ($unattended."review-queue" | count("unattended.review-queue")),
          ($unattended."max-lines" | count("unattended.max-lines")),
          ($unattended."max-lines-unreviewed" | count("unattended.max-lines-unreviewed")))
      end'
) || exit 1
[ -z "$problems" ] && exit 0
echo "$problems"
exit 1
