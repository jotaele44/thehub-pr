from __future__ import annotations

import json
from pathlib import Path

from federation_audit.parity import (
    _existing_capability_bindings,
    _guarded,
    _risky_claims,
    audit_repository,
    certify_federation,
)
from federation_audit.resolver import build_resolution_index

SHA = "a" * 40
AUTHORITY = {
    "semantic_authority": "fixture-domain",
    "mutation_authority": "fixture-domain-state-only",
    "identity_authority": "fixture-domain-identities",
    "geometry_authority": "fixture-geometry",
    "provenance_authority": "fixture-provenance",
}
MATRIX = {"repositories": {"fixture-pr": dict(AUTHORITY)}}
RECEIPT = ".federation/runtime-receipt.json"


def _receipt() -> dict:
    """A receipt that clears all four runtime dimensions for the fixture's one route."""

    def check(check_id: str, kind: str, **extra: str) -> dict:
        return {"id": check_id, "kind": kind, "target": "/", "outcome": "pass", **extra}

    return {
        "schema_version": "federation.gui-runtime-receipt/1.0",
        "repository": "fixture/fixture-pr",
        "subject_commit": SHA,
        "generated_at": "2026-12-15T00:00:00Z",
        "generator": {
            "tool": "playwright",
            "version": "1.62.1",
            "spec": "frontend/tests/runtime-receipt.spec.mjs",
            "projects": ["desktop-chromium", "mobile-chromium"],
        },
        "run": {"kind": "local"},
        "bound_paths": ["frontend/tests/runtime-receipt.spec.mjs"],
        "dimensions": {
            "data": {"result": "PASS", "checks": [check("data:/", "route_backend_data")]},
            "identity": {"result": "PASS", "checks": [check("identity:item", "identity_round_trip")]},
            "geometry": {"result": "PASS", "checks": [check("geometry:/", "geometry_absent")]},
            "device": {
                "result": "PASS",
                "checks": [
                    check("device:desktop:/", "device_route", device="desktop"),
                    check("device:mobile_web:/", "device_route", device="mobile_web"),
                ],
            },
        },
    }


def _write(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _contract(**overrides):
    value = {
        "schema_version": "federation.gui-backend-contract/1.0",
        "repository": "fixture/fixture-pr",
        "source_commit": SHA,
        "policy": {
            "require_zero_material_residue": True,
            "dimensions": [
                "executability",
                "semantic",
                "state",
                "auth",
                "data",
                "provenance",
                "device",
                "identity",
                "geometry",
                "authority",
            ],
        },
        "discovery": {
            "backend_roots": ["server"],
            "frontend_roots": ["frontend"],
            "route_files": ["frontend/App.jsx"],
            "navigation_files": ["frontend/App.jsx"],
            "existing_gui_capability_manifests": [".federation/gui-capabilities.json"],
        },
        "authority": dict(AUTHORITY),
        "auth": {
            "mutating_route_policy": "require_guard_or_explicit_public",
            "guard_patterns": [r"Depends\(", r"require_admin"],
            "explicit_public_mutations": [],
            "read_only_post_routes": [],
        },
        "provenance": {
            "required_fields_when_available": ["source_ref"],
            "frontend_evidence_files": ["frontend/App.jsx"],
        },
        "devices": {
            "desktop": True,
            "mobile_web": True,
            "native_ios": False,
            "native_evidence_files": [],
            "intentional_restrictions": [],
        },
        "backend_only_allowlist": [],
        "gui_only_allowlist": [],
        "state_claims": [],
        "runtime_evidence": {
            "data": {"state": "PASS", "evidence": [RECEIPT]},
            "identity": {"state": "PASS", "evidence": [RECEIPT]},
            "geometry": {"state": "PASS", "evidence": [RECEIPT]},
            "device": {"state": "PASS", "evidence": [RECEIPT]},
        },
        "certification": {"state": "OPEN", "material_residue": []},
    }
    for key, item in overrides.items():
        value[key] = item
    return value


def _repo():
    return {
        "id": "fixture-pr",
        "repository": "fixture/fixture-pr",
        "commit": SHA,
        "workspace_directory": "fixture-pr",
    }


def _fixture(root: Path, *, fetch_target: str = "/items", guarded: bool = True, risky: str = "") -> None:
    guard = ", _=Depends(require_admin)" if guarded else ""
    _write(
        root,
        "server/app.py",
        "from fastapi import FastAPI, Depends\n"
        "app = FastAPI()\n"
        "def require_admin(): return True\n"
        "@app.get('/items')\n"
        "def items(): return []\n"
        "@app.post('/items')\n"
        f"def create_item(value: dict{guard}): return value\n",
    )
    _write(
        root,
        "frontend/App.jsx",
        "export default function App(){\n"
        f"  const load = async () => {{ await fetch('{fetch_target}'); }};\n"
        f"  const source_ref = 'source_ref'; const status = '{risky}';\n"
        "  return <><Route path=\"/\" element={<div />} /><button onClick={load}>Load</button></>;\n"
        "}\n",
    )
    _write(
        root,
        ".federation/gui-capabilities.json",
        json.dumps({
            "capabilities": [{
                "id": "items",
                "status": "active",
                "backend": {"endpoints": ["GET /items", "POST /items"]},
                "frontend": {"routes": ["/"]},
            }]
        }),
    )
    _write(root, ".federation/gui_backend_contract.json", json.dumps(_contract()))
    _write(root, RECEIPT, json.dumps(_receipt()))


def test_state_claim_scan_ignores_frontend_test_fixtures(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root)
    _write(root, "frontend/src/ProductionStatus.jsx", 'const status = "LIVE";')
    _write(root, "frontend/src/ProductionStatus.test.jsx", 'const status = "LIVE";')
    _write(root, "frontend/src/tests/StatusFixture.jsx", 'const status = "LIVE";')

    claims = _risky_claims(root, _contract())

    assert [(text, path) for text, path, _line in claims] == [
        ("LIVE", "frontend/src/ProductionStatus.jsx")
    ]


def _codes(report):
    return {item["code"] for item in report["findings"]}


def test_clean_fixture_can_close_all_static_and_runtime_dimensions(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root)
    report = audit_repository(
        root, _repo(), _contract(), contract_source="repository", authority_matrix=MATRIX
    )
    assert report["state"] == "PASS", report["findings"]
    assert report["material_residue"] == 0


def test_router_local_capability_endpoint_resolves_to_mounted_route(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root, fetch_target="/api/items/status")
    _write(
        root,
        "server/app.py",
        "from fastapi import APIRouter, FastAPI\n"
        "router = APIRouter(prefix='/api/items')\n"
        "@router.get('/status')\n"
        "def items(): return []\n"
        "app = FastAPI()\n"
        "app.include_router(router)\n",
    )
    manifest_path = root / ".federation/gui-capabilities.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["capabilities"][0]["backend"] = {
        "files": ["server/app.py"],
        "endpoints": ["GET /status"],
    }
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

    report = audit_repository(
        root, _repo(), _contract(), contract_source="repository", authority_matrix=MATRIX
    )

    assert report["state"] == "PASS", report["findings"]
    assert report["inventory"]["reviewed_backend_bindings"] == 1


def test_ambiguous_router_local_capability_endpoint_fails_closed(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    for name, prefix in (("one", "/api/one"), ("two", "/api/two")):
        _write(
            root,
            f"server/{name}.py",
            "from fastapi import APIRouter\n"
            f"router = APIRouter(prefix='{prefix}')\n"
            "@router.get('/status')\n"
            "def status(): return {}\n",
        )
    contract = _contract()
    manifest_path = root / ".federation/gui-capabilities.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(
        json.dumps({
            "capabilities": [{
                "id": "ambiguous",
                "status": "active",
                "backend": {
                    "files": ["server/one.py", "server/two.py"],
                    "endpoints": ["GET /status"],
                },
                "frontend": {"routes": []},
            }],
        }),
        encoding="utf-8",
    )
    routes = build_resolution_index(root).routes

    backend, _gui, gaps = _existing_capability_bindings(root, contract, routes)

    assert backend == set()
    assert len(gaps) == 1
    assert "ambiguous-endpoint:GET /status" in gaps[0]


def test_gui_target_missing_is_p0(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root, fetch_target="/missing")
    report = audit_repository(
        root, _repo(), _contract(), contract_source="repository", authority_matrix=MATRIX
    )
    assert "GUI_ONLY_UNJUSTIFIED" in _codes(report)
    assert report["state"] == "BLOCKED"


def test_unguarded_mutation_is_p0(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root, guarded=False)
    contract = _contract()
    report = audit_repository(root, _repo(), contract, contract_source="repository", authority_matrix=MATRIX)
    assert "AUTH_DRIFT_UNGUARDED_MUTATION" in _codes(report)
    assert report["state"] == "BLOCKED"


def test_read_only_post_exception_requires_a_match_and_keeps_other_writes_guarded(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root, guarded=False)
    with (root / "server/app.py").open("a", encoding="utf-8") as source:
        source.write("@app.post('/query')\ndef query(): return []\n")
    contract = _contract()
    contract["auth"]["read_only_post_routes"] = [{
        "route": "POST /query",
        "rationale": "This POST only filters and returns persisted rows; it performs no writes.",
        "evidence": ["server/app.py:8"],
    }]

    report = audit_repository(root, _repo(), contract, contract_source="repository", authority_matrix=MATRIX)
    auth_findings = [
        item for item in report["findings"] if item["code"] == "AUTH_DRIFT_UNGUARDED_MUTATION"
    ]

    assert [item["subject"] for item in auth_findings] == ["POST /items"]


def test_router_level_auth_dependency_guards_only_routes_mounted_on_that_router(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _write(
        root,
        "server/routes.py",
        "from fastapi import APIRouter, Depends\n"
        "def require_admin(): return True\n"
        "router = APIRouter(dependencies=[Depends(require_admin)])\n"
        "@router.post('/items')\ndef create_item(): return {}\n",
    )
    _write(
        root,
        "server/app.py",
        "from fastapi import FastAPI\n"
        "from server.routes import router\n"
        "app = FastAPI()\n"
        "app.include_router(router)\n",
    )

    routes = build_resolution_index(root).routes

    assert len(routes) == 1
    assert routes[0].router_symbol == "router"
    assert _guarded(root, routes[0], [r"Depends\(", "require_admin"])


def test_unused_auth_helper_does_not_guard_unprotected_route(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _write(
        root,
        "server/app.py",
        "from fastapi import FastAPI\n"
        "app = FastAPI()\n"
        "def require_admin(): return True\n"
        "@app.post('/items')\ndef create_item(): return {}\n",
    )

    routes = build_resolution_index(root).routes

    assert len(routes) == 1
    assert not _guarded(root, routes[0], ["require_admin", r"Depends\("])


def test_high_strength_state_language_requires_backend_predicate(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root, risky="CURRENT")
    report = audit_repository(
        root, _repo(), _contract(), contract_source="repository", authority_matrix=MATRIX
    )
    assert "UNDECLARED_STATE_CLAIM" in _codes(report)


def test_authority_drift_fails_closed(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root)
    contract = _contract()
    contract["authority"]["geometry_authority"] = "wrong-repo"
    report = audit_repository(root, _repo(), contract, contract_source="repository", authority_matrix=MATRIX)
    assert "AUTHORITY_DRIFT" in _codes(report)
    assert report["state"] == "BLOCKED"


def test_missing_gui_provenance_field_is_explicit(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root)
    contract = _contract()
    contract["provenance"]["required_fields_when_available"] = ["source_ref", "source_hash"]
    report = audit_repository(root, _repo(), contract, contract_source="repository", authority_matrix=MATRIX)
    assert "PROVENANCE_GAP" in _codes(report)


def test_runtime_dimensions_cannot_pass_from_static_wiring(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root)
    contract = _contract()
    contract["runtime_evidence"]["geometry"] = {"state": "OPEN", "evidence": []}
    report = audit_repository(root, _repo(), contract, contract_source="repository", authority_matrix=MATRIX)
    assert "RUNTIME_DIMENSION_OPEN" in _codes(report)
    assert report["state"] == "OPEN"


def test_a_runtime_pass_without_a_receipt_does_not_clear(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _fixture(root)
    contract = _contract()
    for dimension in ("data", "identity", "geometry", "device"):
        contract["runtime_evidence"][dimension] = {"state": "PASS", "evidence": ["scripts/check.py"]}
    _write(root, "scripts/check.py", "print('static')\n")
    report = audit_repository(root, _repo(), contract, contract_source="repository", authority_matrix=MATRIX)
    runtime = [f for f in report["findings"] if f["code"].startswith("RUNTIME_")]
    assert {(f["code"], f["dimension"], f["severity"]) for f in runtime} == {
        ("RUNTIME_RECEIPT_MISSING", dimension, "P1")
        for dimension in ("data", "identity", "geometry", "device")
    }
    assert report["dimensions"]["data"] == "OPEN"
    assert report["state"] == "OPEN"


def test_control_plane_fallback_is_never_repository_certification(tmp_path: Path):
    workspace = tmp_path / "workspace"
    root = workspace / "fixture-pr"
    _fixture(root)
    (root / ".federation/gui_backend_contract.json").unlink()
    fallback = tmp_path / "fallback"
    fallback.mkdir()
    (fallback / "fixture-pr.json").write_text(json.dumps(_contract()), encoding="utf-8")
    result = certify_federation(
        workspace,
        {"repositories": [_repo()]},
        authority_matrix=MATRIX,
        fallback_contract_root=fallback,
    )
    codes = {f["code"] for f in result["repositories"][0]["findings"]}
    assert "CONTRACT_NOT_LOCAL" in codes
    assert result["certified"] is False
