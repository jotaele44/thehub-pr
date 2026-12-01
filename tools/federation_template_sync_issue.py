#!/usr/bin/env python3
"""Keep one thehub-pr issue listing the producers that need a template sync.

``.github/workflows/federation-template-sync.yml`` re-renders every producer and
classifies it with ``tools/federation_template_sync_pr.sh`` (its RESULT_FILE).
The workflow's built-in token can write issues in this repository but cannot
push to the producers, so this script turns those results into a to-do list:
one issue titled ``TITLE``, opened or updated while any producer has drift that
a sync PR must carry, and closed with a comment once none does. A Claude Code
session, or a person, then opens the sync PRs
(federation-templates/README.md, "Auto-propagation").

Results file: one ``<producer> <outcome>`` line per producer, where outcome is
``clean``, ``pin-only``, ``drift`` or ``error``. Exit status is 1 when any
producer is ``error`` (the issue is then never closed, since its state is
unknown), else 0.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Protocol

TITLE = "Federation template sync needed"
BOT = "github-actions[bot]"
OWNER = "jotaele44"
SYNC_BRANCH = "federation-template-sync"
OUTCOMES = ("clean", "pin-only", "drift", "error")
MARKER = "<!-- managed by .github/workflows/federation-template-sync.yml; edits are overwritten -->"
LABELS = {
    "clean": "in sync",
    "pin-only": "in sync (only its pin would move; no PR needed)",
    "drift": "**needs a sync PR**",
    "error": "**error**: could not clone, render or classify it (see the run)",
}


class Api(Protocol):
    def request(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        """Send one REST call and return the decoded JSON (None when empty)."""


class GitHubApi:
    """Minimal GitHub REST client on the standard library."""

    def __init__(self, token: str, base_url: str = "https://api.github.com") -> None:
        self._token = token
        self._base = base_url.rstrip("/")

    def request(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(
            self._base + path,
            data=data,
            method=method,
            headers={
                "Authorization": f"Bearer {self._token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "thehub-pr-federation-template-sync",
                **({"Content-Type": "application/json"} if data is not None else {}),
            },
        )
        with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 - fixed https base
            raw = resp.read()
        return json.loads(raw) if raw else None


def parse_results(text: str) -> list[tuple[str, str]]:
    """Parse ``<producer> <outcome>`` lines; anything unrecognised is an error."""
    results: list[tuple[str, str]] = []
    for line in text.splitlines():
        parts = line.split()
        if not parts:
            continue
        repo = parts[0]
        outcome = parts[1] if len(parts) == 2 and parts[1] in OUTCOMES else "error"
        results.append((repo, outcome))
    return results


def find_issue(api: Api, repository: str) -> dict[str, Any] | None:
    """The open issue this workflow manages: exact title, opened by the bot."""
    creator = urllib.parse.quote(BOT)
    page = 1
    while True:
        items = api.request(
            "GET",
            f"/repos/{repository}/issues?state=open&creator={creator}&per_page=100&page={page}",
        ) or []
        for item in items:
            if "pull_request" in item:
                continue
            if item.get("title") == TITLE and (item.get("user") or {}).get("login") == BOT:
                return item
        if len(items) < 100:
            return None
        page += 1


def render_body(results: list[tuple[str, str]], hub_sha: str, run_url: str) -> str:
    needing = [repo for repo, outcome in results if outcome == "drift"]
    rows = "\n".join(f"| {repo} | {LABELS[outcome]} |" for repo, outcome in results)
    manual = "\n".join(
        f"git clone https://github.com/{OWNER}/{repo}.git\n"
        f"python thehub-pr/tools/render_federation_templates.py --repo {repo} "
        f"--repo-root {repo} --template-ref {hub_sha}"
        for repo in needing
    )
    open_prs = ", ".join(
        f"[{repo}](https://github.com/{OWNER}/{repo}/pulls?q=is%3Apr+is%3Aopen+head%3A{SYNC_BRANCH})"
        for repo in needing
    )
    return f"""{MARKER}
Rendering the shared federation templates at {OWNER}/thehub-pr@{hub_sha} changes rendered
files in the producers marked below. Each keeps running its older shared files, and its
drift gate stays green on its old pin, until a sync PR merges there.

| Producer | Result |
|---|---|
{rows}

Latest check: {run_url}

### Sync with Claude (no token needed)

In a Claude Code session that can reach thehub-pr and these producers, ask:

> Sync the producers listed in thehub-pr's open issue "{TITLE}". You may push the `{SYNC_BRANCH}` branch in each of them.

For each producer it re-renders at thehub-pr's current `main` with
`tools/render_federation_templates.py --template-ref <that commit>`, then runs
`tools/federation_template_sync_pr.sh` inside the producer. That script pushes the standing
`{SYNC_BRANCH}` branch and opens or updates its PR with Claude's own GitHub access.

### Or by hand

```bash
{manual}
```

Then commit the changes in each producer and open a PR there.

Open sync PRs, if any: {open_prs}

This issue closes itself when a later run of federation-template-sync (daily, or after any
template change) finds every producer in sync.
"""


def sync_issue(
    api: Api,
    repository: str,
    results: list[tuple[str, str]],
    hub_sha: str,
    run_url: str,
) -> str:
    """Create, update or close the issue. Returns what was done, for the log."""
    outcomes = {outcome for _, outcome in results}
    issue = find_issue(api, repository)
    if "drift" in outcomes:
        body = render_body(results, hub_sha, run_url)
        if issue is None:
            created = api.request("POST", f"/repos/{repository}/issues", {"title": TITLE, "body": body})
            return f"opened #{created['number']}"
        api.request("PATCH", f"/repos/{repository}/issues/{issue['number']}", {"body": body})
        return f"updated #{issue['number']}"
    if "error" in outcomes:
        # A producer could not be checked, so "nothing needs a sync" is not known.
        return "left unchanged (a producer could not be checked)"
    if issue is None:
        return "nothing to do"
    number = issue["number"]
    api.request(
        "POST",
        f"/repos/{repository}/issues/{number}/comments",
        {"body": f"Every producer matches the federation templates at {OWNER}/thehub-pr@{hub_sha} "
                 f"(a moved pin alone needs no PR). Closing. Checked by {run_url}"},
    )
    api.request(
        "PATCH",
        f"/repos/{repository}/issues/{number}",
        {"state": "closed", "state_reason": "completed"},
    )
    return f"closed #{number}"


def main(argv: list[str] | None = None, api: Api | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--results", type=Path, required=True)
    parser.add_argument("--hub-sha", required=True)
    parser.add_argument("--run-url", required=True)
    parser.add_argument("--repository", default=os.environ.get("GITHUB_REPOSITORY", f"{OWNER}/thehub-pr"))
    args = parser.parse_args(argv)

    results = parse_results(args.results.read_text(encoding="utf-8"))
    if not results:
        print("error: the results file lists no producers", file=sys.stderr)
        return 1
    if api is None:
        token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
        if not token:
            print("error: GH_TOKEN (the workflow's built-in token) is required", file=sys.stderr)
            return 2
        api = GitHubApi(token, os.environ.get("GITHUB_API_URL", "https://api.github.com"))

    for repo, outcome in results:
        print(f"{repo}: {outcome}")
    print(f"Issue \"{TITLE}\": {sync_issue(api, args.repository, results, args.hub_sha, args.run_url)}")
    errors = [repo for repo, outcome in results if outcome == "error"]
    if errors:
        print(f"error: could not check {', '.join(errors)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
