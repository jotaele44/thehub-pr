"""Tests for federation_status: validate_federation() and ProducerReadiness."""
from __future__ import annotations

import json
from pathlib import Path

import pytest


from hub.federation_status import (
    _blocker_class,
    _export_mode,
    _mode_disagreements,
    validate_federation,
)
from hub.registry import Producer, Registry

_VALID_FEDERATION_JSON = {
    "schema_version": "repo_federation_manifest_v1",
    "program_id": "test-producer",
    "repository_full_name": "jotaele44/test-producer",
    "federation_role": "test_node",
    "hub_parent": "thehub-pr",
    "federation_readiness_gate": {
        "ready_for_hub_discovery": True,
        "ready_for_hub_live_execution": False,
        "blocking_conditions": ["synthetic data only"],
    },
    "hub_callable_commands": {
        "setup": "echo setup",
        "test_suite": "pytest",
        "export_canonical": "python scripts/export.py",
    },
    "canonical_outputs": {
        "federation": "exports/federation",
    },
}

_VALID_FEDERATION_JSON_LIVE = {
    **_VALID_FEDERATION_JSON,
    "federation_readiness_gate": {
        "ready_for_hub_discovery": True,
        "ready_for_hub_live_execution": True,
        "blocking_conditions": [],
    },
}


def _make_registry(producer_dir: Path) -> Registry:
    return Registry(
        hub="thehub-pr",
        schema_version="hub_registry_v1",
        producers=[
            Producer(
                program_id="test-producer",
                repo="jotaele44/test-producer",
                role="test_node",
                status="ready_for_discovery",
                local_path=str(producer_dir),
            )
        ],
    )


# ── _blocker_class unit tests ─────────────────────────────────────────────────

def test_blocker_class_missing_checkout():
    assert _blocker_class(
        checkout_present=False, manifest_present=False, manifest_valid=False,
        package_present=False, package_valid=False,
        live_execution_ready=False, declared_status="ready_for_discovery",
    ) == "missing_checkout"


def test_blocker_class_missing_manifest():
    assert _blocker_class(
        checkout_present=True, manifest_present=False, manifest_valid=False,
        package_present=False, package_valid=False,
        live_execution_ready=False, declared_status="ready_for_discovery",
    ) == "missing_manifest"


def test_blocker_class_invalid_manifest():
    assert _blocker_class(
        checkout_present=True, manifest_present=True, manifest_valid=False,
        package_present=False, package_valid=False,
        live_execution_ready=False, declared_status="ready_for_discovery",
    ) == "invalid_manifest"


def test_blocker_class_missing_export_package():
    assert _blocker_class(
        checkout_present=True, manifest_present=True, manifest_valid=True,
        package_present=False, package_valid=False,
        live_execution_ready=False, declared_status="ready_for_discovery",
    ) == "missing_export_package"


def test_blocker_class_invalid_export_package():
    assert _blocker_class(
        checkout_present=True, manifest_present=True, manifest_valid=True,
        package_present=True, package_valid=False,
        live_execution_ready=False, declared_status="ready_for_discovery",
    ) == "invalid_export_package"


def test_blocker_class_declared_not_live_when_live_execution_false():
    # valid package + valid manifest, but producer says live_execution_ready=False
    assert _blocker_class(
        checkout_present=True, manifest_present=True, manifest_valid=True,
        package_present=True, package_valid=True,
        live_execution_ready=False, declared_status="ready_for_discovery",
    ) == "declared_not_live"


def test_blocker_class_declared_not_live_via_declared_status():
    # live_execution_ready=True but declared_status is a block keyword
    assert _blocker_class(
        checkout_present=True, manifest_present=True, manifest_valid=True,
        package_present=True, package_valid=True,
        live_execution_ready=True, declared_status="blocked",
    ) == "declared_not_live"


def test_blocker_class_ready():
    assert _blocker_class(
        checkout_present=True, manifest_present=True, manifest_valid=True,
        package_present=True, package_valid=True,
        live_execution_ready=True, declared_status="ready_for_live",
    ) == "ready"


# ── validate_federation() integration tests ───────────────────────────────────

def test_validate_federation_missing_checkout(tmp_path):
    reg = _make_registry(tmp_path / "nonexistent")
    summary = validate_federation(reg, tmp_path)
    assert summary["producer_count"] == 1
    assert summary["ready_count"] == 0
    p = summary["producers"][0]
    assert p["blocker_class"] == "missing_checkout"
    assert p["live_execution_ready"] is False
    assert p["callable_commands"] == []
    assert p["last_package_timestamp"] is None


def test_validate_federation_extracts_live_execution_flag(tmp_path, valid_package):
    producer_dir = tmp_path / "prod"
    producer_dir.mkdir()
    (producer_dir / "federation.json").write_text(json.dumps(_VALID_FEDERATION_JSON))
    # place the valid package at the default export_path
    pkg_dst = producer_dir / "exports" / "federation"
    pkg_dst.mkdir(parents=True)
    for f in valid_package.iterdir():
        (pkg_dst / f.name).write_bytes(f.read_bytes())

    reg = _make_registry(producer_dir)
    summary = validate_federation(reg, tmp_path)
    p = summary["producers"][0]
    assert p["live_execution_ready"] is False
    assert p["blocker_class"] == "declared_not_live"


def test_validate_federation_extracts_callable_commands(tmp_path):
    producer_dir = tmp_path / "prod"
    producer_dir.mkdir()
    (producer_dir / "federation.json").write_text(json.dumps(_VALID_FEDERATION_JSON))

    reg = _make_registry(producer_dir)
    summary = validate_federation(reg, tmp_path)
    p = summary["producers"][0]
    assert sorted(p["callable_commands"]) == ["export_canonical", "setup", "test_suite"]


def test_validate_federation_extracts_package_timestamp(tmp_path, valid_package):
    producer_dir = tmp_path / "prod"
    producer_dir.mkdir()
    (producer_dir / "federation.json").write_text(json.dumps(_VALID_FEDERATION_JSON_LIVE))
    pkg_dst = producer_dir / "exports" / "federation"
    pkg_dst.mkdir(parents=True)
    for f in valid_package.iterdir():
        (pkg_dst / f.name).write_bytes(f.read_bytes())

    reg = _make_registry(producer_dir)
    summary = validate_federation(reg, tmp_path)
    p = summary["producers"][0]
    assert p["last_package_timestamp"] == "2026-01-01T00:00:00Z"


def test_validate_federation_ready_when_live_execution_true(tmp_path, valid_package):
    producer_dir = tmp_path / "prod"
    producer_dir.mkdir()
    (producer_dir / "federation.json").write_text(json.dumps(_VALID_FEDERATION_JSON_LIVE))
    pkg_dst = producer_dir / "exports" / "federation"
    pkg_dst.mkdir(parents=True)
    for f in valid_package.iterdir():
        (pkg_dst / f.name).write_bytes(f.read_bytes())

    reg = _make_registry(producer_dir)
    summary = validate_federation(reg, tmp_path)
    p = summary["producers"][0]
    assert p["live_execution_ready"] is True
    assert p["blocker_class"] == "ready"
    assert summary["ready_count"] == 1


def test_validate_federation_no_federation_json_defaults_to_not_live(tmp_path):
    producer_dir = tmp_path / "prod"
    producer_dir.mkdir()
    # no federation.json at all

    reg = _make_registry(producer_dir)
    summary = validate_federation(reg, tmp_path)
    p = summary["producers"][0]
    assert p["live_execution_ready"] is False
    assert p["callable_commands"] == []


# ── gate / export mode / package mode agreement (register row C-017) ──────────


@pytest.mark.parametrize(
    "cmd, expected",
    [
        (["python3", "scripts/federation_export.py", "--mode", "production"], "production"),
        (["python3", "scripts/federation_export.py", "--mode=production"], "production"),
        (["python3", "scripts/federation_export.py", "--mode", "test"], "test"),
        (["python3", "scripts/federation_export.py", "--mode=test"], "test"),
        (["python3", "scripts/federation_export.py"], None),
        (["python3", "scripts/federation_export.py", "--mode"], None),
        (None, None),
    ],
)
def test_export_mode(cmd, expected):
    assert _export_mode(cmd) == expected


def test_mode_agreement_when_all_three_agree():
    assert _mode_disagreements(gate_open=True, export_mode="production", package_mode="production") == []
    assert _mode_disagreements(gate_open=False, export_mode="test", package_mode="test") == []
    assert _mode_disagreements(gate_open=False, export_mode=None, package_mode=None) == []


def test_mode_disagreement_production_export_behind_closed_gate():
    reasons = _mode_disagreements(gate_open=False, export_mode="production", package_mode=None)
    assert reasons == ["export_canonical requests --mode production but the live gate is not true"]


def test_mode_disagreement_production_package_behind_closed_gate():
    reasons = _mode_disagreements(gate_open=False, export_mode=None, package_mode="production")
    assert reasons == ["committed package is stamped mode production but the live gate is not true"]


def test_mode_disagreement_package_differs_from_export_command():
    reasons = _mode_disagreements(gate_open=True, export_mode="production", package_mode="test")
    assert reasons == [
        "committed package is stamped mode test but export_canonical requests --mode production"
    ]


def test_mode_disagreement_test_export_behind_open_gate():
    reasons = _mode_disagreements(gate_open=True, export_mode="test", package_mode=None)
    assert reasons == ["the live gate is true but export_canonical requests --mode test"]


def _producer_with(tmp_path, valid_package, *, gate, export_cmd, package_mode):
    producer_dir = tmp_path / "prod"
    producer_dir.mkdir()
    fed = json.loads(json.dumps(_VALID_FEDERATION_JSON))
    fed["federation_readiness_gate"]["ready_for_hub_live_execution"] = gate
    fed["hub_callable_commands"]["export_canonical"] = export_cmd
    (producer_dir / "federation.json").write_text(json.dumps(fed))
    pkg_dst = producer_dir / "exports" / "federation"
    pkg_dst.mkdir(parents=True)
    for f in valid_package.iterdir():
        (pkg_dst / f.name).write_bytes(f.read_bytes())
    manifest = json.loads((pkg_dst / "manifest.json").read_text())
    manifest["mode"] = package_mode
    (pkg_dst / "manifest.json").write_text(json.dumps(manifest))
    return validate_federation(_make_registry(producer_dir), tmp_path)["producers"][0]


def test_validate_federation_reports_production_package_behind_closed_gate(tmp_path, valid_package):
    """The Skywatcher shape: gate closed, test export, package stamped production."""
    p = _producer_with(
        tmp_path,
        valid_package,
        gate=False,
        export_cmd="python3 scripts/federation_export.py --mode test",
        package_mode="production",
    )
    assert p["export_mode"] == "test"
    assert p["package_mode"] == "production"
    assert p["mode_disagreements"] == [
        "committed package is stamped mode production but the live gate is not true",
        "committed package is stamped mode production but export_canonical requests --mode test",
    ]


def test_validate_federation_mode_report_leaves_blocker_class_alone(tmp_path, valid_package):
    """A disagreement is reported, not enforced: the blocker class is what it was."""
    p = _producer_with(
        tmp_path,
        valid_package,
        gate=True,
        export_cmd="python3 scripts/federation_export.py --mode test",
        package_mode="test",
    )
    assert p["mode_disagreements"] == [
        "the live gate is true but export_canonical requests --mode test"
    ]
    assert p["blocker_class"] == "ready"


def test_validate_federation_truthy_gate_is_not_open_for_mode_agreement(tmp_path, valid_package):
    p = _producer_with(
        tmp_path,
        valid_package,
        gate="true",
        export_cmd="python3 scripts/federation_export.py --mode production",
        package_mode="production",
    )
    assert "export_canonical requests --mode production but the live gate is not true" in p[
        "mode_disagreements"
    ]


def test_validate_federation_no_disagreement_without_a_named_mode(tmp_path, valid_package):
    producer_dir = tmp_path / "prod"
    producer_dir.mkdir()
    (producer_dir / "federation.json").write_text(json.dumps(_VALID_FEDERATION_JSON_LIVE))
    p = validate_federation(_make_registry(producer_dir), tmp_path)["producers"][0]
    assert p["export_mode"] is None
    assert p["package_mode"] is None
    assert p["mode_disagreements"] == []


_SIBLING_PRODUCERS = [
    "moneysweep-pr",
    "spiderweb-pr",
    "aguayluz-pr",
    "ovnis-pr",
    "skywatcher-pr",
    "centinelas-pr",
]


@pytest.mark.parametrize("repo", _SIBLING_PRODUCERS)
def test_sibling_never_requests_production_export_behind_closed_gate(repo):
    """Against a real sibling checkout: the one rule ``hub fetch --run`` enforces.

    Skipped where the sibling is not checked out (CI). The other disagreements are
    reported by ``hub validate-federation`` and are not asserted here, because they
    are open findings a producer may hold until its owner decides.
    """
    base = Path(__file__).resolve().parents[2] / repo
    if not (base / "federation.json").is_file():
        pytest.skip(f"{repo} is not checked out beside the hub")
    fed = json.loads((base / "federation.json").read_text())
    gate = fed.get("federation_readiness_gate", {})
    reasons = _mode_disagreements(
        gate_open=isinstance(gate, dict) and gate.get("ready_for_hub_live_execution") is True,
        export_mode=_export_mode(
            (fed.get("hub_callable_commands") or {}).get("export_canonical", "").split()
        ),
        package_mode=None,
    )
    assert "export_canonical requests --mode production but the live gate is not true" not in reasons
