#!/bin/sh
# Checks that jq and yq are there, the tools the skills' scripts need
# beside git and gh, and says how to get one that is missing. It installs
# nothing: that is the maintainer's call.
#   sh .agents/skills/guidelines/setup.sh
# A script sources this file and names what it needs: setup_need jq yq.
# yq is github.com/mikefarah/yq, not the Python tool of that name. Exits 1
# when a tool is missing.
setup_need() {
  setup_missing=0
  for setup_tool in "$@"; do
    case $setup_tool in
      yq)
        command -v yq >/dev/null && yq --version 2>&1 | grep -q mikefarah && continue
        echo "setup.sh: yq (github.com/mikefarah/yq) is missing: install it (brew install yq, or its release from that page), then run this again." >&2
        ;;
      *)
        command -v "$setup_tool" >/dev/null && continue
        echo "setup.sh: $setup_tool is missing: install it (brew install $setup_tool, or the system's package manager), then run this again." >&2
        ;;
    esac
    setup_missing=1
  done
  [ "$setup_missing" = 0 ] || exit 1
}

case $0 in setup.sh | */setup.sh) setup_need jq yq ;; esac
