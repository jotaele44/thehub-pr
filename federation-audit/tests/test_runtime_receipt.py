from __future__ import annotations

import copy
import json
import subprocess
from pathlib import Path

import pytest

from federation_audit.parity import _normal_route
from federation_audit.runtime_receipt import runtime_issues

SHA = "a" * 40
RECEIPT = ".federation/runtime-receipt.json"
SPEC = "frontend/tests/runtime-receipt.spec.mjs"
DIMENSIONS = ("data", "identity", "geometry", "device")


def _check(check_id: str, kind: str, target: str = "/", **extra: str) -> dict:
    return {"id": check_id, "kind": kind, "target": target, "outcome": "pass", **extra}


def _receipt(routes: tuple[str, ...] = ("/",), subject: str = SHA) -> dict:
    return {
        "schema_version": "federation.gui-runtime-receipt/1.0",
        "repository": "fixture/fixture-pr",
        "subject_commit": subject,
        "generated_at": "2026-12-15T00:00:00Z",
        "generator": {"tool": "playwright", "version": "1.62.1", "spec": SPEC},
        "run": {"kind": "ci", "url": "https://github.com/fixture/fixture-pr/actions/runs/1"},
        "bound_paths": [SPEC, "frontend/package-lock.json"],
        "dimensions": {
            "data": {
                "result": "PASS",
                "checks": [_check(f"data:{route}", "route_backend_data", route) for route in routes],
            },
            "identity": {"result": "PASS", "checks": [_check("identity:item", "identity_round_trip")]},
            "geometry": {
                "result": "PASS",
                "checks": [_check(f"geometry:{route}", "geometry_absent", route) for route in routes],
            },
            "device": {
                "result": "PASS",
                "checks": [
                    _check(f"device:{device}:{route}", "device_route", route, device=device)
                    for device in ("desktop", "mobile_web")
                    for route in routes
                ],
            },
        },
    }


def _contract(evidence: tuple[str, ...] = (RECEIPT,), **devices: bool) -> dict:
    return {
        "repository": "Fixture/fixture-pr",
        "source_commit": SHA,
        "discovery": {
            "backend_roots": ["server"],
            "frontend_roots": ["frontend/src"],
            "route_files": ["frontend/src/App.jsx"],
            "navigation_files": [],
            "existing_gui_capability_manifests": [".federation/gui-capabilities.json"],
        },
        "devices": {"desktop": True, "mobile_web": True, "native_ios": False, **devices},
        "runtime_evidence": {
            dimension: {"state": "PASS", "evidence": list(evidence)} for dimension in DIMENSIONS
        },
    }


def _write(root: Path, rel: str, value: object) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(value if isinstance(value, str) else json.dumps(value), encoding="utf-8")


def _capabilities(
    *routes: str, staged: tuple[str, ...] = (), client_only: tuple[str, ...] = ()
) -> dict:
    backend = {"endpoints": ["GET /items"]}
    return {
        "capabilities": [
            {"id": "main", "status": "active", "frontend": {"routes": list(routes)}, "backend": backend},
            {"id": "local", "status": "active", "frontend": {"routes": list(client_only)}},
            {"id": "next", "status": "staged", "frontend": {"routes": list(staged)}, "backend": backend},
            {"id": "gone", "status": "retired", "frontend": {"routes": ["/retired"]}},
        ]
    }


def _tree(root: Path, receipt: dict | None = None, routes: tuple[str, ...] = ("/",)) -> Path:
    _write(root, "frontend/src/App.jsx", "export default () => null;\n")
    _write(root, "server/app.py", "VALUE = 1\n")
    _write(root, ".federation/gui-capabilities.json", _capabilities(*routes))
    _write(root, RECEIPT, receipt if receipt is not None else _receipt(routes))
    return root


def _issues(root: Path, contract: dict | None = None, commit: str = SHA) -> dict[str, tuple[str, str]]:
    found = runtime_issues(
        root, contract or _contract(), audited_commit=commit, normalise_route=_normal_route
    )
    return {issue.dimension: (issue.code, issue.detail) for issue in found}


def _codes(issues: dict[str, tuple[str, str]]) -> dict[str, str]:
    return {dimension: code for dimension, (code, _detail) in issues.items()}


def test_a_complete_receipt_clears_every_dimension(tmp_path: Path):
    root = _tree(tmp_path, routes=("/", "/items/:id"))
    assert _issues(root) == {}


def test_open_dimensions_are_reported_as_before(tmp_path: Path):
    root = _tree(tmp_path)
    contract = _contract()
    contract["runtime_evidence"]["identity"] = {"state": "OPEN", "evidence": []}
    assert _codes(_issues(root, contract)) == {"identity": "RUNTIME_DIMENSION_OPEN"}


def test_a_pass_citing_only_static_evidence_is_missing_a_receipt(tmp_path: Path):
    root = _tree(tmp_path)
    _write(root, "scripts/check_gui_parity.py", "print('static')\n")
    _write(root, "data/gui_parity_status.json", {"producers": []})
    contract = _contract(evidence=("scripts/check_gui_parity.py", "data/gui_parity_status.json"))
    assert _codes(_issues(root, contract)) == dict.fromkeys(DIMENSIONS, "RUNTIME_RECEIPT_MISSING")


def test_other_evidence_beside_a_receipt_is_ignored(tmp_path: Path):
    root = _tree(tmp_path)
    _write(root, "scripts/check_gui_parity.py", "print('static')\n")
    assert _issues(root, _contract(evidence=("scripts/check_gui_parity.py", RECEIPT))) == {}


@pytest.mark.parametrize(
    "mutate, expected",
    [
        (lambda r: r.pop("generator"), "'generator' is a required property"),
        (lambda r: r.update(subject_commit="abc"), "subject_commit"),
        (lambda r: r.update(generated_at="yesterday"), "generated_at"),
        (lambda r: r["dimensions"]["device"]["checks"][0].pop("device"), "'device' is a required property"),
        (lambda r: r.update(repository="other/fixture-pr"), "is not the contract's"),
        (
            lambda r: r["dimensions"]["identity"]["checks"].append(_check("data:/", "identity_round_trip")),
            "check ids repeat: data:/",
        ),
        (
            lambda r: r.update(bound_paths=[SPEC, "../seed.json", "/etc/seed.json", "C:\\seed.json"]),
            "bound_paths must be repository-relative: ../seed.json, /etc/seed.json, C:\\seed.json",
        ),
    ],
)
def test_an_invalid_receipt_is_reported_as_invalid(tmp_path: Path, mutate, expected):
    receipt = _receipt()
    mutate(receipt)
    issues = _issues(_tree(tmp_path, receipt))
    assert _codes(issues) == dict.fromkeys(DIMENSIONS, "RUNTIME_RECEIPT_INVALID")
    assert all(expected in detail for _code, detail in issues.values())


def test_an_unreadable_receipt_and_an_escaping_path_are_invalid(tmp_path: Path):
    root = _tree(tmp_path / "repo")
    _write(root, RECEIPT, "{not json")
    assert _codes(_issues(root)) == dict.fromkeys(DIMENSIONS, "RUNTIME_RECEIPT_INVALID")
    _write(tmp_path, "outside.json", _receipt())
    issues = _issues(root, _contract(evidence=("../outside.json",)))
    assert {detail for _code, detail in issues.values()} == {
        "../outside.json: evidence path leaves the repository"
    }


def _git(root: Path, *args: str) -> str:
    return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()


def _commit(root: Path, message: str) -> str:
    _git(root, "add", "-A")
    _git(root, "-c", "user.email=audit@example.invalid", "-c", "user.name=Audit", "commit", "-qm", message)
    return _git(root, "rev-parse", "HEAD")


def _history(tmp_path: Path) -> tuple[Path, str]:
    root = tmp_path / "repo"
    root.mkdir()
    _git(root, "init", "-q", "-b", "main")
    _tree(root)
    _write(root, SPEC, "// spec\n")
    _write(root, "frontend/package-lock.json", "{}\n")
    subject = _commit(root, "tested tree")
    _write(root, RECEIPT, _receipt(subject=subject))
    _commit(root, "record the receipt")
    return root, subject


def test_a_receipt_from_an_ancestor_stays_valid_while_nothing_it_vouches_for_changes(tmp_path: Path):
    root, _subject = _history(tmp_path)
    _write(root, "README.md", "docs only\n")
    _write(root, "frontend/README.md", "outside the discovery roots\n")
    head = _commit(root, "docs")
    assert _issues(root, commit=head) == {}


@pytest.mark.parametrize(
    "changed",
    ["frontend/src/App.jsx", "server/app.py", SPEC, "frontend/package-lock.json"],
)
def test_a_receipt_goes_stale_when_audited_source_or_a_bound_path_changes(tmp_path: Path, changed: str):
    root, subject = _history(tmp_path)
    _write(root, changed, "// changed\n")
    head = _commit(root, "change")
    issues = _issues(root, commit=head)
    assert _codes(issues) == dict.fromkeys(DIMENSIONS, "RUNTIME_RECEIPT_STALE")
    assert all(changed in detail and subject[:12] in detail for _code, detail in issues.values())


@pytest.mark.parametrize(
    "spelling, changed",
    [
        (f"./{SPEC}", SPEC),
        ("./frontend/tests/", SPEC),
        ("frontend//tests/../tests", SPEC),
        ("frontend\\tests", SPEC),
        (".", "README.md"),
        ("./", "docs/notes.md"),
    ],
)
def test_a_bound_path_is_compared_in_the_form_git_prints(tmp_path: Path, spelling: str, changed: str):
    root, subject = _history(tmp_path)
    receipt = _receipt(subject=subject)
    receipt["bound_paths"] = [spelling]
    _write(root, RECEIPT, receipt)
    _commit(root, "rebind the receipt")
    _write(root, changed, "// changed\n")
    head = _commit(root, "change")
    issues = _issues(root, commit=head)
    assert _codes(issues) == dict.fromkeys(DIMENSIONS, "RUNTIME_RECEIPT_STALE")
    assert all(changed in detail for _code, detail in issues.values())


def test_a_receipt_from_another_line_of_history_is_stale(tmp_path: Path):
    root, _subject = _history(tmp_path)
    _write(root, RECEIPT, _receipt(subject="b" * 40))
    head = _commit(root, "foreign receipt")
    issues = _issues(root, commit=head)
    assert _codes(issues) == dict.fromkeys(DIMENSIONS, "RUNTIME_RECEIPT_STALE")
    assert all("is not an ancestor" in detail for _code, detail in issues.values())


def _failed(root: Path, contract: dict | None = None) -> dict[str, str]:
    issues = _issues(root, contract)
    assert {code for code, _detail in issues.values()} == {"RUNTIME_RECEIPT_FAILED"}, issues
    return {dimension: detail for dimension, (_code, detail) in issues.items()}


def test_a_failed_check_or_a_failed_result_does_not_clear(tmp_path: Path):
    receipt = _receipt()
    receipt["dimensions"]["identity"]["checks"][0]["outcome"] = "fail"
    receipt["dimensions"]["geometry"]["result"] = "FAIL"
    details = _failed(_tree(tmp_path, receipt))
    assert set(details) == {"identity", "geometry"}
    assert "failed checks: identity:item" in details["identity"]
    assert "geometry result is FAIL" in details["geometry"]


def test_a_dimension_needs_its_own_checks(tmp_path: Path):
    receipt = _receipt()
    receipt["dimensions"]["identity"]["checks"] = []
    del receipt["dimensions"]["geometry"]
    receipt["dimensions"]["data"]["checks"].append(_check("misfiled", "device_route", device="desktop"))
    details = _failed(_tree(tmp_path, receipt))
    assert "identity has no checks" in details["identity"]
    assert "receipt does not cover geometry" in details["geometry"]
    assert "check kinds that do not belong to data: device_route" in details["data"]


def test_every_active_route_needs_a_data_check_and_staged_routes_do_not(tmp_path: Path):
    root = _tree(tmp_path)
    _write(root, ".federation/gui-capabilities.json", _capabilities("/", "/items/", staged=("/soon",)))
    details = _failed(root)
    assert set(details) == {"data", "geometry", "device"}
    assert details["data"].endswith("backend-backed routes without a data check: /items")
    assert "absence of geometry not observed on: /items" in details["geometry"]
    assert "desktop not checked on: /items" in details["device"]
    assert "mobile_web not checked on: /items" in details["device"]


def test_a_client_only_route_needs_no_data_check_but_every_other_check(tmp_path: Path):
    """A page that renders bundled or locally stored data makes no backend
    request to observe, so data is not required there. It is still a page a user
    reaches, so device and geometry still are."""
    root = _tree(tmp_path)
    _write(root, ".federation/gui-capabilities.json", _capabilities("/", client_only=("/local",)))
    details = _failed(root)
    assert set(details) == {"geometry", "device"}
    assert "absence of geometry not observed on: /local" in details["geometry"]
    assert "desktop not checked on: /local" in details["device"]
    receipt = _receipt(routes=("/", "/local"))
    _write(root, RECEIPT, receipt)
    assert _issues(root) == {}


def test_geometry_cannot_be_both_drawn_and_absent(tmp_path: Path):
    receipt = _receipt()
    receipt["dimensions"]["geometry"]["checks"].append(_check("geometry:drawn", "geometry_round_trip"))
    assert "both drawn and absent" in _failed(_tree(tmp_path, receipt))["geometry"]


def test_a_geometry_round_trip_need_not_cover_every_route(tmp_path: Path):
    receipt = _receipt(routes=("/", "/map"))
    receipt["dimensions"]["geometry"]["checks"] = [_check("geometry:map", "geometry_round_trip", "/map")]
    assert _issues(_tree(tmp_path, receipt, routes=("/", "/map"))) == {}


def test_device_follows_the_contract(tmp_path: Path):
    receipt = _receipt()
    receipt["dimensions"]["device"]["checks"] = [
        check for check in receipt["dimensions"]["device"]["checks"] if check["device"] == "desktop"
    ]
    root = _tree(tmp_path, receipt)
    assert "mobile_web not checked on: /" in _failed(root)["device"]
    assert _issues(root, _contract(mobile_web=False)) == {}
    assert "native_ios is declared" in _failed(root, _contract(mobile_web=False, native_ios=True))["device"]


def test_the_most_basic_problem_names_the_finding(tmp_path: Path):
    root = _tree(tmp_path)
    good = copy.deepcopy(_receipt())
    good["dimensions"]["data"]["checks"][0]["outcome"] = "fail"
    _write(root, ".federation/second-receipt.json", good)
    bad = _receipt()
    bad.pop("run")
    _write(root, RECEIPT, bad)
    issues = _issues(root, _contract(evidence=(RECEIPT, ".federation/second-receipt.json")))
    code, detail = issues["data"]
    assert code == "RUNTIME_RECEIPT_INVALID"
    assert "'run' is a required property" in detail and "failed checks: data:/" in detail
