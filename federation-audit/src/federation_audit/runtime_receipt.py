"""Runtime receipts: what a contract's runtime PASS has to cite.

A contract's ``runtime_evidence`` used to clear a dimension on the word
``"PASS"`` alone; the cited evidence was never opened. A dimension now clears
only when its evidence includes at least one receipt
(``contracts/gui-runtime-receipt.schema.json``), and every receipt it cites:

* validates against the schema and names the contract's repository;
* was made at the audited commit, or at an ancestor of it with no change since
  to the contract's discovery roots or the receipt's own ``bound_paths``;
* covers the dimension with at least one check, every check passed, and every
  check is of a kind that belongs to the dimension;
* covers what the dimension requires (see ``_coverage_problems``).

Evidence entries that are not receipts (a script, a document) are allowed and
ignored. The receipt is written by the repository's own browser run; this
module checks its structure, binding and coverage. It cannot show that a
browser ran, which is why the producer's CI re-runs the spec and compares.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, NamedTuple

from jsonschema import Draft202012Validator, FormatChecker

from .gitrefs import canonical_path, changed_paths, is_ancestor, normalise_paths, watched_paths
from .schemas import contract_path

RECEIPT_SCHEMA_VERSION = "federation.gui-runtime-receipt/1.0"
DIMENSIONS = ("data", "identity", "geometry", "device")
ALLOWED_KINDS: dict[str, frozenset[str]] = {
    "data": frozenset({"route_backend_data"}),
    "identity": frozenset({"identity_round_trip"}),
    "geometry": frozenset({"geometry_round_trip", "geometry_absent"}),
    "device": frozenset({"device_route"}),
}
BROWSER_DEVICES = ("desktop", "mobile_web")
OPEN_DETAIL = "Dimension requires an explicit runtime PASS receipt; static wiring is insufficient."
# When one receipt has several problems, the finding takes the code of the most
# basic one: an invalid receipt says nothing reliable about freshness, and a
# stale one says nothing about the current tree.
_PRIORITY = ("RUNTIME_RECEIPT_INVALID", "RUNTIME_RECEIPT_STALE", "RUNTIME_RECEIPT_FAILED")


@dataclass(frozen=True)
class RuntimeIssue:
    code: str
    dimension: str
    detail: str
    evidence: tuple[str, ...]


@dataclass(frozen=True)
class _Loaded:
    receipt: dict[str, Any] | None
    error: str | None


@lru_cache(maxsize=1)
def _validator() -> Draft202012Validator:
    schema = json.loads(contract_path("gui-runtime-receipt.schema.json").read_text(encoding="utf-8"))
    return Draft202012Validator(schema, format_checker=FormatChecker())


def _load(root: Path, rel: str) -> _Loaded | None:
    """Load ``rel`` if it is a receipt; None when it is some other kind of evidence."""
    base = root.resolve()
    path = (root / rel).resolve()
    try:
        path.relative_to(base)
    except ValueError:
        return _Loaded(None, f"{rel}: evidence path leaves the repository")
    if not path.is_file() or path.suffix.lower() != ".json":
        return None
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        return _Loaded(None, f"{rel}: not readable JSON ({type(exc).__name__})")
    if not isinstance(value, dict) or value.get("schema_version") != RECEIPT_SCHEMA_VERSION:
        return None
    return _Loaded(value, None)


class _Routes(NamedTuple):
    """Frontend routes of the active capabilities; staged ones need not be reachable yet."""

    every: set[str]
    # Routes of capabilities that declare backend endpoints. A client-only page
    # (bundled data, local storage) has no backend request to observe.
    backed: set[str]


def _active_routes(root: Path, contract: dict[str, Any], normalise: Callable[[str], str]) -> _Routes:
    routes = _Routes(set(), set())
    for rel in contract.get("discovery", {}).get("existing_gui_capability_manifests", []):
        path = root / rel
        try:
            manifest = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            continue
        for capability in manifest.get("capabilities", []) if isinstance(manifest, dict) else []:
            if not isinstance(capability, dict) or capability.get("status") not in {None, "active"}:
                continue
            backend = capability.get("backend")
            backed = isinstance(backend, dict) and bool(backend.get("endpoints"))
            frontend = capability.get("frontend")
            for route in (frontend.get("routes", []) if isinstance(frontend, dict) else []) or []:
                if isinstance(route, str) and route.strip():
                    routes.every.add(normalise(route))
                    if backed:
                        routes.backed.add(normalise(route))
    return routes


def _is_timestamp(value: str) -> bool:
    try:
        parsed = datetime.fromisoformat(value[:-1] + "+00:00" if value.endswith("Z") else value)
    except ValueError:
        return False
    return "T" in value and parsed.tzinfo is not None


def _validity_problems(rel: str, receipt: dict[str, Any], contract: dict[str, Any]) -> list[str]:
    problems = [
        f"{rel}: {'/'.join(str(part) for part in error.absolute_path) or '<root>'}: {error.message}"
        for error in sorted(_validator().iter_errors(receipt), key=lambda e: list(e.absolute_path))
    ]
    if problems:
        return problems
    if not _is_timestamp(str(receipt["generated_at"])):
        # jsonschema checks "date-time" only when an optional package is installed.
        problems.append(f"{rel}: generated_at is not an ISO 8601 date-time with a UTC offset")
    if str(receipt["repository"]).lower() != str(contract.get("repository", "")).lower():
        problems.append(
            f"{rel}: receipt repository {receipt['repository']} is not the contract's "
            f"{contract.get('repository')}"
        )
    ids = [
        check["id"]
        for dimension in receipt["dimensions"].values()
        for check in dimension["checks"]
    ]
    duplicates = sorted({item for item in ids if ids.count(item) > 1})
    if duplicates:
        problems.append(f"{rel}: check ids repeat: {', '.join(duplicates)}")
    outside = [str(item) for item in receipt["bound_paths"] if canonical_path(item) is None]
    if outside:
        # A bound path the diff can never name would leave the receipt fresh forever.
        problems.append(f"{rel}: bound_paths must be repository-relative: {', '.join(outside)}")
    return problems


def _staleness(
    root: Path, rel: str, receipt: dict[str, Any], contract: dict[str, Any], audited_commit: str
) -> str | None:
    subject = receipt["subject_commit"]
    if subject == audited_commit:
        return None
    if not is_ancestor(root, subject, audited_commit):
        return f"{rel}: subject_commit {subject[:12]} is not an ancestor of the audited commit"
    watched = sorted({*watched_paths(contract), *normalise_paths(receipt["bound_paths"])})
    changed = changed_paths(root, subject, audited_commit, watched)
    if changed:
        return f"{rel}: changed since subject_commit {subject[:12]}: {', '.join(changed)}"
    return None


def _coverage_problems(
    rel: str,
    dimension: str,
    checks: list[dict[str, Any]],
    contract: dict[str, Any],
    routes: _Routes,
    normalise: Callable[[str], str],
) -> list[str]:
    def targets(kind: str, device: str | None = None) -> set[str]:
        return {
            normalise(check["target"])
            for check in checks
            if check["kind"] == kind and (device is None or check.get("device") == device)
        }

    def uncovered(kind: str, device: str | None = None, required: set[str] | None = None) -> list[str]:
        return sorted((routes.every if required is None else required) - targets(kind, device))

    problems: list[str] = []
    if dimension == "data":
        missing = uncovered("route_backend_data", required=routes.backed)
        if missing:
            problems.append(f"{rel}: backend-backed routes without a data check: {', '.join(missing)}")
    elif dimension == "geometry":
        kinds = {check["kind"] for check in checks}
        if kinds == {"geometry_round_trip", "geometry_absent"}:
            problems.append(f"{rel}: geometry is reported both drawn and absent")
        elif kinds == {"geometry_absent"}:
            missing = uncovered("geometry_absent")
            if missing:
                problems.append(f"{rel}: absence of geometry not observed on: {', '.join(missing)}")
    elif dimension == "device":
        devices = contract.get("devices", {})
        if devices.get("native_ios"):
            problems.append(f"{rel}: native_ios is declared, and a browser receipt cannot show it")
        for device in BROWSER_DEVICES:
            missing = uncovered("device_route", device) if devices.get(device) else []
            if missing:
                problems.append(f"{rel}: {device} not checked on: {', '.join(missing)}")
    return problems


def _dimension_problems(
    rel: str,
    receipt: dict[str, Any],
    dimension: str,
    contract: dict[str, Any],
    routes: _Routes,
    normalise: Callable[[str], str],
) -> list[str]:
    section = receipt["dimensions"].get(dimension)
    if section is None:
        return [f"{rel}: receipt does not cover {dimension}"]
    checks = section["checks"]
    problems: list[str] = []
    if not checks:
        problems.append(f"{rel}: {dimension} has no checks")
    if section["result"] != "PASS":
        problems.append(f"{rel}: {dimension} result is {section['result']}")
    failed = sorted(check["id"] for check in checks if check["outcome"] != "pass")
    if failed:
        problems.append(f"{rel}: failed checks: {', '.join(failed)}")
    foreign = sorted({check["kind"] for check in checks} - ALLOWED_KINDS[dimension])
    if foreign:
        problems.append(f"{rel}: check kinds that do not belong to {dimension}: {', '.join(foreign)}")
    if checks:
        problems.extend(_coverage_problems(rel, dimension, checks, contract, routes, normalise))
    return problems


def runtime_issues(
    repo_root: Path,
    contract: dict[str, Any],
    *,
    audited_commit: str,
    normalise_route: Callable[[str], str],
) -> list[RuntimeIssue]:
    """One issue per runtime dimension that does not clear; none when all four do."""
    runtime = contract.get("runtime_evidence", {})
    routes = _active_routes(repo_root, contract, normalise_route)
    loaded: dict[str, _Loaded | None] = {}
    issues: list[RuntimeIssue] = []
    for dimension in DIMENSIONS:
        entry = runtime.get(dimension, {}) if isinstance(runtime, dict) else {}
        entry = entry if isinstance(entry, dict) else {}
        evidence = tuple(str(item) for item in entry.get("evidence", []) if isinstance(item, str))
        if entry.get("state") != "PASS":
            issues.append(RuntimeIssue("RUNTIME_DIMENSION_OPEN", dimension, OPEN_DETAIL, evidence))
            continue
        receipts: list[tuple[str, _Loaded]] = []
        for rel in evidence:
            if rel not in loaded:
                loaded[rel] = _load(repo_root, rel)
            item = loaded[rel]
            if item is not None:
                receipts.append((rel, item))
        if not receipts:
            issues.append(
                RuntimeIssue(
                    "RUNTIME_RECEIPT_MISSING",
                    dimension,
                    "The contract says PASS, but none of its evidence is a runtime receipt "
                    f"({RECEIPT_SCHEMA_VERSION}).",
                    evidence,
                )
            )
            continue
        problems: dict[str, list[str]] = {code: [] for code in _PRIORITY}
        for rel, item in receipts:
            if item.receipt is None:
                problems["RUNTIME_RECEIPT_INVALID"].append(str(item.error))
                continue
            invalid = _validity_problems(rel, item.receipt, contract)
            if invalid:
                problems["RUNTIME_RECEIPT_INVALID"].extend(invalid)
                continue
            stale = _staleness(repo_root, rel, item.receipt, contract, audited_commit)
            if stale:
                problems["RUNTIME_RECEIPT_STALE"].append(stale)
                continue
            problems["RUNTIME_RECEIPT_FAILED"].extend(
                _dimension_problems(rel, item.receipt, dimension, contract, routes, normalise_route)
            )
        code = next((code for code in _PRIORITY if problems[code]), None)
        if code is not None:
            detail = "; ".join(problem for key in _PRIORITY for problem in problems[key])
            issues.append(RuntimeIssue(code, dimension, detail, tuple(rel for rel, _ in receipts)))
    return issues
