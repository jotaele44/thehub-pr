#!/usr/bin/env python3
"""Fail-closed remote completion audit for the PRII federation.

This gate intentionally does not certify local worktrees, private fixtures, source
exhaustion, or production readiness. It classifies the *remote GitHub* PR surface
using current-base evidence and emits a machine-readable ledger.

Current-base evidence is CI on the PR's current merge commit when any exists. GitHub
Actions ``pull_request`` runs report their checks on the PR head commit, not on the
merge commit, so in practice that surface is usually empty. The gate then accepts the
head commit's checks, but only when the head already contains the observed ``main``
tip (so the head *is* the current-base result) and GitHub reports the PR ``clean``.
Anything short of that stays BLOCKED.
"""
from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

API = "https://api.github.com"
GQL = "https://api.github.com/graphql"
TERMINAL_SUCCESS = {"success", "neutral", "skipped"}
ACTIONABLE_STATES = {
    "MERGE_READY",
    "REBASE_REQUIRED",
    "STACK_REWRITE_REQUIRED",
    "STACKED",
    "UNRESOLVED",
}
BLOCK_MARKERS = {
    "EVIDENCE_BLOCKED": "EVIDENCE_BLOCKED",
    "LOCAL_BLOCKED": "LOCAL_BLOCKED",
    "PUBLIC_SOURCE_EXHAUSTION_OPEN": "PUBLIC_SOURCE_EXHAUSTION_OPEN",
    "PUBLIC_SOURCE_EXHAUSTION = OPEN": "PUBLIC_SOURCE_EXHAUSTION_OPEN",
    "PUBLIC_SOURCE_EXHAUSTION=OPEN": "PUBLIC_SOURCE_EXHAUSTION_OPEN",
    "STACK_REWRITE_REQUIRED": "STACK_REWRITE_REQUIRED",
    "REBASE_AND_RETEST": "REBASE_REQUIRED",
}
REQUEST_TIMEOUT_SECONDS = 15
REQUEST_RETRIES = 2
RETRYABLE_HTTP_CODES = {429, 500, 502, 503, 504}


def is_rate_limit_error(message: str) -> bool:
    lowered = message.lower()
    return "api rate limit exceeded" in lowered or "rate limit exceeded" in lowered


@dataclass
class Disposition:
    repository: str
    number: int
    title: str
    head_sha: str
    base_ref: str
    base_sha: str
    observed_main_sha: str
    merge_sha: str | None
    draft: bool
    state: str
    reasons: list[str]
    head_checks_total: int = 0
    head_checks_non_success: int = 0
    merge_checks_total: int = 0
    merge_checks_non_success: int = 0
    unresolved_review_threads: int = 0
    overlap_paths: list[str] | None = None


def request_json(url: str, token: str, *, method: str = "GET", body: dict[str, Any] | None = None) -> Any:
    data = None if body is None else json.dumps(body).encode()
    last_error: Exception | None = None
    for attempt in range(REQUEST_RETRIES + 1):
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Accept", "application/vnd.github+json")
        req.add_header("Authorization", f"Bearer {token}")
        req.add_header("User-Agent", "thehub-federation-completion-gate")
        req.add_header("X-GitHub-Api-Version", "2022-11-28")
        if body is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as r:
                return json.load(r)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            if exc.code not in RETRYABLE_HTTP_CODES or attempt >= REQUEST_RETRIES:
                raise RuntimeError(f"GitHub API {exc.code} for {url}: {detail}") from exc
            last_error = RuntimeError(f"GitHub API {exc.code} for {url}: {detail}")
            retry_after = exc.headers.get("Retry-After")
            delay = int(retry_after) if retry_after and retry_after.isdigit() else 2**attempt
        except (TimeoutError, urllib.error.URLError, OSError, http.client.HTTPException) as exc:
            if attempt >= REQUEST_RETRIES:
                raise RuntimeError(f"GitHub API transport error for {url}: {exc}") from exc
            last_error = exc
            delay = 2**attempt
        print(
            json.dumps(
                {
                    "event": "github_api_retry",
                    "attempt": attempt + 1,
                    "max_attempts": REQUEST_RETRIES + 1,
                    "delay_seconds": delay,
                    "url": url,
                    "error": str(last_error),
                },
                sort_keys=True,
            ),
            flush=True,
        )
        time.sleep(delay)
    raise RuntimeError(f"GitHub API request exhausted retries for {url}: {last_error}")


def paged(url: str, token: str) -> list[Any]:
    out: list[Any] = []
    page = 1
    while True:
        sep = "&" if "?" in url else "?"
        batch = request_json(f"{url}{sep}per_page=100&page={page}", token)
        if not isinstance(batch, list):
            raise RuntimeError(f"Expected list from {url}")
        out.extend(batch)
        if len(batch) < 100:
            return out
        page += 1


def graphql(token: str, query: str, variables: dict[str, Any]) -> Any:
    payload = request_json(GQL, token, method="POST", body={"query": query, "variables": variables})
    if payload.get("errors"):
        raise RuntimeError(f"GitHub GraphQL error: {payload['errors']}")
    return payload["data"]


def unresolved_threads(owner: str, repo: str, number: int, token: str) -> int:
    query = """
    query($owner:String!, $repo:String!, $number:Int!, $after:String) {
      repository(owner:$owner, name:$repo) {
        pullRequest(number:$number) {
          reviewThreads(first:100, after:$after) {
            nodes { isResolved }
            pageInfo { hasNextPage endCursor }
          }
        }
      }
    }
    """
    count = 0
    after = None
    while True:
        data = graphql(token, query, {"owner": owner, "repo": repo, "number": number, "after": after})
        threads = data["repository"]["pullRequest"]["reviewThreads"]
        count += sum(1 for n in threads["nodes"] if not n["isResolved"])
        if not threads["pageInfo"]["hasNextPage"]:
            return count
        after = threads["pageInfo"]["endCursor"]


def check_runs(owner: str, repo: str, sha: str, token: str) -> tuple[int, int, list[str]]:
    data = request_json(f"{API}/repos/{owner}/{repo}/commits/{sha}/check-runs?per_page=100", token)
    runs = data.get("check_runs", [])
    bad: list[str] = []
    for run in runs:
        conclusion = run.get("conclusion")
        status = run.get("status")
        if status != "completed" or conclusion not in TERMINAL_SUCCESS:
            bad.append(f"{run.get('name')}:{status}/{conclusion}")
    return len(runs), len(bad), bad


def changed_paths(owner: str, repo: str, number: int, token: str) -> set[str]:
    return {f["filename"] for f in paged(f"{API}/repos/{owner}/{repo}/pulls/{number}/files", token)}


def main_overlap(owner: str, repo: str, base_ref: str, head_sha: str, number: int, token: str) -> list[str]:
    # Discovery only. A current merge-result CI surface outranks path non-overlap;
    # path non-overlap alone is never sufficient promotion evidence.
    cmp1 = request_json(f"{API}/repos/{owner}/{repo}/compare/{urllib.parse.quote(base_ref, safe='')}...{head_sha}", token)
    merge_base = cmp1["merge_base_commit"]["sha"]
    cmp2 = request_json(f"{API}/repos/{owner}/{repo}/compare/{merge_base}...{urllib.parse.quote(base_ref, safe='')}", token)
    main_paths = {f["filename"] for f in cmp2.get("files", [])}
    return sorted(changed_paths(owner, repo, number, token) & main_paths)


def _head_contains_main(owner: str, repo: str, main_sha: str, head_sha: str, token: str) -> bool:
    """True only when the head already includes the observed main tip.

    ``compare/{main}...{head}`` reports ``behind_by`` = commits on main missing from the
    head. Zero means the head's own checks ran on code that includes current main. A
    missing or malformed answer is treated as "not contained" (fail closed).
    """
    data = request_json(f"{API}/repos/{owner}/{repo}/compare/{main_sha}...{head_sha}", token)
    behind_by = data.get("behind_by") if isinstance(data, dict) else None
    return isinstance(behind_by, int) and behind_by == 0


MERGEABLE_POLL_ATTEMPTS = 3
MERGEABLE_POLL_DELAY_SECONDS = 2


def resolve_mergeable_state(owner: str, repo: str, number: int, token: str) -> str | None:
    # GitHub computes mergeable_state asynchronously; a fresh or just-updated PR commonly
    # reads "unknown" for a few seconds, including genuinely conflicted ones. Poll a bounded
    # number of times for a definitive answer; the caller must treat a still-unknown result
    # as "not cleared," never as "no conflict."
    state: str | None = None
    for attempt in range(MERGEABLE_POLL_ATTEMPTS):
        pr_detail = request_json(f"{API}/repos/{owner}/{repo}/pulls/{number}", token)
        state = pr_detail.get("mergeable_state")
        if state not in (None, "unknown"):
            return state
        if attempt < MERGEABLE_POLL_ATTEMPTS - 1:
            time.sleep(MERGEABLE_POLL_DELAY_SECONDS)
    return state


def classify(repo_full: str, pr: dict[str, Any], observed_main_sha: str, token: str) -> Disposition:
    owner, repo = repo_full.split("/", 1)
    number = int(pr["number"])
    body = pr.get("body") or ""
    reasons: list[str] = []
    state = "UNRESOLVED"

    if pr.get("draft"):
        reasons.append("DRAFT")
    base_ref = str(pr["base"]["ref"])
    base_sha = str(pr["base"]["sha"])
    head_sha = str(pr["head"]["sha"])
    merge_sha = pr.get("merge_commit_sha")
    if base_ref != "main":
        reasons.append(f"STACKED_BASE:{base_ref}")
    elif base_sha != observed_main_sha:
        reasons.append(f"BASE_DRIFT:{base_sha}->{observed_main_sha}")

    for marker, disposition in BLOCK_MARKERS.items():
        if marker in body:
            reasons.append(marker)
            state = disposition

    head_total, head_bad, head_bad_names = check_runs(owner, repo, head_sha, token)
    if head_total == 0:
        reasons.append("NO_EXACT_HEAD_CHECKS")
    if head_bad:
        reasons.append("NON_GREEN_EXACT_HEAD_CHECKS:" + ",".join(head_bad_names[:10]))

    merge_total = 0
    merge_bad = 0
    merge_bad_names: list[str] = []
    if base_ref == "main":
        if not merge_sha:
            reasons.append("NO_CURRENT_MERGE_SHA")
        else:
            merge_total, merge_bad, merge_bad_names = check_runs(owner, repo, str(merge_sha), token)
            if merge_total == 0:
                reasons.append("NO_CURRENT_MERGE_CHECKS")
            if merge_bad:
                reasons.append("NON_GREEN_CURRENT_MERGE_CHECKS:" + ",".join(merge_bad_names[:10]))

    threads = unresolved_threads(owner, repo, number, token)
    if threads:
        reasons.append(f"UNRESOLVED_REVIEW_THREADS:{threads}")

    overlap: list[str] = []
    if base_ref == "main":
        overlap = main_overlap(owner, repo, base_ref, head_sha, number, token)
        if overlap:
            reasons.append(f"CURRENT_MAIN_PATH_OVERLAP:{len(overlap)}")

    # Base-SHA drift alone is not evidence of a real problem: main here advances many
    # times a day (scheduled refreshes, bot commits), so a PR's recorded base is almost
    # always behind the live tip regardless of whether it would still merge cleanly.
    # GitHub's own mergeable_state is the authoritative signal for an actual conflict.
    mergeable_state: str | None = None
    if base_ref == "main":
        mergeable_state = resolve_mergeable_state(owner, repo, number, token)
        if mergeable_state == "dirty":
            reasons.append("REAL_MERGE_CONFLICT")
        elif mergeable_state in (None, "unknown"):
            reasons.append("MERGEABLE_UNKNOWN_AFTER_RETRY")

    if state == "UNRESOLVED":
        if base_ref != "main":
            state = "STACKED"
        elif mergeable_state == "dirty":
            state = "REBASE_REQUIRED"
        elif mergeable_state in (None, "unknown"):
            # Fail closed: never presume MERGE_READY without a definitive mergeability
            # answer from GitHub, even if the merge-result CI happens to read green.
            state = "BLOCKED"
        elif pr.get("draft"):
            state = "BLOCKED"
        elif not merge_sha or merge_bad or threads:
            state = "BLOCKED"
        elif merge_total > 0:
            # Current-base merge-result CI is the preferred promotion evidence.
            state = "MERGE_READY"
        elif (
            mergeable_state == "clean"
            and head_total > 0
            and not head_bad
            and _head_contains_main(owner, repo, observed_main_sha, head_sha, token)
        ):
            # No checks on the merge commit (Actions reports pull_request runs on the
            # head). The head already contains current main, so its green checks ran on
            # the current-base result.
            reasons.append("HEAD_CHECKS_ON_CURRENT_BASE")
            state = "MERGE_READY"
        else:
            state = "BLOCKED"

    return Disposition(
        repository=repo_full,
        number=number,
        title=pr.get("title", ""),
        head_sha=head_sha,
        base_ref=base_ref,
        base_sha=base_sha,
        observed_main_sha=observed_main_sha,
        merge_sha=str(merge_sha) if merge_sha else None,
        draft=bool(pr.get("draft")),
        state=state,
        reasons=reasons,
        head_checks_total=head_total,
        head_checks_non_success=head_bad,
        merge_checks_total=merge_total,
        merge_checks_non_success=merge_bad,
        unresolved_review_threads=threads,
        overlap_paths=overlap,
    )


def resume_audit(
    path: str, cfg: dict[str, Any], token: str
) -> tuple[list[Disposition], list[str], dict[str, str], list[str]]:
    prior = json.loads(Path(path).read_text())
    if prior.get("schema_version") != 2:
        raise RuntimeError("resume ledger must use schema_version 2")
    if prior.get("repositories") != cfg["repositories"]:
        raise RuntimeError("resume ledger repository scope does not match config")
    if not prior.get("open_pr_denominator_complete") or prior.get("audit_truncated"):
        raise RuntimeError("resume ledger must contain a complete, non-truncated denominator")

    observed_main = dict(prior.get("observed_main_shas", {}))
    if set(observed_main) != set(cfg["repositories"]):
        raise RuntimeError("resume ledger does not contain every observed main SHA")
    rows = [Disposition(**row) for row in prior.get("rows", [])]
    if len(rows) != prior.get("open_pr_denominator"):
        raise RuntimeError("resume ledger row count does not match its denominator")

    retry_indexes = [i for i, row in enumerate(rows) if "AUDIT_EXCEPTION" in row.reasons]
    retried_keys = {(rows[i].repository, rows[i].number) for i in retry_indexes}
    errors = [
        error for error in prior.get("errors", [])
        if not any(error.startswith(f"{repo}#{number}:") for repo, number in retried_keys)
    ]
    resumed_rows: list[str] = []
    for index in retry_indexes:
        row = rows[index]
        repo_full = row.repository
        owner, repo = repo_full.split("/", 1)
        key = f"{repo_full}#{row.number}"
        print(json.dumps({"event": "audit_pr_resume", "repository": repo_full, "number": row.number}, sort_keys=True), flush=True)
        try:
            pr = request_json(f"{API}/repos/{owner}/{repo}/pulls/{row.number}", token)
            observed = {
                "head_sha": str(pr.get("head", {}).get("sha", "")),
                "base_ref": str(pr.get("base", {}).get("ref", "")),
                "base_sha": str(pr.get("base", {}).get("sha", "")),
                "merge_sha": str(pr.get("merge_commit_sha") or ""),
            }
            expected = {
                "head_sha": row.head_sha,
                "base_ref": row.base_ref,
                "base_sha": row.base_sha,
                "merge_sha": row.merge_sha or "",
            }
            if observed != expected:
                raise RuntimeError(f"RESUME_INPUT_DRIFT expected={expected} observed={observed}")
            rows[index] = classify(repo_full, pr, observed_main[repo_full], token)
            resumed_rows.append(key)
        except Exception as exc:
            errors.append(f"{key}: {exc}")
    return rows, errors, observed_main, resumed_rows


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default="federation/completion-gate.json")
    ap.add_argument("--out", default="artifacts/federation-completion-ledger.json")
    ap.add_argument("--fail-on-actionable", action="store_true")
    ap.add_argument(
        "--allow-rate-limit-partial",
        action="store_true",
        help="Exit 0 when the only audit errors are GitHub rate-limit errors. "
        "The ledger still records those errors and remains non-certifying.",
    )
    ap.add_argument(
        "--max-prs",
        type=int,
        default=0,
        help="Stop after classifying this many open PRs. Used only for non-certifying PR exercise runs.",
    )
    ap.add_argument(
        "--resume-from",
        help="Reuse a complete prior ledger and retry only rows marked AUDIT_EXCEPTION.",
    )
    args = ap.parse_args()

    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if not token:
        print("BLOCKED: GITHUB_TOKEN/GH_TOKEN is required", file=sys.stderr)
        return 2

    cfg = json.loads(Path(args.config).read_text())
    rows: list[Disposition] = []
    errors: list[str] = []
    truncated_reason: str | None = None
    observed_main: dict[str, str] = {}
    resumed_rows: list[str] = []
    resume_source_sha256: str | None = None
    repositories_to_scan = cfg["repositories"]
    if args.resume_from:
        resume_source_sha256 = hashlib.sha256(Path(args.resume_from).read_bytes()).hexdigest()
        rows, errors, observed_main, resumed_rows = resume_audit(args.resume_from, cfg, token)
        repositories_to_scan = []
    for repo_full in repositories_to_scan:
        owner, repo = repo_full.split("/", 1)
        print(json.dumps({"event": "audit_repo_start", "repository": repo_full}, sort_keys=True), flush=True)
        try:
            main_doc = request_json(f"{API}/repos/{owner}/{repo}/commits/main", token)
            main_sha = str(main_doc.get("sha", ""))
            if len(main_sha) != 40:
                raise RuntimeError(f"invalid main SHA: {main_sha!r}")
            observed_main[repo_full] = main_sha
            prs = paged(f"{API}/repos/{owner}/{repo}/pulls?state=open", token)
            for pr in prs:
                print(
                    json.dumps(
                        {
                            "event": "audit_pr_start",
                            "repository": repo_full,
                            "number": pr.get("number"),
                        },
                        sort_keys=True,
                    ),
                    flush=True,
                )
                try:
                    rows.append(classify(repo_full, pr, main_sha, token))
                except Exception as exc:  # fail closed per PR; preserve denominator
                    error = f"{repo_full}#{pr.get('number')}: {exc}"
                    errors.append(error)
                    rows.append(
                        Disposition(
                            repo_full,
                            int(pr.get("number", -1)),
                            pr.get("title", ""),
                            pr.get("head", {}).get("sha", ""),
                            pr.get("base", {}).get("ref", ""),
                            pr.get("base", {}).get("sha", ""),
                            main_sha,
                            pr.get("merge_commit_sha"),
                            bool(pr.get("draft")),
                            "UNRESOLVED",
                            ["AUDIT_EXCEPTION"],
                        )
                    )
                    if args.allow_rate_limit_partial and is_rate_limit_error(error):
                        truncated_reason = error
                        break
                if args.max_prs and len(rows) >= args.max_prs:
                    truncated_reason = f"PR_AUDIT_ROW_LIMIT:{args.max_prs}"
                    break
            if truncated_reason:
                break
        except Exception as exc:
            error = f"{repo_full}: {exc}"
            errors.append(error)
            if args.allow_rate_limit_partial and is_rate_limit_error(error):
                truncated_reason = error
                break

    counts: dict[str, int] = {}
    for row in rows:
        counts[row.state] = counts.get(row.state, 0) + 1
    actionable = {state: counts[state] for state in sorted(ACTIONABLE_STATES) if counts.get(state)}
    rate_limit_errors = [err for err in errors if is_rate_limit_error(err)]
    only_rate_limit_errors = bool(errors) and len(rate_limit_errors) == len(errors)
    certification = "PASS"
    if errors:
        certification = "PROVISIONAL_RATE_LIMIT_PARTIAL" if only_rate_limit_errors else "FAIL"
    elif truncated_reason:
        certification = "PROVISIONAL_TRUNCATED_PARTIAL"
    elif args.fail_on_actionable and actionable:
        certification = "FAIL_ACTIONABLE_RESIDUE"
    result = {
        "schema_version": 2,
        "scope": "REMOTE_GITHUB_ONLY",
        "certification": certification,
        "local_worktree_state": "BLOCKED_NOT_OBSERVED",
        "repositories": cfg["repositories"],
        "observed_main_shas": observed_main,
        "open_pr_denominator": len(rows),
        "open_pr_denominator_complete": truncated_reason is None,
        "audit_truncated": truncated_reason is not None,
        "truncation_reason": truncated_reason,
        "counts": dict(sorted(counts.items())),
        "actionable_counts": actionable,
        "errors": errors,
        "rate_limit_error_count": len(rate_limit_errors),
        "rows": [asdict(r) for r in rows],
        "resumed_from": Path(args.resume_from).name if args.resume_from else None,
        "resume_source_sha256": resume_source_sha256,
        "resumed_rows": resumed_rows,
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
    print(json.dumps(
        {k: result[k] for k in (
            "open_pr_denominator",
            "counts",
            "actionable_counts",
            "certification",
            "rate_limit_error_count",
            "errors",
        )},
        indent=2,
    ))

    if errors:
        if args.allow_rate_limit_partial and only_rate_limit_errors:
            return 0
        return 2
    if truncated_reason and args.max_prs:
        return 0
    if args.fail_on_actionable and actionable:
        # A completion claim fails while any current integration/reconciliation
        # residue remains. Explained evidence/local/source blockers may remain open.
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
