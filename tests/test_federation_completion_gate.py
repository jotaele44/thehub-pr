from __future__ import annotations

import importlib.util
import hashlib
import http.client
import io
import json
import sys
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "federation_completion_gate",
    ROOT / "scripts" / "federation_completion_gate.py",
)
assert SPEC and SPEC.loader
gate = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = gate
SPEC.loader.exec_module(gate)


SHA = "a" * 40


def _write_config(tmp_path: Path) -> Path:
    path = tmp_path / "completion-gate.json"
    path.write_text(json.dumps({"repositories": ["owner/repo"]}))
    return path


def _one_open_pr() -> list[dict[str, object]]:
    return [
        {
            "number": 7,
            "title": "Dependency refresh",
            "body": "",
            "draft": False,
            "base": {"ref": "main", "sha": SHA},
            "head": {"sha": "b" * 40},
            "merge_commit_sha": "c" * 40,
        }
    ]


def _two_open_prs() -> list[dict[str, object]]:
    first, second = _one_open_pr()[0], dict(_one_open_pr()[0])
    second["number"] = 8
    second["head"] = {"sha": "d" * 40}
    second["merge_commit_sha"] = "e" * 40
    return [first, second]


def test_request_json_retries_incomplete_response(monkeypatch):
    calls = 0

    def urlopen(request, timeout):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise http.client.IncompleteRead(b'{"ok":', 4)
        return io.BytesIO(b'{"ok": true}')

    monkeypatch.setattr(gate.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(gate.time, "sleep", lambda _: None)

    assert gate.request_json("https://api.github.test/resource", "token") == {"ok": True}
    assert calls == 2


def test_request_json_fails_closed_after_incomplete_response_retries(monkeypatch):
    calls = 0

    def urlopen(request, timeout):
        nonlocal calls
        calls += 1
        raise http.client.IncompleteRead(b'{"ok":', 4)

    monkeypatch.setattr(gate.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(gate.time, "sleep", lambda _: None)
    monkeypatch.setattr(gate, "REQUEST_RETRIES", 1)

    with pytest.raises(RuntimeError, match="GitHub API transport error"):
        gate.request_json("https://api.github.test/resource", "token")
    assert calls == 2


def test_pull_request_mode_can_record_rate_limit_partial(monkeypatch, tmp_path):
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"

    def request_json(url, token, *, method="GET", body=None):
        if url.endswith("/commits/main"):
            return {"sha": SHA}
        if "/pulls?state=open" in url:
            return _one_open_pr()
        if "/check-runs" in url:
            raise RuntimeError("GitHub API 403 for check-runs: API rate limit exceeded")
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "federation_completion_gate.py",
            "--config",
            str(config),
            "--out",
            str(out),
            "--allow-rate-limit-partial",
        ],
    )

    assert gate.main() == 0
    ledger = json.loads(out.read_text())
    assert ledger["certification"] == "PROVISIONAL_RATE_LIMIT_PARTIAL"
    assert ledger["open_pr_denominator_complete"] is False
    assert ledger["audit_truncated"] is True
    assert ledger["rate_limit_error_count"] == 1
    assert ledger["rows"][0]["state"] == "UNRESOLVED"
    assert ledger["rows"][0]["reasons"] == ["AUDIT_EXCEPTION"]


def test_completion_assertion_still_fails_closed_on_rate_limit(monkeypatch, tmp_path):
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"

    def request_json(url, token, *, method="GET", body=None):
        if url.endswith("/commits/main"):
            return {"sha": SHA}
        if "/pulls?state=open" in url:
            return _one_open_pr()
        if "/check-runs" in url:
            raise RuntimeError("GitHub API 403 for check-runs: API rate limit exceeded")
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "federation_completion_gate.py",
            "--config",
            str(config),
            "--out",
            str(out),
            "--fail-on-actionable",
        ],
    )

    assert gate.main() == 2
    ledger = json.loads(out.read_text())
    assert ledger["certification"] == "PROVISIONAL_RATE_LIMIT_PARTIAL"
    assert ledger["open_pr_denominator_complete"] is True
    assert ledger["audit_truncated"] is False
    assert ledger["rate_limit_error_count"] == 1


def test_rate_limit_partial_stops_crawl_after_first_rate_limit(monkeypatch, tmp_path):
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"
    check_run_calls = 0

    def request_json(url, token, *, method="GET", body=None):
        nonlocal check_run_calls
        if url.endswith("/commits/main"):
            return {"sha": SHA}
        if "/pulls?state=open" in url:
            return _two_open_prs()
        if "/check-runs" in url:
            check_run_calls += 1
            raise RuntimeError("GitHub API 403 for check-runs: API rate limit exceeded")
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "federation_completion_gate.py",
            "--config",
            str(config),
            "--out",
            str(out),
            "--allow-rate-limit-partial",
        ],
    )

    assert gate.main() == 0
    ledger = json.loads(out.read_text())
    assert check_run_calls == 1
    assert ledger["audit_truncated"] is True
    assert ledger["open_pr_denominator_complete"] is False
    assert ledger["open_pr_denominator"] == 1
    assert [row["number"] for row in ledger["rows"]] == [7]


def test_max_prs_marks_non_certifying_truncated_partial(monkeypatch, tmp_path):
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"

    def request_json(url, token, *, method="GET", body=None):
        if url.endswith("/commits/main"):
            return {"sha": SHA}
        if "/pulls?state=open" in url:
            return _two_open_prs()
        if url.endswith("/pulls/7"):
            return {"mergeable_state": "clean"}
        if "/check-runs" in url:
            return {"check_runs": []}
        if "/compare/" in url:
            return {"merge_base_commit": {"sha": SHA}, "files": []}
        if "/pulls/7/files" in url:
            return []
        raise AssertionError(url)

    def unresolved_threads(owner, repo, number, token):
        return 0

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(gate, "unresolved_threads", unresolved_threads)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "federation_completion_gate.py",
            "--config",
            str(config),
            "--out",
            str(out),
            "--max-prs",
            "1",
        ],
    )

    assert gate.main() == 0
    ledger = json.loads(out.read_text())
    assert ledger["certification"] == "PROVISIONAL_TRUNCATED_PARTIAL"
    assert ledger["open_pr_denominator_complete"] is False
    assert ledger["audit_truncated"] is True
    assert ledger["truncation_reason"] == "PR_AUDIT_ROW_LIMIT:1"
    assert ledger["open_pr_denominator"] == 1


def test_resume_retries_only_audit_exception_with_frozen_inputs(monkeypatch, tmp_path):
    config = _write_config(tmp_path)
    out = tmp_path / "resumed.json"
    prior_path = tmp_path / "prior.json"
    failed = gate.Disposition(
        "owner/repo", 7, "Dependency refresh", "b" * 40, "main", SHA,
        SHA, "c" * 40, False, "UNRESOLVED", ["AUDIT_EXCEPTION"],
    )
    prior_path.write_text(json.dumps({
        "schema_version": 2,
        "repositories": ["owner/repo"],
        "observed_main_shas": {"owner/repo": SHA},
        "open_pr_denominator": 1,
        "open_pr_denominator_complete": True,
        "audit_truncated": False,
        "errors": ["owner/repo#7: transient"],
        "rows": [gate.asdict(failed)],
    }))

    def request_json(url, token, *, method="GET", body=None):
        if url.endswith("/pulls/7"):
            return {**_one_open_pr()[0], "mergeable_state": "clean"}
        if "/check-runs" in url:
            return {"check_runs": [{"name": "test", "status": "completed", "conclusion": "success"}]}
        if "/compare/" in url:
            return {"merge_base_commit": {"sha": SHA}, "files": []}
        if "/pulls/7/files" in url:
            return []
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(gate, "unresolved_threads", lambda *args: 0)
    monkeypatch.setattr(sys, "argv", [
        "federation_completion_gate.py", "--config", str(config), "--out", str(out),
        "--resume-from", str(prior_path), "--fail-on-actionable",
    ])

    assert gate.main() == 3
    ledger = json.loads(out.read_text())
    assert ledger["errors"] == []
    assert ledger["resumed_from"] == "prior.json"
    assert ledger["resume_source_sha256"] == hashlib.sha256(prior_path.read_bytes()).hexdigest()
    assert ledger["resumed_rows"] == ["owner/repo#7"]
    assert ledger["rows"][0]["state"] == "MERGE_READY"


def test_base_drift_alone_no_longer_forces_rebase_required(monkeypatch, tmp_path):
    """main moves many times a day; a PR merely behind it, with no real conflict and
    green current-merge-result CI, must resolve MERGE_READY, not REBASE_REQUIRED."""
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"
    drifted_pr = _one_open_pr()[0]  # base.sha == SHA, but observed main below is "f"*40

    def request_json(url, token, *, method="GET", body=None):
        if url.endswith("/commits/main"):
            return {"sha": "f" * 40}
        if "/pulls?state=open" in url:
            return [drifted_pr]
        if url.endswith("/pulls/7"):
            return {"mergeable_state": "clean"}
        if "/check-runs" in url:
            return {"check_runs": [{"name": "ci", "status": "completed", "conclusion": "success"}]}
        if "/compare/" in url:
            return {"merge_base_commit": {"sha": SHA}, "files": []}
        if "/pulls/7/files" in url:
            return []
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(gate, "unresolved_threads", lambda *args: 0)
    monkeypatch.setattr(sys, "argv", [
        "federation_completion_gate.py", "--config", str(config), "--out", str(out),
    ])

    assert gate.main() == 0
    ledger = json.loads(out.read_text())
    assert ledger["rows"][0]["state"] == "MERGE_READY"
    assert any(r.startswith("BASE_DRIFT:") for r in ledger["rows"][0]["reasons"])


def test_rebase_required_still_fires_on_a_real_merge_conflict(monkeypatch, tmp_path):
    """A PR GitHub itself reports as unmergeable (dirty) must still fail closed as
    REBASE_REQUIRED, regardless of base-SHA drift."""
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"
    conflicted_pr = _one_open_pr()[0]

    def request_json(url, token, *, method="GET", body=None):
        if url.endswith("/commits/main"):
            return {"sha": "f" * 40}
        if "/pulls?state=open" in url:
            return [conflicted_pr]
        if url.endswith("/pulls/7"):
            return {"mergeable_state": "dirty"}
        if "/check-runs" in url:
            return {"check_runs": [{"name": "ci", "status": "completed", "conclusion": "success"}]}
        if "/compare/" in url:
            return {"merge_base_commit": {"sha": SHA}, "files": []}
        if "/pulls/7/files" in url:
            return []
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(gate, "unresolved_threads", lambda *args: 0)
    monkeypatch.setattr(sys, "argv", [
        "federation_completion_gate.py", "--config", str(config), "--out", str(out),
    ])

    assert gate.main() == 0
    ledger = json.loads(out.read_text())
    assert ledger["rows"][0]["state"] == "REBASE_REQUIRED"
    assert "REAL_MERGE_CONFLICT" in ledger["rows"][0]["reasons"]


def test_unknown_mergeability_fails_closed_after_retry_budget(monkeypatch, tmp_path):
    """GitHub returns mergeable_state "unknown" while it computes the real answer, even
    for genuinely conflicted PRs. If it is still unknown after the retry budget, the PR
    must NOT fall through to MERGE_READY just because its merge-result CI is green."""
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"
    pr = _one_open_pr()[0]
    pulls_calls = 0

    def request_json(url, token, *, method="GET", body=None):
        nonlocal pulls_calls
        if url.endswith("/commits/main"):
            return {"sha": "f" * 40}
        if "/pulls?state=open" in url:
            return [pr]
        if url.endswith("/pulls/7"):
            pulls_calls += 1
            return {"mergeable_state": "unknown"}
        if "/check-runs" in url:
            return {"check_runs": [{"name": "ci", "status": "completed", "conclusion": "success"}]}
        if "/compare/" in url:
            return {"merge_base_commit": {"sha": SHA}, "files": []}
        if "/pulls/7/files" in url:
            return []
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(gate, "unresolved_threads", lambda *args: 0)
    monkeypatch.setattr(gate.time, "sleep", lambda _: None)
    monkeypatch.setattr(sys, "argv", [
        "federation_completion_gate.py", "--config", str(config), "--out", str(out),
    ])

    assert gate.main() == 0
    ledger = json.loads(out.read_text())
    assert ledger["rows"][0]["state"] == "BLOCKED"
    assert "MERGEABLE_UNKNOWN_AFTER_RETRY" in ledger["rows"][0]["reasons"]
    assert pulls_calls == gate.MERGEABLE_POLL_ATTEMPTS


def test_unknown_mergeability_resolves_once_a_definitive_answer_arrives(monkeypatch, tmp_path):
    """If polling gets a definitive mergeable_state before the retry budget is spent,
    classify() uses that answer rather than giving up early."""
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"
    pr = _one_open_pr()[0]
    pulls_calls = 0

    def request_json(url, token, *, method="GET", body=None):
        nonlocal pulls_calls
        if url.endswith("/commits/main"):
            return {"sha": "f" * 40}
        if "/pulls?state=open" in url:
            return [pr]
        if url.endswith("/pulls/7"):
            pulls_calls += 1
            return {"mergeable_state": "unknown" if pulls_calls == 1 else "clean"}
        if "/check-runs" in url:
            return {"check_runs": [{"name": "ci", "status": "completed", "conclusion": "success"}]}
        if "/compare/" in url:
            return {"merge_base_commit": {"sha": SHA}, "files": []}
        if "/pulls/7/files" in url:
            return []
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(gate, "unresolved_threads", lambda *args: 0)
    monkeypatch.setattr(gate.time, "sleep", lambda _: None)
    monkeypatch.setattr(sys, "argv", [
        "federation_completion_gate.py", "--config", str(config), "--out", str(out),
    ])

    assert gate.main() == 0
    ledger = json.loads(out.read_text())
    assert ledger["rows"][0]["state"] == "MERGE_READY"
    assert pulls_calls == 2


def _run_head_evidence_case(monkeypatch, tmp_path, *, mergeable="clean", behind_by=0,
                            head_runs=None, merge_runs=None, threads=0, draft=False):
    """Classify one PR whose merge commit carries no checks of its own, as GitHub
    Actions pull_request runs report on the head commit."""
    config = _write_config(tmp_path)
    out = tmp_path / "ledger.json"
    pr = dict(_one_open_pr()[0], draft=draft)
    head, merge, main_sha = "b" * 40, "c" * 40, "f" * 40
    green = [{"name": "ci", "status": "completed", "conclusion": "success"}]
    head_runs = green if head_runs is None else head_runs
    merge_runs = [] if merge_runs is None else merge_runs

    def request_json(url, token, *, method="GET", body=None):
        if url.endswith("/commits/main"):
            return {"sha": main_sha}
        if "/pulls?state=open" in url:
            return [pr]
        if url.endswith("/pulls/7"):
            return {"mergeable_state": mergeable}
        if url.endswith(f"/commits/{head}/check-runs?per_page=100"):
            return {"check_runs": head_runs}
        if url.endswith(f"/commits/{merge}/check-runs?per_page=100"):
            return {"check_runs": merge_runs}
        if url.endswith(f"/compare/{main_sha}...{head}"):
            return {"behind_by": behind_by, "ahead_by": 1}
        if "/compare/" in url:
            return {"merge_base_commit": {"sha": SHA}, "files": []}
        if "/pulls/7/files" in url:
            return []
        raise AssertionError(url)

    monkeypatch.setenv("GITHUB_TOKEN", "token")
    monkeypatch.setattr(gate, "request_json", request_json)
    monkeypatch.setattr(gate, "unresolved_threads", lambda *args: threads)
    monkeypatch.setattr(gate.time, "sleep", lambda _: None)
    monkeypatch.setattr(sys, "argv", [
        "federation_completion_gate.py", "--config", str(config), "--out", str(out),
    ])
    assert gate.main() == 0
    return json.loads(out.read_text())["rows"][0]


def test_green_head_containing_current_main_is_merge_ready(monkeypatch, tmp_path):
    row = _run_head_evidence_case(monkeypatch, tmp_path)
    assert row["state"] == "MERGE_READY"
    assert "NO_CURRENT_MERGE_CHECKS" in row["reasons"]
    assert "HEAD_CHECKS_ON_CURRENT_BASE" in row["reasons"]


def test_green_head_behind_main_stays_blocked(monkeypatch, tmp_path):
    row = _run_head_evidence_case(monkeypatch, tmp_path, behind_by=3)
    assert row["state"] == "BLOCKED"
    assert "HEAD_CHECKS_ON_CURRENT_BASE" not in row["reasons"]


def test_head_with_a_red_check_stays_blocked(monkeypatch, tmp_path):
    runs = [
        {"name": "ci", "status": "completed", "conclusion": "success"},
        {"name": "lint", "status": "completed", "conclusion": "failure"},
    ]
    row = _run_head_evidence_case(monkeypatch, tmp_path, head_runs=runs)
    assert row["state"] == "BLOCKED"


def test_head_with_no_checks_stays_blocked(monkeypatch, tmp_path):
    row = _run_head_evidence_case(monkeypatch, tmp_path, head_runs=[])
    assert row["state"] == "BLOCKED"


@pytest.mark.parametrize("mergeable", ["unstable", "blocked", "behind", "unknown"])
def test_head_evidence_requires_clean_mergeability(monkeypatch, tmp_path, mergeable):
    row = _run_head_evidence_case(monkeypatch, tmp_path, mergeable=mergeable)
    assert row["state"] == "BLOCKED"


def test_head_evidence_does_not_override_threads_or_draft(monkeypatch, tmp_path):
    assert _run_head_evidence_case(monkeypatch, tmp_path, threads=2)["state"] == "BLOCKED"
    assert _run_head_evidence_case(monkeypatch, tmp_path, draft=True)["state"] == "BLOCKED"


def test_malformed_compare_answer_fails_closed(monkeypatch, tmp_path):
    row = _run_head_evidence_case(monkeypatch, tmp_path, behind_by=None)
    assert row["state"] == "BLOCKED"


def test_red_merge_commit_checks_still_block_despite_green_head(monkeypatch, tmp_path):
    red = [{"name": "ci", "status": "completed", "conclusion": "failure"}]
    row = _run_head_evidence_case(monkeypatch, tmp_path, merge_runs=red)
    assert row["state"] == "BLOCKED"
