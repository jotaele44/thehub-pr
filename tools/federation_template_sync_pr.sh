#!/usr/bin/env bash
# Classify one producer's federation-template drift and, given a credential
# that can push to it, open or refresh its sync pull request.
#
# Run it from inside a producer checkout, after render_federation_templates.py
# --template-ref has re-rendered it (federation-templates/README.md,
# "Auto-propagation"). .github/workflows/federation-template-sync.yml runs it
# with no credential, to classify each producer for the hub's sync issue. A
# Claude Code session runs it with its own GitHub access to open the PRs.
#
# Environment:
#   REPO         producer repository name, e.g. aguayluz-pr (required)
#   HUB_SHA      the thehub-pr commit the render used (required)
#   OWNER        repository owner (default: jotaele44)
#   GH_TOKEN     set when git and gh can write to the producer; empty means dry run
#   RESULT_FILE  optional; receives one word: clean, pin-only, drift (dry run),
#                opened, updated, or error
#   SYNC_BRANCH  optional; the standing branch (default federation-template-sync)
#
# Outcomes, in order:
#   1. GH_TOKEN set and the producer refuses a dry-run push: error, exit 1. This
#      runs before the drift checks, so a run with no drift still tests access.
#   2. No drift: notice, exit 0.
#   3. Only the PRII_TEMPLATE_REF value in template-drift.yml moved: notice,
#      exit 0, no PR. The rendered files already match, so the producer keeps
#      its current pin until a template change actually reaches it.
#   4. Drift and no GH_TOKEN: dry-run warning and job summary, exit 0.
#   5. Drift and GH_TOKEN: commit, force-push the standing branch, then update
#      its open PR or open one.
# Steps 2 and 3 warn when a sync PR is still open, because it no longer carries
# anything the producer needs.
set -euo pipefail

: "${REPO:?REPO is required}"
: "${HUB_SHA:?HUB_SHA is required}"
OWNER="${OWNER:-jotaele44}"
GH_TOKEN="${GH_TOKEN:-}"

BRANCH="${SYNC_BRANCH:-federation-template-sync}"
PIN_FILE=".github/workflows/template-drift.yml"
PERMISSIONS="Contents, Pull requests and Workflows: Read and write"
HUB_SHORT="${HUB_SHA:0:12}"
PULLS="repos/$OWNER/$REPO/pulls"

record() {
  [ -z "${RESULT_FILE:-}" ] || printf '%s\n' "$1" > "$RESULT_FILE"
}

fail() {
  record error
  echo "::error title=Cannot sync $REPO::$1 The GitHub access in use needs $PERMISSIONS on $OWNER/$REPO. See federation-templates/README.md, \"Auto-propagation\"."
  exit 1
}

open_pr_number() {
  gh api "$PULLS?head=$OWNER:$BRANCH&state=open" --jq '.[0].number // empty'
}

warn_if_sync_pr_open() {
  [ -n "$GH_TOKEN" ] || return 0
  local number
  if ! number="$(open_pr_number)"; then
    echo "::warning::Could not list $OWNER/$REPO pull requests to look for an open sync PR."
    return 0
  fi
  if [ -n "$number" ]; then
    echo "::warning title=Stale sync PR::$OWNER/$REPO#$number is open, but $REPO already matches thehub-pr@$HUB_SHORT without it. Close it."
  fi
}

# The renderer rewrites exactly this line (render_federation_templates.py,
# _TEMPLATE_REF_LINE); blank its value so two copies compare equal otherwise.
blank_pin() {
  sed -E 's/^([[:space:]]*PRII_TEMPLATE_REF:[[:space:]]*)[0-9a-f]{40}[[:space:]]*$/\1/'
}

only_pin_moved() {
  [ -z "$(git status --porcelain -- . ":(exclude)$PIN_FILE")" ] || return 1
  git cat-file -e "HEAD:$PIN_FILE" 2>/dev/null || return 1
  [ -f "$PIN_FILE" ] || return 1
  cmp -s <(git show "HEAD:$PIN_FILE" | blank_pin) <(blank_pin < "$PIN_FILE")
}

# 1. Preflight. A dry run still makes the remote check write access.
if [ -n "$GH_TOKEN" ]; then
  if ! out="$(git push --dry-run --force origin "HEAD:refs/heads/$BRANCH" 2>&1)"; then
    printf '%s\n' "$out" >&2
    fail "A dry-run push to $OWNER/$REPO was refused."
  fi
fi

# 2. No drift. --porcelain also lists untracked files, so a newly rendered
#    target counts as drift.
if [ -z "$(git status --porcelain)" ]; then
  echo "::notice::$REPO already matches the canonical templates."
  record clean
  warn_if_sync_pr_open
  exit 0
fi

echo "Drift detected in $REPO:"
git status --short

# 3. Pin-only.
if only_pin_moved; then
  echo "::notice::$REPO: only PRII_TEMPLATE_REF would change. Its rendered files already match thehub-pr@$HUB_SHORT, so no sync PR is opened and it keeps its current pin."
  record pin-only
  warn_if_sync_pr_open
  exit 0
fi

# 4. Dry run. Drift that is not propagated must not read as a quiet success:
# the producer keeps running older shared files until someone acts.
if [ -z "$GH_TOKEN" ]; then
  record drift
  echo "::warning::$REPO drifted from thehub-pr@$HUB_SHORT and needs a sync PR; this run has no write access to it (dry run). The hub issue \"Federation template sync needed\" lists it."
  {
    echo "### $REPO: drift not propagated (dry run)"
    echo
    echo "This run cannot push to $REPO, so no sync PR was opened. Ask Claude to sync"
    echo "the producers listed in thehub-pr's \"Federation template sync needed\" issue,"
    echo "or re-render with"
    echo "\`python tools/render_federation_templates.py --repo $REPO --repo-root ../$REPO --template-ref $HUB_SHA\`"
    echo "and open the PR by hand. Files that would change:"
    echo
    echo '```'
    git status --short
    echo '```'
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 0
fi

# 5. Sync.
git config user.name "prii-federation-bot"
git config user.email "noreply@github.com"
git checkout -q -B "$BRANCH"
git add -A
git commit -q \
  -m "chore: sync shared federation boilerplate from thehub-pr@$HUB_SHORT" \
  -m "Re-rendered the shared federation templates (which can carry action-pin bumps in the rendered workflows) and rebound the drift gate's PRII_TEMPLATE_REF to $OWNER/thehub-pr@$HUB_SHA with thehub-pr's tools/federation_template_sync_pr.sh."

if ! out="$(git push --force origin "HEAD:refs/heads/$BRANCH" 2>&1)"; then
  printf '%s\n' "$out" >&2
  fail "Pushing $BRANCH to $OWNER/$REPO was refused after the dry run passed. A refusal that names a workflow file means Workflows: Read and write is missing."
fi
printf '%s\n' "$out"

title="Sync shared federation boilerplate from thehub-pr@$HUB_SHORT"
body="Automated re-render of the shared boilerplate from \`thehub-pr/federation-templates\` at $OWNER/thehub-pr@$HUB_SHA, including the drift gate's \`PRII_TEMPLATE_REF\` binding to that commit. The canonical templates changed; this brings $REPO's copies back in sync so its template-drift check passes. Action-pin bumps in rendered workflows arrive this way: Dependabot skips those files here and bumps the templates in thehub-pr.

The \`$BRANCH\` branch is regenerated from \`main\` and force-pushed whenever a thehub-pr template change reaches $REPO, and this PR is updated to match. Do not push to it by hand: change the template in thehub-pr, or ask Claude to sync this producer again to refresh this PR."

number="$(open_pr_number)" || fail "Pushed $BRANCH, but could not list $OWNER/$REPO pull requests."
if [ -n "$number" ]; then
  url="$(gh api -X PATCH "$PULLS/$number" -f title="$title" -f body="$body" --jq '.html_url')" \
    || fail "Pushed $BRANCH, but could not update $OWNER/$REPO#$number."
  record updated
  echo "::notice::Updated $url for thehub-pr@$HUB_SHORT."
else
  url="$(gh api -X POST "$PULLS" -f title="$title" -f head="$BRANCH" -f base=main -f body="$body" --jq '.html_url')" \
    || fail "Pushed $BRANCH, but could not open its pull request on $OWNER/$REPO."
  record opened
  echo "::notice::Opened $url for thehub-pr@$HUB_SHORT."
fi
