"""tools/federation_template_sync_issue.py keeps exactly one sync to-do issue."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[1]
_SPEC = importlib.util.spec_from_file_location(
    "federation_template_sync_issue", ROOT / "tools" / "federation_template_sync_issue.py")
assert _SPEC and _SPEC.loader
mod = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(mod)

REPO = "example/thehub-pr"
SHA = "abcdef0123456789abcdef0123456789abcdef01"
RUN = "https://github.com/example/thehub-pr/actions/runs/1"


class FakeApi:
    """Serves open issues for the listing call and records every write."""

    def __init__(self, open_issues: list[dict[str, Any]] | None = None) -> None:
        self.open_issues = open_issues or []
        self.calls: list[tuple[str, str, dict[str, Any] | None]] = []

    def request(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        self.calls.append((method, path, body))
        if method == "GET":
            return self.open_issues
        if method == "POST" and path.endswith("/issues"):
            return {"number": 42}
        return {}

    def writes(self) -> list[tuple[str, str, dict[str, Any] | None]]:
        return [c for c in self.calls if c[0] != "GET"]


def _bot_issue(number: int = 7, title: str = mod.TITLE) -> dict[str, Any]:
    return {"number": number, "title": title, "user": {"login": mod.BOT}}


def _results(path: Path, text: str) -> Path:
    path.write_text(text)
    return path


def _main(tmp_path: Path, text: str, api: FakeApi) -> int:
    results = _results(tmp_path / "results.txt", text)
    return mod.main(["--results", str(results), "--hub-sha", SHA, "--run-url", RUN,
                     "--repository", REPO], api=api)


def test_drift_opens_the_issue_when_none_is_open(tmp_path: Path) -> None:
    api = FakeApi()
    assert _main(tmp_path, "aguayluz-pr drift\novnis-pr pin-only\nspiderweb-pr clean\n", api) == 0
    ((method, path, body),) = api.writes()
    assert (method, path) == ("POST", f"/repos/{REPO}/issues")
    assert body is not None and body["title"] == mod.TITLE
    text = body["body"]
    assert "| aguayluz-pr | **needs a sync PR** |" in text
    assert "| ovnis-pr | in sync (only its pin would move; no PR needed) |" in text
    assert f'Sync the producers listed in thehub-pr\'s open issue "{mod.TITLE}"' in text
    assert "You may push the `federation-template-sync` branch" in text
    assert f"--repo aguayluz-pr --repo-root aguayluz-pr --template-ref {SHA}" in text
    assert "--repo ovnis-pr" not in text
    assert "head%3Afederation-template-sync" in text
    assert RUN in text and SHA in text
    assert "SYNC_PAT" not in text


def test_drift_updates_the_open_issue_instead_of_opening_another(tmp_path: Path) -> None:
    api = FakeApi([_bot_issue(7)])
    assert _main(tmp_path, "centinelas-pr drift\n", api) == 0
    ((method, path, body),) = api.writes()
    assert (method, path) == ("PATCH", f"/repos/{REPO}/issues/7")
    assert body is not None and set(body) == {"body"}


def test_no_drift_closes_the_open_issue_with_a_comment(tmp_path: Path) -> None:
    api = FakeApi([_bot_issue(7)])
    assert _main(tmp_path, "aguayluz-pr pin-only\nspiderweb-pr clean\n", api) == 0
    (comment, close) = api.writes()
    assert comment[:2] == ("POST", f"/repos/{REPO}/issues/7/comments")
    assert comment[2] is not None and SHA in comment[2]["body"]
    assert close == ("PATCH", f"/repos/{REPO}/issues/7", {"state": "closed", "state_reason": "completed"})


def test_no_drift_and_no_issue_writes_nothing(tmp_path: Path) -> None:
    api = FakeApi()
    assert _main(tmp_path, "aguayluz-pr clean\n", api) == 0
    assert api.writes() == []


def test_an_unchecked_producer_never_closes_the_issue_and_fails(tmp_path: Path) -> None:
    api = FakeApi([_bot_issue(7)])
    assert _main(tmp_path, "aguayluz-pr clean\novnis-pr error\n", api) == 1
    assert api.writes() == []


def test_error_alongside_drift_is_listed_and_fails(tmp_path: Path) -> None:
    api = FakeApi()
    assert _main(tmp_path, "aguayluz-pr drift\novnis-pr error\n", api) == 1
    ((_, _, body),) = api.writes()
    assert body is not None and "| ovnis-pr | **error**" in body["body"]


@pytest.mark.parametrize("line", ["ovnis-pr", "ovnis-pr weird", "ovnis-pr drift extra"])
def test_malformed_result_lines_count_as_errors(line: str) -> None:
    assert mod.parse_results(line) == [("ovnis-pr", "error")]


def test_only_the_bot_issue_with_the_exact_title_is_managed(tmp_path: Path) -> None:
    human = {"number": 3, "title": mod.TITLE, "user": {"login": "someone"}}
    pr = {**_bot_issue(4), "pull_request": {}}
    other = _bot_issue(5, title="Something else")
    api = FakeApi([human, pr, other])
    assert _main(tmp_path, "aguayluz-pr drift\n", api) == 0
    ((method, path, _),) = api.writes()
    assert (method, path) == ("POST", f"/repos/{REPO}/issues")
    listing = api.calls[0][1]
    assert "state=open" in listing and "creator=github-actions%5Bbot%5D" in listing


def test_listing_follows_pages(tmp_path: Path) -> None:
    class Paged(FakeApi):
        def request(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
            if method == "GET":
                self.calls.append((method, path, body))
                if path.endswith("&page=1"):
                    return [_bot_issue(n, title=f"other {n}") for n in range(100)]
                return [_bot_issue(900)]
            return super().request(method, path, body)

    api = Paged()
    assert _main(tmp_path, "aguayluz-pr drift\n", api) == 0
    assert [c[0] for c in api.writes()] == ["PATCH"]
    assert api.writes()[0][1].endswith("/issues/900")


def test_empty_results_and_missing_token_fail(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert _main(tmp_path, "\n", FakeApi()) == 1
    monkeypatch.delenv("GH_TOKEN", raising=False)
    monkeypatch.delenv("GITHUB_TOKEN", raising=False)
    results = _results(tmp_path / "r.txt", "aguayluz-pr clean\n")
    assert mod.main(["--results", str(results), "--hub-sha", SHA, "--run-url", RUN]) == 2
