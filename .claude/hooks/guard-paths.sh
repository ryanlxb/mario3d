#!/usr/bin/env bash
# PreToolUse hook: block writes to protected paths.
# exit 2 => tool call denied, stderr is fed back to the model.
set -uo pipefail

input=$(cat)

extract_path() {
  if command -v python3 >/dev/null 2>&1; then
    printf '%s' "$input" | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print(""); raise SystemExit
ti = d.get("tool_input") or {}
print(ti.get("file_path") or ti.get("path") or "")
'
  else
    printf '%s' "$input" | sed -n 's/.*"file_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p'
  fi
}

path="$(extract_path)"
[ -z "${path}" ] && exit 0

block() {
  printf 'BLOCKED: %s\npath: %s\n' "$1" "${path}" >&2
  exit 2
}

case "${path}" in
  */acceptance/*|acceptance/*|*/MANIFEST.sha256|MANIFEST.sha256)
    block "acceptance assets are read-only for the implementer. If a criterion is wrong, mark the card needs-human instead." ;;
  */.claude/*|.claude/*)
    block "harness config is protected. Ask a human to change it." ;;
  */.github/*|.github/*)
    block "CI config is protected. Ask a human to change it." ;;
  */CLAUDE.md|CLAUDE.md)
    block "project conventions are human-maintained." ;;
esac

exit 0
